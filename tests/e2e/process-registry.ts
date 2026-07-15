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
  startedAt: string;
};

type RegistryRecord = RegisteredE2EProcess & {
  version: 2;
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
  return Number.isSafeInteger(value) && Number(value) > 1;
}

function validStartedAt(value: unknown): value is string {
  return typeof value === "string" && value.length >= 8 && value.length <= 128;
}

function isRegistryRecord(
  value: unknown,
  suiteToken: string,
): value is RegistryRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<RegistryRecord>;
  return (
    record.version === 2 &&
    record.suiteToken === suiteToken &&
    validProcessId(record.pid) &&
    validProcessId(record.processGroupId) &&
    validStartedAt(record.startedAt)
  );
}

export function readE2EProcessIdentity(
  pid: number,
): RegisteredE2EProcess | undefined {
  if (!validProcessId(pid) || process.platform === "win32") return undefined;
  const result = spawnSync(
    "ps",
    ["-o", "pid=,pgid=,stat=,lstart=", "-p", String(pid)],
    { encoding: "utf8" },
  );
  if (result.status !== 0) return undefined;
  const match = result.stdout.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/);
  if (!match) return undefined;
  const [, observedPidValue, processGroupIdValue, state, startedAtValue] =
    match;
  const observedPid = Number(observedPidValue);
  const processGroupId = Number(processGroupIdValue);
  if (
    observedPid !== pid ||
    !validProcessId(processGroupId) ||
    state.startsWith("Z")
  ) {
    return undefined;
  }
  return {
    pid: observedPid,
    processGroupId,
    startedAt: startedAtValue.trim().replace(/\s+/g, " "),
  };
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

function publishE2EProcessRegistration(options: {
  registryDirectory: string;
  suiteToken: string;
  identity: RegisteredE2EProcess;
}): E2EProcessRegistration {
  if (!validToken(options.suiteToken))
    throw new Error("Invalid E2E suite token");
  mkdirSync(options.registryDirectory, { recursive: true, mode: 0o700 });
  const identifier = randomBytes(16).toString("hex");
  const temporaryPath = join(options.registryDirectory, `.${identifier}.tmp`);
  const recordPath = join(options.registryDirectory, `${identifier}.json`);
  const record: RegistryRecord = {
    version: 2,
    suiteToken: options.suiteToken,
    ...options.identity,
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

export function registerCurrentE2EProcess(options: {
  registryDirectory: string;
  suiteToken: string;
}): E2EProcessRegistration {
  const identity = readE2EProcessIdentity(process.pid);
  if (!identity) {
    throw new Error("Unable to capture current E2E process identity");
  }
  return publishE2EProcessRegistration({ ...options, identity });
}

export function registerCurrentE2EProcessFromEnvironment(): E2EProcessRegistration {
  const registryDirectory = process.env[e2eProcessRegistryEnvironmentVariable];
  const suiteToken = process.env[e2eSuiteTokenEnvironmentVariable];
  if (!registryDirectory || !suiteToken) {
    throw new Error("Missing E2E process registry environment");
  }
  return registerCurrentE2EProcess({ registryDirectory, suiteToken });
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
      const liveIdentity = readE2EProcessIdentity(value.pid);
      if (
        !liveIdentity ||
        liveIdentity.processGroupId !== value.processGroupId ||
        liveIdentity.startedAt !== value.startedAt
      ) {
        continue;
      }
      processes.push(liveIdentity);
    } catch {
      // A concurrent unregister or malformed record is not ownership evidence.
    }
  }
  return processes;
}
