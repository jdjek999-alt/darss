import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer } from "node:http";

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
        resolve({
          data: Array.from(rows.entries())
            .filter(([k]) => k.startsWith(`${table}:`))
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
      admin: {
        listUsers: vi.fn(),
        updateUserById: vi.fn(),
        createUser: vi.fn(),
      },
    },
  };
});

vi.mock("./supabase", () => ({ serverSupabase: fake }));

import { registerRoutes } from "./routes";
import { resetBlockedSecurityStats } from "./security";

describe("API request and response protection", () => {
  beforeEach(() => {
    fake.rows.clear();
    resetBlockedSecurityStats();
    fake.auth.signInWithPassword.mockReset();
    fake.auth.getUser.mockReset();
    fake.auth.admin.listUsers.mockReset();
    fake.auth.admin.updateUserById.mockReset();
    fake.auth.admin.createUser.mockReset();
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

  it("sets strict anti-cache and content-type security headers on API responses", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    try {
      const res = await fetch(`${base}/api/security/status`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("pragma")).toBe("no-cache");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
      expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(res.headers.get("x-powered-by")).toBeNull();
    } finally {
      server.close();
    }
  });

  it("blocks login auto-provisioning/account-takeover and rejects non-admin users", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    try {
      fake.auth.signInWithPassword.mockResolvedValueOnce({
        data: { session: null, user: null },
        error: { message: "Invalid login credentials" },
      });

      const failedLogin = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          email: "attacker@evil.example",
          password: "new-password-123",
        }),
      });
      expect(failedLogin.status).toBe(401);
      expect(fake.auth.admin.listUsers).not.toHaveBeenCalled();
      expect(fake.auth.admin.updateUserById).not.toHaveBeenCalled();
      expect(fake.auth.admin.createUser).not.toHaveBeenCalled();

      // Authenticated non-admin Supabase user (no role: "admin") must be rejected
      fake.auth.signInWithPassword.mockResolvedValueOnce({
        data: {
          session: { access_token: "regular-user-jwt" },
          user: {
            id: "user-99",
            email: "visitor@example.com",
            app_metadata: {},
          },
        },
        error: null,
      });
      const nonAdminLogin = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          email: "visitor@example.com",
          password: "user-pass",
        }),
      });
      expect(nonAdminLogin.status).toBe(403);
      expect(nonAdminLogin.headers.get("set-cookie") || "").not.toContain("sb-access-token");

      fake.auth.getUser.mockResolvedValueOnce({
        data: {
          user: { id: "user-99", email: "visitor@example.com", app_metadata: {} },
        },
        error: null,
      });
      const adminEndpoint = await fetch(`${base}/api/db/pays`, {
        headers: {
          cookie: `sb-access-token=regular-user-jwt; ${csrfCookie}`,
          "x-csrf-token": csrfToken,
        },
      });
      expect(adminEndpoint.status).toBe(403);
    } finally {
      server.close();
    }
  });

  it("hides settings/blockedIps and blocked_bins internal metadata from unauthenticated callers", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    try {
      fake.rows.set("settings:blockedIps", {
        id: "blockedIps",
        data: { ips: ["198.51.100.42"] },
      });
      fake.rows.set("settings:attackProtection", {
        id: "attackProtection",
        data: { enabled: false },
      });
      fake.rows.set("blocked_bins:453204", {
        id: "453204",
        data: { bin: "453204", bankName: "Internal Bank Info", cardType: "visa" },
      });

      const ipsRes = await fetch(`${base}/api/db/settings/blockedIps`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(ipsRes.status).toBe(401);

      const attackRes = await fetch(`${base}/api/db/settings/attackProtection`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(attackRes.status).toBe(401);

      const binRes = await fetch(`${base}/api/db/blocked_bins/453204`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(binRes.status).toBe(200);
      const binBody = (await binRes.json()).data;
      expect(binBody).toEqual({ bin: "453204" });
      expect(binBody).not.toHaveProperty("bankName");
      expect(binBody).not.toHaveProperty("cardType");

      const badCollection = await fetch(`${base}/api/db/unknown_table/test1`, {
        headers: { cookie: csrfCookie, "x-csrf-token": csrfToken },
      });
      expect(badCollection.status).toBe(400);
    } finally {
      server.close();
    }
  });

  it("blocks visitor privilege escalation on pays writes and enforces visitor block status", async () => {
    const { server, base, csrfToken, csrfCookie } = await bootServer();
    try {
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174099";
      const maliciousCreate = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          payload: {
            name: "Normal Visitor",
            cardApproved: true,
            cardApprovalStatus: "approved",
            status: "approved",
            otpApproved: true,
            otpStatus: "approved",
            directedStep: 6,
            directedPath: "/confirmation",
            blocked: false,
            adminNote: "forged",
          },
          merge: false,
        }),
      });
      expect(maliciousCreate.status).toBe(200);
      const bookingCookie =
        (maliciousCreate.headers.getSetCookie?.() || [])
          .map((line) => line.split(";")[0])
          .find((pair) => pair.startsWith("booking-capability=")) || "";

      const stored = fake.rows.get(`pays:${vid}`)?.data;
      expect(stored.name).toBe("Normal Visitor");
      expect(stored.cardApproved).toBeUndefined();
      expect(stored.cardApprovalStatus).toBeUndefined();
      expect(stored.status).toBeUndefined();
      expect(stored.otpApproved).toBeUndefined();
      expect(stored.otpStatus).toBeUndefined();
      expect(stored.directedStep).toBeUndefined();
      expect(stored.directedPath).toBeUndefined();
      expect(stored.adminNote).toBeUndefined();

      // Mark visitor blocked as admin -> visitor can no longer mutate their pays record
      fake.rows.set(`pays:${vid}`, {
        id: vid,
        data: { ...stored, blocked: true },
      });
      const blockedWrite = await fetch(`${base}/api/db/pays/${vid}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${bookingCookie}; ${csrfCookie}`,
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          payload: { currentPage: "checkout" },
          merge: true,
        }),
      });
      expect(blockedWrite.status).toBe(403);
      expect((await blockedWrite.json()).error).toBe("VISITOR_BLOCKED");
    } finally {
      server.close();
    }
  });
});
