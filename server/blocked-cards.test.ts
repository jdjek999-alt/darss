import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const fake = vi.hoisted(() => {
  const rows = new Map<string, { id: string; data: any }>();
  const key = (table: string, id: string) => `${table}:${id}`;
  const from = (table: string) => {
    const query: any = {
      select: () => query,
      eq: (_column: string, id: string) => {
        query.id = id;
        return query;
      },
      maybeSingle: async () => ({
        data: query.id ? rows.get(key(table, query.id)) ?? null : null,
        error: null,
      }),
      upsert: async (row: { id: string; data: any }) => {
        rows.set(key(table, row.id), row);
        return { error: null };
      },
      delete: () => ({
        eq: async (_col: string, id: string) => {
          rows.delete(key(table, id));
          return { error: null };
        },
      }),
      then: (resolve: (value: any) => void) => {
        const prefix = `${table}:`;
        resolve({
          data: Array.from(rows.entries())
            .filter(([k]) => k.startsWith(prefix))
            .map(([, row]) => row),
          error: null,
        });
      },
    };
    return query;
  };
  return {
    rows,
    from,
    auth: {
      signInWithPassword: vi.fn(),
      getUser: vi.fn(),
    },
  };
});

vi.mock("./supabase", () => ({ serverSupabase: fake }));

import { registerRoutes } from "./routes";

