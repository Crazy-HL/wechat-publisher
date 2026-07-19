import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { createRuntimePaths } from "../runtime/paths";

const ownerFileName = "owner.json";
const ownerDirectoryMode = 0o700;
const ownerFileMode = 0o600;
const operationRetryLimit = 50;
const execFileAsync = promisify(execFile);

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function isMissing(error: unknown): boolean {
  return hasErrorCode(error, "ENOENT");
}

function isRenameConflict(error: unknown): boolean {
  return (
    hasErrorCode(error, "EEXIST") ||
    hasErrorCode(error, "ENOTEMPTY") ||
    hasErrorCode(error, "EISDIR") ||
    hasErrorCode(error, "ENOTDIR")
  );
}

function validateProcessId(pid: number): void {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    throw new Error("Invalid application lock process ID");
  }
}

function isOwner(value: unknown): value is ApplicationLockOwner {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Partial<ApplicationLockOwner>;
  return (
    record.version === 2 &&
    typeof record.token === "string" &&
    /^[A-Za-z0-9_-]{8,128}$/.test(record.token) &&
    typeof record.pid === "number" &&
    Number.isSafeInteger(record.pid) &&
    record.pid > 0 &&
    typeof record.processIdentity === "string" &&
    /^[\x20-\x7e]{8,512}$/.test(record.processIdentity)
  );
}

function ownerFilePath(path: string): string {
  return join(path, ownerFileName);
}

function candidatePath(path: string, token: string): string {
  return join(dirname(path), `.${basename(path)}.acquire.${token}`);
}

function quarantinePath(path: string, identity: string): string {
  return join(dirname(path), `.${basename(path)}.quarantine.${identity}`);
}

export function applicationLockPath(
  cwd = process.cwd(),
  environment: Record<string, string | undefined> = process.env,
): string {
  return createRuntimePaths({ cwd, environment }).applicationLockPath;
}

export type ApplicationLockOwner = {
  version: 2;
  token: string;
  pid: number;
  processIdentity: string;
};

type ObservedApplicationLock = {
  identity: string;
  owner?: ApplicationLockOwner;
};

export type ApplicationLock = {
  readonly ownerToken: string;
  readonly processId: number;
  transferToProcess(pid: number): Promise<void>;
  release(): Promise<void>;
};

export function isApplicationProcessAlive(pid: number): boolean {
  validateProcessId(pid);
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "EPERM")) {
      return true;
    }
    if (hasErrorCode(error, "ESRCH")) {
      return false;
    }
    throw error;
  }
}

async function readLinuxProcessIdentity(pid: number): Promise<string> {
  const [bootId, stat] = await Promise.all([
    readFile("/proc/sys/kernel/random/boot_id", "utf8"),
    readFile(`/proc/${pid}/stat`, "utf8"),
  ]);
  const commandEnd = stat.lastIndexOf(")");
  if (commandEnd < 0) {
    throw new Error("Invalid Linux process metadata");
  }
  const fieldsAfterCommand = stat.slice(commandEnd + 1).trim().split(/\s+/);
  const startTicks = fieldsAfterCommand[19];
  if (!startTicks || !/^\d+$/.test(startTicks)) {
    throw new Error("Invalid Linux process start identity");
  }
  return `linux:${bootId.trim()}:${startTicks}`;
}

async function readDarwinProcessIdentity(pid: number): Promise<string> {
  const { stdout } = await execFileAsync(
    "/bin/ps",
    ["-o", "lstart=", "-p", String(pid)],
    {
      encoding: "utf8",
      env: { ...process.env, LANG: "C", LC_ALL: "C" },
    },
  );
  const startedAt = stdout.trim().replace(/\s+/g, " ");
  if (!startedAt) {
    throw new Error("Application process is not running");
  }
  return `darwin:${startedAt}`;
}

