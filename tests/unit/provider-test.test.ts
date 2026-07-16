import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProviderTestFailure,
  providerResponseBodyLimits,
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";
import { parseProviderTestResult } from "@/modules/settings/provider-test-contract";

const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==";
const nonCanonicalPngBase64 = `${pngBase64.slice(0, -3)}h==`;
const validImageFixtures = [
  {
    mime: "image/png",
    base64:
      "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGP438DwH4YZkDkAw/4O9VRM124AAAAASUVORK5CYII=",
  },
  {
    mime: "image/jpeg",
    base64:
      "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AL4AeKr/2Q==",
  },
  {
    mime: "image/webp",
    base64:
      "UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoDAAIAAUAmJaACdLoB+AH4AAPIAP7qKv/98CWlQN/yBf/bQzqhL/fMAAA=",
  },
  {
    mime: "image/gif",
    base64: "R0lGODlhAwACAIAAAExpcf+AACH5BAUAAAAALAAAAAADAAIAAAICjF8AOw==",
  },
] as const;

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

function pngWithText(text: string): string {
  const png = Buffer.from(pngBase64, "base64");
  const iendOffset = png.length - 12;
  const type = Buffer.from("tEXt", "ascii");
  const data = Buffer.from(`comment\0${text}`, "utf8");
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  type.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length);
  return Buffer.concat([
    png.subarray(0, iendOffset),
    chunk,
    png.subarray(iendOffset),
  ]).toString("base64");
}

function percentEncodeAll(value: string): string {
  return [...Buffer.from(value, "utf8")]
    .map((byte) => `%${byte.toString(16).padStart(2, "0")}`)
    .join("");
}

