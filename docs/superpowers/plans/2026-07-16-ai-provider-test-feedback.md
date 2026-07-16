# AI Provider Test Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make text and image provider tests return and display safe, structured previews, latency, model metadata, and actionable Chinese failures.

**Architecture:** Add a shared Zod-backed provider-test contract, then make the server-side probe module produce that contract for every valid text or image test. Keep request validation and secret lookup in the API route, and render each provider's result through a focused client component so text and image feedback remain independent.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5.9, Zod 4, Vitest 4, Testing Library, existing OpenAI-compatible HTTP endpoints.

## Global Constraints

- Use Node.js `>=24 <25` and npm; add no new dependency.
- Tests must be written before production changes and must fail for the expected missing behavior before implementation.
- Text preview is plain text, normalized, and capped at 200 Unicode characters including the final ellipsis.
- Image preview accepts only HTTP(S) URLs without credentials/fragments or Base64 that decodes to PNG, JPEG, WebP, or GIF.
- Image preview is returned to the current page only; it must not be written to settings, the database, article storage, material storage, or logs.
- Never return or log API keys, `Authorization` headers, complete upstream error bodies, exception stacks, or Base64 image data in diagnostics.
- Use the current unsaved form values for probes; use the stored API key only when the form API key is blank.
- Preserve the current settings save behavior.
- Do not stage or alter the unrelated working-tree files `next-env.d.ts`, `src/modules/auth/application-lock.ts`, or `tests/unit/application-lock.test.ts`.
- Execute this plan in an isolated `codex/` worktree so the running development server cannot rewrite the implementation worktree's `next-env.d.ts`.

## File Map

- Create `src/modules/settings/provider-test-contract.ts`: shared result types, runtime schemas, and safe client parser.
- Modify `src/modules/settings/provider-test.ts`: real text/image preview extraction, latency measurement, image validation, and stable Chinese error mapping.
- Modify `src/app/api/settings/providers/test/route.ts`: structured `INVALID_SETTINGS` responses and pass-through of the new result contract.
- Create `src/app/settings/provider-test-result.tsx`: accessible text success, image success, and failure result cards.
- Modify `src/app/settings/provider-settings-form.tsx`: independent test state, loading state, result parsing, retry behavior, and result-card placement.
- Create `tests/unit/provider-test-contract.test.ts`: runtime contract acceptance and rejection tests.
- Modify `tests/unit/provider-test.test.ts`: probe request, preview, latency, error mapping, and security regression tests.
- Modify `tests/integration/settings-service.test.ts`: route contract, stored-key behavior, invalid settings, and non-persistence tests.
- Create `tests/unit/provider-test-result.test.tsx`: result-card rendering and image-load failure tests.
- Modify `tests/unit/settings-feedback.test.tsx`: settings-form structured feedback, loading, retry, and independent-result tests.

---

### Task 1: Shared Provider-Test Contract

**Files:**
- Create: `src/modules/settings/provider-test-contract.ts`
- Create: `tests/unit/provider-test-contract.test.ts`

**Interfaces:**
- Consumes: Zod 4.
- Produces: `ProviderTestKind`, `ProviderTestErrorCode`, `ProviderTestSuccess`, `ProviderTestFailure`, `ProviderTestResult`, `providerTestResultSchema`, and `parseProviderTestResult(value: unknown): ProviderTestResult | null`.

- [ ] **Step 1: Write the failing contract tests**

Create `tests/unit/provider-test-contract.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  parseProviderTestResult,
  providerTestResultSchema,
} from "@/modules/settings/provider-test-contract";

const pngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nK0AAAAASUVORK5CYII=";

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
```

- [ ] **Step 2: Run the contract test and verify the module is missing**

Run:

```bash
npx vitest run tests/unit/provider-test-contract.test.ts
```

Expected: FAIL because `@/modules/settings/provider-test-contract` does not exist.

- [ ] **Step 3: Create the shared contract**

Create `src/modules/settings/provider-test-contract.ts`:

```ts
import { z } from "zod";

export const providerTestKindSchema = z.enum(["text", "image"]);
export type ProviderTestKind = z.infer<typeof providerTestKindSchema>;

export const providerTestErrorCodeSchema = z.enum([
  "HTTP_400",
  "HTTP_401",
  "HTTP_403",
  "HTTP_404",
  "HTTP_429",
  "HTTP_500",
  "HTTP_503",
  "TIMEOUT",
  "NETWORK_ERROR",
  "INVALID_RESPONSE",
  "INVALID_SETTINGS",
  "PROVIDER_ERROR",
]);
export type ProviderTestErrorCode = z.infer<
  typeof providerTestErrorCodeSchema
>;

const safeHttpImageUrlSchema = z.string().min(1).superRefine((value, context) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    context.addIssue({ code: "custom", message: "Invalid image URL" });
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    context.addIssue({ code: "custom", message: "Invalid image URL protocol" });
  }
  if (url.username || url.password || url.hash || url.href.includes("#")) {
    context.addIssue({ code: "custom", message: "Unsafe image URL" });
  }
});

const maxImageDataUrlLength = 16 * 1024 * 1024 + 64;
const imageDataUrlSchema = z
  .string()
  .max(maxImageDataUrlLength)
  .regex(
    /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/,
    "Invalid image data URL",
  );

const latencySchema = z.number().finite().int().nonnegative();
const modelSchema = z.string().trim().min(1).max(512);
const dimensionSchema = z.number().int().positive().max(100_000);

const textSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("text"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.object({
    text: z.string().min(1).max(200),
    truncated: z.boolean(),
  }),
});

const imageSuccessSchema = z.object({
  ok: z.literal(true),
  kind: z.literal("image"),
  model: modelSchema,
  latencyMs: latencySchema,
  preview: z.discriminatedUnion("source", [
    z.object({
      source: z.literal("url"),
      src: safeHttpImageUrlSchema,
      width: dimensionSchema.optional(),
      height: dimensionSchema.optional(),
    }),
    z.object({
      source: z.literal("data-url"),
      src: imageDataUrlSchema,
      width: dimensionSchema.optional(),
      height: dimensionSchema.optional(),
    }),
  ]),
});

const failureSchema = z.object({
  ok: z.literal(false),
  kind: providerTestKindSchema,
  model: modelSchema.optional(),
  code: providerTestErrorCodeSchema,
  message: z.string().min(1).max(500),
  suggestion: z.string().min(1).max(500),
  latencyMs: latencySchema.optional(),
});

export const providerTestResultSchema = z.union([
  textSuccessSchema,
  imageSuccessSchema,
  failureSchema,
]);

export type ProviderTestSuccess =
  | z.infer<typeof textSuccessSchema>
  | z.infer<typeof imageSuccessSchema>;
export type ProviderTestFailure = z.infer<typeof failureSchema>;
export type ProviderTestResult = z.infer<typeof providerTestResultSchema>;

export function parseProviderTestResult(value: unknown): ProviderTestResult | null {
  const parsed = providerTestResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
```

