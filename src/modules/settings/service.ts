import type { AppDatabase } from "../db/client";
import { decryptSecret, encryptSecret } from "../security/crypto";
import { createSettingsRepository } from "./repository";

export function createSettingsService(
  database: AppDatabase,
  dataKey: Uint8Array,
) {
  const repository = createSettingsRepository(database);

  return {
    async setSecret(
      namespace: string,
      key: string,
      value: string,
    ): Promise<void> {
      const encryptedValue = await encryptSecret(value, dataKey);
      await repository.upsert(namespace, key, encryptedValue);
    },

    async getSecret(namespace: string, key: string): Promise<string | null> {
      const stored = await repository.get(namespace, key);
      return stored
        ? decryptSecret(stored.encryptedValue, dataKey)
        : null;
    },

    async setJson(
      namespace: string,
      key: string,
      value: unknown,
    ): Promise<void> {
      const encryptedValue = await encryptSecret(
        JSON.stringify(value),
        dataKey,
      );
      await repository.upsert(namespace, key, encryptedValue);
    },

    async getJson<T>(namespace: string, key: string): Promise<T | null> {
      const stored = await repository.get(namespace, key);
      if (!stored) {
        return null;
      }
      return JSON.parse(
        await decryptSecret(stored.encryptedValue, dataKey),
      ) as T;
    },
  };
}

export type SettingsService = ReturnType<typeof createSettingsService>;
