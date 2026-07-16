import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseProviderTestResult,
  providerTestResultSchema,
} from "@/modules/settings/provider-test-contract";

const validImageFixtures = [
  {
    mime: "image/png",
    base64:
      "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGP438DwH4YZkDkAw/4O9VRM124AAAAASUVORK5CYII=",
    width: 3,
    height: 2,
  },
  {
    mime: "image/jpeg",
    base64:
      "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL4AeKr/2Q==",
    width: 3,
    height: 2,
  },
  {
    mime: "image/webp",
    base64:
      "UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoDAAIAAUAmJaACdLoB+AH4AAPIAP7qKv/98CWlQN/yBf/bQzqhL/fMAAA=",
    width: 3,
    height: 2,
  },
  {
    mime: "image/gif",
    base64: "R0lGODlhAwACAIAAAExpcf+AACH5BAUAAAAALAAAAAADAAIAAAICjF8AOw==",
    width: 3,
    height: 2,
  },
] as const;

const pngDataUrl = `data:image/png;base64,${validImageFixtures[0].base64}`;

function imageResult(
  preview: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ok: true,
    kind: "image",
    model: "model",
    latencyMs: 1,
    preview,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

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
          width: 3,
          height: 2,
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
  ])("accepts an HTTP(S) image URL without dimensions or fetching: %s", (src) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    expect(
      parseProviderTestResult(imageResult({ source: "url", src })),
    ).toMatchObject({
      ok: true,
      kind: "image",
      preview: { source: "url", src },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    { label: "width only", dimensions: { width: 3 } },
    { label: "height only", dimensions: { height: 2 } },
  ])("rejects an image URL with $label", ({ dimensions }) => {
    expect(
      parseProviderTestResult(
        imageResult({
          source: "url",
          src: "https://example.test/image.png",
          ...dimensions,
        }),
      ),
    ).toBeNull();
  });

  it.each(validImageFixtures)(
    "accepts a structurally valid $mime data URL when dimensions match",
    ({ mime, base64, width, height }) => {
      const value = imageResult({
        source: "data-url",
        src: `data:${mime};base64,${base64}`,
        width,
        height,
      });
      expect(parseProviderTestResult(value)).toEqual(value);
    },
  );

  it.each([
    { label: "width only", dimensions: { width: 3 } },
    { label: "height only", dimensions: { height: 2 } },
    { label: "neither dimension", dimensions: {} },
  ])("rejects valid image data with $label", ({ dimensions }) => {
    expect(
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: pngDataUrl,
          ...dimensions,
        }),
      ),
    ).toBeNull();
  });

  it("rejects valid image data when supplied dimensions do not match bytes", () => {
    expect(
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: pngDataUrl,
          width: 256,
          height: 256,
        }),
      ),
    ).toBeNull();
  });

  it.each([
    {
      label: "header-only JPEG",
      src: "data:image/jpeg;base64,/9j/2Q==",
    },
    {
      label: "header-only WebP",
      src: "data:image/webp;base64,UklGRgAAAABXRUJQ",
    },
    {
      label: "header-only GIF",
      src: "data:image/gif;base64,R0lGODlh",
    },
    {
      label: "signature/chunk-truncated PNG",
      src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE=",
    },
  ])("rejects $label", ({ src }) => {
    expect(
      parseProviderTestResult(
        imageResult({ source: "data-url", src, width: 1, height: 1 }),
      ),
    ).toBeNull();
  });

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
      value: imageResult({ source: "url", src: "javascript:alert(1)" }),
    },
    {
      label: "credentialed image URL",
      value: imageResult({
        source: "url",
        src: "https://user:password@example.test/image.png",
      }),
    },
    {
      label: "unsupported data URL",
      value: imageResult({
        source: "data-url",
        src: "data:text/html;base64,PGgxPng8L2gxPg==",
        width: 1,
        height: 1,
      }),
    },
    {
      label: "image URL fragment",
      value: imageResult({
        source: "url",
        src: "https://example.test/image.png#fragment",
      }),
    },
    {
      label: "malformed Base64 image data",
      value: imageResult({
        source: "data-url",
        src: "data:image/png;base64,iVBORw0KGgoAA",
        width: 1,
        height: 1,
      }),
    },
    {
      label: "MIME-spoofed image data",
      value: imageResult({
        source: "data-url",
        src: "data:image/png;base64,/9j/2Q==",
        width: 1,
        height: 1,
      }),
    },
    {
      label: "image data without a valid signature",
      value: imageResult({
        source: "data-url",
        src: "data:image/png;base64,SGVsbG8=",
        width: 1,
        height: 1,
      }),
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
