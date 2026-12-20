import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CSRF_HEADER_NAME,
  authRequestInit,
  clearCsrfToken,
  csrfFetch,
  getCsrfToken,
  setCsrfToken,
} from "./auth-transport";

describe("auth transport", () => {
  beforeEach(() => {
    clearCsrfToken();
  });

  afterEach(() => {
    clearCsrfToken();
    vi.unstubAllGlobals();
  });

  it("uses same-origin credentials and bypasses cached auth responses", () => {
    expect(authRequestInit({ method: "GET" })).toMatchObject({
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it("preserves request headers and body", () => {
    expect(
      authRequestInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
    ).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it("attaches active X-CSRF-Token header when present", () => {
    setCsrfToken("nonce.sig");
    expect(
      authRequestInit({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    ).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [CSRF_HEADER_NAME]: "nonce.sig",
      },
      credentials: "same-origin",
      cache: "no-store",
    });
  });

  it("bootstraps CSRF from /api/csrf, sends X-CSRF-Token, syncs response tokens, and retries once on CSRF_ERROR", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { csrfToken: "tok-1" } }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "X-CSRF-Token": "tok-1",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "CSRF_TOKEN_INVALID", code: "CSRF_ERROR" }), {
          status: 403,
          headers: {
            "content-type": "application/json",
            "X-CSRF-Token": "tok-stale",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { csrfToken: "tok-2" } }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "X-CSRF-Token": "tok-2",
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "X-CSRF-Token": "tok-3",
          },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await csrfFetch("/api/db/settings/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/csrf");
    expect((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).toMatchObject({
      [CSRF_HEADER_NAME]: "tok-1",
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe("/api/csrf");
    expect((fetchMock.mock.calls[3]?.[1] as RequestInit).headers).toMatchObject({
      [CSRF_HEADER_NAME]: "tok-2",
    });
    expect(getCsrfToken()).toBe("tok-3");
  });
});
