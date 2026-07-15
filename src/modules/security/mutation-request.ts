import { NextResponse } from "next/server";

export const trustedNonBrowserRequestHeader =
  "x-wechat-publisher-request-client";
export const trustedNonBrowserRequestValue = "trusted-non-browser";

type MutationBody = "json" | "none";

type MutationRequestOptions = {
  body: MutationBody;
};

type LoopbackAuthority = {
  authority: string;
  port: string;
};

function rejection(status: 403 | 415): NextResponse {
  return NextResponse.json({ error: "Invalid mutation request" }, { status });
}

function parseLoopbackAuthority(
  value: string | null,
): LoopbackAuthority | undefined {
  if (!value || value.includes(",") || /[\s/@]/.test(value)) {
    return undefined;
  }

  try {
    const parsed = new URL(`http://${value}`);
    if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
      return undefined;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname !== "localhost" &&
      hostname !== "127.0.0.1" &&
      hostname !== "[::1]"
    ) {
      return undefined;
    }
    return {
      authority: parsed.host.toLowerCase(),
      port: parsed.port,
    };
  } catch {
    return undefined;
  }
}

function effectivePort(protocol: string, authority: LoopbackAuthority): string {
  if (authority.port) {
    return authority.port;
  }
  return protocol === "https:" ? "443" : "80";
}

function hasExpectedForwardedPort(
  value: string | null,
  expectedPort: string,
): boolean {
  if (value === null) {
    return true;
  }
  return (
    /^\d{1,5}$/.test(value) &&
    Number(value) <= 65_535 &&
    String(Number(value)) === value &&
    value === expectedPort
  );
}

function effectiveLoopbackOrigin(request: Request): string | undefined {
  const requestUrl = new URL(request.url);
  if (requestUrl.protocol !== "http:" && requestUrl.protocol !== "https:") {
    return undefined;
  }

  const requestAuthority = parseLoopbackAuthority(requestUrl.host);
  const hostAuthority = parseLoopbackAuthority(request.headers.get("host"));
  if (
    !requestAuthority ||
    !hostAuthority ||
    effectivePort(requestUrl.protocol, requestAuthority) !==
      effectivePort(requestUrl.protocol, hostAuthority)
  ) {
    return undefined;
  }

  if (request.headers.has("forwarded")) {
    return undefined;
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost !== null) {
    const forwardedAuthority = parseLoopbackAuthority(forwardedHost);
    if (
      !forwardedAuthority ||
      forwardedAuthority.authority !== hostAuthority.authority
    ) {
      return undefined;
    }
  }

  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (
    forwardedProto !== null &&
    (forwardedProto.includes(",") ||
      `${forwardedProto.trim().toLowerCase()}:` !== requestUrl.protocol)
  ) {
    return undefined;
  }

  if (
    !hasExpectedForwardedPort(
      request.headers.get("x-forwarded-port"),
      effectivePort(requestUrl.protocol, hostAuthority),
    )
  ) {
    return undefined;
  }

  return `${requestUrl.protocol}//${hostAuthority.authority}`;
}

function hasTrustedRequestSource(
  request: Request,
  effectiveOrigin: string,
): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (origin === "null" || origin.includes(",")) {
      return false;
    }
    return origin === effectiveOrigin;
  }

  if (fetchSite === "same-origin") {
    return true;
  }
  if (fetchSite !== undefined) {
    return false;
  }

  return (
    request.headers.get(trustedNonBrowserRequestHeader) ===
    trustedNonBrowserRequestValue
  );
}

function hasExpectedBody(request: Request, body: MutationBody): boolean {
  const contentType = request.headers.get("content-type");
  if (body === "json") {
    return (
      contentType?.split(";", 1)[0]?.trim().toLowerCase() ===
      "application/json"
    );
  }

  const contentLength = request.headers.get("content-length");
  return (
    contentType === null &&
    request.headers.get("transfer-encoding") === null &&
    (contentLength === null || contentLength === "0")
  );
}

export function guardMutationRequest(
  request: Request,
  options: MutationRequestOptions,
): NextResponse | undefined {
  const effectiveOrigin = effectiveLoopbackOrigin(request);
  if (!effectiveOrigin || !hasTrustedRequestSource(request, effectiveOrigin)) {
    return rejection(403);
  }
  if (!hasExpectedBody(request, options.body)) {
    return rejection(415);
  }
  return undefined;
}
