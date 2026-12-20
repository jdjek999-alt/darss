import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer } from "node:http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";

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
import { appRouter } from "./routers";
import { createContext } from "./_core/context";

function extractCookiePair(res: Response, name: string): string {
  const raw = res.headers.getSetCookie?.() ?? [];
  for (const line of raw) {
    const first = line.split(";")[0];
    if (first?.startsWith(`${name}=`)) return first;
  }
  return "";
}

describe("API CSRF protection (requests and responses)", () => {
  beforeEach(() => {
    fake.rows.clear();
    fake.auth.signInWithPassword.mockReset();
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
    app.use(
      "/api/trpc",
      createExpressMiddleware({
        router: appRouter,
        createContext,
      }),
    );
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    return { server, base: `http://127.0.0.1:${port}` };
  }

  it("issues signed HttpOnly csrf-token cookie + X-CSRF-Token response header and enforces CSRF on all API requests", async () => {
    const { server, base } = await bootServer();
    try {
      // 1. Health endpoint succeeds without incoming token and emits X-CSRF-Token response header
      const healthRes = await fetch(`${base}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(healthRes.headers.get("x-csrf-token")).toBeTruthy();

      // 2. Requests without CSRF token + cookie are rejected with 403 CSRF_ERROR (both GET & POST & tRPC)
      const vid = "visitor_123e4567-e89b-12d3-a456-426614174000";
      for (const blockedReq of [
        fetch(`${base}/api/visitor/session`),
        fetch(`${base}/api/security/status`),
        fetch(`${base}/api/db/pays/${vid}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ payload: { name: "NoCSRF" }, merge: false }),
        }),
        fetch(`${base}/api/trpc/auth.me`),
      ]) {
        const res = await blockedReq;
        expect(res.status).toBe(403);
        expect(res.headers.get("x-csrf-token")).toBeTruthy();
        expect(await res.json()).toMatchObject({
          error: "CSRF_TOKEN_INVALID",
          code: "CSRF_ERROR",
        });
      }

      // 3. Bootstrap /api/csrf returns signed HttpOnly cookie, header, and JSON token
      const csrfRes = await fetch(`${base}/api/csrf`);
      expect(csrfRes.status).toBe(200);
      expect(csrfRes.headers.get("cache-control")).toBe("no-store");
      const headerToken = csrfRes.headers.get("x-csrf-token") || "";
      const csrfBody = await csrfRes.json();
      expect(headerToken).toBeTruthy();
      expect(csrfBody.data.csrfToken).toBe(headerToken);
      const setCookieRaw = csrfRes.headers.getSetCookie?.().join("; ") || "";
      expect(setCookieRaw).toContain("HttpOnly");
      const csrfCookie = extractCookiePair(csrfRes, "csrf-token");
      expect(csrfCookie).toContain("csrf-token=");

      // 4. Forged unsigned cookie + matching header is still rejected
      const forgedToken = "forgednonce1234567890.forgedsignature1234567890123456789012";
      const forgedRes = await fetch(`${base}/api/security/status`, {
        headers: {
          cookie: `csrf-token=${forgedToken}`,
          "x-csrf-token": forgedToken,
        },
      });
      expect(forgedRes.status).toBe(403);

      // 5. Cross-origin Origin header is rejected even with valid CSRF cookie + header
      const crossOriginRes = await fetch(`${base}/api/security/status`, {
        headers: {
          cookie: csrfCookie,
          "x-csrf-token": headerToken,
          origin: "https://attacker.example",
        },
      });
      expect(crossOriginRes.status).toBe(403);
      expect(await crossOriginRes.json()).toMatchObject({
        error: "CSRF_ORIGIN_MISMATCH",
        code: "CSRF_ERROR",
      });

      // 6. Mismatched header vs cookie is rejected
      const mismatchRes = await fetch(`${base}/api/security/status`, {
        headers: {
          cookie: csrfCookie,
          "x-csrf-token": `${headerToken}-tampered`,
        },
      });
      expect(mismatchRes.status).toBe(403);

      // 7. Valid cookie + matching X-CSRF-Token succeeds and returns X-CSRF-Token header
      const sessionRes = await fetch(`${base}/api/visitor/session`, {
        headers: {
          cookie: csrfCookie,
          "x-csrf-token": headerToken,
        },
      });
      expect(sessionRes.status).toBe(200);
      expect(sessionRes.headers.get("x-csrf-token")).toBe(headerToken);

      // 8. tRPC endpoint succeeds with valid CSRF cookie + header and returns X-CSRF-Token header
      const trpcRes = await fetch(`${base}/api/trpc/auth.me`, {
        headers: {
          cookie: csrfCookie,
          "x-csrf-token": headerToken,
        },
      });
      expect(trpcRes.status).toBe(200);
      expect(trpcRes.headers.get("x-csrf-token")).toBe(headerToken);

      // 9. Login and logout rotate the CSRF token in both cookie and X-CSRF-Token response header
      fake.auth.signInWithPassword.mockResolvedValueOnce({
        data: {
          session: { access_token: "admin-jwt-1" },
          user: { id: "admin-1", email: "admin@example.com", app_metadata: { role: "admin" } },
        },
        error: null,
      });
      const loginRes = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: csrfCookie,
          "x-csrf-token": headerToken,
        },
        body: JSON.stringify({ email: "admin@example.com", password: "secret" }),
      });
      expect(loginRes.status).toBe(200);
      const rotatedToken = loginRes.headers.get("x-csrf-token") || "";
      const rotatedCookie = extractCookiePair(loginRes, "csrf-token");
      const authCookie = extractCookiePair(loginRes, "sb-access-token");
      expect(rotatedToken).toBeTruthy();
      expect(rotatedToken).not.toBe(headerToken);
      expect(rotatedCookie).toContain("csrf-token=");
      expect(authCookie).toBe("sb-access-token=admin-jwt-1");

      const logoutRes = await fetch(`${base}/api/auth/logout`, {
        method: "POST",
        headers: {
          cookie: `${rotatedCookie}; ${authCookie}`,
          "x-csrf-token": rotatedToken,
        },
      });
      expect(logoutRes.status).toBe(200);
      const postLogoutToken = logoutRes.headers.get("x-csrf-token") || "";
      expect(postLogoutToken).toBeTruthy();
      expect(postLogoutToken).not.toBe(rotatedToken);
    } finally {
      server.close();
    }
  });
});
