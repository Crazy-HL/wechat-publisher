import { afterEach, describe, expect, it, vi } from "vitest";
import {
  providerResponseBodyLimits,
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function structuredTextResponse(content = '{"ok":true}') {
  return jsonResponse({ choices: [{ message: { content } }] });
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
  it("tests a text provider with a minimal strict structured-output request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(structuredTextResponse());

    await expect(
      testTextProvider(
        {
          baseUrl: "https://example.test/v1/",
          apiKey: "key",
          model: "model",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({ ok: true, model: "model" });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(init).toMatchObject({
      method: "POST",
      headers: {
        authorization: "Bearer key",
        "content-type": "application/json",
      },
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: "model",
      messages: [
        {
          role: "user",
          content: 'Return exactly {"ok":true}.',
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
              ok: { type: "boolean", const: true },
            },
            required: ["ok"],
            additionalProperties: false,
          },
        },
      },
      temperature: 0,
      max_tokens: 8,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe("error");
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
      code: "INVALID_RESPONSE",
      message: "Text provider connection failed",
    });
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
            message: { content: '{"ok":true}', refusal: "Unsupported request" },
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
        code: "INVALID_RESPONSE",
        message: "Text provider connection failed",
      });
    },
  );

  it.each([
    ["malformed JSON", "{"],
    ["null", "null"],
    ["array", "[]"],
    ["missing ok", "{}"],
    ["false ok", '{"ok":false}'],
    ["non-boolean ok", '{"ok":"true"}'],
    ["extra property", '{"ok":true,"extra":1}'],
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
        code: "INVALID_RESPONSE",
        message: "Text provider connection failed",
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
        JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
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
    ).resolves.toEqual({ ok: true, model: "text-model" });
  });

  it.each([undefined, "text/plain", "text/json", "application/octet-stream"])(
    "rejects incompatible or missing JSON response content types: %s",
    async (contentType) => {
      const headers = contentType ? { "content-type": contentType } : undefined;
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }),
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
        code: "INVALID_RESPONSE",
        message: "Text provider connection failed",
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
      code: "INVALID_RESPONSE",
      message: "Text provider connection failed",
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
    ).resolves.toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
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
    ).resolves.toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("uses the no-redirect policy and maps redirect rejection to a deterministic safe error", async () => {
    const fetchImpl = vi.fn().mockImplementation(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(init?.redirect).toBe("error");
        throw new TypeError("redirect blocked with secret response details");
      },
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
      code: "NETWORK_ERROR",
      message: "Text provider connection failed",
    });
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
    ).resolves.toEqual({ ok: true, model: "text-model" });
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it.each([
    { status: 302, failure: "redirect response" },
    { status: 400, failure: "unsupported structured output" },
    { status: 401, failure: "authentication failure" },
    { status: 404, failure: "model failure" },
    { status: 429, failure: "quota failure" },
  ])(
    "cancels an HTTP $status $failure body without reading it",
    async ({ status }) => {
      const { response, cancel } = streamingResponse(
        [new TextEncoder().encode("provider error with secret details")],
        { "content-type": "text/plain" },
      );
      const fetchImpl = vi.fn().mockResolvedValue(
        new Response(response.body, { status, headers: response.headers }),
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
        code: `HTTP_${status}`,
        message: "Text provider connection failed",
      });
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

    await expect(testTextProvider(settings, httpFetch)).resolves.toEqual({
      ok: false,
      code: "HTTP_401",
      message: "Text provider connection failed",
    });
    await expect(testTextProvider(settings, timeoutFetch)).resolves.toEqual({
      ok: false,
      code: "TIMEOUT",
      message: "Text provider connection failed",
    });
    await expect(testTextProvider(settings, networkFetch)).resolves.toEqual({
      ok: false,
      code: "NETWORK_ERROR",
      message: "Text provider connection failed",
    });
  });

  it.each([
    { data: [{ url: "https://cdn.example.test/test.png" }] },
    { data: [{ b64_json: "aW1hZ2U=" }] },
  ])("tests an image provider without fetching or persisting the returned image", async (payload) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(payload));

    await expect(
      testImageProvider(
        {
          baseUrl: "https://images.example.test/v1/",
          apiKey: "image-key",
          model: "image-model",
          size: "256x256",
          quality: "standard",
          timeoutMs: 5000,
        },
        fetchImpl,
      ),
    ).resolves.toEqual({ ok: true, model: "image-model" });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://images.example.test/v1/images/generations");
    expect(JSON.parse(String(init.body))).toEqual({
      model: "image-model",
      prompt: "A plain white square.",
      size: "256x256",
      quality: "standard",
      n: 1,
    });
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
    ).resolves.toMatchObject({ ok: false, code: "INVALID_RESPONSE" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("validates standard base64 metadata without calling decoder globals", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ data: [{ b64_json: "aW1hZ2U=" }] }));
    const atobSpy = vi.spyOn(globalThis, "atob").mockImplementation(() => {
      throw new Error("base64 decoding is forbidden");
    });
    const bufferFromSpy = vi.spyOn(Buffer, "from");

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
    ).resolves.toEqual({ ok: true, model: "image-model" });
    expect(atobSpy).not.toHaveBeenCalled();
    expect(bufferFromSpy).not.toHaveBeenCalled();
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
      code: "INVALID_RESPONSE",
      message: "Image provider connection failed",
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
      code: "INVALID_RESPONSE",
      message: "Image provider connection failed",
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
      code: "INVALID_RESPONSE",
      message: "Image provider connection failed",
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
    ).resolves.toEqual({ ok: true, model: "image-model" });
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
      code: "INVALID_RESPONSE",
      message: "Image provider connection failed",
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
        jsonResponse({ ok: true, model: "saved-text-model" }),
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
      expect(screen.getByRole("status")).toHaveTextContent(
        "文本模型连接成功",
      );
    });

    vi.unstubAllGlobals();
  });
});
