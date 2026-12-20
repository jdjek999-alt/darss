export const CSRF_HEADER_NAME = "X-CSRF-Token";

let memoryCsrfToken = "";
let csrfBootstrapPromise: Promise<string> | null = null;

export function getCsrfToken(): string {
  return memoryCsrfToken;
}

export function setCsrfToken(token: string): void {
  const clean = String(token || "").trim();
  if (clean) memoryCsrfToken = clean;
}

export function clearCsrfToken(): void {
  memoryCsrfToken = "";
}

export function syncCsrfFromResponse(response: Pick<Response, "headers">): string {
  const headerVal =
    response?.headers?.get(CSRF_HEADER_NAME) ||
    response?.headers?.get("x-csrf-token") ||
    "";
  const clean = String(headerVal).trim();
  if (clean) {
    memoryCsrfToken = clean;
  }
  return clean;
}

function mergeRequestHeaders(
  headers: HeadersInit | undefined,
  csrfToken: string,
): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      out[key] = value;
    }
  } else if (headers && typeof headers === "object") {
    Object.assign(out, headers);
  }

  if (
    csrfToken &&
    !Object.keys(out).some((key) => key.toLowerCase() === "x-csrf-token")
  ) {
    out[CSRF_HEADER_NAME] = csrfToken;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function authRequestInit(init: RequestInit = {}): RequestInit {
  const mergedHeaders = mergeRequestHeaders(init.headers, memoryCsrfToken);
  return {
    ...init,
    ...(mergedHeaders ? { headers: mergedHeaders } : {}),
    credentials: "same-origin",
    cache: "no-store",
  };
}

export async function ensureCsrfToken(forceRefresh = false): Promise<string> {
  if (!forceRefresh && memoryCsrfToken) {
    return memoryCsrfToken;
  }
  if (csrfBootstrapPromise) {
    return csrfBootstrapPromise;
  }

  csrfBootstrapPromise = (async () => {
    try {
      const response = await fetch("/api/csrf", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const fromHeader = syncCsrfFromResponse(response);
      if (fromHeader) return fromHeader;
      const body = (await response.clone().json().catch(() => null)) as
        | { data?: { csrfToken?: string }; csrfToken?: string }
        | null;
      const fromBody = String(body?.data?.csrfToken || body?.csrfToken || "").trim();
      if (fromBody) {
        setCsrfToken(fromBody);
        return fromBody;
      }
      return memoryCsrfToken;
    } catch {
      return memoryCsrfToken;
    } finally {
      csrfBootstrapPromise = null;
    }
  })();

  return csrfBootstrapPromise;
}

export async function csrfFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const isCsrfEndpoint = url === "/api/csrf" || url.startsWith("/api/csrf?");
  if (!isCsrfEndpoint) {
    await ensureCsrfToken().catch(() => "");
  }

  let response = await fetch(url, authRequestInit(init));
  syncCsrfFromResponse(response);

  if (response.status === 403 && !isCsrfEndpoint) {
    const body = (await response.clone().json().catch(() => null)) as
      | { code?: string }
      | null;
    if (body?.code === "CSRF_ERROR") {
      clearCsrfToken();
      await ensureCsrfToken(true).catch(() => "");
      response = await fetch(url, authRequestInit(init));
      syncCsrfFromResponse(response);
    }
  }

  return response;
}
