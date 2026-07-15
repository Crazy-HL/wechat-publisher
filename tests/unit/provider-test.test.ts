import { afterEach, describe, expect, it, vi } from "vitest";
import {
  testImageProvider,
  testTextProvider,
} from "@/modules/settings/provider-test";

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("provider connection probes", () => {
  it("tests a text provider with a minimal structured-output request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: '{"ok":true}' } }],
      }),
    );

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
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "model",
      messages: [{ role: "user" }],
      temperature: 0,
      max_tokens: 20,
      response_format: { type: "json_object" },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects a text response that does not contain the requested structured output", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: "not-json" } }] }),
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