- [ ] **Step 4: Run the contract test**

Run:

```bash
npx vitest run tests/unit/provider-test-contract.test.ts
```

Expected: PASS with 2 tests.

- [ ] **Step 5: Run type checking for the new exported types**

Run:

```bash
npm run typecheck
```

Expected: PASS.

- [ ] **Step 6: Commit the contract**

```bash
git add src/modules/settings/provider-test-contract.ts tests/unit/provider-test-contract.test.ts
git commit -m "feat: define provider test result contract"
```

---

### Task 2: Structured Text and Image Probe Results

**Files:**
- Modify: `src/modules/settings/provider-test.ts:1-389`
- Modify: `tests/unit/provider-test.test.ts:1-654`

**Interfaces:**
- Consumes: `ProviderTestKind`, `ProviderTestErrorCode`, `ProviderTestFailure`, and `ProviderTestResult` from Task 1.
- Produces: `createProviderTestFailure(input): ProviderTestFailure`, `testTextProvider(input, fetchImpl?): Promise<ProviderTestResult>`, and `testImageProvider(input, fetchImpl?): Promise<ProviderTestResult>`.

- [ ] **Step 1: Change text success tests to require a real preview, upstream model, and latency**

In `tests/unit/provider-test.test.ts`, replace the text response helper and first success expectation with:

```ts
function structuredTextResponse(
  content = '{"message":"你好，微信公众号 AI 工作流连接成功。"}',
  model = "actual-text-model",
) {
  return jsonResponse({ model, choices: [{ message: { content } }] });
}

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
```

Add a truncation test:

```ts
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
```

- [ ] **Step 2: Change image success tests to require URL/Data URL previews and dimensions**

Add near the top of `tests/unit/provider-test.test.ts`:

```ts
const pngBase64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nK0AAAAASUVORK5CYII=";
```

Replace the image success parameterized test with:

```ts
it.each([
  {
    payload: {
      model: "actual-image-model",
      data: [{ url: "https://cdn.example.test/test.png?signature=abc" }],
    },
    preview: {
      source: "url",
      src: "https://cdn.example.test/test.png?signature=abc",
      width: 256,
      height: 256,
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
      width: 256,
      height: 256,
    },
  },
])("returns a safe image preview for $preview.source", async ({ payload, preview }) => {
  vi.spyOn(Date, "now").mockReturnValueOnce(3_000).mockReturnValueOnce(3_800);
  const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));

  await expect(
    testImageProvider(
      {
        baseUrl: "https://images.example.test/v1/",
        apiKey: "image-key",
        model: "configured-image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 5000,
      },
      fetchImpl,
    ),
  ).resolves.toEqual({
    ok: true,
    kind: "image",
    model: "actual-image-model",
    latencyMs: 800,
    preview,
  });

  expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual({
    model: "configured-image-model",
    prompt: "A minimal orange circle centered on a plain white background.",
    size: "256x256",
    quality: "standard",
    n: 1,
  });
});
```

Add rejection cases for standard Base64 that is not an image and unsupported image signatures:

```ts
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
```

- [ ] **Step 3: Add exact stable error mapping tests**

Add this table to `tests/unit/provider-test.test.ts`:

```ts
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
    });
    expect(result).toHaveProperty("suggestion");
    expect(JSON.stringify(result)).not.toContain("top-secret");
    expect(JSON.stringify(result)).not.toContain("upstream secret error body");
    expect(cancel).toHaveBeenCalledTimes(1);
  },
);
```

Update existing timeout, network, invalid-response, content-type, body-limit, unsafe-URL, and redirect assertions to require `kind`, `model`, `suggestion`, and `latencyMs` while continuing to assert that secret and upstream body strings are absent. A representative exact assertion is:

```ts
expect(result).toEqual({
  ok: false,
  kind: "text",
  model: "text-model",
  code: "TIMEOUT",
  message: "供应商未在超时时间内响应。",
  suggestion: "检查网络、Base URL 和供应商状态后重试。",
  latencyMs: expect.any(Number),
});
```

- [ ] **Step 4: Run the provider test file and verify the new expectations fail**

Run:

```bash
npx vitest run tests/unit/provider-test.test.ts
```

Expected: FAIL because the probe still returns only `{ ok, model }` or the old generic failure.

- [ ] **Step 5: Refactor the provider test result types and error mapping**

In `src/modules/settings/provider-test.ts`, remove the local `ProviderTestResult` union and import the shared contract:

```ts
import type {
  ProviderTestErrorCode,
  ProviderTestFailure,
  ProviderTestKind,
  ProviderTestResult,
  ProviderTestSuccess,
} from "./provider-test-contract";
```

Add these definitions after `FetchImplementation`:

