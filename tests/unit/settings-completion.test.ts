import { describe, expect, it, vi } from "vitest";
import { providerIsConfigured } from "@/modules/settings/completion";
import type { SettingsService } from "@/modules/settings/service";

function createService(
  settings: unknown,
  apiKey: string | null,
): SettingsService {
  return {
    getJson: vi.fn().mockResolvedValue(settings),
    getSecret: vi.fn().mockResolvedValue(apiKey),
    setJson: vi.fn(),
    setSecret: vi.fn(),
    saveTextProvider: vi.fn(),
    saveImageProvider: vi.fn(),
    saveWechatPublishing: vi.fn(),
    getWechatPublishing: vi.fn(),
  };
}

describe("provider completion", () => {
  it("rejects schema-valid public settings when the decrypted API key is empty", async () => {
    const service = createService(
      {
        baseUrl: "https://text.example/v1",
        model: "editorial-text-model",
        temperature: 0.7,
        maxOutputTokens: 8000,
        timeoutMs: 30000,
      },
      "",
    );

    await expect(providerIsConfigured(service, "ai.text")).resolves.toBe(false);
  });

  it("requires the complete provider schema and a non-empty decrypted API key", async () => {
    const service = createService(
      {
        baseUrl: "https://image.example/v1",
        model: "editorial-image-model",
        size: "1536x1024",
        quality: "high",
        timeoutMs: 90000,
      },
      "image-secret",
    );

    await expect(providerIsConfigured(service, "ai.image")).resolves.toBe(true);
  });
});
