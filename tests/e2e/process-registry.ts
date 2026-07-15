import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { e2eSuiteTokenEnvironmentVariable } from "./suite-ownership";

export const e2eProcessRegistryEnvironmentVariable =
  "WECHAT_PUBLISHER_E2E_PROCESS_REGISTRY";

export type RegisteredE2EProcess = {
  pid: number;
  processGroupId: number;
};

type RegistryRecord = RegisteredE2EProcess & {
  version: 1;
  suiteToken: string;
};

export type E2EProcessRegistration = {
  readonly recordPath: string;
  unregister(): void;
};

function validToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

function validProcessId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function isRegistryRecord(
  value: unknown,
  suiteToken: string,
): value is RegistryRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<RegistryRecord>;
  return (
    record.version === 1 &&
    record.suiteToken === suiteToken &&
    validProcessId(record.pid) &&
    validProcessId(record.processGroupId)
  );
}

export async function createE2EProcessRegistry(
  runtimeRoot: string,
  suiteToken: string,
): Promise<string> {
  if (!validToken(suiteToken)) throw new Error("Invalid E2E suite token");
  const registryDirectory = join(runtimeRoot, "process-registry");
  mkdirSync(registryDirectory, { recursive: true, mode: 0o700 });
  return registryDirectory;
}

export function processGroupIdFor(pid: number): number {
  if (!validProcessId(pid)) throw new Error("Invalid E2E process ID");
  if (process.platform === "win32") return pid;
  const result = spawnSync("ps", ["-o", "pgid=", "-p", String(pid)], {
    encoding: "utf8",
  });
  const processGroupId = Number(result.stdout.trim());
  if (result.status !== 0 || !validProcessId(processGroupId)) {
    throw new Error(`Unable to determine process group for PID ${pid}`);
  }
  return processGroupId;
}

export function registerE2EProcess(options: {
  registryDirectory: string;
  suiteToken: string;
  pid: number;
  processGroupId: number;
}): E2EProcessRegistration {
  if (!validToken(options.suiteToken)) throw new Error("Invalid E2E suite token");
  if (!validProcessId(options.pid) || !validProcessId(options.processGroupId)) {
    throw new Error("Invalid E2E process registry record");
  }
  mkdirSync(options.registryDirectory, { recursive: true, mode: 0o700 });
  const identifier = randomBytes(16).toString("hex");
  const temporaryPath = join(options.registryDirectory, `.${identifier}.tmp`);
  const recordPath = join(options.registryDirectory, `${identifier}.json`);
  const record: RegistryRecord = {
    version: 1,
    suiteToken: options.suiteToken,
    pid: options.pid,
    processGroupId: options.processGroupId,
  };
  writeFileSync(temporaryPath, `${JSON.stringify(record)}\n`, {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  try {
    renameSync(temporaryPath, recordPath);
  } finally {
    rmSync(temporaryPath, { force: true });
  }
  let active = true;
  return {
    recordPath,
    unregister() {
      if (!active) return;
      active = false;
      rmSync(recordPath, { force: true });
    },
  };
}

export function registerCurrentE2EProcessFromEnvironment(): E2EProcessRegistration {
  const registryDirectory = process.env[e2eProcessRegistryEnvironmentVariable];
  const suiteToken = process.env[e2eSuiteTokenEnvironmentVariable];
  if (!registryDirectory || !suiteToken) {
    throw new Error("Missing E2E process registry environment");
  }
  return registerE2EProcess({
    registryDirectory,
    suiteToken,
    pid: process.pid,
    processGroupId: processGroupIdFor(process.pid),
  });
}

export function readRegisteredE2EProcesses(
  registryDirectory: string,
  suiteToken: string,
): RegisteredE2EProcess[] {
  if (!validToken(suiteToken)) return [];
  let entries: string[];
  try {
    entries = readdirSync(registryDirectory);
  } catch {
    return [];
  }
  const processes: RegisteredE2EProcess[] = [];
  for (const entry of entries) {
    if (!/^[a-f0-9]{32}\.json$/.test(entry)) continue;
    const path = join(registryDirectory, entry);
    try {
      const details = lstatSync(path);
      if (!details.isFile() || details.isSymbolicLink()) continue;
      const value: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (!isRegistryRecord(value, suiteToken)) continue;
      processes.push({ pid: value.pid, processGroupId: value.processGroupId });
    } catch {
      // A concurrent unregister or malformed record is not ownership evidence.
    }
  }
  return processes;
}
