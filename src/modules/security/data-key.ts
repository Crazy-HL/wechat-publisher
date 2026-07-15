import type { AppDatabase } from "../db/client";
import { createAdminRepository } from "../auth/repository";
import { unwrapDataKey } from "./crypto";
import { loadOrCreateMachineKey } from "./machine-key";

export async function loadApplicationDataKey(
  database: AppDatabase,
  machineKeyPath: string,
): Promise<Uint8Array> {
  const administrator = await createAdminRepository(database).getOnly();
  if (!administrator) {
    throw new Error("Administrator is not configured");
  }

  const machineKey = await loadOrCreateMachineKey(machineKeyPath);
  return unwrapDataKey(administrator.machineWrappedDataKey, machineKey);
}
