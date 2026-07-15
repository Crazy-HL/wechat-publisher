import { randomBytes } from "node:crypto";
import { chmod, mkdir, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { AppDatabase } from "../db/client";
import {
  deriveEncryptionKey,
  unwrapDataKey,
  wrapDataKey,
} from "../security/crypto";
import { loadOrCreateMachineKey } from "../security/machine-key";
import { hashPassword } from "./password";
import { createAdminRepository } from "./repository";

export type ResetAdministratorPasswordOptions = {
  machineKeyPath: string;
  sessionKeyPath: string;
  nextPassword: string;
};

async function prepareSessionKeyReplacement(path: string) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporaryPath = join(
    directory,
    `.${basename(path)}.${randomBytes(16).toString("hex")}.tmp`,
  );
  const nextKey = randomBytes(32);
  const file = await open(temporaryPath, "wx", 0o600);
  try {
    await file.writeFile(nextKey);
    await file.sync();
  } finally {
    await file.close();
  }
  await chmod(temporaryPath, 0o600);

  return {
    async commit() {
      await rename(temporaryPath, path);
      await chmod(path, 0o600);
    },
    async cleanup() {
      await rm(temporaryPath, { force: true });
    },
  };
}

export async function resetAdministratorPassword(
  database: AppDatabase,
  options: ResetAdministratorPasswordOptions,
): Promise<void> {
  const repository = createAdminRepository(database);
  const administrator = await repository.getOnly();
  if (!administrator) {
    throw new Error("Administrator is not configured");
  }

  const machineKey = await loadOrCreateMachineKey(options.machineKeyPath);
  const dataKey = await unwrapDataKey(
    administrator.machineWrappedDataKey,
    machineKey,
  );
  const nextSalt = randomBytes(16);
  const replacement = await prepareSessionKeyReplacement(
    options.sessionKeyPath,
  );

  try {
    await repository.updatePassword(administrator.id, {
      passwordHash: await hashPassword(options.nextPassword),
      keySalt: Buffer.from(nextSalt).toString("base64url"),
      wrappedDataKey: await wrapDataKey(
        dataKey,
        await deriveEncryptionKey(options.nextPassword, nextSalt),
      ),
    });
    await replacement.commit();
  } finally {
    await replacement.cleanup();
  }
}