```ts
type ProviderTransportFailure = {
  ok: false;
  code: ProviderTestErrorCode;
};

const providerErrorCopy: Record<
  ProviderTestErrorCode,
  { message: string; suggestion: string }
> = {
  HTTP_400: {
    message: "请求参数、模型名或能力配置不受支持。",
    suggestion: "核对模型名，并确认该模型支持当前文本或图片能力。",
  },
  HTTP_401: {
    message: "API Key 无效、已过期或未被供应商识别。",
    suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
  },
  HTTP_403: {
    message: "API Key 有效，但没有当前接口或模型权限。",
    suggestion: "在供应商后台确认模型授权和账号权限。",
  },
  HTTP_404: {
    message: "Base URL、接口路径或模型不存在。",
    suggestion: "核对 Base URL、兼容接口路径和模型名称。",
  },
  HTTP_429: {
    message: "请求过于频繁、额度不足或账号受限。",
    suggestion: "检查余额与配额，稍后重试。",
  },
  HTTP_500: {
    message: "供应商发生内部错误。",
    suggestion: "稍后重试；持续失败时联系供应商。",
  },
  HTTP_503: {
    message: "服务暂不可用，或所选模型不支持当前能力。",
    suggestion: "稍后重试，并确认图片测试使用图片生成模型。",
  },
  TIMEOUT: {
    message: "供应商未在超时时间内响应。",
    suggestion: "检查网络、Base URL 和供应商状态后重试。",
  },
  NETWORK_ERROR: {
    message: "应用无法连接供应商。",
    suggestion: "检查网络、代理、DNS 和 Base URL。",
  },
  INVALID_RESPONSE: {
    message: "供应商返回的数据格式不兼容。",
    suggestion: "确认供应商使用兼容接口格式，或更换兼容端点。",
  },
  INVALID_SETTINGS: {
    message: "Base URL、API Key 或模型名缺失或非法。",
    suggestion: "补全并修正模型配置后重新测试。",
  },
  PROVIDER_ERROR: {
    message: "发生未分类的供应商错误。",
    suggestion: "检查配置后重试；持续失败时检查服务端脱敏日志。",
  },
};

function elapsedSince(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt);
}

export function createProviderTestFailure(input: {
  kind: ProviderTestKind;
  model?: string;
  code: ProviderTestErrorCode;
  latencyMs?: number;
}): ProviderTestFailure {
  const copy = providerErrorCopy[input.code];
  return {
    ok: false,
    kind: input.kind,
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    code: input.code,
    message: copy.message,
    suggestion: copy.suggestion,
    ...(input.latencyMs === undefined ? {} : { latencyMs: input.latencyMs }),
  };
}

function mapHttpStatus(status: number): ProviderTestErrorCode {
  switch (status) {
    case 400:
    case 401:
    case 403:
    case 404:
    case 429:
    case 500:
    case 503:
      return `HTTP_${status}`;
    default:
      return "PROVIDER_ERROR";
  }
}
```

Replace `fetchProvider` with a transport-only function that never creates user-facing copy:

```ts
async function fetchProvider(
  url: string,
  apiKey: string,
  timeoutMs: number,
  method: "GET" | "POST",
  body: unknown | undefined,
  fetchImpl: FetchImplementation,
): Promise<Response | ProviderTransportFailure> {
  try {
    const response = await fetchImpl(url, {
      method,
      headers:
        body === undefined
          ? { authorization: `Bearer ${apiKey}` }
          : {
              authorization: `Bearer ${apiKey}`,
              "content-type": "application/json",
            },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    if (!response.ok) {
      await cancelResponseBody(response);
      return { ok: false, code: mapHttpStatus(response.status) };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      code: isTimeoutError(error) ? "TIMEOUT" : "NETWORK_ERROR",
    };
  }
}
```

- [ ] **Step 6: Implement text preview extraction**

Replace `hasSuccessfulStructuredTextPayload` with:

```ts
const maxTextPreviewCharacters = 200;

function normalizedTextPreview(value: string): {
  text: string;
  truncated: boolean;
} | null {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return null;
  }
  const characters = Array.from(normalized);
  if (characters.length <= maxTextPreviewCharacters) {
    return { text: normalized, truncated: false };
  }
  return {
    text: `${characters.slice(0, maxTextPreviewCharacters - 1).join("")}…`,
    truncated: true,
  };
}

function textPayload(value: unknown, fallbackModel: string) {
  if (!isJsonObject(value) || !Array.isArray(value.choices)) {
    return null;
  }
  const choice = value.choices[0];
  if (!isJsonObject(choice) || !isJsonObject(choice.message)) {
    return null;
  }
  const { content, refusal } = choice.message;
  if (
    typeof content !== "string" ||
    (refusal !== undefined && refusal !== null && refusal !== "")
  ) {
    return null;
  }

  try {
    const structured = JSON.parse(content) as unknown;
    if (!isJsonObject(structured) || typeof structured.message !== "string") {
      return null;
    }
    const preview = normalizedTextPreview(structured.message);
    if (!preview) {
      return null;
    }
    const model =
      typeof value.model === "string" && value.model.trim()
        ? value.model.trim()
        : fallbackModel;
    return { model, preview };
  } catch {
    return null;
  }
}
```

Replace `testTextProvider` with:

```ts
export async function testTextProvider(
  input: TextProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = textProviderSettingsSchema.parse(input);
  const startedAt = Date.now();
  const response = await fetchProvider(
    endpoint(settings.baseUrl, "/chat/completions"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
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
    },
    fetchImpl,
  );

  if (!(response instanceof Response)) {
    return createProviderTestFailure({
      kind: "text",
      model: settings.model,
      code: response.code,
      latencyMs: elapsedSince(startedAt),
    });
  }

  const bounded = await readBoundedJson(
    response,
    providerResponseBodyLimits.text,
  );
  const parsed = bounded.ok ? textPayload(bounded.value, settings.model) : null;
  if (!parsed) {
    return createProviderTestFailure({
      kind: "text",
      model: settings.model,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  return {
    ok: true,
    kind: "text",
    model: parsed.model,
    latencyMs: elapsedSince(startedAt),
    preview: parsed.preview,
  };
}
```

- [ ] **Step 7: Implement safe image preview extraction**

Keep the existing bounded-response and standard Base64 checks, then add:

