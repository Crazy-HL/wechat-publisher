// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAuthService } from "@/modules/auth/service";
import { createMachineSettingsService } from "@/modules/settings/bootstrap";
import { createSettingsRepository } from "@/modules/settings/repository";
import { createSettingsService } from "@/modules/settings/service";
import { createTestDatabase } from "../helpers/database";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
  vi.doUnmock("@/modules/auth/server-context");
  vi.doUnmock("@/modules/settings/bootstrap");
  vi.doUnmock("@/modules/settings/provider-test");
  vi.doUnmock("@/modules/settings/provider-model-list");
  vi.resetModules();
});

describe("settings service", () => {
  it("stores provider keys encrypted and returns decrypted values", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(9),
    );

    await service.setSecret("ai.text", "apiKey", "sk-local-secret");

    const row = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace=? and key=?",
      )
      .get("ai.text", "apiKey") as { encrypted_value: string };
    expect(row.encrypted_value).toMatch(/^v1\./);
    expect(row.encrypted_value).not.toContain("sk-local-secret");
    await expect(service.getSecret("ai.text", "apiKey")).resolves.toBe(
      "sk-local-secret",
    );
  });

  it("encrypts JSON settings and exposes only encrypted repository values", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(3),
    );
    const repository = createSettingsRepository(database);
    const settings = {
      baseUrl: "https://example.test/v1",
      model: "text-model",
      timeoutMs: 5000,
    };

    await service.setJson("ai.text", "settings", settings);

    const stored = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace=? and key=?",
      )
      .get("ai.text", "settings") as { encrypted_value: string };
    expect(stored.encrypted_value).toMatch(/^v1\./);
    expect(stored.encrypted_value).not.toContain(settings.baseUrl);
    await expect(
      service.getJson<typeof settings>("ai.text", "settings"),
    ).resolves.toEqual(settings);
    await expect(repository.get("ai.text", "settings")).resolves.toEqual({
      encryptedValue: stored.encrypted_value,
    });
  });

  it("bootstraps settings by unwrapping the application data key from the machine key", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wechat-settings-"));
    const machineKeyPath = join(directory, "machine.key");
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(
      () => {
        cleanup();
      },
      () => rm(directory, { recursive: true, force: true }),
    );
    const auth = createAuthService(database, {
      sessionSecret: new Uint8Array(32).fill(4),
      machineKeyPath,
    });
    await auth.bootstrap("settings integration password");

    const first = await createMachineSettingsService(database, machineKeyPath);
    await first.setSecret("ai.image", "apiKey", "image-secret");
    const second = await createMachineSettingsService(database, machineKeyPath);

    await expect(second.getSecret("ai.image", "apiKey")).resolves.toBe(
      "image-secret",
    );
    const encryptedValue = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace=? and key=?",
      )
      .pluck()
      .get("ai.image", "apiKey") as string;
    expect(encryptedValue).not.toContain("image-secret");
  });
  it.each([
    { failingKey: "settings", write: "first" },
    { failingKey: "apiKey", write: "second" },
  ])("rolls back provider metadata and secret when the $write transactional write fails", async ({ failingKey, write }) => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(15),
    );
    const originalSettings = {
      baseUrl: "https://old-text.example.test/v1",
      model: "old-text-model",
      temperature: 0.2,
      maxOutputTokens: 1200,
      timeoutMs: 5000,
    };
    await service.setJson("ai.text", "settings", originalSettings);
    await service.setSecret("ai.text", "apiKey", "old-text-secret");
    const before = sqlite
      .prepare(
        `select key, encrypted_value as encryptedValue
         from encrypted_settings
         where namespace = ?
         order by key`,
      )
      .all("ai.text");
    sqlite.exec(`
      create temp trigger fail_provider_${write}_write
      before update of encrypted_value on encrypted_settings
      when old.namespace = 'ai.text' and old.key = '${failingKey}'
      begin
        select raise(abort, 'injected provider write failure');
      end
    `);

    await expect(
      service.saveTextProvider({
        baseUrl: "https://new-text.example.test/v1",
        apiKey: "new-text-secret",
        model: "new-text-model",
        temperature: 0.4,
        maxOutputTokens: 2400,
        timeoutMs: 6000,
      }),
    ).rejects.toThrow("injected provider write failure");

    expect(
      sqlite
        .prepare(
          `select key, encrypted_value as encryptedValue
           from encrypted_settings
           where namespace = ?
           order by key`,
        )
        .all("ai.text"),
    ).toEqual(before);
    await expect(service.getJson("ai.text", "settings")).resolves.toEqual(
      originalSettings,
    );
    await expect(service.getSecret("ai.text", "apiKey")).resolves.toBe(
      "old-text-secret",
    );
  });

  it("saves browser-based WeChat publishing without API credentials", async () => {
    const { database, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(20),
    );

    await expect(
      service.saveWechatPublishing({ publishMethod: "browser" }),
    ).resolves.toEqual({
      publishMethod: "browser",
      appId: "",
      hasAppSecret: false,
    });
    await expect(service.getWechatPublishing()).resolves.toEqual({
      publishMethod: "browser",
      appId: "",
      appSecret: null,
      hasAppSecret: false,
    });
  });

  it("requires WeChat API credentials when API publishing is selected", async () => {
    const { database, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(22),
    );

    await expect(
      service.saveWechatPublishing({ publishMethod: "api" }),
    ).rejects.toThrow("WeChat App ID and App Secret are required for API publishing");
  });

  it("stores WeChat publishing credentials encrypted and preserves the secret when omitted", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(21),
    );

    const saved = await service.saveWechatPublishing({
      appId: "wx-test-app",
      appSecret: "wechat-secret",
    });

    expect(saved).toEqual({ publishMethod: "browser", appId: "wx-test-app", hasAppSecret: true });
    expect(JSON.stringify(saved)).not.toContain("wechat-secret");
    const encryptedSecret = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace = ? and key = ?",
      )
      .pluck()
      .get("wechat.publish", "appSecret") as string;
    expect(encryptedSecret).toMatch(/^v1\./);
    expect(encryptedSecret).not.toContain("wechat-secret");
    await expect(service.getWechatPublishing()).resolves.toEqual({
      publishMethod: "browser",
      appId: "wx-test-app",
      appSecret: "wechat-secret",
      hasAppSecret: true,
    });

    await expect(
      service.saveWechatPublishing({ appId: "wx-updated-app" }),
    ).resolves.toEqual({ publishMethod: "browser", appId: "wx-updated-app", hasAppSecret: true });
    await expect(service.getWechatPublishing()).resolves.toMatchObject({
      appId: "wx-updated-app",
      appSecret: "wechat-secret",
      hasAppSecret: true,
    });
  });

  it("preserves the existing provider secret when it is omitted from an atomic metadata save", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(16),
    );
    await service.setJson("ai.text", "settings", {
      baseUrl: "https://old-text.example.test/v1",
      model: "old-text-model",
      temperature: 0.2,
      maxOutputTokens: 1200,
      timeoutMs: 5000,
    });
    await service.setSecret("ai.text", "apiKey", "preserved-text-secret");
    const secretEnvelopeBefore = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace = ? and key = ?",
      )
      .pluck()
      .get("ai.text", "apiKey");

    const result = await service.saveTextProvider({
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "new-text-model",
      temperature: 0.4,
      maxOutputTokens: 2400,
      timeoutMs: 6000,
    });

    expect(result).toEqual({
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "new-text-model",
      temperature: 0.4,
      maxOutputTokens: 2400,
      timeoutMs: 6000,
      hasApiKey: true,
    });
    expect(JSON.stringify(result)).not.toContain("preserved-text-secret");
    await expect(service.getSecret("ai.text", "apiKey")).resolves.toBe(
      "preserved-text-secret",
    );
    expect(
      sqlite
        .prepare(
          "select encrypted_value from encrypted_settings where namespace = ? and key = ?",
        )
        .pluck()
        .get("ai.text", "apiKey"),
    ).toBe(secretEnvelopeBefore);
  });
});

