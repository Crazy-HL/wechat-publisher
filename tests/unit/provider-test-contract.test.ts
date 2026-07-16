import { describe, expect, it } from "vitest";
import {
  parseProviderTestResult,
  providerTestResultSchema,
} from "@/modules/settings/provider-test-contract";

const pngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nK0AAAAASUVORK5CYII=";
const jpegDataUrl = "data:image/jpeg;base64,/9j/2Q==";
const webpDataUrl = "data:image/webp;base64,UklGRgAAAABXRUJQ";
const gifDataUrl = "data:image/gif;base64,R0lGODlh";

describe("provider test result contract", () => {
  it("accepts text, image, and failure results", () => {
    expect(
      providerTestResultSchema.parse({
        ok: true,
        kind: "text",
        model: "actual-text-model",
        latencyMs: 125,
        preview: { text: "连接成功", truncated: false },
      }),
    ).toMatchObject({ ok: true, kind: "text" });

    expect(
      providerTestResultSchema.parse({
        ok: true,
        kind: "image",
        model: "actual-image-model",
        latencyMs: 800,
        preview: {
          source: "data-url",
          src: pngDataUrl,
          width: 256,
          height: 256,
        },
      }),
    ).toMatchObject({ ok: true, kind: "image" });

    expect(
      providerTestResultSchema.parse({
        ok: false,
        kind: "text",
        model: "configured-model",
        code: "HTTP_401",
        message: "API Key 无效、已过期或未被供应商识别。",
        suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
        latencyMs: 42,
      }),
    ).toMatchObject({ ok: false, code: "HTTP_401" });
  });

  it.each([
    "http://example.test/image.png",
    "https://example.test/image.png",
  ])("accepts an HTTP(S) image URL: %s", (src) => {
    expect(
      parseProviderTestResult({
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: { source: "url", src },
      }),
    ).toMatchObject({
      ok: true,
      kind: "image",
      preview: { source: "url", src },
    });
  });

  it.each([pngDataUrl, jpegDataUrl, webpDataUrl, gifDataUrl])(
    "accepts an image data URL with a matching signature",
    (src) => {
      expect(
        parseProviderTestResult({
          ok: true,
          kind: "image",
          model: "model",
          latencyMs: 1,
          preview: { source: "data-url", src },
        }),
      ).toMatchObject({ ok: true, kind: "image" });
    },
  );

  it("counts the text preview limit by Unicode code point", () => {
    const boundaryText = `${"😀".repeat(199)}…`;
    const boundaryResult = {
      ok: true as const,
      kind: "text" as const,
      model: "model",
      latencyMs: 1,
      preview: { text: boundaryText, truncated: true },
    };

    expect(parseProviderTestResult(boundaryResult)).toEqual(boundaryResult);
    expect(
      parseProviderTestResult({
        ...boundaryResult,
        preview: { text: `${"😀".repeat(200)}…`, truncated: true },
      }),
    ).toBeNull();
  });

  it.each([
    {
      label: "overlong text preview",
      value: {
        ok: true,
        kind: "text",
        model: "model",
        latencyMs: 1,
        preview: { text: "文".repeat(201), truncated: true },
      },
    },
    {
      label: "javascript image URL",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: { source: "url", src: "javascript:alert(1)" },
      },
    },
    {
      label: "credentialed image URL",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: {
          source: "url",
          src: "https://user:password@example.test/image.png",
        },
      },
    },
    {
      label: "unsupported data URL",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: { source: "data-url", src: "data:text/html;base64,PGgxPng8L2gxPg==" },
      },
    },
    {
      label: "image URL fragment",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: {
          source: "url",
          src: "https://example.test/image.png#fragment",
        },
      },
    },
    {
      label: "malformed Base64 image data",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: {
          source: "data-url",
          src: "data:image/png;base64,iVBORw0KGgoAA",
        },
      },
    },
    {
      label: "MIME-spoofed image data",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: { source: "data-url", src: "data:image/png;base64,/9j/2Q==" },
      },
    },
    {
      label: "image data without a valid signature",
      value: {
        ok: true,
        kind: "image",
        model: "model",
        latencyMs: 1,
        preview: { source: "data-url", src: "data:image/png;base64,SGVsbG8=" },
      },
    },
    {
      label: "unknown error code",
      value: {
        ok: false,
        kind: "text",
        code: "HTTP_418",
        message: "failed",
        suggestion: "retry",
      },
    },
  ])("rejects $label", ({ value }) => {
    expect(parseProviderTestResult(value)).toBeNull();
  });
});
