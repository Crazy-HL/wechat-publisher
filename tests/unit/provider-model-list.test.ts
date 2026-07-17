import { describe, expect, it, vi } from "vitest";
import { listProviderModels } from "@/modules/settings/provider-model-list";
import { parseProviderModelListResult } from "@/modules/settings/provider-model-list-contract";

describe("listProviderModels", () => {
  it("lists and normalizes provider models from /models", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { id: "gpt5.5", owned_by: "custom" },
            { id: "gpt-5.5", owned_by: "openai" },
            { id: "gpt-5.5", owned_by: "duplicate" },
            { id: "  qwen-plus  " },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await listProviderModels(
      {
        kind: "text",
        baseUrl: "https://api.example.com/v1",
        apiKey: "secret-key",
        timeoutMs: 30000,
      },
      fetchMock,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/v1/models",
      expect.objectContaining({
        method: "GET",
        headers: { authorization: "Bearer secret-key" },
        redirect: "error",
      }),
    );
    expect(result).toEqual({
      ok: true,
      kind: "text",
      latencyMs: expect.any(Number),
      models: [
        { id: "gpt-5.5", ownedBy: "openai" },
        { id: "gpt5.5", ownedBy: "custom" },
        { id: "qwen-plus" },
      ],
    });
    expect(parseProviderModelListResult(result)).toEqual(result);
  });

  it("maps HTTP 503 to HTTP_503", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "temporarily unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      listProviderModels(
        {
          kind: "image",
          baseUrl: "https://api.example.com/v1/",
          apiKey: "secret-key",
          timeoutMs: 30000,
        },
        fetchMock,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "image",
      code: "HTTP_503",
      latencyMs: expect.any(Number),
    });
  });

  it("maps network throws to NETWORK_ERROR", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError("fetch failed"));

    await expect(
      listProviderModels(
        {
          kind: "text",
          baseUrl: "https://api.example.com/v1",
          apiKey: "secret-key",
          timeoutMs: 30000,
        },
        fetchMock,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "NETWORK_ERROR",
      latencyMs: expect.any(Number),
    });
  });

  it("maps invalid JSON to INVALID_RESPONSE", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("not json", {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      listProviderModels(
        {
          kind: "text",
          baseUrl: "https://api.example.com/v1",
          apiKey: "secret-key",
          timeoutMs: 30000,
        },
        fetchMock,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_RESPONSE",
      latencyMs: expect.any(Number),
    });
  });

  it("removes model IDs and owners that reflect the API key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            { id: "safe-model", owned_by: "safe-owner" },
            { id: "secret-key" },
            { id: "Bearer secret-key" },
            { id: Buffer.from("secret-key", "utf8").toString("base64") },
            { id: "owned-by-leak", owned_by: "secret-key" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await listProviderModels(
      {
        kind: "text",
        baseUrl: "https://api.example.com/v1",
        apiKey: "secret-key",
        timeoutMs: 30000,
      },
      fetchMock,
    );

    expect(result).toMatchObject({ ok: true, kind: "text" });
    expect(result).toEqual({
      ok: true,
      kind: "text",
      latencyMs: expect.any(Number),
      models: [{ id: "safe-model", ownedBy: "safe-owner" }],
    });
  });

  it("returns INVALID_SETTINGS without calling fetch for empty or invalid settings", async () => {
    const fetchMock = vi.fn();

    await expect(
      listProviderModels(
        {
          kind: "text",
          baseUrl: "https://api.example.com/v1?key=leak",
          apiKey: "secret-key",
          timeoutMs: 30000,
        },
        fetchMock,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_SETTINGS",
    });

    await expect(
      listProviderModels(
        {
          kind: "text",
          baseUrl: "https://api.example.com/v1",
          apiKey: "",
          timeoutMs: 30000,
        },
        fetchMock,
      ),
    ).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_SETTINGS",
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