describe("provider settings routes", () => {
  it("delegates a guarded provider save to the domain-level atomic operation", async () => {
    const database = { marker: "database" };
    const saveTextProvider = vi.fn().mockResolvedValue({
      baseUrl: "https://text.example.test/v1",
      model: "text-model",
      temperature: 0.4,
      maxOutputTokens: 2000,
      timeoutMs: 6000,
      hasApiKey: true,
    });
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue({
        saveTextProvider,
      }),
    }));

    const { PUT } = await import("@/app/api/settings/providers/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/providers", {
        method: "PUT",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://text.example.test/v1",
            apiKey: "new-text-secret",
            model: "text-model",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(saveTextProvider).toHaveBeenCalledWith({
      baseUrl: "https://text.example.test/v1",
      apiKey: "new-text-secret",
      model: "text-model",
      temperature: 0.4,
      maxOutputTokens: 2000,
      timeoutMs: 6000,
    });
    expect(JSON.stringify(await response.json())).not.toContain(
      "new-text-secret",
    );
  });
  it("selects public provider metadata from encrypted legacy JSON without leaking unknown or secret fields", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(7),
    );
    await service.setJson("ai.text", "settings", {
      baseUrl: "https://text.example.test/v1",
      model: "text-model",
      temperature: 0.2,
      maxOutputTokens: 1200,
      timeoutMs: 5000,
      apiKey: "legacy-text-json-secret",
      extraField: "legacy-text-extra",
    });
    await service.setSecret("ai.text", "apiKey", "text-secret");
    await service.setJson("ai.image", "settings", {
      baseUrl: "https://image.example.test/v1",
      model: "image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 8000,
      apiKey: "legacy-image-json-secret",
      extraField: "legacy-image-extra",
    });
    await service.setSecret("ai.image", "apiKey", "image-secret");
    const encryptedMetadata = sqlite
      .prepare(
        "select encrypted_value from encrypted_settings where namespace=? and key=?",
      )
      .pluck()
      .get("ai.text", "settings") as string;
    expect(encryptedMetadata).not.toContain("legacy-text-json-secret");
    const createMachineSettingsService = vi.fn().mockResolvedValue(service);
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService,
    }));

    const { GET } = await import("@/app/api/settings/providers/route");
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(createMachineSettingsService).toHaveBeenCalledWith(
      database,
      expect.stringMatching(/data\/machine\.key$/),
    );
    expect(body).toEqual({
      text: {
        baseUrl: "https://text.example.test/v1",
        model: "text-model",
        temperature: 0.2,
        maxOutputTokens: 1200,
        timeoutMs: 5000,
        hasApiKey: true,
      },
      image: {
        baseUrl: "https://image.example.test/v1",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 8000,
        hasApiKey: true,
      },
    });
    expect(JSON.stringify(body)).not.toContain("text-secret");
    expect(JSON.stringify(body)).not.toContain("image-secret");
    expect(JSON.stringify(body)).not.toContain("legacy-text-json-secret");
    expect(JSON.stringify(body)).not.toContain("legacy-image-json-secret");
    expect(body.text).not.toHaveProperty("apiKey");
    expect(body.text).not.toHaveProperty("extraField");
    expect(body.image).not.toHaveProperty("apiKey");
    expect(body.image).not.toHaveProperty("extraField");

    vi.doUnmock("@/modules/auth/server-context");
    vi.doUnmock("@/modules/settings/bootstrap");
  });

  it("returns healthy text settings when encrypted image metadata is schema-invalid", async () => {
    const { database, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(10),
    );
    await service.setJson("ai.text", "settings", {
      baseUrl: "https://text.example.test/v1",
      model: "text-model",
      temperature: 0.3,
      maxOutputTokens: 1400,
      timeoutMs: 5000,
    });
    await service.setSecret("ai.text", "apiKey", "text-secret");
    await service.setJson("ai.image", "settings", {
      baseUrl: "https://image.example.test/v1",
      model: "image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 10,
    });
    await service.setSecret("ai.image", "apiKey", "image-secret");
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { GET } = await import("@/app/api/settings/providers/route");
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      text: {
        baseUrl: "https://text.example.test/v1",
        model: "text-model",
        temperature: 0.3,
        maxOutputTokens: 1400,
        timeoutMs: 5000,
        hasApiKey: true,
      },
      image: null,
    });
  });

  it("returns healthy image settings when the encrypted text envelope is corrupt", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(11),
    );
    await service.setJson("ai.text", "settings", {
      baseUrl: "https://text.example.test/v1",
      model: "text-model",
      temperature: 0.3,
      maxOutputTokens: 1400,
      timeoutMs: 5000,
    });
    await service.setSecret("ai.text", "apiKey", "text-secret");
    sqlite
      .prepare(
        "update encrypted_settings set encrypted_value=? where namespace=? and key=?",
      )
      .run("corrupt-text-envelope", "ai.text", "settings");
    await service.setJson("ai.image", "settings", {
      baseUrl: "https://image.example.test/v1",
      model: "image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 8000,
    });
    await service.setSecret("ai.image", "apiKey", "image-secret");
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { GET } = await import("@/app/api/settings/providers/route");
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      text: null,
      image: {
        baseUrl: "https://image.example.test/v1",
        model: "image-model",
        size: "256x256",
        quality: "standard",
        timeoutMs: 8000,
        hasApiKey: true,
      },
    });
  });

  it("saves text settings without reading corrupt image metadata", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(12),
    );
    await service.setSecret("ai.text", "apiKey", "stored-text-secret");
    await service.setJson("ai.image", "settings", {
      baseUrl: "https://image.example.test/v1",
      model: "image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 8000,
    });
    sqlite
      .prepare(
        "update encrypted_settings set encrypted_value=? where namespace=? and key=?",
      )
      .run("corrupt-image-envelope", "ai.image", "settings");
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { PUT } = await import("@/app/api/settings/providers/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/providers", {
        method: "PUT",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://new-text.example.test/v1",
            apiKey: "",
            model: "new-text-model",
            temperature: 0.4,
            maxOutputTokens: 1600,
            timeoutMs: 6000,
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(service.getJson("ai.text", "settings")).resolves.toEqual({
      baseUrl: "https://new-text.example.test/v1",
      model: "new-text-model",
      temperature: 0.4,
      maxOutputTokens: 1600,
      timeoutMs: 6000,
    });
  });

  it("repairs the selected provider by overwriting its corrupt encrypted metadata", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(13),
    );
    await service.setSecret("ai.image", "apiKey", "stored-image-secret");
    await service.setJson("ai.image", "settings", {
      baseUrl: "https://old-image.example.test/v1",
      model: "old-image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 8000,
    });
    sqlite
      .prepare(
        "update encrypted_settings set encrypted_value=? where namespace=? and key=?",
      )
      .run("corrupt-image-envelope", "ai.image", "settings");
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { PUT } = await import("@/app/api/settings/providers/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/providers", {
        method: "PUT",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "image",
          settings: {
            baseUrl: "https://new-image.example.test/v1",
            apiKey: "",
            model: "new-image-model",
            size: "512x512",
            quality: "high",
            timeoutMs: 9000,
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(service.getJson("ai.image", "settings")).resolves.toEqual({
      baseUrl: "https://new-image.example.test/v1",
      model: "new-image-model",
      size: "512x512",
      quality: "high",
      timeoutMs: 9000,
    });
  });

  it("treats an explicit blank save API key as absent and preserves the stored key", async () => {
    const database = { marker: "database" };
    const service = {
      saveTextProvider: vi.fn().mockResolvedValue({
        baseUrl: "https://text.example.test/v1",
        model: "text-model",
        temperature: 0.4,
        maxOutputTokens: 2000,
        timeoutMs: 6000,
        hasApiKey: true,
      }),
    };
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { PUT } = await import("@/app/api/settings/providers/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/providers", {
        method: "PUT",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://text.example.test/v1",
            apiKey: "",
            model: "text-model",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(service.saveTextProvider).toHaveBeenCalledWith({
      baseUrl: "https://text.example.test/v1",
      apiKey: undefined,
      model: "text-model",
      temperature: 0.4,
      maxOutputTokens: 2000,
      timeoutMs: 6000,
    });
    expect(JSON.stringify(await response.json())).not.toContain(
      "stored-text-secret",
    );
  });

  it("saves API keys separately from encrypted provider JSON and omits them from responses", async () => {
    const database = { marker: "database" };
    const service = {
      saveTextProvider: vi.fn().mockResolvedValue({
        baseUrl: "https://text.example.test/v1",
        model: "text-model",
        temperature: 0.4,
        maxOutputTokens: 2000,
        timeoutMs: 6000,
        hasApiKey: true,
      }),
    };
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { PUT } = await import("@/app/api/settings/providers/route");
    const response = await PUT(
      new Request("http://localhost/api/settings/providers", {
        method: "PUT",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://text.example.test/v1",
            apiKey: "new-text-secret",
            model: "text-model",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );
    const body = await response.json();

    expect(service.saveTextProvider).toHaveBeenCalledWith({
      baseUrl: "https://text.example.test/v1",
      apiKey: "new-text-secret",
      model: "text-model",
      temperature: 0.4,
      maxOutputTokens: 2000,
      timeoutMs: 6000,
    });
    expect(JSON.stringify(body)).not.toContain("new-text-secret");
    expect(body).toMatchObject({
      kind: "text",
      settings: { hasApiKey: true, model: "text-model" },
    });
  });

  it("tests image settings without reading corrupt text provider metadata", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();
    cleanups.push(() => {
      cleanup();
    });
    const service = createSettingsService(
      database,
      new Uint8Array(32).fill(14),
    );
    await service.setJson("ai.text", "settings", {
      baseUrl: "https://text.example.test/v1",
      model: "text-model",
      temperature: 0.3,
      maxOutputTokens: 1400,
      timeoutMs: 5000,
    });
    sqlite
      .prepare(
        "update encrypted_settings set encrypted_value=? where namespace=? and key=?",
      )
      .run("corrupt-text-envelope", "ai.text", "settings");
    await service.setSecret("ai.image", "apiKey", "stored-image-secret");
    const totalChangesBefore = (
      sqlite.prepare("select total_changes() as count").get() as {
        count: number;
      }
    ).count;
    const setSecret = vi.spyOn(service, "setSecret");
    const setJson = vi.spyOn(service, "setJson");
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
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));
    vi.doMock("@/modules/settings/provider-test", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-test")
      >("@/modules/settings/provider-test");
      return { ...actual, testImageProvider };
    });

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
          kind: "image",
          settings: {
            baseUrl: "https://image.example.test/v1",
            apiKey: "",
            model: "unsaved-image-model",
            size: "256x256",
            quality: "standard",
            timeoutMs: 5000,
          },
        }),
      }),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody).toEqual(imageResult);
    expect(JSON.stringify(responseBody)).not.toContain("stored-image-secret");
    expect(testImageProvider).toHaveBeenCalledWith({
      baseUrl: "https://image.example.test/v1",
      apiKey: "stored-image-secret",
      model: "unsaved-image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 5000,
    });
    expect(setSecret).not.toHaveBeenCalled();
    expect(setJson).not.toHaveBeenCalled();
    expect(
      (
        sqlite.prepare("select total_changes() as count").get() as {
          count: number;
        }
      ).count,
    ).toBe(totalChangesBefore);
  });

  it("tests with a stored key and never persists probe settings or image output", async () => {
    const database = { marker: "database" };
    const service = {
      getSecret: vi.fn().mockResolvedValue("stored-image-secret"),
      getJson: vi.fn(),
      setSecret: vi.fn(),
      setJson: vi.fn(),
    };
    const createMachineSettingsService = vi.fn().mockResolvedValue(service);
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
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService,
    }));
    vi.doMock("@/modules/settings/provider-test", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-test")
      >("@/modules/settings/provider-test");
      return { ...actual, testImageProvider };
    });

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
          kind: "image",
          settings: {
            baseUrl: "https://image.example.test/v1",
            apiKey: "",
            model: "unsaved-image-model",
            size: "256x256",
            quality: "standard",
            timeoutMs: 5000,
          },
        }),
      }),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody).toEqual(imageResult);
    expect(JSON.stringify(responseBody)).not.toContain("stored-image-secret");
    expect(testImageProvider).toHaveBeenCalledWith({
      baseUrl: "https://image.example.test/v1",
      apiKey: "stored-image-secret",
      model: "unsaved-image-model",
      size: "256x256",
      quality: "standard",
      timeoutMs: 5000,
    });
    expect(service.getJson).not.toHaveBeenCalled();
    expect(service.setSecret).not.toHaveBeenCalled();
    expect(service.setJson).not.toHaveBeenCalled();
  });

  it("tests current unsaved text settings with the posted API key", async () => {
    const database = { marker: "database" };
    const service = {
      getSecret: vi.fn().mockResolvedValue("stored-text-secret"),
      getJson: vi.fn(),
      setSecret: vi.fn(),
      setJson: vi.fn(),
    };
    const textResult = {
      ok: true as const,
      kind: "text" as const,
      model: "actual-text-model",
      latencyMs: 120,
      preview: { text: "连接成功", truncated: false },
    };
    const testTextProvider = vi.fn().mockResolvedValue(textResult);
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));
    vi.doMock("@/modules/settings/provider-test", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-test")
      >("@/modules/settings/provider-test");
      return { ...actual, testTextProvider };
    });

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
            baseUrl: "https://posted-text.example.test/v1",
            apiKey: "posted-text-secret",
            model: "unsaved-text-model",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody).toEqual(textResult);
    expect(JSON.stringify(responseBody)).not.toContain("posted-text-secret");
    expect(JSON.stringify(responseBody)).not.toContain("stored-text-secret");
    expect(testTextProvider).toHaveBeenCalledWith({
      baseUrl: "https://posted-text.example.test/v1",
      apiKey: "posted-text-secret",
      model: "unsaved-text-model",
      temperature: 0.4,
      maxOutputTokens: 2000,
      timeoutMs: 6000,
    });
    expect(service.getSecret).not.toHaveBeenCalled();
    expect(service.getJson).not.toHaveBeenCalled();
    expect(service.setSecret).not.toHaveBeenCalled();
    expect(service.setJson).not.toHaveBeenCalled();
  });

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

  it("lists current unsaved text models with the posted API key", async () => {
    const database = { marker: "database" };
    const service = {
      getSecret: vi.fn().mockResolvedValue("stored-text-secret"),
      getJson: vi.fn(),
      setSecret: vi.fn(),
      setJson: vi.fn(),
    };
    const modelListResult = {
      ok: true as const,
      kind: "text" as const,
      latencyMs: 80,
      models: [
        { id: "gpt-5.5", ownedBy: "openai" },
        { id: "qwen-plus" },
      ],
    };
    const listProviderModels = vi.fn().mockResolvedValue(modelListResult);
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));
    vi.doMock("@/modules/settings/provider-model-list", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-model-list")
      >("@/modules/settings/provider-model-list");
      return { ...actual, listProviderModels };
    });

    const { POST } = await import("@/app/api/settings/providers/models/route");
    const response = await POST(
      new Request("http://localhost/api/settings/providers/models", {
        method: "POST",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://posted-text.example.test/v1",
            apiKey: "posted-text-secret",
            model: "",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody).toEqual(modelListResult);
    expect(JSON.stringify(responseBody)).not.toContain("posted-text-secret");
    expect(JSON.stringify(responseBody)).not.toContain("stored-text-secret");
    expect(listProviderModels).toHaveBeenCalledWith({
      kind: "text",
      baseUrl: "https://posted-text.example.test/v1",
      apiKey: "posted-text-secret",
      timeoutMs: 6000,
    });
    expect(service.getSecret).not.toHaveBeenCalled();
    expect(service.getJson).not.toHaveBeenCalled();
    expect(service.setSecret).not.toHaveBeenCalled();
    expect(service.setJson).not.toHaveBeenCalled();
  });

  it("lists image models using the stored encrypted API key when omitted", async () => {
    const database = { marker: "database" };
    const service = {
      getSecret: vi.fn().mockResolvedValue("stored-image-secret"),
      getJson: vi.fn(),
      setSecret: vi.fn(),
      setJson: vi.fn(),
    };
    const modelListResult = {
      ok: true as const,
      kind: "image" as const,
      latencyMs: 90,
      models: [{ id: "gpt-image-1", ownedBy: "openai" }],
    };
    const listProviderModels = vi.fn().mockResolvedValue(modelListResult);
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));
    vi.doMock("@/modules/settings/provider-model-list", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-model-list")
      >("@/modules/settings/provider-model-list");
      return { ...actual, listProviderModels };
    });

    const { POST } = await import("@/app/api/settings/providers/models/route");
    const response = await POST(
      new Request("http://localhost/api/settings/providers/models", {
        method: "POST",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "image",
          settings: {
            baseUrl: "https://image.example.test/v1",
            apiKey: "",
            model: "",
            size: "1536x1024",
            quality: "high",
            timeoutMs: 7000,
          },
        }),
      }),
    );
    const responseBody = await response.json();

    expect(response.status).toBe(200);
    expect(responseBody).toEqual(modelListResult);
    expect(JSON.stringify(responseBody)).not.toContain("stored-image-secret");
    expect(service.getSecret).toHaveBeenCalledWith("ai.image", "apiKey");
    expect(listProviderModels).toHaveBeenCalledWith({
      kind: "image",
      baseUrl: "https://image.example.test/v1",
      apiKey: "stored-image-secret",
      timeoutMs: 7000,
    });
    expect(service.getJson).not.toHaveBeenCalled();
    expect(service.setSecret).not.toHaveBeenCalled();
    expect(service.setJson).not.toHaveBeenCalled();
  });

  it("returns INVALID_SETTINGS when no posted or stored API key is available for model listing", async () => {
    const database = { marker: "database" };
    const service = { getSecret: vi.fn().mockResolvedValue(undefined) };
    const listProviderModels = vi.fn();
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));
    vi.doMock("@/modules/settings/provider-model-list", async () => {
      const actual = await vi.importActual<
        typeof import("@/modules/settings/provider-model-list")
      >("@/modules/settings/provider-model-list");
      return { ...actual, listProviderModels };
    });

    const { POST } = await import("@/app/api/settings/providers/models/route");
    const response = await POST(
      new Request("http://localhost/api/settings/providers/models", {
        method: "POST",
        headers: {
          host: "localhost",
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "text",
          settings: {
            baseUrl: "https://text.example.test/v1",
            apiKey: "",
            model: "typed-text-model",
            temperature: 0.4,
            maxOutputTokens: 2000,
            timeoutMs: 6000,
          },
        }),
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_SETTINGS",
    });
    expect(service.getSecret).toHaveBeenCalledWith("ai.text", "apiKey");
    expect(listProviderModels).not.toHaveBeenCalled();
  });

  it("returns a JSON failure for invalid model-list route bodies", async () => {
    const database = { marker: "database" };
    const service = { getSecret: vi.fn().mockResolvedValue("stored-secret") };
    vi.resetModules();
    vi.doMock("@/modules/auth/server-context", () => ({
      createServerAuthContext: vi.fn().mockResolvedValue({ database }),
    }));
    vi.doMock("@/modules/settings/bootstrap", () => ({
      createMachineSettingsService: vi.fn().mockResolvedValue(service),
    }));

    const { POST } = await import("@/app/api/settings/providers/models/route");
    const response = await POST(
      new Request("http://localhost/api/settings/providers/models", {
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
            model: "typed-text-model",
            timeoutMs: 6000,
          },
        }),
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      kind: "text",
      code: "INVALID_SETTINGS",
    });
  });

});
