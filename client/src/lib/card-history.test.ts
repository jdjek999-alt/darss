import { describe, expect, it } from "vitest";
import {
  buildDashboardCardHistory,
  extractPreviousCardHistory,
} from "./card-history";

describe("card history helpers", () => {
  it("extracts previous card attempts newest-first and omits exact active card match", () => {
    const previous = extractPreviousCardHistory(
      [
        {
          cardNumber: "4532041111223344",
          cvv: "111",
          expiryMonth: "05",
          expiryYear: "2028",
          cardName: "FIRST TRY",
          cardType: "visa",
          timestamp: "2026-12-01T10:00:00.000Z",
        },
        {
          cardNumber: "4532041111223344",
          cvv: "111",
          expiryMonth: "05",
          expiryYear: "2028",
          cardName: "FIRST TRY",
          cardType: "visa",
          timestamp: "2026-12-01T10:01:00.000Z",
        },
        {
          cardNumber: "4532041111223344",
          cvv: "222",
          expiryMonth: "05",
          expiryYear: "2028",
          cardName: "RETRY CVV",
          cardType: "visa",
          timestamp: "2026-12-01T10:02:00.000Z",
        },
        {
          cardNumber: "5294159988776655",
          cvv: "999",
          expiryMonth: "11",
          expiryYear: "2029",
          cardName: "ACTIVE CARD",
          cardType: "mastercard",
          timestamp: "2026-12-01T10:05:00.000Z",
        },
      ],
      {
        cardNumber: "5294159988776655",
        cvv: "999",
        expiryMonth: "11",
        expiryYear: "2029",
      },
    );

    expect(previous).toHaveLength(2);
    expect(previous[0]).toMatchObject({
      cardNumber: "4532041111223344",
      cvv: "222",
      expiry: "05/28",
      cardName: "RETRY CVV",
    });
    expect(previous[1]).toMatchObject({
      cardNumber: "4532041111223344",
      cvv: "111",
      expiry: "05/28",
    });
  });

  it("aggregates active and historical cards across visitors with BIN block status", () => {
    const list = buildDashboardCardHistory(
      [
        {
          id: "v1",
          name: "Ahmed",
          phone: "+966500000001",
          cardApprovalStatus: "approved",
          updatedAt: "2026-12-01T12:00:00.000Z",
          payment: {
            cardNumber: "5294150011223344",
            cardLast4: "3344",
            cardBin: "529415",
            cardCvc: "321",
            cardName: "AHMED",
            cardScheme: "mada",
            cardBankLabel: "SNB",
          },
          expiryMonth: "09",
          expiryYear: "2028",
          cardHistory: [
            {
              cardNumber: "4111111111111111",
              cvv: "123",
              expiryMonth: "01",
              expiryYear: "2027",
              cardName: "OLD CARD",
              cardType: "visa",
              timestamp: "2026-12-01T11:00:00.000Z",
            },
          ],
        },
      ],
      ["411111"],
    );

    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      visitorId: "v1",
      cardNumber: "5294150011223344",
      isCurrent: true,
      approvalStatus: "approved",
      isBinBlocked: false,
      bankName: "SNB",
    });
    expect(list[1]).toMatchObject({
      visitorId: "v1",
      cardNumber: "4111111111111111",
      isCurrent: false,
      approvalStatus: "rejected",
      isBinBlocked: true,
    });
  });
});