export async function readApplicationProcessIdentity(
  pid: number,
): Promise<string> {
  validateProcessId(pid);
  if (!isApplicationProcessAlive(pid)) {
    throw new Error("Application process is not running");
  }

  if (process.platform === "linux") {
    return readLinuxProcessIdentity(pid);
  }
  if (process.platform === "darwin") {
    return readDarwinProcessIdentity(pid);
  }
  throw new Error(`Unsupported application lock platform: ${process.platform}`);
}

async function applicationProcessMatches(
  owner: ApplicationLockOwner,
): Promise<boolean> {
  if (!isApplicationProcessAlive(owner.pid)) {
    return false;
  }
  try {
    return (
      (await readApplicationProcessIdentity(owner.pid)) === owner.processIdentity
    );
  } catch (error) {
    if (!isApplicationProcessAlive(owner.pid)) {
      return false;
    }
    throw error;
  }
}

async function writeOwnerFile(
  path: string,
  owner: ApplicationLockOwner,
): Promise<void> {
  const file = await open(path, "wx", ownerFileMode);
  try {
    await file.writeFile(`${JSON.stringify(owner)}\n`);
    await file.sync();
  } finally {
    await file.close();
  }
  await chmod(path, ownerFileMode);
}

async function prepareCandidate(
  path: string,
  owner: ApplicationLockOwner,
): Promise<string> {
  const preparedPath = candidatePath(path, owner.token);
  await mkdir(preparedPath, { mode: ownerDirectoryMode });
  try {
    await writeOwnerFile(ownerFilePath(preparedPath), owner);
    return preparedPath;
  } catch (error) {
    await rm(preparedPath, { recursive: true, force: true });
    throw error;
  }
}

async function observeApplicationLock(
  path: string,
): Promise<ObservedApplicationLock | undefined> {
  let details;
  try {
    details = await lstat(path, { bigint: true });
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  }

  const fileIdentity = `inode-${details.dev.toString()}-${details.ino.toString()}`;
  if (!details.isDirectory()) {
    return { identity: fileIdentity };
  }

  try {
    const value: unknown = JSON.parse(
      await readFile(ownerFilePath(path), "utf8"),
    );
    if (isOwner(value)) {
      return { identity: `owner-${value.token}`, owner: value };
    }
  } catch (error) {
    if (!isMissing(error) && !hasErrorCode(error, "ENOTDIR")) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
    }
  }

  return { identity: fileIdentity };
}

function sameObservation(
  actual: ObservedApplicationLock | undefined,
  expected: ObservedApplicationLock,
): boolean {
  return actual?.identity === expected.identity;
}

async function quarantineObservedApplicationLock(
  path: string,
  observed: ObservedApplicationLock,
): Promise<boolean> {
  const quarantinedPath = quarantinePath(path, observed.identity);
  try {
    await rename(path, quarantinedPath);
  } catch (error) {
    if (isMissing(error) || isRenameConflict(error)) {
      return false;
    }
    throw error;
  }

  const quarantined = await observeApplicationLock(quarantinedPath);
  if (!sameObservation(quarantined, observed)) {
    throw new Error("Application lock ownership changed during quarantine");
  }

  // The token-specific quarantine is retained as a tombstone. A delayed
  // cleanup that observed this owner can therefore never rename a successor
  // into the same quarantine pathname.
  return true;
}

export async function reclaimStaleApplicationLock(
  path: string,
  expectedOwner: ApplicationLockOwner,
): Promise<boolean> {
  if (await applicationProcessMatches(expectedOwner)) {
    return false;
  }

  const observed = await observeApplicationLock(path);
  if (
    !observed?.owner ||
    observed.owner.token !== expectedOwner.token ||
    observed.owner.pid !== expectedOwner.pid ||
    observed.owner.processIdentity !== expectedOwner.processIdentity
  ) {
    return false;
  }

  return quarantineObservedApplicationLock(path, observed);
}

export async function applicationLockIsOwnedBy(
  path: string,
  ownerToken: string,
): Promise<boolean> {
  const observed = await observeApplicationLock(path);
  if (!observed?.owner || observed.owner.token !== ownerToken) {
    return false;
  }
  return applicationProcessMatches(observed.owner);
}