```ts
type SupportedImageMime =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

function startsWithBytes(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

function detectImageMime(base64: string): SupportedImageMime | null {
  const bytes = Buffer.from(base64, "base64");
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  const gifHeader = bytes.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return "image/gif";
  }
  return null;
}

function imageDimensions(size: string): { width: number; height: number } | null {
  const match = /^(\d{1,5})x(\d{1,5})$/.exec(size.trim());
  if (!match) {
    return null;
  }
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}
```

Replace `testImageProvider` with:

```ts
export async function testImageProvider(
  input: ImageProviderSettingsInput,
  fetchImpl: FetchImplementation = fetch,
): Promise<ProviderTestResult> {
  const settings = imageProviderSettingsSchema.parse(input);
  const startedAt = Date.now();
  const response = await fetchProvider(
    endpoint(settings.baseUrl, "/images/generations"),
    settings.apiKey,
    settings.timeoutMs,
    "POST",
    {
      model: settings.model,
      prompt: "A minimal orange circle centered on a plain white background.",
      size: settings.size,
      quality: settings.quality,
      n: 1,
    },
    fetchImpl,
  );

  if (!(response instanceof Response)) {
    return createProviderTestFailure({
      kind: "image",
      model: settings.model,
      code: response.code,
      latencyMs: elapsedSince(startedAt),
    });
  }

  const bounded = await readBoundedJson(
    response,
    providerResponseBodyLimits.image,
  );
  if (!bounded.ok || !isJsonObject(bounded.value)) {
    return createProviderTestFailure({
      kind: "image",
      model: settings.model,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  const data = Array.isArray(bounded.value.data) ? bounded.value.data : [];
  const image = isJsonObject(data[0]) ? data[0] : null;
  const dimensions = imageDimensions(settings.size);
  const model =
    typeof bounded.value.model === "string" && bounded.value.model.trim()
      ? bounded.value.model.trim()
      : settings.model;

  let preview:
    | Extract<ProviderTestSuccess, { kind: "image" }>["preview"]
    | null = null;

  if (image && imageUrlMetadataSchema.safeParse(image.url).success) {
    preview = {
      source: "url",
      src: image.url as string,
      ...(dimensions ?? {}),
    };
  } else if (image && isStandardBase64Metadata(image.b64_json)) {
    const mime = detectImageMime(image.b64_json);
    if (mime) {
      preview = {
        source: "data-url",
        src: `data:${mime};base64,${image.b64_json}`,
        ...(dimensions ?? {}),
      };
    }
  }

  if (!preview) {
    return createProviderTestFailure({
      kind: "image",
      model: settings.model,
      code: "INVALID_RESPONSE",
      latencyMs: elapsedSince(startedAt),
    });
  }

  return {
    ok: true,
    kind: "image",
    model,
    latencyMs: elapsedSince(startedAt),
    preview,
  };
}
```

- [ ] **Step 8: Run provider tests and type checking**

Run:

```bash
npx vitest run tests/unit/provider-test.test.ts
npm run typecheck
```

Expected: both commands PASS. Existing body-size, redirect, unsafe URL, and secret-leak regression cases must remain present and green.

- [ ] **Step 9: Commit the probe implementation**

```bash
git add src/modules/settings/provider-test.ts tests/unit/provider-test.test.ts
git commit -m "feat: return provider test previews and diagnostics"
```

---

### Task 3: API Route Contract and Non-Persistence

**Files:**
- Modify: `src/app/api/settings/providers/test/route.ts:1-67`
- Modify: `tests/integration/settings-service.test.ts:724-875`

**Interfaces:**
- Consumes: `createProviderTestFailure`, `testTextProvider`, `testImageProvider`, and `ProviderTestKind` from Tasks 1–2.
- Produces: `POST(request: Request)` returning a structured provider test result for valid `kind` values.

- [ ] **Step 1: Update route integration fixtures to the full contract**

In the two existing provider-test route cases, make the mocked image result:

```ts
const imageResult = {
  ok: true as const,
  kind: "image" as const,
  model: "actual-image-model",
  latencyMs: 345,
  preview: {
    source: "url" as const,
    src: "https://cdn.example.test/probe.png?signature=abc",
    width: 256,
    height: 256,
  },
};
const testImageProvider = vi.fn().mockResolvedValue(imageResult);
```

Assert the response equals `imageResult`, the probe receives the current posted metadata plus the stored secret, and neither `setSecret` nor `setJson` is called. Parse the response once and reuse it for the secret assertion:

```ts
const responseBody = await response.json();
expect(responseBody).toEqual(imageResult);
expect(JSON.stringify(responseBody)).not.toContain("stored-image-secret");
```

Add a text route case whose mock returns:

```ts
const textResult = {
  ok: true as const,
  kind: "text" as const,
  model: "actual-text-model",
  latencyMs: 120,
  preview: { text: "连接成功", truncated: false },
};
```

Post a changed, unsaved model name and a nonblank form API key, then assert `testTextProvider` receives those posted values rather than stored provider metadata.

- [ ] **Step 2: Add a structured invalid-settings route test**

Add this integration case:

```ts
it("returns a safe structured invalid-settings result for a known provider kind", async () => {
  const database = { marker: "database" };
  const service = { getSecret: vi.fn().mockResolvedValue("stored-secret") };
  vi.resetModules();
  vi.doMock("@/modules/auth/server-context", () => ({
    createServerAuthContext: vi.fn().mockResolvedValue({ database }),
  }));
  vi.doMock("@/modules/settings/bootstrap", () => ({
    createMachineSettingsService: vi.fn().mockResolvedValue(service),
  }));

  const { POST } = await import("@/app/api/settings/providers/test/route");
  const response = await POST(
    new Request("http://localhost/api/settings/providers/test", {
      method: "POST",
      headers: {
        host: "localhost",
        origin: "http://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        kind: "text",
        settings: {
          baseUrl: "not-a-url",
          apiKey: "",
          model: "",
          timeoutMs: 5000,
        },
      }),
    }),
  );

  expect(response.status).toBe(400);
  await expect(response.json()).resolves.toEqual({
    ok: false,
    kind: "text",
    code: "INVALID_SETTINGS",
    message: "Base URL、API Key 或模型名缺失或非法。",
    suggestion: "补全并修正模型配置后重新测试。",
  });
});
```