function percentEncodeAlternating(value: string): string {
  return [...Buffer.from(value, "utf8")]
    .map((byte, index) =>
      index % 2 === 0
        ? String.fromCharCode(byte)
        : `%${byte.toString(16).padStart(2, "0")}`,
    )
    .join("");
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

function pngWithInvalidOneByteIdat(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", Buffer.from([0x00])),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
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

function pngWithCorruptedCriticalCrc(): Buffer {
  const bytes = Buffer.from(pngBase64, "base64");
  bytes[29] = (bytes[29] as number) ^ 0xff;
  return bytes;
}

function jpegSegment(marker: number, payload: readonly number[]): Buffer {
  const segment = Buffer.alloc(4 + payload.length);
  segment.set([0xff, marker], 0);
  segment.writeUInt16BE(payload.length + 2, 2);
  segment.set(payload, 4);
  return segment;
}

function minimallyWrappedInvalidJpeg(options: {
  emptySos?: boolean;
  inconsistentSos?: boolean;
}): Buffer {
  const sof = options.inconsistentSos
    ? jpegSegment(0xc0, [
        8,
        0,
        2,
        0,
        3,
        3,
        1,
        0x11,
        0,
        2,
        0x11,
        0,
        3,
        0x11,
        0,
      ])
    : jpegSegment(0xc0, [8, 0, 2, 0, 3, 1, 1, 0x11, 0]);
  const sos = options.emptySos
    ? jpegSegment(0xda, [])
    : jpegSegment(0xda, [2, 1, 0, 0, 63, 0]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    sof,
    sos,
    ...(options.emptySos ? [] : [Buffer.from([0x01])]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function jpegWithoutReferencedTables(): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xc0, [8, 0, 1, 0, 1, 1, 1, 0x11, 0]),
    jpegSegment(0xda, [1, 1, 0, 0, 63, 0]),
    Buffer.from([0x01, 0xff, 0xd9]),
  ]);
}

function headerOnlyWebp(kind: "VP8 " | "VP8L"): Buffer {
  const payload =
    kind === "VP8 "
      ? Buffer.from([0x10, 0, 0, 0x9d, 0x01, 0x2a, 3, 0, 2, 0])
      : Buffer.from([0x2f, 2, 0x40, 0, 0]);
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

function gifWithMeaninglessLzwByte(): Buffer {
  return Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    3, 0, 2, 0, 0, 0, 0,
    0x2c,
    0, 0, 0, 0, 3, 0, 2, 0, 0,
    2,
    1, 0xff, 0,
    0x3b,
  ]);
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

function gifWithFragmentedData(options: {
  extensionSubblocks?: number;
  imageSubblocks?: readonly number[];
} = {}): Buffer {
  const extension =
    options.extensionSubblocks === undefined
      ? []
      : [
          0x21,
          0xfe,
          ...Array.from(
            { length: options.extensionSubblocks },
            () => [1, 0x41],
          ).flat(),
          0,
        ];
  const imageBytes = options.imageSubblocks ?? [0x8c, 0x5f];
  return Buffer.from([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    3, 0, 2, 0, 0x80, 0, 0,
    0x4c, 0x69, 0x71, 0xff, 0x80, 0,
    ...extension,
    0x2c,
    0, 0, 0, 0, 3, 0, 2, 0, 0,
    2,
    ...imageBytes.flatMap((byte) => [1, byte]),
    0,
    0x3b,
  ]);
}

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function structuredTextResponse(
  content = '{"message":"你好，微信公众号 AI 工作流连接成功。"}',
  model = "actual-text-model",
) {
  return jsonResponse({ model, choices: [{ message: { content } }] });
}

function streamingResponse(
  chunks: Uint8Array[],
  headers: Record<string, string>,
) {
  const cancel = vi.fn();
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index];
      index += 1;
      if (chunk) {
        controller.enqueue(chunk);
      }
    },
    cancel,
  });
  return { response: new Response(body, { headers }), cancel };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("provider connection probes", () => {
  it("tests a text provider with a minimal structured preview request", async () => {
    const now = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(1_000)
      .mockReturnValueOnce(1_125);
    const fetchImpl = vi.fn().mockResolvedValue(structuredTextResponse());

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1/",
          apiKey: "key",
          model: "configured-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: true,
      kind: "text",
      model: "actual-text-model",
      latencyMs: 125,
      preview: {
        text: "你好，微信公众号 AI 工作流连接成功。",
        truncated: false,
      },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(init).toMatchObject({
      method: "POST",
      headers: {
        authorization: "Bearer key",
        "content-type": "application/json",
      },
      redirect: "error",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: "configured-model",
      messages: [
        {
          role: "user",
          content:
            '请返回 JSON：{"message":"一句简短的中文连接成功确认"}。不要输出其他内容。',
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "provider_connection_test",
          strict: true,
          schema: {
            type: "object",
            properties: {
              message: { type: "string", minLength: 1, maxLength: 1000 },
            },
            required: ["message"],
            additionalProperties: false,
          },
        },
      },
      temperature: 0,
      max_tokens: 128,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(now).toHaveBeenCalledTimes(2);
  });

  it("normalizes and truncates text previews to 200 Unicode characters", async () => {
    vi.spyOn(Date, "now").mockReturnValueOnce(2_000).mockReturnValueOnce(2_010);
    const message = `  ${"文".repeat(205)}\n`;
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(structuredTextResponse(JSON.stringify({ message })));

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: true,
      kind: "text",
      model: "actual-text-model",
      latencyMs: 10,
      preview: { text: `${"文".repeat(199)}…`, truncated: true },
    });
  });

  it("truncates astral text previews by Unicode code point", async () => {
    const message = "😀".repeat(205);
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(structuredTextResponse(JSON.stringify({ message })));

    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "astral-secret",
        model: "text-model",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toMatchObject({
      ok: true,
      preview: { text: `${"😀".repeat(199)}…`, truncated: true },
    });
    if (result.ok && result.kind === "text") {
      expect(Array.from(result.preview.text)).toHaveLength(200);
    }
  });

  it("bounds text success models with the configured fallback and satisfies the runtime contract", async () => {
    const configuredModel = `  ${"模".repeat(600)}  `;
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(structuredTextResponse(undefined, "   "));

    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "contract-secret",
        model: configuredModel,
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "text",
      model: "模".repeat(512),
    });
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it("bounds astral upstream models while preserving the runtime contract", async () => {
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "astral-model-secret",
        model: "configured-model",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(structuredTextResponse(undefined, `  ${"🤖".repeat(600)}  `)),
    );

    expect(result).toMatchObject({ ok: true, kind: "text" });
    if (result.ok) {
      expect(Array.from(result.model).length).toBeLessThanOrEqual(512);
      expect(result.model.length).toBeLessThanOrEqual(512);
    }
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it.each([
    { latencyMs: -10, expectedLatencyMs: 0 },
    { latencyMs: 12.9, expectedLatencyMs: 12 },
    { latencyMs: Number.NaN, expectedLatencyMs: 0 },
    { latencyMs: Number.POSITIVE_INFINITY, expectedLatencyMs: 0 },
  ])(
    "normalizes failure latency $latencyMs and satisfies the runtime contract",
    ({ latencyMs, expectedLatencyMs }) => {
      const result = createProviderTestFailure({
        kind: "text",
        model: `  ${"m".repeat(600)}  `,
        code: "NETWORK_ERROR",
        latencyMs,
      });

      expect(result.model).toBe("m".repeat(512));
      expect(result.latencyMs).toBe(expectedLatencyMs);
      expect(parseProviderTestResult(result)).toEqual(result);
    },
  );

  it("produces contract-valid normalized failures from provider probes", async () => {
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "failure-contract-secret",
        model: `  ${"失".repeat(600)}  `,
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ choices: [] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "text",
      model: "失".repeat(512),
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it.each([
    {
      label: "text preview",
      response: (secret: string) =>
        structuredTextResponse(
          JSON.stringify({ message: `connected with Bearer ${secret}` }),
        ),
    },
    {
      label: "upstream model",
      response: (secret: string) =>
        structuredTextResponse('{"message":"连接成功"}', `vendor-${secret}`),
    },
  ])("rejects API-key reflection in $label", async ({ response }) => {
    const secret = "sk-reflected-text-secret";
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: secret,
        model: "configured-text-model",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(response(secret)),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "text",
      model: "configured-text-model",
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(`Bearer ${secret}`);
  });

  it.each([
    {
      label: "percent-encoded API key",
      reflected: (secret: string) => percentEncodeAll(secret),
    },
    {
      label: "percent-encoded Bearer credential",
      reflected: (secret: string) => percentEncodeAll(`Bearer ${secret}`),
    },
    {
      label: "canonical Base64 API key",
      reflected: (secret: string) => Buffer.from(secret).toString("base64"),
    },
    {
      label: "canonical Base64 Bearer credential",
      reflected: (secret: string) =>
        Buffer.from(`Bearer ${secret}`).toString("base64"),
    },
  ])("rejects $label in provider-returned text", async ({ reflected }) => {
    const secret = "sk-encoded-text-secret";
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: secret,
        model: "configured-text-model",
        timeoutMs: 5000,
      },
      vi
        .fn()
        .mockResolvedValue(
          structuredTextResponse(
            JSON.stringify({ message: `connected: ${reflected(secret)}` }),
          ),
        ),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "text",
      model: "configured-text-model",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(reflected(secret));
  });

  it("safely scans malformed percent encodings in a large-ish bounded response", async () => {
    const secret = "sk-bounded-percent-secret";
    const reflected = percentEncodeAll(`Bearer ${secret}`);
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: secret,
        model: "configured-text-model",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(
        structuredTextResponse(
          JSON.stringify({
            message: `%E0%A4%A%ZZ${"x".repeat(24_000)}${reflected}`,
          }),
        ),
      ),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(reflected);
  });

  it("does not reject harmless malformed percent encodings", async () => {
    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "sk-safe-malformed-percent",
        model: "configured-text-model",
        timeoutMs: 5000,
      },
      vi
        .fn()
        .mockResolvedValue(
          structuredTextResponse(JSON.stringify({ message: "连接%E0%A4%A%ZZ成功" })),
        ),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "text",
      preview: { text: "连接%E0%A4%A%ZZ成功", truncated: false },
    });
  });

  it("preserves a configured provider base path when composing probe endpoints", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(structuredTextResponse());

    await testTextProvider(
      {
        baseUrl: "https://example.test/gateway/openai/v1///",
        apiKey: "key",
        model: "model",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "https://example.test/gateway/openai/v1/chat/completions",
    );
  });

  it("rejects model-list accessibility without a structured inference result", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ data: [{ id: "text-model" }] }),
    );

    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "top-secret",
        model: "text-model",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
    expect(JSON.stringify(result)).not.toContain("top-secret");
  });

  it.each([
    ["null envelope", null],
    ["array envelope", []],
    ["missing choices", {}],
    ["non-array choices", { choices: {} }],
    ["empty choices", { choices: [] }],
    ["non-object choice", { choices: [null] }],
    ["missing message", { choices: [{}] }],
    ["non-object message", { choices: [{ message: null }] }],
    ["missing content", { choices: [{ message: {} }] }],
    [
      "non-string content",
      { choices: [{ message: { content: { ok: true } } }] },
    ],
    [
      "refusal",
      {
        choices: [
          {
            message: {
              content: '{"message":"连接成功"}',
              refusal: "Unsupported request",
            },
          },
        ],
      },
    ],
  ])(
    "rejects an invalid structured response envelope: %s",
    async (_label, payload) => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));

      await expect(
        testTextProvider(
          {
            baseUrl: "https://example.test/v1",
            apiKey: "top-secret",
            model: "text-model",
            timeoutMs: 5000,
          },
          fetchImpl,
        ),
      ).resolves.toEqual({
        ok: false,
        kind: "text",
        model: "text-model",
        code: "INVALID_RESPONSE",
        message: "供应商返回的数据格式不兼容。",
        suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
        latencyMs: expect.any(Number),
      });
    },
  );

  it.each([
    ["malformed JSON", "{"],
    ["null", "null"],
    ["array", "[]"],
    ["missing message", "{}"],
    ["non-string message", '{"message":true}'],
    ["empty message", '{"message":""}'],
    ["whitespace message", '{"message":"  \\n"}'],
  ])(
    "rejects an invalid structured response payload: %s",
    async (_label, content) => {
      const fetchImpl = vi.fn().mockResolvedValue(
        structuredTextResponse(content),
      );

      await expect(
        testTextProvider(
          {
            baseUrl: "https://example.test/v1",
            apiKey: "top-secret",
            model: "text-model",
            timeoutMs: 5000,
          },
          fetchImpl,
        ),
      ).resolves.toEqual({
        ok: false,
        kind: "text",
        model: "text-model",
        code: "INVALID_RESPONSE",
        message: "供应商返回的数据格式不兼容。",
        suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
        latencyMs: expect.any(Number),
      });
    },
  );

  it.each([
    "application/json",
    "application/json; charset=utf-8",
    "application/vnd.openai.response+json; charset=UTF-8",
  ])("accepts compatible JSON response content types: %s", async (contentType) => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"message":"连接成功"}' } }],
        }),
        { headers: { "content-type": contentType } },
      ),
    );

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: true,
      kind: "text",
      model: "text-model",
      latencyMs: expect.any(Number),
      preview: { text: "连接成功", truncated: false },
    });
  });

  it.each([undefined, "text/plain", "text/json", "application/octet-stream"])(
    "rejects incompatible or missing JSON response content types: %s",
    async (contentType) => {
      const headers = contentType ? { "content-type": contentType } : undefined;
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"message":"连接成功"}' } }],
          }),
          { headers },
        ),
      );

      await expect(
        testTextProvider(
          {
            baseUrl: "https://example.test/v1",
            apiKey: "secret",
            model: "text-model",
            timeoutMs: 5000,
          },
          fetchImpl,
        ),
      ).resolves.toEqual({
        ok: false,
        kind: "text",
        model: "text-model",
        code: "INVALID_RESPONSE",
        message: "供应商返回的数据格式不兼容。",
        suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
        latencyMs: expect.any(Number),
      });
    },
  );

  it("rejects malformed provider JSON without exposing the response body", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('{"data":', {
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
    );

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
  });

  it("rejects an oversized declared text response before reading and cancels it", async () => {
    const encoded = new TextEncoder().encode("{}");
    const { response, cancel } = streamingResponse([encoded], {
      "content-type": "application/json",
      "content-length": String(providerResponseBodyLimits.text + 1),
    });
    const fetchImpl = vi.fn().mockResolvedValue(response);

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "INVALID_RESPONSE",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("cancels an oversized streamed text response as soon as it crosses the cap", async () => {
    const { response, cancel } = streamingResponse(
      [
        new Uint8Array(providerResponseBodyLimits.text).fill(65),
        new Uint8Array([65]),
      ],
      { "content-type": "application/json" },
    );
    const fetchImpl = vi.fn().mockResolvedValue(response);

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "INVALID_RESPONSE",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("uses the no-redirect policy and maps redirect rejection to a deterministic safe error", async () => {
    const fetchImpl = vi.fn().mockImplementation(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.redirect).toBe("error");
        throw new TypeError("redirect blocked with secret response details");
      },
    );

    const result = await testTextProvider(
      {
        baseUrl: "https://example.test/v1",
        apiKey: "top-secret",
        model: "text-model",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "NETWORK_ERROR",
      message: "应用无法连接供应商。",
      suggestion: "检查网络、代理、DNS 和 Base URL。",
      latencyMs: expect.any(Number),
    });
    expect(JSON.stringify(result)).not.toContain("top-secret");
    expect(JSON.stringify(result)).not.toContain(
      "redirect blocked with secret response details",
    );
  });

  it("does not delegate bounded parsing to Response.json", async () => {
    const response = structuredTextResponse();
    const jsonSpy = vi.spyOn(response, "json").mockRejectedValue(
      new Error("Response.json must not read an unbounded body"),
    );
    const fetchImpl = vi.fn().mockResolvedValue(response);

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: true,
      kind: "text",
      model: "actual-text-model",
      latencyMs: expect.any(Number),
      preview: {
        text: "你好，微信公众号 AI 工作流连接成功。",
        truncated: false,
      },
    });
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it.each([
    [400, "HTTP_400", "请求参数、模型名或能力配置不受支持。"],
    [401, "HTTP_401", "API Key 无效、已过期或未被供应商识别。"],
    [403, "HTTP_403", "API Key 有效，但没有当前接口或模型权限。"],
    [404, "HTTP_404", "Base URL、接口路径或模型不存在。"],
    [429, "HTTP_429", "请求过于频繁、额度不足或账号受限。"],
    [500, "HTTP_500", "供应商发生内部错误。"],
    [503, "HTTP_503", "服务暂不可用，或所选模型不支持当前能力。"],
    [418, "PROVIDER_ERROR", "发生未分类的供应商错误。"],
  ] as const)(
    "maps HTTP %i to %s without reading the upstream body",
    async (status, code, message) => {
      const { response, cancel } = streamingResponse(
        [new TextEncoder().encode("upstream secret error body")],
        { "content-type": "text/plain" },
      );
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(response.body, { status, headers: response.headers }),
      );

      const result = await testTextProvider(
        {
          baseUrl: "https://example.test/v1",
          apiKey: "top-secret",
          model: "text-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      );

      expect(result).toMatchObject({
        ok: false,
        kind: "text",
        model: "text-model",
        code,
        message,
        latencyMs: expect.any(Number),
      });
      expect(result).toHaveProperty("suggestion");
      expect(JSON.stringify(result)).not.toContain("top-secret");
      expect(JSON.stringify(result)).not.toContain("upstream secret error body");
      expect(cancel).toHaveBeenCalledTimes(1);
    },
  );

  it("returns safe generic HTTP, timeout, and network errors without secrets", async () => {
    const httpFetch = vi.fn().mockResolvedValue(jsonResponse({}, 401));
    const timeoutFetch = vi.fn().mockRejectedValue(
      new DOMException("top-secret leaked in timeout", "TimeoutError"),
    );
    const networkFetch = vi
      .fn()
      .mockRejectedValue(new Error("top-secret leaked in network error"));
    const settings = {
      baseUrl: "https://example.test/v1",
      apiKey: "top-secret",
      model: "text-model",
      timeoutMs: 5000,
    };

    const httpResult = await testTextProvider(settings, httpFetch);
    const timeoutResult = await testTextProvider(settings, timeoutFetch);
    const networkResult = await testTextProvider(settings, networkFetch);

    expect(httpResult).toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "HTTP_401",
      message: "API Key 无效、已过期或未被供应商识别。",
      suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
      latencyMs: expect.any(Number),
    });
    expect(timeoutResult).toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "TIMEOUT",
      message: "供应商未在超时时间内响应。",
      suggestion: "检查网络、Base URL 和供应商状态后重试。",
      latencyMs: expect.any(Number),
    });
    expect(networkResult).toEqual({
      ok: false,
      kind: "text",
      model: "text-model",
      code: "NETWORK_ERROR",
      message: "应用无法连接供应商。",
      suggestion: "检查网络、代理、DNS 和 Base URL。",
      latencyMs: expect.any(Number),
    });
    for (const result of [httpResult, timeoutResult, networkResult]) {
      expect(JSON.stringify(result)).not.toContain("top-secret");
      expect(JSON.stringify(result)).not.toContain("leaked in");
    }
  });

  it.each([
    {
      payload: {
        model: "actual-image-model",
        data: [{ url: "https://cdn.example.test/test.png?signature=abc" }],
      },
      preview: {
        source: "url",
        src: "https://cdn.example.test/test.png?signature=abc",
      },
    },
    {
      payload: {
        model: "actual-image-model",
        data: [{ b64_json: pngBase64 }],
      },
      preview: {
        source: "data-url",
        src: `data:image/png;base64,${pngBase64}`,
        width: 1,
        height: 1,
      },
    },
  ])("returns a safe image preview for $preview.source", async ({ payload, preview }) => {
    vi.spyOn(Date, "now").mockReturnValueOnce(3_000).mockReturnValueOnce(3_800);
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));

    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1/",
        apiKey: "image-key",
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toEqual({
      ok: true,
      kind: "image",
      model: "actual-image-model",
      latencyMs: 800,
      preview,
    });
    expect(parseProviderTestResult(result)).toEqual(result);

    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
      model: "configured-image-model",
      prompt: "A minimal orange circle centered on a plain white background.",
      size: "256x256",
      quality: "standard",
      n: 1,
    });
  });

  it("bounds image success models with the configured fallback and satisfies the runtime contract", async () => {
    const configuredModel = `  ${"图".repeat(600)}  `;
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "image-contract-secret",
        model: configuredModel,
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(
        jsonResponse({ model: "  ", data: [{ b64_json: pngBase64 }] }),
      ),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "image",
      model: "图".repeat(512),
    });
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it.each(validImageFixtures)(
    "accepts a structurally valid $mime image and reports its actual dimensions",
    async ({ mime, base64: b64Json }) => {
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "signature-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "image",
      model: "image-model",
      preview: {
        source: "data-url",
        src: `data:${mime};base64,${b64Json}`,
        width: 3,
        height: 2,
      },
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    },
  );

  it("accepts a valid PNG whose IDAT stream is reasonably fragmented", async () => {
    const bytes = pngWithFragmentedIdat(64);
    const b64Json = bytes.toString("base64");
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "fragmented-png-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "image",
      preview: {
        source: "data-url",
        width: fragmentedPngWidth,
        height: 1,
      },
    });
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it("rejects a valid PNG exceeding the bounded IDAT chunk work budget", async () => {
    const apiKey = "over-budget-png-secret";
    const bytes = pngWithFragmentedIdat(pngIdatChunkWorkBudget + 1);
    const b64Json = bytes.toString("base64");
    const dataUrl = `data:image/png;base64,${b64Json}`;
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey,
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(apiKey);
    expect(serialized).not.toContain(b64Json);
    expect(serialized).not.toContain(dataUrl);
  });

  it.each([
    {
      mime: "image/png",
      bytes: Buffer.from(pngBase64, "base64").subarray(0, 24),
    },
    {
      mime: "image/jpeg",
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    },
    {
      mime: "image/webp",
      bytes: Buffer.from([0x52, 0x49, 0x46, 0x46, 0x04, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    },
    {
      mime: "image/gif",
      bytes: Buffer.from("GIF89a", "ascii"),
    },
  ])("rejects a truncated/header-only $mime stub", async ({ bytes }) => {
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "truncated-image-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(
        jsonResponse({ data: [{ b64_json: bytes.toString("base64") }] }),
      ),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      code: "INVALID_RESPONSE",
    });
  });


  it.each([
    {
      label: "PNG with a one-byte invalid IDAT stream",
      bytes: pngWithInvalidOneByteIdat(),
    },
    {
      label: "PNG with a corrupted critical CRC",
      bytes: pngWithCorruptedCriticalCrc(),
    },
    {
      label: "PNG with a final empty stored block but no Adler-32",
      bytes: pngWithTruncatedStoredDeflate(),
    },
    {
      label: "JPEG with an SOS length of 2 and immediate EOI",
      bytes: minimallyWrappedInvalidJpeg({ emptySos: true }),
    },
    {
      label: "JPEG with inconsistent SOF/SOS component structure",
      bytes: minimallyWrappedInvalidJpeg({ inconsistentSos: true }),
    },
    {
      label: "JPEG with consistent components but no referenced DQT/DHT",
      bytes: jpegWithoutReferencedTables(),
    },
    {
      label: "WebP VP8 payload containing only its 10-byte header",
      bytes: headerOnlyWebp("VP8 "),
    },
    {
      label: "WebP VP8L payload containing only its 5-byte header",
      bytes: headerOnlyWebp("VP8L"),
    },
    {
      label: "WebP VP8 frame header plus one arbitrary byte",
      bytes: minimallyWrappedWebp("VP8 "),
    },
    {
      label: "WebP VP8L frame header plus one arbitrary byte",
      bytes: minimallyWrappedWebp("VP8L"),
    },
    {
      label: "GIF with one meaningless LZW data byte",
      bytes: gifWithMeaninglessLzwByte(),
    },
    {
      label: "GIF without a color table and with too few decoded pixels",
      bytes: gifWithInsufficientPixels(false),
    },
    {
      label: "GIF with a color table but too few decoded pixels",
      bytes: gifWithInsufficientPixels(true),
    },
  ])("rejects a minimally wrapped non-decodable $label", async ({ bytes }) => {
    const b64Json = bytes.toString("base64");
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "adversarial-image-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    expect(JSON.stringify(result)).not.toContain(b64Json);
  });

  it.each([
    {
      label: "a large fragmented extension below the work budget",
      bytes: gifWithFragmentedData({ extensionSubblocks: 1_024 }),
    },
    {
      label: "image LZW bytes split across one-byte subblocks",
      bytes: gifWithFragmentedData({ imageSubblocks: [0x8c, 0x5f] }),
    },
  ])("accepts $label", async ({ bytes }) => {
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "fragmented-gif-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(
        jsonResponse({ data: [{ b64_json: bytes.toString("base64") }] }),
      ),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "image",
      preview: { source: "data-url", width: 3, height: 2 },
    });
    expect(parseProviderTestResult(result)).toEqual(result);
  });

  it("rejects a GIF that exceeds the bounded subblock work budget", async () => {
    const bytes = gifWithFragmentedData({ extensionSubblocks: 8_193 });
    const b64Json = bytes.toString("base64");
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "fragmented-gif-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    expect(JSON.stringify(result)).not.toContain(b64Json);
  });

  it.each([
    {
      label: "image URL",
      secret: "sk-reflected-image-url",
      payload: (secret: string) => ({
        data: [{ url: `https://cdn.example.test/test.png?token=${secret}` }],
      }),
    },
    {
      label: "image Base64 metadata",
      secret: "ANSUhEUg",
      payload: () => ({ data: [{ b64_json: pngBase64 }] }),
    },
  ])(
    "rejects API-key reflection in $label",
    async ({ secret, payload }) => {
      const result = await testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: secret,
          model: "configured-image-model",
          size: "256x256",
          quality: "standard",
          timeoutMs: 5000,
        },
        vi.fn().mockResolvedValue(jsonResponse(payload(secret))),
      );

      expect(result).toMatchObject({
        ok: false,
        kind: "image",
        model: "configured-image-model",
        code: "INVALID_RESPONSE",
      });
      expect(parseProviderTestResult(result)).toEqual(result);
      expect(JSON.stringify(result)).not.toContain(secret);
      expect(JSON.stringify(result)).not.toContain(`Bearer ${secret}`);
      expect(JSON.stringify(result)).not.toContain(pngBase64);
    },
  );

  it.each([
    {
      label: "percent-encoded URL API key",
      url: (secret: string) =>
        `https://cdn.example.test/test.png?token=${percentEncodeAll(secret)}`,
    },
    {
      label: "percent-encoded URL Bearer credential",
      url: (secret: string) =>
        `https://cdn.example.test/test.png?authorization=${percentEncodeAll(`Bearer ${secret}`)}`,
    },
    {
      label: "canonical Base64 URL API key",
      url: (secret: string) =>
        `https://cdn.example.test/test.png?token=${Buffer.from(secret).toString("base64")}`,
    },
  ])("rejects $label", async ({ url }) => {
    const secret = "sk-encoded-image-url-secret";
    const reflectedUrl = url(secret);
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: secret,
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ data: [{ url: reflectedUrl }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(reflectedUrl);
  });

  it("rejects credentials embedded in decoded image metadata", async () => {
    const secret = "sk-image-byte-secret";
    const b64Json = pngWithText(`Bearer ${secret}`);
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: secret,
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(JSON.stringify(result)).not.toContain(b64Json);
  });


  it.each([
    {
      label: "canonical Base64 API key",
      encoded: (secret: string) => Buffer.from(secret, "utf8").toString("base64"),
    },
    {
      label: "canonical Base64 Bearer credential",
      encoded: (secret: string) =>
        Buffer.from(`Bearer ${secret}`, "utf8").toString("base64"),
    },
    {
      label: "fully percent-encoded API key",
      encoded: (secret: string) => percentEncodeAll(secret),
    },
    {
      label: "fully percent-encoded Bearer credential",
      encoded: (secret: string) => percentEncodeAll(`Bearer ${secret}`),
    },
    {
      label: "partially percent-encoded Bearer credential",
      encoded: (secret: string) => percentEncodeAlternating(`Bearer ${secret}`),
    },
  ])("rejects $label embedded in decoded image metadata", async ({ encoded }) => {
    const secret = "sk-encoded-image-byte-secret";
    const encodedCredential = encoded(secret);
    const b64Json = pngWithText(encodedCredential);
    const dataUrl = `data:image/png;base64,${b64Json}`;
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: secret,
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "configured-image-model",
      code: "INVALID_RESPONSE",
    });
    expect(parseProviderTestResult(result)).toEqual(result);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(`Bearer ${secret}`);
    expect(serialized).not.toContain(encodedCredential);
    expect(serialized).not.toContain(b64Json);
    expect(serialized).not.toContain(dataUrl);
  });

  it.each([
    {
      label: "fully percent-encoded canonical Base64 API key",
      canonical: (secret: string) =>
        Buffer.from(secret, "utf8").toString("base64"),
      encoded: percentEncodeAll,
    },
    {
      label: "mixed-percent-encoded canonical Base64 API key",
      canonical: (secret: string) =>
        Buffer.from(secret, "utf8").toString("base64"),
      encoded: percentEncodeAlternating,
    },
    {
      label: "fully percent-encoded canonical Base64 Bearer credential",
      canonical: (secret: string) =>
        Buffer.from(`Bearer ${secret}`, "utf8").toString("base64"),
      encoded: percentEncodeAll,
    },
    {
      label: "mixed-percent-encoded canonical Base64 Bearer credential",
      canonical: (secret: string) =>
        Buffer.from(`Bearer ${secret}`, "utf8").toString("base64"),
      encoded: percentEncodeAlternating,
    },
  ])(
    "rejects $label embedded in decoded image metadata",
    async ({ canonical, encoded }) => {
      const secret = "sk-percent-base64-image-secret";
      const canonicalCredential = canonical(secret);
      const encodedCredential = encoded(canonicalCredential);
      const b64Json = pngWithText(encodedCredential);
      const dataUrl = `data:image/png;base64,${b64Json}`;
      const result = await testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: secret,
          model: "configured-image-model",
          size: "256x256",
          quality: "standard",
          timeoutMs: 5000,
        },
        vi
          .fn()
          .mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
      );

      expect(result).toMatchObject({
        ok: false,
        kind: "image",
        model: "configured-image-model",
        code: "INVALID_RESPONSE",
      });
      expect(parseProviderTestResult(result)).toEqual(result);
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain(`Bearer ${secret}`);
      expect(serialized).not.toContain(canonicalCredential);
      expect(serialized).not.toContain(encodedCredential);
      expect(serialized).not.toContain(b64Json);
      expect(serialized).not.toContain(dataUrl);
    },
  );

  it("accepts a large-ish bounded image after credential scanning", async () => {
    const b64Json = pngWithText("safe metadata ".repeat(24_000));
    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "sk-large-bounded-image-secret",
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      vi.fn().mockResolvedValue(jsonResponse({ data: [{ b64_json: b64Json }] })),
    );

    expect(result).toMatchObject({
      ok: true,
      kind: "image",
      preview: { source: "data-url", width: 1, height: 1 },
    });
  });

  it.each([
    "aW1hZ2U=",
    Buffer.from("<svg></svg>", "utf8").toString("base64"),
  ])("rejects Base64 that is not a supported raster image", async (b64_json) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: [{ b64_json }] }));

    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "image-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(b64_json);
  });

  it("rejects non-canonical Base64 even when it decodes to supported image bytes", async () => {
    expect(Buffer.from(nonCanonicalPngBase64, "base64")).toEqual(
      Buffer.from(pngBase64, "base64"),
    );
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ data: [{ b64_json: nonCanonicalPngBase64 }] }),
    );

    const result = await testImageProvider(
      {
        baseUrl: "https://images.example.test/v1",
        apiKey: "image-secret",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      fetchImpl,
    );

    expect(result).toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
    });
    expect(JSON.stringify(result)).not.toContain(nonCanonicalPngBase64);
  });

  it("rejects an oversized declared image response before reading and cancels it", async () => {
    const encoded = new TextEncoder().encode("{}");
    const { response, cancel } = streamingResponse([encoded], {
      "content-type": "application/json; charset=utf-8",
      "content-length": String(providerResponseBodyLimits.image + 1),
    });
    const fetchImpl = vi.fn().mockResolvedValue(response);

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("validates standard Base64 metadata without calling browser decoder globals", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: [{ b64_json: pngBase64 }] }));
    const atobSpy = vi.spyOn(globalThis, "atob").mockImplementation(() => {
      throw new Error("base64 decoding is forbidden");
    });

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: true,
      kind: "image",
      model: "image-model",
      latencyMs: expect.any(Number),
      preview: {
        source: "data-url",
        src: `data:image/png;base64,${pngBase64}`,
      },
    });
    expect(atobSpy).not.toHaveBeenCalled();
  });

  it("rejects base64 response metadata larger than 16 MiB", async () => {
    const oversizedBase64 = "A".repeat(16 * 1024 * 1024 + 4);
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ data: [{ b64_json: oversizedBase64 }] }),
    );

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
  });

  it.each([
    { data: [{ url: "" }] },
    { data: [{ url: "not-a-valid-url" }] },
    { data: [{ b64_json: "" }] },
    { data: [{ b64_json: "%%%not-base64%%%" }] },
    { data: [{ b64_json: "A===" }] },
    { data: [{ b64_json: "AAA==" }] },
    { data: [{ b64_json: "AA=A" }] },
    { data: [{ b64_json: "=AAA" }] },
    { data: [{ b64_json: "AAA" }] },
    { data: [{ b64_json: "YW Jj" }] },
  ])("rejects empty or malformed image response metadata", async (payload) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    "ftp://cdn.example.test/test.png",
    "https://user:password@cdn.example.test/test.png",
    "https://@cdn.example.test/test.png",
    "https://cdn.example.test/test.png#fragment",
    "https://cdn.example.test/test.png#",
  ])("rejects unsafe returned image URLs: %s", async (url) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ data: [{ url }] }));

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
  });

  it("accepts a signed HTTP(S) returned image URL with a query", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        data: [{ url: "https://cdn.example.test/test.png?signature=abc" }],
      }),
    );

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toMatchObject({
      ok: true,
      kind: "image",
      model: "image-model",
      latencyMs: expect.any(Number),
      preview: {
        source: "url",
        src: "https://cdn.example.test/test.png?signature=abc",
      },
    });
  });

  it("rejects an image response without image data using a safe generic error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ data: [{}] }));

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1",
          apiKey: "image-secret",
          model: "image-model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({
      ok: false,
      kind: "image",
      model: "image-model",
      code: "INVALID_RESPONSE",
      message: "供应商返回的数据格式不兼容。",
      suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
      latencyMs: expect.any(Number),
    });
  });
});

