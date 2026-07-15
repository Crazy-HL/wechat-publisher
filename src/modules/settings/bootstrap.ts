import type { AppDatabase } from "../db/client";
import { loadApplicationDataKey } from "../security/data-key";
import { createSettingsService } from "./service";

export async function createMachineSettingsService(
  database: AppDatabase,
  machineKeyPath: string,
) {
  const dataKey = await loadApplicationDataKey(database, machineKeyPath);
  return createSettingsService(database, dataKey);
}