- [ ] **Step 3: Run the integration test and verify contract failures**

Run:

```bash
npx vitest run tests/integration/settings-service.test.ts
```

Expected: FAIL because the current route returns the old result shape and an English `INVALID_SETTINGS` body without `kind` or `suggestion`.

- [ ] **Step 4: Refactor the route to preserve a known kind during validation failure**

Replace `src/app/api/settings/providers/test/route.ts` with:

```ts
import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { providerTestKindSchema } from "@/modules/settings/provider-test-contract";
import {
  createProviderTestFailure,
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";
import {
  imageProviderSaveSchema,
  imageProviderSettingsSchema,
  textProviderSaveSchema,
  textProviderSettingsSchema,
} from "@/modules/settings/schemas";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const apiKey = "apiKey";
const testInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), settings: textProviderSaveSchema }),
  z.object({ kind: z.literal("image"), settings: imageProviderSaveSchema }),
]);

function invalidRequest() {
  return NextResponse.json(
    { error: "Invalid provider test request" },
    { status: 400 },
  );
}

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return invalidRequest();
  }

  const rawKind =
    typeof raw === "object" && raw !== null && "kind" in raw
      ? (raw as { kind?: unknown }).kind
      : undefined;
  const kindResult = providerTestKindSchema.safeParse(rawKind);
  if (!kindResult.success) {
    return invalidRequest();
  }
  const kind = kindResult.data;

  try {
    const input = testInputSchema.parse(raw);
    const { database } = await createServerAuthContext();
    const service = await createMachineSettingsService(
      database,
      createRuntimePaths().machineKeyPath,
    );
    const namespace = kind === "text" ? "ai.text" : "ai.image";
    const storedApiKey =
      input.settings.apiKey ?? (await service.getSecret(namespace, apiKey));
    if (!storedApiKey) {
      return NextResponse.json(
        createProviderTestFailure({ kind, code: "INVALID_SETTINGS" }),
        { status: 400 },
      );
    }

    if (input.kind === "text") {
      const settings = textProviderSettingsSchema.parse({
        ...input.settings,
        apiKey: storedApiKey,
      });
      return NextResponse.json(await testTextProvider(settings));
    }

    const settings = imageProviderSettingsSchema.parse({
      ...input.settings,
      apiKey: storedApiKey,
    });
    return NextResponse.json(await testImageProvider(settings));
  } catch {
    return NextResponse.json(
      createProviderTestFailure({ kind, code: "INVALID_SETTINGS" }),
      { status: 400 },
    );
  }
}
```

This route intentionally returns a generic invalid-request body only when the request cannot identify `text` or `image`; normal UI requests always carry a known kind and receive the shared result contract.

- [ ] **Step 5: Run route integration and security tests**

Run:

```bash
npx vitest run tests/integration/settings-service.test.ts tests/unit/provider-test.test.ts
```

Expected: PASS. The stored-key and no-persistence assertions must remain green.

- [ ] **Step 6: Commit the API route**

```bash
git add src/app/api/settings/providers/test/route.ts tests/integration/settings-service.test.ts
git commit -m "feat: expose structured provider test results"
```

---

### Task 4: Accessible Result Cards

**Files:**
- Create: `src/app/settings/provider-test-result.tsx`
- Create: `tests/unit/provider-test-result.test.tsx`

**Interfaces:**
- Consumes: `ProviderTestResult` from Task 1.
- Produces: `ProviderTestResultCard({ result, retrying, onRetry })`.

- [ ] **Step 1: Write result-card rendering tests**

Create `tests/unit/provider-test-result.test.tsx`:

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProviderTestResultCard } from "@/app/settings/provider-test-result";

const pngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nK0AAAAASUVORK5CYII=";

