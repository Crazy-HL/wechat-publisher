// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  guardMutationRequest,
  trustedNonBrowserRequestHeader,
  trustedNonBrowserRequestValue,
} from "@/modules/security/mutation-request";

function request(
  path = "/api/auth/bootstrap",
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: BodyInit;
  } = {},
) {
  return new Request(`http://127.0.0.1:3000${path}`, {
    method: options.method ?? "POST",
    headers: {
      host: "127.0.0.1:3000",
      ...options.headers,
    },
    body: options.body,
  });
}

describe("guardMutationRequest", () => {
  it("accepts an exact same-origin JSON mutation", () => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: {
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json; charset=utf-8",
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection).toBeUndefined();
  });

  it.each([
    "https://127.0.0.1:3000",
    "http://127.0.0.1:3001",
    "http://localhost:3000",
    "http://127.0.0.1:3000/not-an-origin",
    "https://foreign.example",
    "null",
  ])("rejects a non-matching origin %s", (origin) => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: { origin, "content-type": "application/json" },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection?.status).toBe(403);
  });

  it("rejects cross-site fetch metadata even when other headers look trusted", () => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: {
          origin: "http://127.0.0.1:3000",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
          [trustedNonBrowserRequestHeader]: trustedNonBrowserRequestValue,
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection?.status).toBe(403);
  });

  it("allows a browser request without Origin only when fetch metadata says same-origin", () => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: {
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection).toBeUndefined();
  });

  it("allows a no-Origin non-browser request only with the explicit trusted marker", () => {
    const unmarked = guardMutationRequest(
      request(undefined, {
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      { body: "json" },
    );
    const marked = guardMutationRequest(
      request(undefined, {
        headers: {
          "content-type": "application/json",
          [trustedNonBrowserRequestHeader]: trustedNonBrowserRequestValue,
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(unmarked?.status).toBe(403);
    expect(marked).toBeUndefined();
  });

  it.each([undefined, "text/plain", "application/problem+json"])(
    "rejects JSON mutations with content type %s",
    (contentType) => {
      const headers: Record<string, string> = {
        origin: "http://127.0.0.1:3000",
      };
      if (contentType) {
        headers["content-type"] = contentType;
      }
      const rejection = guardMutationRequest(
        request(undefined, { headers, body: "{}" }),
        { body: "json" },
      );

      expect(rejection?.status).toBe(415);
    },
  );

  it("accepts a bodyless logout without a content type and rejects supplied bodies", () => {
    const accepted = guardMutationRequest(
      request("/api/auth/logout", {
        headers: { origin: "http://127.0.0.1:3000" },
      }),
      { body: "none" },
    );
    const rejected = guardMutationRequest(
      request("/api/auth/logout", {
        headers: {
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
        },
        body: "{}",
      }),
      { body: "none" },
    );

    expect(accepted).toBeUndefined();
    expect(rejected?.status).toBe(415);
  });

  it("accepts framework-normalized empty logout streams with content-length zero", () => {
    const rejection = guardMutationRequest(
      request("/api/auth/logout", {
        headers: {
          origin: "http://127.0.0.1:3000",
          "content-length": "0",
        },
        body: new Uint8Array(0),
      }),
      { body: "none" },
    );

    expect(rejection).toBeUndefined();
  });

  it.each([
    { host: "publisher.example:3000" },
    { host: "localhost.example:3000" },
    { host: "127.0.0.1:3000", forwardedHost: "publisher.example:3000" },
    { host: "127.0.0.1:3000", forwardedHost: "127.0.0.1:3001" },
  ])("rejects a non-loopback or conflicting host boundary %#", (boundary) => {
    const headers: Record<string, string> = {
      host: boundary.host,
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
    };
    if (boundary.forwardedHost) {
      headers["x-forwarded-host"] = boundary.forwardedHost;
    }
    const rejection = guardMutationRequest(
      new Request("http://127.0.0.1:3000/api/auth/bootstrap", {
        method: "POST",
        headers,
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection?.status).toBe(403);
  });

  it("uses the external loopback Host when Next normalizes the request URL alias", () => {
    const rejection = guardMutationRequest(
      new Request("http://localhost:3000/api/auth/bootstrap", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "x-forwarded-host": "127.0.0.1:3000",
          "x-forwarded-port": "3000",
          "x-forwarded-proto": "http",
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection).toBeUndefined();
  });

  it("rejects a conflicting forwarded port", () => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: {
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "x-forwarded-host": "127.0.0.1:3000",
          "x-forwarded-port": "3001",
          "x-forwarded-proto": "http",
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection?.status).toBe(403);
  });

  it("accepts an identical loopback forwarded host and protocol", () => {
    const rejection = guardMutationRequest(
      request(undefined, {
        headers: {
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "x-forwarded-host": "127.0.0.1:3000",
          "x-forwarded-proto": "http",
        },
        body: "{}",
      }),
      { body: "json" },
    );

    expect(rejection).toBeUndefined();
  });
});
