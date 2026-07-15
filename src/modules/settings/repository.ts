import { randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";

export type EncryptedSettingValue = {
  encryptedValue: string;
};

export type EncryptedSettingWrite = {
  namespace: string;
  key: string;
  encryptedValue: string;
};

export function createSettingsRepository(database: AppDatabase) {
  const upsertStatement = database.sqlite.prepare(
    `insert into encrypted_settings (
       id, namespace, key, encrypted_value, updated_at
     ) values (?, ?, ?, ?, ?)
     on conflict(namespace, key) do update set
       encrypted_value = excluded.encrypted_value,
       updated_at = excluded.updated_at`,
  );

  function runUpsert(write: EncryptedSettingWrite): void {
    upsertStatement.run(
      randomUUID(),
      write.namespace,
      write.key,
      write.encryptedValue,
      Date.now(),
    );
  }

  const upsertTransaction = database.sqlite.transaction(
    (writes: EncryptedSettingWrite[]) => {
      for (const write of writes) {
        runUpsert(write);
      }
    },
  );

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
      runUpsert({ namespace, key, encryptedValue });
    },

    async upsertManyAtomic(writes: EncryptedSettingWrite[]): Promise<void> {
      upsertTransaction(writes);
    },
  };
}

export type SettingsRepository = ReturnType<typeof createSettingsRepository>;