describe("ProviderTestResultCard", () => {
  it("renders the actual text reply, model, and latency as a polite status", () => {
    render(
      <ProviderTestResultCard
        result={{
          ok: true,
          kind: "text",
          model: "actual-text-model",
          latencyMs: 125,
          preview: { text: "连接成功", truncated: false },
        }}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("文本模型连接成功");
    expect(status).toHaveTextContent("actual-text-model");
    expect(status).toHaveTextContent("125 毫秒");
    expect(status).toHaveTextContent("连接成功");
  });

  it("renders an image thumbnail and keeps success when image loading fails", () => {
    render(
      <ProviderTestResultCard
        result={{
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
        }}
        retrying={false}
        onRetry={vi.fn()}
      />,
    );

    const status = screen.getByRole("status");
    const image = screen.getByRole("img", { name: "图片模型测试缩略图" });
    expect(status).toHaveTextContent("图片模型连接成功");
    expect(status).toHaveTextContent("256 × 256");
    expect(image).toHaveAttribute("src", pngDataUrl);

    fireEvent.error(image);
    expect(screen.getByRole("status")).toHaveTextContent("图片预览加载失败");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders code, reason, suggestion, and retry for a failure", () => {
    const onRetry = vi.fn();
    render(
      <ProviderTestResultCard
        result={{
          ok: false,
          kind: "text",
          model: "configured-model",
          code: "HTTP_401",
          message: "API Key 无效、已过期或未被供应商识别。",
          suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
          latencyMs: 42,
        }}
        retrying={false}
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("文本模型连接失败");
    expect(alert).toHaveTextContent("HTTP_401");
    expect(alert).toHaveTextContent("API Key 无效");
    expect(alert).toHaveTextContent("重新复制 API Key");
    fireEvent.click(screen.getByRole("button", { name: "重新测试文本模型" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run the component test and verify the component is missing**

Run:

```bash
npx vitest run tests/unit/provider-test-result.test.tsx
```

Expected: FAIL because `ProviderTestResultCard` does not exist.

- [ ] **Step 3: Create the result-card component**

Create `src/app/settings/provider-test-result.tsx`:

```tsx
"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, type CSSProperties } from "react";
import type { ProviderTestResult } from "@/modules/settings/provider-test-contract";

const cardStyle: CSSProperties = {
  marginTop: 16,
  padding: 16,
  border: "1px solid var(--line)",
  borderRadius: 12,
  background: "rgba(255, 255, 255, 0.72)",
};

const metadataStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
  gap: 8,
  margin: "12px 0",
  color: "var(--muted)",
};

function dimensions(width?: number, height?: number): string {
  return width && height ? `${width} × ${height}` : "尺寸未知";
}

function ImagePreview({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p style={{ color: "var(--muted)" }}>图片预览加载失败。</p>;
  }
  return (
    <img
      src={src}
      alt="图片模型测试缩略图"
      onError={() => setFailed(true)}
      style={{
        display: "block",
        width: "min(100%, 320px)",
        aspectRatio: "1 / 1",
        objectFit: "contain",
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "white",
      }}
    />
  );
}

export function ProviderTestResultCard({
  result,
  retrying,
  onRetry,
}: {
  result: ProviderTestResult;
  retrying: boolean;
  onRetry: () => void;
}) {
  if (!result.ok) {
    const providerName = result.kind === "text" ? "文本" : "图片";
    return (
      <article role="alert" style={cardStyle}>
        <strong>{providerName}模型连接失败</strong>
        <div style={metadataStyle}>
          {result.model ? <span>模型：{result.model}</span> : null}
          <span>错误码：{result.code}</span>
          {result.latencyMs === undefined ? null : (
            <span>响应耗时：{result.latencyMs} 毫秒</span>
          )}
        </div>
        <p>原因：{result.message}</p>
        <p>建议：{result.suggestion}</p>
        <button type="button" disabled={retrying} onClick={onRetry}>
          {retrying ? `正在测试${providerName}模型…` : `重新测试${providerName}模型`}
        </button>
      </article>
    );
  }

  if (result.kind === "text") {
    return (
      <article role="status" style={cardStyle}>
        <strong>文本模型连接成功</strong>
        <div style={metadataStyle}>
          <span>模型：{result.model}</span>
          <span>响应耗时：{result.latencyMs} 毫秒</span>
        </div>
        <p style={{ whiteSpace: "pre-wrap" }}>模型回复：{result.preview.text}</p>
      </article>
    );
  }

  return (
    <article role="status" style={cardStyle}>
      <strong>图片模型连接成功</strong>
      <div style={metadataStyle}>
        <span>模型：{result.model}</span>
        <span>响应耗时：{result.latencyMs} 毫秒</span>
        <span>
          图片尺寸：{dimensions(result.preview.width, result.preview.height)}
        </span>
      </div>
      <ImagePreview key={result.preview.src} src={result.preview.src} />
    </article>
  );
}
```

- [ ] **Step 4: Run component tests and lint the component**

Run:

```bash
npx vitest run tests/unit/provider-test-result.test.tsx
npx eslint src/app/settings/provider-test-result.tsx tests/unit/provider-test-result.test.tsx
```

Expected: both commands PASS.

- [ ] **Step 5: Commit the result cards**

```bash
git add src/app/settings/provider-test-result.tsx tests/unit/provider-test-result.test.tsx
git commit -m "feat: render provider test result cards"
```

---

### Task 5: Settings Form Integration and Independent Feedback

**Files:**
- Modify: `src/app/settings/provider-settings-form.tsx:1-410`
- Modify: `tests/unit/settings-feedback.test.tsx:1-61`
- Modify: `tests/unit/provider-test.test.ts:656-730`

**Interfaces:**
- Consumes: `parseProviderTestResult`, `ProviderTestFailure`, `ProviderTestKind`, `ProviderTestResult`, and `ProviderTestResultCard` from Tasks 1 and 4.
- Produces: independent text/image test state and retry actions in `ProviderSettingsForm`.

- [ ] **Step 1: Add structured text success and failure form tests**

In `tests/unit/settings-feedback.test.tsx`, retain the save-success case and replace the old generic provider failure case with:

```tsx
it("shows the actual text test response", async () => {
  mockFetch(
    jsonResponse({ text: null, image: null }),
    jsonResponse({
      ok: true,
      kind: "text",
      model: "actual-text-model",
      latencyMs: 125,
      preview: { text: "连接成功", truncated: false },
    }),
  );
  render(<ProviderSettingsForm />);

  const testConnection = await screen.findByRole("button", {
    name: "测试文本模型",
  });
  await waitFor(() => expect(testConnection).toBeEnabled());
  fireEvent.click(testConnection);

  const status = await screen.findByRole("status");
  expect(status).toHaveTextContent("文本模型连接成功");
  expect(status).toHaveTextContent("actual-text-model");
  expect(status).toHaveTextContent("125 毫秒");
  expect(status).toHaveTextContent("连接成功");
});

it("shows a structured provider failure and retries it", async () => {
  const fetchMock = mockFetch(
    jsonResponse({ text: null, image: null }),
    jsonResponse(
      {
        ok: false,
        kind: "text",
        model: "configured-model",
        code: "HTTP_401",
        message: "API Key 无效、已过期或未被供应商识别。",
        suggestion: "重新复制 API Key，并检查是否使用了正确的供应商地址。",
        latencyMs: 42,
      },
      200,
    ),
    jsonResponse({
      ok: true,
      kind: "text",
      model: "actual-text-model",
      latencyMs: 100,
      preview: { text: "重新连接成功", truncated: false },
    }),
  );
  render(<ProviderSettingsForm />);

  const testConnection = await screen.findByRole("button", {
    name: "测试文本模型",
  });
  await waitFor(() => expect(testConnection).toBeEnabled());
  fireEvent.click(testConnection);

  expect(await screen.findByRole("alert")).toHaveTextContent("HTTP_401");
  fireEvent.click(screen.getByRole("button", { name: "重新测试文本模型" }));

  expect(await screen.findByRole("status")).toHaveTextContent("重新连接成功");
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
```

- [ ] **Step 2: Add image, independent-result, loading, and malformed-response tests**

Add:

```tsx
it("keeps text and image test results independently", async () => {
  mockFetch(
    jsonResponse({ text: null, image: null }),
    jsonResponse({
      ok: true,
      kind: "text",
      model: "text-model",
      latencyMs: 120,
      preview: { text: "文本连接成功", truncated: false },
    }),
    jsonResponse({
      ok: true,
      kind: "image",
      model: "image-model",
      latencyMs: 800,
      preview: {
        source: "url",
        src: "https://cdn.example.test/probe.png?signature=abc",
        width: 256,
        height: 256,
      },
    }),
  );
  render(<ProviderSettingsForm />);

  const textButton = await screen.findByRole("button", {
    name: "测试文本模型",
  });
  const imageButton = screen.getByRole("button", { name: "测试图片模型" });
  await waitFor(() => expect(textButton).toBeEnabled());
  fireEvent.click(textButton);
  expect(await screen.findByText("文本连接成功")).toBeInTheDocument();

  fireEvent.click(imageButton);
  expect(
    await screen.findByRole("img", { name: "图片模型测试缩略图" }),
  ).toBeInTheDocument();
  expect(screen.getByText("文本连接成功")).toBeInTheDocument();
  expect(screen.getAllByRole("status")).toHaveLength(2);
});

it("shows a loading label and prevents duplicate text tests", async () => {
  let resolveTest!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    resolveTest = resolve;
  });
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(jsonResponse({ text: null, image: null }))
    .mockReturnValueOnce(pending);
  vi.stubGlobal("fetch", fetchMock);
  render(<ProviderSettingsForm />);

  const button = await screen.findByRole("button", { name: "测试文本模型" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);

  const loadingButton = screen.getByRole("button", {
    name: "正在测试文本模型…",
  });
  expect(loadingButton).toBeDisabled();
  fireEvent.click(loadingButton);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  resolveTest(
    jsonResponse({
      ok: true,
      kind: "text",
      model: "model",
      latencyMs: 10,
      preview: { text: "连接成功", truncated: false },
    }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("连接成功");
});

it("uses a safe fallback when the test response is malformed", async () => {
  mockFetch(
    jsonResponse({ text: null, image: null }),
    jsonResponse({ ok: true, secret: "must-not-render" }),
  );
  render(<ProviderSettingsForm />);

  const button = await screen.findByRole("button", { name: "测试文本模型" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("INVALID_RESPONSE");
  expect(alert).toHaveTextContent("无法读取模型测试结果");
  expect(alert).not.toHaveTextContent("must-not-render");
});
```

- [ ] **Step 3: Update the provider form regression test fixture**

In the `ProviderSettingsForm` test at the end of `tests/unit/provider-test.test.ts`, replace the second mocked response with:

```ts
jsonResponse({
  ok: true,
  kind: "text",
  model: "saved-text-model",
  latencyMs: 50,
  preview: { text: "连接成功", truncated: false },
})
```

Update the final assertion to require the model name, latency, and reply while retaining the request-body assertion that verifies `new-text-secret` and the current model are posted.

- [ ] **Step 4: Run form tests and verify failures**

Run:

```bash
npx vitest run tests/unit/settings-feedback.test.tsx tests/unit/provider-test.test.ts
```

Expected: FAIL because the form discards all fields except `ok`, uses one generic feedback state, and has no result-card component integration.

- [ ] **Step 5: Add contract imports and independent state to the form**

At the top of `src/app/settings/provider-settings-form.tsx`, add:

```ts
import { ProviderTestResultCard } from "./provider-test-result";
import {
  parseProviderTestResult,
  type ProviderTestFailure,
  type ProviderTestKind,
  type ProviderTestResult,
} from "@/modules/settings/provider-test-contract";
```

Replace the single `busy` and `feedback` state with:

```ts
const [busy, setBusy] = useState<
  Record<ProviderTestKind, "save" | "test" | null>
>({ text: null, image: null });
const [feedback, setFeedback] = useState<Feedback | null>(null);
const [testResults, setTestResults] = useState<
  Record<ProviderTestKind, ProviderTestResult | null>
>({ text: null, image: null });
```

Add these helpers above the component:

```ts
function localTestFailure(
  kind: ProviderTestKind,
  model: string,
  code: "NETWORK_ERROR" | "INVALID_RESPONSE",
): ProviderTestFailure {
  return {
    ok: false,
    kind,
    ...(model.trim() ? { model: model.trim() } : {}),
    code,
    message:
      code === "NETWORK_ERROR"
        ? "无法连接模型测试接口。"
        : "无法读取模型测试结果。",
    suggestion:
      code === "NETWORK_ERROR"
        ? "确认应用正在运行并检查本机网络后重试。"
        : "重新测试；持续失败时检查服务端脱敏日志。",
  };
}
```

- [ ] **Step 6: Replace `submit` with structured result handling**

Replace the current `submit` function with:

```ts
async function submit(kind: ProviderTestKind, action: "save" | "test") {
  if (busy[kind] !== null) {
    return;
  }
  setBusy((current) => ({ ...current, [kind]: action }));
  setFeedback(null);
  if (action === "test") {
    setTestResults((current) => ({ ...current, [kind]: null }));
  }

  const draft = kind === "text" ? text : image;
  const payload = {
    kind,
    settings: {
      ...draft,
      hasApiKey: undefined,
      apiKey: draft.apiKey || undefined,
    },
  };

  try {
    const response = await fetch(
      action === "save"
        ? "/api/settings/providers"
        : "/api/settings/providers/test",
      {
        method: action === "save" ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const body = await response.json().catch(() => null);

    if (action === "test") {
      const result = parseProviderTestResult(body);
      if (!result || result.kind !== kind) {
        setTestResults((current) => ({
          ...current,
          [kind]: localTestFailure(kind, draft.model, "INVALID_RESPONSE"),
        }));
        return;
      }
      setTestResults((current) => ({ ...current, [kind]: result }));
      return;
    }

    if (!response.ok) {
      throw new Error("Provider save failed");
    }
    if (kind === "text") {
      setText((current) => ({
        ...current,
        apiKey: "",
        hasApiKey: true,
      }));
    } else {
      setImage((current) => ({
        ...current,
        apiKey: "",
        hasApiKey: true,
      }));
    }
    setFeedback({
      kind: "success",
      message: `${kind === "text" ? "文本" : "图片"}模型设置已保存。`,
    });
  } catch {
    if (action === "test") {
      setTestResults((current) => ({
        ...current,
        [kind]: localTestFailure(kind, draft.model, "NETWORK_ERROR"),
      }));
    } else {
      setFeedback({
        kind: "error",
        message: `${kind === "text" ? "文本" : "图片"}模型保存失败，请检查设置后重试。`,
      });
    }
  } finally {
    setBusy((current) => ({ ...current, [kind]: null }));
  }
}
```

- [ ] **Step 7: Split the two provider sections into independent fieldsets and render results**

Preserve every existing label, input, validation attribute, and state update handler. Change only the structural boundaries and the two button/result areas as follows.

Replace the opening fieldset immediately before the text section with:

```tsx
<div>
  <fieldset
    disabled={loading || busy.text !== null}
    style={{ border: 0, padding: 0 }}
  >
```

Replace the text section's existing button block with:

```tsx
<div style={{ display: "flex", gap: 12, marginTop: 16 }}>
  <button type="button" onClick={() => submit("text", "save")}>
    保存文本模型
  </button>
  <button type="button" onClick={() => submit("text", "test")}>
    {busy.text === "test" ? "正在测试文本模型…" : "测试文本模型"}
  </button>
</div>
{testResults.text ? (
  <ProviderTestResultCard
    result={testResults.text}
    retrying={busy.text === "test"}
    onRetry={() => submit("text", "test")}
  />
) : null}
```

Immediately after the text section's closing `</section>`, close the text fieldset and open the image fieldset:

```tsx
  </fieldset>
  <fieldset
    disabled={loading || busy.image !== null}
    style={{ border: 0, padding: 0 }}
  >
```

Replace the image section's existing button block with:

```tsx
<div style={{ display: "flex", gap: 12, marginTop: 16 }}>
  <button type="button" onClick={() => submit("image", "save")}>
    保存图片模型
  </button>
  <button type="button" onClick={() => submit("image", "test")}>
    {busy.image === "test" ? "正在测试图片模型…" : "测试图片模型"}
  </button>
</div>
{testResults.image ? (
  <ProviderTestResultCard
    result={testResults.image}
    retrying={busy.image === "test"}
    onRetry={() => submit("image", "test")}
  />
) : null}
```

Immediately after the image section's closing `</section>`, replace the old outer `</fieldset>` with:

```tsx
  </fieldset>
</div>
```

Retain the save/load feedback paragraph after this wrapper:

```tsx
{feedback ? (
  <p role={feedback.kind === "error" ? "alert" : "status"}>
    {feedback.message}
  </p>
) : null}
```

- [ ] **Step 8: Run focused UI tests**

Run:

```bash
npx vitest run tests/unit/provider-test-result.test.tsx tests/unit/settings-feedback.test.tsx tests/unit/provider-test.test.ts
```

Expected: PASS. The save feedback regression and the posted-current-form-values assertion must remain green.

- [ ] **Step 9: Run focused lint and type checking**

Run:

```bash
npx eslint src/app/settings/provider-settings-form.tsx src/app/settings/provider-test-result.tsx tests/unit/settings-feedback.test.tsx tests/unit/provider-test-result.test.tsx
npm run typecheck
```

Expected: PASS.

- [ ] **Step 10: Commit the settings UI integration**

```bash
git add src/app/settings/provider-settings-form.tsx tests/unit/settings-feedback.test.tsx tests/unit/provider-test.test.ts
git commit -m "feat: show provider test feedback in settings"
```

---

### Task 6: Full Regression Verification

**Files:**
- Verify only; no planned production-file changes.

**Interfaces:**
- Consumes: all previous task outputs.
- Produces: evidence that the feature and existing application behavior pass the repository quality gates.

- [ ] **Step 1: Run the focused feature suite**

Run:

```bash
npx vitest run \
  tests/unit/provider-test-contract.test.ts \
  tests/unit/provider-test.test.ts \
  tests/unit/provider-test-result.test.tsx \
  tests/unit/settings-feedback.test.tsx \
  tests/integration/settings-service.test.ts
```

Expected: PASS with no failed tests.

- [ ] **Step 2: Run the complete unit and integration test suite**

Run:

```bash
npm test
```

Expected: PASS with no failed test files or tests.

- [ ] **Step 3: Run static quality gates**

Run:

```bash
npm run typecheck
npm run lint
```

Expected: both commands PASS with exit code 0.

- [ ] **Step 4: Run the production build**

Run:

```bash
npm run build
```

Expected: Next.js production build completes successfully with exit code 0.

- [ ] **Step 5: Inspect the final diff for secret and persistence regressions**

Run:

```bash
git diff --check
git diff --check main...HEAD
git status --short
git diff main...HEAD -- src/modules/settings/provider-test.ts src/app/api/settings/providers/test/route.ts src/app/settings/provider-settings-form.tsx src/app/settings/provider-test-result.tsx
```

Expected:

- Both `git diff --check` commands print nothing.
- Only files from this plan are committed on the isolated implementation branch.
- No logging statement contains `apiKey`, `authorization`, `b64_json`, or `preview.src`.
- The API route does not call any settings write method.

If a quality gate requires a correction, return to the task that owns that file, add a failing regression test, implement the smallest correction, rerun that task's exact verification commands, and use that task's exact `git add` command. Do not create an empty verification commit.