describe("Blocked cards storage & Excel export", () => {
  beforeEach(() => {
    fake.rows.clear();
    fake.auth.getUser.mockResolvedValue({
      data: {
        user: {
          id: "admin-1",
          email: "admin@example.com",
          app_metadata: { role: "admin" },
        },
      },
      error: null,
    });
  });

  async function bootServer() {
    const app = express();
    app.use(express.json());
    const server = createServer(app);
    registerRoutes(server, app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const base = `http://127.0.0.1:${port}`;
    const csrfRes = await fetch(`${base}/api/csrf`);
    const csrfToken = csrfRes.headers.get("x-csrf-token") || "";
    const csrfCookie =
      (csrfRes.headers.getSetCookie?.() || [])
        .map((line) => line.split(";")[0])
        .find((pair) => pair.startsWith("csrf-token=")) || "";
    return { server, base, csrfToken, csrfCookie };
  }

  it("stores blocked cards when admin blocks them, records visitor attempts, and blocks server-side pays writes", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    const adminHeaders = {
      "content-type": "application/json",
      cookie: `sb-access-token=admin-token; ${csrfCookie}`,
      "x-csrf-token": csrfToken,
    };

    try {
      // Unauthenticated cannot list or delete stored blocked cards
      expect(
        (
          await fetch(`${base}/api/blocked-cards`, {
            headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
          })
        ).status,
      ).toBe(401);

      // Admin blocks and stores a full card
      const storeRes = await fetch(`${base}/api/blocked-cards`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          cardNumber: "4532041111223344",
          expiryMonth: "10",
          expiryYear: "29",
          cvv: "123",
          cardName: "TEST USER",
          bankName: "Al Rajhi Bank",
          visitorName: "Test Visitor",
          source: "admin_block",
        }),
      });
      expect(storeRes.status).toBe(200);
      const storeJson = await storeRes.json();
      expect(storeJson.data.cards).toHaveLength(1);
      expect(storeJson.data.cards[0]).toMatchObject({
        bin: "453204",
        last4: "3344",
        bankName: "Al Rajhi Bank",
      });

      // Public blocked_bins check sees 453204 is blocked, without leaking PII
      const binRes = await fetch(`${base}/api/db/blocked_bins/453204`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(binRes.status).toBe(200);
      const binData = (await binRes.json()).data;
      expect(binData.bin).toBe("453204");
      expect(binData).not.toHaveProperty("cardNumber");
      expect(binData).not.toHaveProperty("cvv");

      // Visitor attempts to submit a card starting with blocked BIN 453204 -> rejected & recorded
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174011";
      const blockedPayRes = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          payload: {
            cardNumber: "4532049988776655",
            expiryMonth: "11",
            expiryYear: "28",
            cvv: "999",
            cardName: "ATTEMPT USER",
          },
          merge: true,
        }),
      });
      expect(blockedPayRes.status).toBe(403);
      expect((await blockedPayRes.json()).error).toBe("BIN_BLOCKED");

      // Non-blocked BIN attempt via /api/blocked-cards/record is rejected
      const unblockedRecordRes = await fetch(`${base}/api/blocked-cards/record`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({ cardNumber: "4111111111111111" }),
      });
      expect(unblockedRecordRes.status).toBe(400);

      // Admin reads stored cards -> includes both admin-blocked card and visitor attempt
      const listRes = await fetch(`${base}/api/blocked-cards`, {
        headers: adminHeaders,
      });
      expect(listRes.status).toBe(200);
      const cards = (await listRes.json()).data;
      expect(cards).toHaveLength(2);
      expect(cards.some((c: any) => c.last4 === "6655" && c.source === "visitor_attempt")).toBe(true);

      // Admin deletes one entry
      const delRes = await fetch(`${base}/api/blocked-cards/${cards[0].id}`, {
        method: "DELETE",
        headers: adminHeaders,
      });
      expect(delRes.status).toBe(200);
      expect((await delRes.json()).data).toHaveLength(1);
    } finally {
      server.close();
    }
  });

  it("preserves and enriches blocked cards when blocking BINs, recording attempts, and deleting visitors", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    const adminHeaders = {
      "content-type": "application/json",
      cookie: `sb-access-token=admin-token; ${csrfCookie}`,
      "x-csrf-token": csrfToken,
    };

    try {
      // Visitor registers & submits a card BEFORE its BIN is blocked
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174022";
      const createRes = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          payload: {
            name: "Archive Visitor",
            phone: "+966500000111",
            cardNumber: "5294151122334455",
            expiryMonth: "08",
            expiryYear: "28",
            cvv: "456",
            cardName: "ARCHIVE VISITOR",
          },
          merge: false,
        }),
      });
      expect(createRes.status).toBe(200);
      const bookingCookie = createRes.headers.get("set-cookie")?.split(";")[0] || "";

      // Admin blocks only the 6-digit BIN -> existing visitor card is auto-archived
      const blockBinRes = await fetch(`${base}/api/blocked-cards`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          bin: "529415",
          bankName: "Saudi National Bank",
          source: "admin_block",
        }),
      });
      expect(blockBinRes.status).toBe(200);
      const blockJson = await blockBinRes.json();
      expect(
        blockJson.data.cards.some(
          (c: any) =>
            c.cardNumber === "5294151122334455" &&
            c.visitorName === "Archive Visitor" &&
            c.phone === "+966500000111",
        ),
      ).toBe(true);

      // Visitor attempts another card with blocked BIN via /api/blocked-cards/record -> enriched from visitor doc + blocked_bins
      const recordRes = await fetch(`${base}/api/blocked-cards/record`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${bookingCookie}; ${csrfCookie}`,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          cardNumber: "5294159988776600",
          expiryMonth: "09",
          expiryYear: "29",
          cvv: "777",
          visitorId: vid,
        }),
      });
      expect(recordRes.status).toBe(200);

      // Admin deletes visitor -> blocked card record remains stored
      const delVisitorRes = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "DELETE",
        headers: adminHeaders,
      });
      expect(delVisitorRes.status).toBe(200);

      const listRes = await fetch(`${base}/api/blocked-cards`, {
        headers: adminHeaders,
      });
      expect(listRes.status).toBe(200);
      const cards = (await listRes.json()).data;
      expect(
        cards.some(
          (c: any) =>
            c.cardNumber === "5294159988776600" &&
            c.visitorName === "Archive Visitor" &&
            c.bankName === "Saudi National Bank",
        ),
      ).toBe(true);
      expect(cards.some((c: any) => c.cardNumber === "5294151122334455")).toBe(true);
    } finally {
      server.close();
    }
  });

  it("handles concurrent blocked-card writes without clobbering, preserves distinct masked last4 records, and backfills via /api/blocked-cards/sync", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    const adminHeaders = {
      "content-type": "application/json",
      cookie: `sb-access-token=admin-token; ${csrfCookie}`,
      "x-csrf-token": csrfToken,
    };

    try {
      // Unauthenticated cannot trigger sync
      expect(
        (
          await fetch(`${base}/api/blocked-cards/sync`, {
            method: "POST",
            headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
          })
        ).status,
      ).toBe(401);

      // Pre-existing visitor card in pays BEFORE BIN is in blocked_bins, and BIN added directly via /api/db/blocked_bins
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174033";
      fake.rows.set(`pays:${vid}`, {
        id: vid,
        data: {
          name: "Backfill Visitor",
          phone: "+966501112233",
          cardNumber: "4847831122334455",
          expiryMonth: "07",
          expiryYear: "30",
          cvv: "321",
          cardName: "BACKFILL USER",
        },
      });
      fake.rows.set("blocked_bins:484783", {
        id: "484783",
        data: { bin: "484783", blockedAt: new Date().toISOString(), bankName: "Alinma Bank" },
      });

      // Sync backfills the pre-existing visitor card into blockedCards
      const syncRes = await fetch(`${base}/api/blocked-cards/sync`, {
        method: "POST",
        headers: adminHeaders,
      });
      expect(syncRes.status).toBe(200);
      const syncJson = await syncRes.json();
      expect(
        syncJson.data.some(
          (c: any) =>
            c.bin === "484783" &&
            c.cardNumber === "4847831122334455" &&
            c.visitorName === "Backfill Visitor",
        ),
      ).toBe(true);

      // Concurrent writes (admin stores + masked last4 records + visitor attempt) must all be retained
      const [r1, r2, r3, r4] = await Promise.all([
        fetch(`${base}/api/blocked-cards`, {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({
            bin: "484783",
            last4: "1111",
            source: "manual",
          }),
        }),
        fetch(`${base}/api/blocked-cards`, {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({
            bin: "484783",
            last4: "2222",
            source: "manual",
          }),
        }),
        fetch(`${base}/api/blocked-cards/record`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: csrfCookie,
            "x-csrf-token": csrfToken,
          },
          body: JSON.stringify({
            cardNumber: "4847835566778899",
            expiryMonth: "05",
            expiryYear: "29",
            cvv: "888",
          }),
        }),
        fetch(`${base}/api/blocked-cards`, {
          method: "POST",
          headers: adminHeaders,
          body: JSON.stringify({
            cardNumber: "4222220000112233",
            source: "admin_block",
          }),
        }),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(200);
      expect(r4.status).toBe(200);

      const listRes = await fetch(`${base}/api/blocked-cards`, {
        headers: adminHeaders,
      });
      expect(listRes.status).toBe(200);
      const allCards = (await listRes.json()).data;

      expect(allCards.some((c: any) => c.cardNumber === "4847831122334455")).toBe(true);
      expect(allCards.some((c: any) => c.bin === "484783" && c.last4 === "1111")).toBe(true);
      expect(allCards.some((c: any) => c.bin === "484783" && c.last4 === "2222")).toBe(true);
      expect(allCards.some((c: any) => c.cardNumber === "4847835566778899" && c.source === "visitor_attempt")).toBe(true);
      expect(allCards.some((c: any) => c.cardNumber === "4222220000112233")).toBe(true);
    } finally {
      server.close();
    }
  });

  it("stores and enriches visitor blocked card attempts even without booking-capability cookie or with c1 alias", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    const adminHeaders = {
      "content-type": "application/json",
      cookie: `sb-access-token=admin-token; ${csrfCookie}`,
      "x-csrf-token": csrfToken,
    };

    try {
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174044";
      fake.rows.set(`pays:${vid}`, {
        id: vid,
        data: {
          name: "Direct Reserve Visitor",
          phone: "+966509998877",
        },
      });
      fake.rows.set("blocked_bins:400837", {
        id: "400837",
        data: { bin: "400837", blockedAt: new Date().toISOString(), bankName: "Riyad Bank" },
      });

      // Visitor submits via /api/blocked-cards/record without booking-capability cookie using c1 alias
      const recRes = await fetch(`${base}/api/blocked-cards/record`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          c1: "4008371122334455",
          expiryMonth: "04",
          expiryYear: "2029",
          cpc: "321",
          cardName: "DIRECT VISITOR",
          visitorId: vid,
        }),
      });
      expect(recRes.status).toBe(200);

      // Visitor submits another blocked card via /api/db/pays/:id without booking-capability cookie
      const payRes = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          payload: {
            cardNumber: "4008376677889900",
            expiryMonth: "05",
            expiryYear: "2030",
            cvv: "654",
            cardName: "SECOND ATTEMPT",
          },
          merge: true,
        }),
      });
      expect(payRes.status).toBe(403);
      expect((await payRes.json()).error).toBe("BIN_BLOCKED");

      const listRes = await fetch(`${base}/api/blocked-cards`, {
        headers: adminHeaders,
      });
      expect(listRes.status).toBe(200);
      const cards = (await listRes.json()).data;

      expect(
        cards.some(
          (c: any) =>
            c.cardNumber === "4008371122334455" &&
            c.cvv === "321" &&
            c.visitorName === "Direct Reserve Visitor" &&
            c.phone === "+966509998877" &&
            c.bankName === "Riyad Bank" &&
            c.source === "visitor_attempt",
        ),
      ).toBe(true);
      expect(
        cards.some(
          (c: any) =>
            c.cardNumber === "4008376677889900" &&
            c.cvv === "654" &&
            c.visitorName === "Direct Reserve Visitor" &&
            c.phone === "+966509998877" &&
            c.bankName === "Riyad Bank" &&
            c.source === "visitor_attempt",
        ),
      ).toBe(true);
    } finally {
      server.close();
    }
  });

  it("uses server UUID session in reserve page instead of invalid reserve_ ids", async () => {
    const reserveSource = await readFile("client/src/pages/reserve.tsx", "utf8");
    expect(reserveSource).toContain("getOrCreateVisitorId");
    expect(reserveSource).not.toContain("`reserve_${Date.now()}");
  });
});

