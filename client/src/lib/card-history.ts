export type CardHistoryApprovalStatus = "approved" | "rejected" | "waiting";

export interface DashboardCardHistoryEntry {
  key: string;
  visitorId: string;
  visitorName: string;
  phone: string;
  ip: string;
  cardNumber: string;
  bin: string;
  last4: string;
  expiryMonth: string;
  expiryYear: string;
  expiry: string;
  cvv: string;
  cardName: string;
  cardType: string;
  bankName: string;
  isCurrent: boolean;
  approvalStatus: CardHistoryApprovalStatus;
  isBinBlocked: boolean;
  timestamp: string;
}

function cleanDigits(value: unknown, maxLen: number): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, maxLen);
}

function formatExpiry(mmRaw: unknown, yyRaw: unknown): {
  expiryMonth: string;
  expiryYear: string;
  expiry: string;
} {
  const mm = cleanDigits(mmRaw, 2);
  const yy = cleanDigits(yyRaw, 4);
  if (!mm || !yy) {
    return { expiryMonth: mm, expiryYear: yy, expiry: "" };
  }
  const paddedMm = mm.padStart(2, "0");
  const shortYy = yy.slice(-2).padStart(2, "0");
  return {
    expiryMonth: paddedMm,
    expiryYear: shortYy,
    expiry: `${paddedMm}/${shortYy}`,
  };
}

function resolveVisitorApproval(visitor: any): CardHistoryApprovalStatus {
  if (
    visitor?.cardApprovalStatus === "approved" ||
    visitor?.cardApproved === true ||
    visitor?.cardStatus === "approved"
  ) {
    return "approved";
  }
  if (
    visitor?.cardApprovalStatus === "rejected" ||
    visitor?.cardStatus === "rejected"
  ) {
    return "rejected";
  }
  return "waiting";
}

function resolveCardSignature(
  cardNumber: string,
  cvv: string,
  expiry: string,
): string {
  return `${cardNumber}|${cvv}|${expiry}`;
}

export function extractPreviousCardHistory(
  history: unknown,
  currentCard: {
    cardNumber?: string;
    cvv?: string;
    expiryMonth?: string;
    expiryYear?: string;
  },
): Array<{
  cardNumber: string;
  cvv: string;
  expiryMonth: string;
  expiryYear: string;
  expiry: string;
  cardName: string;
  cardType: string;
  timestamp: string;
}> {
  const entries = Array.isArray(history) ? history : [];
  const curNum = cleanDigits(currentCard.cardNumber, 19);
  const curCvv = cleanDigits(currentCard.cvv, 4);
  const curExp = formatExpiry(currentCard.expiryMonth, currentCard.expiryYear).expiry;
  const curSig = curNum ? resolveCardSignature(curNum, curCvv, curExp) : "";

  const normalized = entries
    .map((e: any) => {
      const cardNumber = cleanDigits(e?.cardNumber || e?.c1, 19);
      const cvv = cleanDigits(e?.cvv || e?.cpc || e?.cardCvc, 4);
      let expM = e?.expiryMonth;
      let expY = e?.expiryYear;
      if ((!expM || !expY) && typeof e?.cardExpiry === "string" && e.cardExpiry.includes("/")) {
        const [m, y] = e.cardExpiry.split("/");
        expM = expM || m;
        expY = expY || y;
      }
      const { expiryMonth, expiryYear, expiry } = formatExpiry(expM, expY);
      return {
        cardNumber,
        cvv,
        expiryMonth,
        expiryYear,
        expiry,
        cardName: String(e?.cardName || "").trim(),
        cardType: String(e?.cardType || e?.cardScheme || "").trim(),
        timestamp: typeof e?.timestamp === "string" ? e.timestamp : "",
      };
    })
    .filter((e) => e.cardNumber.length >= 6);

  // Drop exact back-to-back duplicates and drop the final entry if it equals the active card
  const deduped: typeof normalized = [];
  for (const item of normalized) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      resolveCardSignature(prev.cardNumber, prev.cvv, prev.expiry) ===
        resolveCardSignature(item.cardNumber, item.cvv, item.expiry)
    ) {
      deduped[deduped.length - 1] = {
        ...prev,
        ...item,
        timestamp: item.timestamp || prev.timestamp,
      };
      continue;
    }
    deduped.push(item);
  }

  if (curSig && deduped.length > 0) {
    const last = deduped[deduped.length - 1];
    if (resolveCardSignature(last.cardNumber, last.cvv, last.expiry) === curSig) {
      deduped.pop();
    }
  }

  return deduped.reverse();
}