export async function probeApplicationLock(path: string): Promise<boolean> {
  for (let attempt = 0; attempt < operationRetryLimit; attempt += 1) {
    const observed = await observeApplicationLock(path);
    if (!observed) {
      return false;
    }

    if (observed.owner) {
      if (await applicationProcessMatches(observed.owner)) {
        return true;
      }
      await reclaimStaleApplicationLock(path, observed.owner);
    } else {
      await quarantineObservedApplicationLock(path, observed);
    }
  }

  throw new Error("Unable to determine application lock state");
}

async function updateApplicationLockProcess(
  path: string,
  ownerToken: string,
  pid: number,
): Promise<boolean> {
  validateProcessId(pid);
  const processIdentity = await readApplicationProcessIdentity(pid);
  const observed = await observeApplicationLock(path);
  if (!observed?.owner || observed.owner.token !== ownerToken) {
    return false;
  }

  const nextOwner: ApplicationLockOwner = {
    version: 2,
    token: ownerToken,
    pid,
    processIdentity,
  };
  const temporaryPath = join(
    path,
    `.${ownerFileName}.${ownerToken}.${randomBytes(8).toString("hex")}.tmp`,
  );

  try {
    await writeOwnerFile(temporaryPath, nextOwner);
    const current = await observeApplicationLock(path);
    if (!current?.owner || current.owner.token !== ownerToken) {
      return false;
    }
    await rename(temporaryPath, ownerFilePath(path));
    await chmod(ownerFilePath(path), ownerFileMode);
    return true;
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export async function releaseApplicationLock(
  path: string,
  ownerToken: string,
): Promise<boolean> {
  const observed = await observeApplicationLock(path);
  if (!observed?.owner || observed.owner.token !== ownerToken) {
    return false;
  }
  return quarantineObservedApplicationLock(path, observed);
}

function createApplicationLockHandle(
  path: string,
  owner: ApplicationLockOwner,
): ApplicationLock {
  let currentProcessId = owner.pid;
  let released = false;

  return {
    ownerToken: owner.token,
    get processId() {
      return currentProcessId;
    },
    async transferToProcess(pid: number) {
      if (released) {
        throw new Error("Application lock has already been released");
      }
      if (!(await updateApplicationLockProcess(path, owner.token, pid))) {
        throw new Error("Application lock is no longer owned by this process");
      }
      currentProcessId = pid;
    },
    async release() {
      if (released) {
        return;
      }
      await releaseApplicationLock(path, owner.token);
      released = true;
    },
  };
}

export async function acquireApplicationLock(
  path: string,
  pid = process.pid,
): Promise<ApplicationLock> {
  validateProcessId(pid);
  await mkdir(dirname(path), { recursive: true });
  const processIdentity = await readApplicationProcessIdentity(pid);

  const owner: ApplicationLockOwner = {
    version: 2,
    token: randomBytes(16).toString("hex"),
    pid,
    processIdentity,
  };
  const preparedPath = await prepareCandidate(path, owner);
  let acquired = false;

  try {
    for (let attempt = 0; attempt < operationRetryLimit; attempt += 1) {
      try {
        await rename(preparedPath, path);
        acquired = true;
        return createApplicationLockHandle(path, owner);
      } catch (error) {
        const observed = await observeApplicationLock(path);
        if (!observed) {
          if (isRenameConflict(error) || isMissing(error)) {
            continue;
          }
          throw error;
        }

        if (observed.owner) {
          if (await applicationProcessMatches(observed.owner)) {
            throw new Error("Application is already running");
          }
          await reclaimStaleApplicationLock(path, observed.owner);
        } else {
          await quarantineObservedApplicationLock(path, observed);
        }
      }
    }

    throw new Error("Unable to acquire application lock");
  } finally {
    if (!acquired) {
      await rm(preparedPath, { recursive: true, force: true });
    }
  }
}
