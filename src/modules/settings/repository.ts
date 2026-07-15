import { randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";

export type EncryptedSettingValue = {
  encryptedValue: string;
};

export function createSettingsRepository(database: AppDatabase) {
  return {
    async get(
      namespace: string,
      key: string,
    ): Promise<EncryptedSettingValue | undefined> {
      return database.sqlite
        .prepare(
          `select encrypted_value as encryptedValue
           from encrypted_settings
           where namespace = ? and key = ?`,
        )
        .get(namespace, key) as EncryptedSettingValue | undefined;
    },

    async upsert(
      namespace: string,
      key: string,
      encryptedValue: string,
    ): Promise<void> {
      database.sqlite
        .prepare(
          `insert into encrypted_settings (
             id, namespace, key, encrypted_value, updated_at
           ) values (?, ?, ?, ?, ?)
           on conflict(namespace, key) do update set
             encrypted_value = excluded.encrypted_value,
             updated_at = excluded.updated_at`,
        )
        .run(randomUUID(), namespace, key, encryptedValue, Date.now());
    },
  };
}

export type SettingsRepository = ReturnType<typeof createSettingsRepository>;
