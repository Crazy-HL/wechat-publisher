import { randomBytes } from "node:crypto";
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
  nextPassword: string;
};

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
  await repository.updatePassword(administrator.id, {
    passwordHash: await hashPassword(options.nextPassword),
    keySalt: Buffer.from(nextSalt).toString("base64url"),
    wrappedDataKey: await wrapDataKey(
      dataKey,
      await deriveEncryptionKey(options.nextPassword, nextSalt),
    ),
  });
}