describe("ProviderSettingsForm", () => {
  it("loads independent provider settings without placing saved secrets in inputs and can test text settings", async () => {
    const React = await import("react");
    const { fireEvent, render, screen, waitFor } = await import(
      "@testing-library/react"
    );
    const { ProviderSettingsForm } = await import(
      "@/app/settings/provider-settings-form"
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          text: {
            baseUrl: "https://text.example.test/v1",
            model: "saved-text-model",
            temperature: 0.7,
            maxOutputTokens: 8000,
            timeoutMs: 30000,
            hasApiKey: true,
          },
          image: {
            baseUrl: "https://image.example.test/v1",
            model: "saved-image-model",
            size: "1536x1024",
            quality: "high",
            timeoutMs: 90000,
            hasApiKey: true,
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          kind: "text",
          model: "saved-text-model",
          latencyMs: 50,
          preview: { text: "连接成功", truncated: false },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(React.createElement(ProviderSettingsForm));

    await waitFor(() => {
      expect(screen.getByLabelText("文本模型名")).toHaveValue(
        "saved-text-model",
      );
    });
    expect(screen.getByLabelText("图片模型名")).toHaveValue(
      "saved-image-model",
    );
    expect(screen.getByLabelText("文本 API Key")).toHaveValue("");
    expect(screen.getByLabelText("图片 API Key")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("文本 API Key"), {
      target: { value: "new-text-secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "测试文本模型" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe(
      "/api/settings/providers/test",
    );
    expect(
      JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body)),
    ).toMatchObject({
      kind: "text",
      settings: {
        apiKey: "new-text-secret",
        model: "saved-text-model",
      },
    });
    await waitFor(() => {
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent("文本模型连接成功");
      expect(status).toHaveTextContent("saved-text-model");
      expect(status).toHaveTextContent("50 毫秒");
      expect(status).toHaveTextContent("连接成功");
    });

    vi.unstubAllGlobals();
  });
});
