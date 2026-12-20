import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const CSRF_COOKIE_NAME = "csrf-token";
export const CSRF_HEADER_NAME = "X-CSRF-Token";
export const CSRF_TTL_SECONDS = 60 * 60 * 24;

export function parseCsrfCookie(req: Pick<Request, "headers">, name = CSRF_COOKIE_NAME): string {
  const rawCookie = String(req?.headers?.cookie || "");
  if (!rawCookie) return "";
  const match = rawCookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  if (!match?.[1]) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return "";
  }
}

export function createCsrfToken(secretBytes: Uint8Array): string {
  const nonce = randomBytes(24).toString("base64url");
  const sig = createHmac("sha256", secretBytes).update(nonce).digest("base64url");
  return `${nonce}.${sig}`;
}

export function verifyCsrfTokenSignature(token: string, secretBytes: Uint8Array): boolean {
  if (typeof token !== "string" || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  if (!nonce || !sig || nonce.length < 16 || sig.length < 32) return false;
  const expectedSig = createHmac("sha256", secretBytes).update(nonce).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(sigBuf, expectedBuf);
}

export function csrfTokensMatch(cookieToken: string, headerToken: string): boolean {
  if (!cookieToken || !headerToken) return false;
  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function getRequestHost(req: Request): string {
  const forwarded = String(req.headers["x-forwarded-host"] || "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded) return forwarded;
  return String(req.headers.host || "").trim().toLowerCase();
}

function isLoopbackHost(host: string): boolean {
  const hostname = host.split(":")[0] || "";
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
}

export function isHttpsCsrfRequest(req: Request): boolean {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (proto === "https" || Boolean(req.secure)) return true;
  if (process.env.NODE_ENV === "production") {
    const host = getRequestHost(req);
    return host ? !isLoopbackHost(host) : true;
  }
  return false;
}

export function isSameOriginCsrfRequest(req: Request): boolean {
  const expectedHost = getRequestHost(req);
  if (!expectedHost) return true;

  const origin = String(req.headers.origin || "").trim();
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = String(req.headers.referer || "").trim();
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}

export function setCsrfCookieAndHeader(req: Request, res: Response, token: string): void {
  const attrs = isHttpsCsrfRequest(req)
    ? "SameSite=None; Secure; Partitioned"
    : "SameSite=Lax";
  res.append(
    "Set-Cookie",
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${CSRF_TTL_SECONDS}; HttpOnly; ${attrs}`,
  );
  res.setHeader(CSRF_HEADER_NAME, token);
}

export function rotateCsrfToken(
  req: Request,
  res: Response,
  secretBytes: Uint8Array,
): string {
  const token = createCsrfToken(secretBytes);
  setCsrfCookieAndHeader(req, res, token);
  return token;
}

function appendVaryCookie(res: Response): void {
  const current = String(res.getHeader("Vary") || "").trim();
  if (!current) {
    res.setHeader("Vary", "Cookie");
    return;
  }
  const parts = current
    .split(",")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (!parts.includes("cookie")) {
    res.setHeader("Vary", `${current}, Cookie`);
  }
}

function isBootstrapOrExternalCallback(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  return (
    req.path === "/csrf" ||
    req.path === "/health" ||
    req.path === "/oauth/callback"
  );
}

export function createCsrfMiddleware(getSecretBytes: () => Uint8Array) {
  return function csrfMiddleware(req: Request, res: Response, next: NextFunction) {
    const secretBytes = getSecretBytes();
    const cookieToken = parseCsrfCookie(req, CSRF_COOKIE_NAME);
    const cookieValid = verifyCsrfTokenSignature(cookieToken, secretBytes);

    let activeToken = cookieToken;
    if (!cookieValid) {
      activeToken = createCsrfToken(secretBytes);
      setCsrfCookieAndHeader(req, res, activeToken);
    } else {
      res.setHeader(CSRF_HEADER_NAME, activeToken);
    }
    appendVaryCookie(res);

    if (req.method === "OPTIONS") {
      return next();
    }

    if (!isSameOriginCsrfRequest(req)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(403).json({
        error: "CSRF_ORIGIN_MISMATCH",
        code: "CSRF_ERROR",
      });
    }

    if (isBootstrapOrExternalCallback(req)) {
      return next();
    }

    const headerToken = String(req.headers["x-csrf-token"] || "").trim();
    if (!cookieValid || !headerToken || !csrfTokensMatch(cookieToken, headerToken)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(403).json({
        error: "CSRF_TOKEN_INVALID",
        code: "CSRF_ERROR",
      });
    }

    return next();
  };
}
