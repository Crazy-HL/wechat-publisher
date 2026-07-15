import type { AppDatabase } from "../db/client";
import { decryptSecret, encryptSecret } from "../security/crypto";
import { createSettingsRepository } from "./repository";
import {
  imageProviderSaveSchema,
  imageProviderSettingsSchema,
  textProviderSaveSchema,
  textProviderSettingsSchema,
  type ImageProviderSaveInput,
  type TextProviderSaveInput,
} from "./schemas";

const settingsKey = "settings";
const apiKey = "apiKey";
const textNamespace = "ai.text";
const imageNamespace = "ai.image";

export function createSettingsService(
  database: AppDatabase,
  dataKey: Uint8Array,
) {
  const repository = createSettingsRepository(database);

  async function setSecret(
    namespace: string,
    key: string,
    value: string,
  ): Promise<void> {
    const encryptedValue = await encryptSecret(value, dataKey);
    await repository.upsert(namespace, key, encryptedValue);
  }

  async function getSecret(
    namespace: string,
    key: string,
  ): Promise<string | null> {
    const stored = await repository.get(namespace, key);
    return stored ? decryptSecret(stored.encryptedValue, dataKey) : null;
  }

  async function setJson(
    namespace: string,
    key: string,
    value: unknown,
  ): Promise<void> {
    const encryptedValue = await encryptSecret(JSON.stringify(value), dataKey);
    await repository.upsert(namespace, key, encryptedValue);
  }

  async function getJson<T>(
    namespace: string,
    key: string,
  ): Promise<T | null> {
    const stored = await repository.get(namespace, key);
    if (!stored) {
      return null;
    }
    return JSON.parse(
      await decryptSecret(stored.encryptedValue, dataKey),
    ) as T;
  }

  async function saveTextProvider(input: TextProviderSaveInput) {
    const candidate = textProviderSaveSchema.parse(input);
    const storedApiKey =
      candidate.apiKey ?? (await getSecret(textNamespace, apiKey));
    if (!storedApiKey) {
      throw new Error("Provider API key is required");
    }
    const parsed = textProviderSettingsSchema.parse({
      ...candidate,
      apiKey: storedApiKey,
    });
    const { apiKey: secret, ...settings } = parsed;
    const encryptedSettings = await encryptSecret(
      JSON.stringify(settings),
      dataKey,
    );
    const encryptedApiKey = candidate.apiKey
      ? await encryptSecret(secret, dataKey)
      : undefined;

    await repository.upsertManyAtomic([
      {
        namespace: textNamespace,
        key: settingsKey,
        encryptedValue: encryptedSettings,
      },
      ...(encryptedApiKey
        ? [
            {
              namespace: textNamespace,
              key: apiKey,
              encryptedValue: encryptedApiKey,
            },
          ]
        : []),
    ]);
    return { ...settings, hasApiKey: true as const };
  }

  async function saveImageProvider(input: ImageProviderSaveInput) {
    const candidate = imageProviderSaveSchema.parse(input);
    const storedApiKey =
      candidate.apiKey ?? (await getSecret(imageNamespace, apiKey));
    if (!storedApiKey) {
      throw new Error("Provider API key is required");
    }
    const parsed = imageProviderSettingsSchema.parse({
      ...candidate,
      apiKey: storedApiKey,
    });
    const { apiKey: secret, ...settings } = parsed;
    const encryptedSettings = await encryptSecret(
      JSON.stringify(settings),
      dataKey,
    );
    const encryptedApiKey = candidate.apiKey
      ? await encryptSecret(secret, dataKey)
      : undefined;

    await repository.upsertManyAtomic([
      {
        namespace: imageNamespace,
        key: settingsKey,
        encryptedValue: encryptedSettings,
      },
      ...(encryptedApiKey
        ? [
            {
              namespace: imageNamespace,
              key: apiKey,
              encryptedValue: encryptedApiKey,
            },
          ]
        : []),
    ]);
    return { ...settings, hasApiKey: true as const };
  }

  return {
    setSecret,
    getSecret,
    setJson,
    getJson,
    saveTextProvider,
    saveImageProvider,
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