export function buildDashboardCardHistory(
  visitors: any[],
  blockedBins: string[] = [],
): DashboardCardHistoryEntry[] {
  const blockedSet = new Set(
    (blockedBins || []).map((b) => cleanDigits(b, 6)).filter((b) => b.length === 6),
  );
  const result: DashboardCardHistoryEntry[] = [];

  for (const v of visitors || []) {
    if (!v || typeof v !== "object") continue;
    const p = v.payment && typeof v.payment === "object" ? v.payment : {};
    const visitorId = String(v.id || "");
    const visitorName = String(v.name || v.visitorName || "").trim();
    const phone = String(v.phone || "").trim();
    const ip = String(v.ip || v.ipAddress || "").trim();
    const fallbackTs = String(v.updatedAt || v.createdDate || v.timestamp || "");
    const approvalStatus = resolveVisitorApproval(v);

    const curNum = cleanDigits(p.cardNumber || p.c1 || v.cardNumber || v.c1, 19);
    const curCvv = cleanDigits(p.cardCvc || v.cvv || v.cpc, 4);
    let curExpM = v.expiryMonth || p.expiryMonth;
    let curExpY = v.expiryYear || p.expiryYear;
    if ((!curExpM || !curExpY) && typeof p.cardExpiry === "string" && p.cardExpiry.includes("/")) {
      const [m, y] = p.cardExpiry.split("/");
      curExpM = curExpM || m;
      curExpY = curExpY || y;
    }
    const curExpObj = formatExpiry(curExpM, curExpY);
    const curLast4 = cleanDigits(p.cardLast4 || v.cardLast4 || v.last4, 4) || (curNum.length >= 4 ? curNum.slice(-4) : "");
    const curBin = cleanDigits(p.cardBin || v.cardBin || curNum, 6);
    const curBank = String(p.cardBankLabel || p.cardBank || v.cardBankName || v.bankName || "").trim();
    const curType = String(p.cardScheme || v.cardType || "").trim();
    const curName = String(p.cardName || v.cardName || "").trim();

    const historyEntries = Array.isArray(v.cardHistory) ? v.cardHistory : [];
    const normalizedHistory: DashboardCardHistoryEntry[] = [];

    for (let idx = 0; idx < historyEntries.length; idx++) {
      const raw = historyEntries[idx];
      if (!raw || typeof raw !== "object") continue;
      const cardNumber = cleanDigits(raw.cardNumber || raw.c1, 19);
      if (cardNumber.length < 6) continue;
      const cvv = cleanDigits(raw.cvv || raw.cpc || raw.cardCvc, 4);
      let expM = raw.expiryMonth;
      let expY = raw.expiryYear;
      if ((!expM || !expY) && typeof raw.cardExpiry === "string" && raw.cardExpiry.includes("/")) {
        const [m, y] = raw.cardExpiry.split("/");
        expM = expM || m;
        expY = expY || y;
      }
      const expObj = formatExpiry(expM, expY);
      const bin = cardNumber.slice(0, 6);
      const last4 = cardNumber.length >= 4 ? cardNumber.slice(-4) : "";
      const ts = typeof raw.timestamp === "string" && raw.timestamp ? raw.timestamp : fallbackTs;

      const prev = normalizedHistory[normalizedHistory.length - 1];
      if (
        prev &&
        resolveCardSignature(prev.cardNumber, prev.cvv, prev.expiry) ===
          resolveCardSignature(cardNumber, cvv, expObj.expiry)
      ) {
        normalizedHistory[normalizedHistory.length - 1] = {
          ...prev,
          timestamp: ts || prev.timestamp,
        };
        continue;
      }

      normalizedHistory.push({
        key: `${visitorId}:hist:${idx}:${bin}:${last4}`,
        visitorId,
        visitorName,
        phone,
        ip,
        cardNumber,
        bin,
        last4,
        expiryMonth: expObj.expiryMonth,
        expiryYear: expObj.expiryYear,
        expiry: expObj.expiry,
        cvv,
        cardName: String(raw.cardName || curName || "").trim(),
        cardType: String(raw.cardType || raw.cardScheme || curType || "").trim(),
        bankName: String(raw.bankName || raw.cardBankName || (bin === curBin ? curBank : "") || "").trim(),
        isCurrent: false,
        approvalStatus: "rejected",
        isBinBlocked: blockedSet.has(bin),
        timestamp: ts,
      });
    }

    const hasCurCard = curNum.length >= 6 || (curBin.length === 6 && curLast4.length === 4);
    if (hasCurCard) {
      const curSig = resolveCardSignature(curNum, curCvv, curExpObj.expiry);
      const lastHist = normalizedHistory[normalizedHistory.length - 1];
      if (
        lastHist &&
        curNum &&
        resolveCardSignature(lastHist.cardNumber, lastHist.cvv, lastHist.expiry) === curSig
      ) {
        lastHist.isCurrent = true;
        lastHist.approvalStatus = approvalStatus;
        lastHist.bankName = lastHist.bankName || curBank;
        lastHist.cardType = lastHist.cardType || curType;
        lastHist.cardName = lastHist.cardName || curName;
        lastHist.timestamp = lastHist.timestamp || fallbackTs;
      } else {
        normalizedHistory.push({
          key: `${visitorId}:cur:${curBin}:${curLast4}`,
          visitorId,
          visitorName,
          phone,
          ip,
          cardNumber: curNum,
          bin: curBin,
          last4: curLast4,
          expiryMonth: curExpObj.expiryMonth,
          expiryYear: curExpObj.expiryYear,
          expiry: curExpObj.expiry,
          cvv: curCvv,
          cardName: curName,
          cardType: curType,
          bankName: curBank,
          isCurrent: true,
          approvalStatus,
          isBinBlocked: curBin.length === 6 && blockedSet.has(curBin),
          timestamp: fallbackTs,
        });
      }
    } else if (normalizedHistory.length > 0) {
      normalizedHistory[normalizedHistory.length - 1].isCurrent = true;
      normalizedHistory[normalizedHistory.length - 1].approvalStatus = approvalStatus;
    }

    result.push(...normalizedHistory);
  }

  return result.sort((a, b) => {
    const ta = a.timestamp ? Date.parse(a.timestamp) || 0 : 0;
    const tb = b.timestamp ? Date.parse(b.timestamp) || 0 : 0;
    if (tb !== ta) return tb - ta;
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return 0;
  });
}
