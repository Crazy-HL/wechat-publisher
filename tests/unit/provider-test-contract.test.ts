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

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  Buffer.from(data).copy(chunk, 8);
  chunk.writeUInt32BE(
    crc32(Buffer.concat([typeBytes, Buffer.from(data)])),
    8 + data.length,
  );
  return chunk;
}

const pngIdatChunkWorkBudget = 4_096;
const fragmentedPngWidth = 4_085;

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65_521;
    b = (b + a) % 65_521;
  }
  return ((b << 16) | a) >>> 0;
}

function pngWithFragmentedIdat(idatChunks: number): Buffer {
  const scanline = Buffer.alloc(fragmentedPngWidth + 1);
  const zlib = Buffer.alloc(2 + 5 + scanline.length + 4);
  zlib.set([0x78, 0x01, 0x01], 0);
  zlib.writeUInt16LE(scanline.length, 3);
  zlib.writeUInt16LE(scanline.length ^ 0xffff, 5);
  scanline.copy(zlib, 7);
  zlib.writeUInt32BE(adler32(scanline), zlib.length - 4);

  if (idatChunks < 1 || idatChunks > zlib.length) {
    throw new RangeError("Invalid IDAT chunk count");
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(fragmentedPngWidth, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 0, 0, 0, 0], 8);

  const chunks: Buffer[] = [];
  let offset = 0;
  for (let remainingChunks = idatChunks; remainingChunks > 0; remainingChunks -= 1) {
    const length = Math.ceil((zlib.length - offset) / remainingChunks);
    chunks.push(pngChunk("IDAT", zlib.subarray(offset, offset + length)));
    offset += length;
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    ...chunks,
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pngWithTruncatedStoredDeflate(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk(
      "IDAT",
      Buffer.from([0x78, 0x01, 0x01, 0x00, 0x00, 0xff, 0xff]),
    ),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function jpegSegment(marker: number, payload: readonly number[]): Buffer {
  const segment = Buffer.alloc(4 + payload.length);
  segment.set([0xff, marker], 0);
  segment.writeUInt16BE(payload.length + 2, 2);
  segment.set(payload, 4);
  return segment;
}

function jpegWithoutReferencedTables(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    jpegSegment(0xda, [1, 1, 0, 0, 63, 0]),
    Buffer.from([0x01, 0xff, 0xd9]),
  ]);
}

function minimallyWrappedWebp(kind: "VP8 " | "VP8L"): Buffer {
  const payload =
    kind === "VP8 "
      ? Buffer.from([
          0x30, 0, 0,
          0x9d, 0x01, 0x2a,
          3, 0,
          2, 0,
          0,
        ])
      : Buffer.from([0x2f, 0x02, 0x40, 0x00, 0x00, 0x00]);
  const padding = payload.length % 2 === 0 ? Buffer.alloc(0) : Buffer.from([0]);
  const chunk = Buffer.alloc(8);
  chunk.write(kind, 0, "ascii");
  chunk.writeUInt32LE(payload.length, 4);
  const body = Buffer.concat([Buffer.from("WEBP", "ascii"), chunk, payload, padding]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, "ascii");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

function gifWithInsufficientPixels(hasGlobalColorTable: boolean): Buffer {
  const packed = hasGlobalColorTable ? 0x80 : 0;
  return Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    3, 0, 2, 0, packed, 0, 0,
    ...(hasGlobalColorTable ? [0, 0, 0, 0xff, 0xff, 0xff] : []),
    0x2c,
    0, 0, 0, 0, 3, 0, 2, 0, 0,
    2,
    2, 0x44, 0x01, 0,
    0x3b,
  ]);
}

function gifWithFragmentedData(extensionSubblocks: number): Buffer {
  return Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    3, 0, 2, 0, 0x80, 0, 0,
    0x4c, 0x69, 0x71, 0xff, 0x80, 0,
    0x21,
    0xfe,
    ...Array.from({ length: extensionSubblocks }, () => [1, 0x41]).flat(),
    0,
    0x2c,
    0, 0, 0, 0, 3, 0, 2, 0, 0,
    2,
    1, 0x8c,
    1, 0x5f,
    0,
    0x3b,
  ]);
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

  it("accepts a valid PNG whose IDAT stream is reasonably fragmented", () => {
    const bytes = pngWithFragmentedIdat(64);
    const value = imageResult({
      source: "data-url",
      src: `data:image/png;base64,${bytes.toString("base64")}`,
      width: fragmentedPngWidth,
      height: 1,
    });

    expect(parseProviderTestResult(value)).toEqual(value);
  });

  it("rejects a valid PNG exceeding the bounded IDAT chunk work budget", () => {
    const bytes = pngWithFragmentedIdat(pngIdatChunkWorkBudget + 1);
    expect(
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: `data:image/png;base64,${bytes.toString("base64")}`,
          width: fragmentedPngWidth,
          height: 1,
        }),
      ),
    ).toBeNull();
  });

  it("rejects a malformed over-budget PNG deterministically without throwing", () => {
    const bytes = pngWithFragmentedIdat(pngIdatChunkWorkBudget + 1).subarray(
      0,
      -6,
    );
    const parse = () =>
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: `data:image/png;base64,${bytes.toString("base64")}`,
          width: fragmentedPngWidth,
          height: 1,
        }),
      );

    expect(parse).not.toThrow();
    expect(parse()).toBeNull();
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

  it.each([
    {
      label: "PNG with a final empty stored block but no Adler-32",
      mime: "image/png",
      bytes: pngWithTruncatedStoredDeflate(),
      width: 1,
      height: 1,
    },
    {
      label: "JPEG with consistent components but no referenced DQT/DHT",
      mime: "image/jpeg",
      bytes: jpegWithoutReferencedTables(),
      width: 1,
      height: 1,
    },
    {
      label: "WebP VP8 frame header plus one arbitrary byte",
      mime: "image/webp",
      bytes: minimallyWrappedWebp("VP8 "),
      width: 3,
      height: 2,
    },
    {
      label: "WebP VP8L frame header plus one arbitrary byte",
      mime: "image/webp",
      bytes: minimallyWrappedWebp("VP8L"),
      width: 3,
      height: 2,
    },
    {
      label: "GIF without a color table and with too few decoded pixels",
      mime: "image/gif",
      bytes: gifWithInsufficientPixels(false),
      width: 3,
      height: 2,
    },
    {
      label: "GIF with a color table but too few decoded pixels",
      mime: "image/gif",
      bytes: gifWithInsufficientPixels(true),
      width: 3,
      height: 2,
    },
  ])("rejects minimally wrapped $label", ({ mime, bytes, width, height }) => {
    expect(
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: `data:${mime};base64,${bytes.toString("base64")}`,
          width,
          height,
        }),
      ),
    ).toBeNull();
  });

  it("rejects a GIF that exceeds the bounded subblock work budget", () => {
    const bytes = gifWithFragmentedData(8_193);
    expect(
      parseProviderTestResult(
        imageResult({
          source: "data-url",
          src: `data:image/gif;base64,${bytes.toString("base64")}`,
          width: 3,
          height: 2,
        }),
      ),
    ).toBeNull();
  });

  it("accepts a valid GIF with a large fragmented extension and image stream", () => {
    const bytes = gifWithFragmentedData(1_024);
    const value = imageResult({
      source: "data-url",
      src: `data:image/gif;base64,${bytes.toString("base64")}`,
      width: 3,
      height: 2,
    });
    expect(parseProviderTestResult(value)).toEqual(value);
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
