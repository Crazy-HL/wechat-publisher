import { createHash } from "node:crypto";
import { chmod, lstat, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import {
  acquireApplicationLock,
  applicationLockIsOwnedBy,
  isApplicationProcessAlive,
  releaseApplicationLockAndRemoveOwnedQuarantine,
  type ApplicationLock,
  type ApplicationLockOwner,
} from "../../src/modules/auth/application-lock";
import { e2eRuntimeRoot } from "./runtime";

export const e2eSuiteTokenEnvironmentVariable =
  "WECHAT_PUBLISHER_E2E_SUITE_TOKEN";

export type E2ESuiteOwnershipOptions = {
  lockRoot?: string;
  processId?: number;
};

export type E2ESuiteOwnership = {
  readonly lockPath: string;
  readonly ownerToken: string;
  readonly runtimeRoot: string;
  assertOwned(): Promise<void>;
  resetRuntime(): Promise<void>;
  release(): Promise<void>;
};

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return false;
    throw error;
  }
}

async function makeTreeOwnerWritable(path: string): Promise<void> {
  if (!(await pathExists(path))) return;
  const details = await lstat(path);
  if (details.isSymbolicLink()) return;
  if (details.isDirectory()) {
    await chmod(path, 0o700);
    const entries = await readdir(path);
    await Promise.all(
      entries.map((entry) => makeTreeOwnerWritable(join(path, entry))),
    );
    return;
  }
  await chmod(path, 0o600);
}

async function removeRuntimeTree(path: string): Promise<void> {
  await makeTreeOwnerWritable(path);
  await rm(path, { recursive: true, force: true });
}

function defaultLockRoot(): string {
  return join(tmpdir(), "wechat-publisher-e2e-suite-locks");
}

function isApplicationLockOwner(value: unknown): value is ApplicationLockOwner {
  if (typeof value !== "object" || value === null) return false;
  const owner = value as Partial<ApplicationLockOwner>;
  return (
    owner.version === 1 &&
    typeof owner.token === "string" &&
    /^[A-Za-z0-9_-]{8,128}$/.test(owner.token) &&
    typeof owner.pid === "number" &&
    Number.isSafeInteger(owner.pid) &&
    owner.pid > 0
  );
}

async function garbageCollectStaleE2ETombstones(
  lockPath: string,
  ownerToken: string,
): Promise<void> {
  if (!(await applicationLockIsOwnedBy(lockPath, ownerToken))) {
    throw new Error("Isolated E2E suite ownership was lost");
  }
  const prefix = `.${basename(lockPath)}.quarantine.owner-`;
  let entries: string[];
  try {
    entries = await readdir(dirname(lockPath));
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return;
    throw error;
  }
  for (const entry of entries) {
    if (!entry.startsWith(prefix)) continue;
    const tombstonePath = join(dirname(lockPath), entry);
    let owner: unknown;
    try {
      owner = JSON.parse(
        await readFile(join(tombstonePath, "owner.json"), "utf8"),
      );
    } catch {
      continue;
    }
    if (
      isApplicationLockOwner(owner) &&
      entry === `${prefix}${owner.token}` &&
      !isApplicationProcessAlive(owner.pid)
    ) {
      await rm(tombstonePath, { recursive: true, force: true });
    }
  }
  if (!(await applicationLockIsOwnedBy(lockPath, ownerToken))) {
    throw new Error("Isolated E2E suite ownership was lost");
  }
}

export function e2eSuiteLockPath(
  checkoutRoot = process.cwd(),
  lockRoot = defaultLockRoot(),
): string {
  const checkoutIdentity = createHash("sha256")
    .update(resolve(checkoutRoot))
    .digest("hex")
    .slice(0, 24);
  return join(lockRoot, checkoutIdentity, "suite.lock");
}

function createOwnership(
  checkoutRoot: string,
  lockPath: string,
  lock: ApplicationLock,
): E2ESuiteOwnership {
  const runtimeRoot = e2eRuntimeRoot(checkoutRoot);
  let released = false;
  let releasePromise: Promise<void> | undefined;

  async function assertOwned() {
    if (
      released ||
      !(await applicationLockIsOwnedBy(lockPath, lock.ownerToken))
    ) {
      throw new Error("Isolated E2E suite ownership was lost");
    }
  }

  return {
    lockPath,
    ownerToken: lock.ownerToken,
    runtimeRoot,
    assertOwned,
    async resetRuntime() {
      await assertOwned();
      await removeRuntimeTree(runtimeRoot);
      await assertOwned();
    },
    release() {
      releasePromise ??= (async () => {
        if (released) return;
        if (
          !(await releaseApplicationLockAndRemoveOwnedQuarantine(
            lockPath,
            lock.ownerToken,
          ))
        ) {
          throw new Error(
            "Isolated E2E suite ownership was lost before release",
          );
        }
        released = true;
      })();
      return releasePromise;
    },
  };
}

export async function acquireE2ESuiteOwnership(
  checkoutRoot = process.cwd(),
  options: E2ESuiteOwnershipOptions = {},
): Promise<E2ESuiteOwnership> {
  const lockPath = e2eSuiteLockPath(checkoutRoot, options.lockRoot);
  try {
    const lock = await acquireApplicationLock(
      lockPath,
      options.processId ?? process.pid,
    );
    try {
      await garbageCollectStaleE2ETombstones(lockPath, lock.ownerToken);
      return createOwnership(checkoutRoot, lockPath, lock);
    } catch (error) {
      await releaseApplicationLockAndRemoveOwnedQuarantine(
        lockPath,
        lock.ownerToken,
      );
      throw error;
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Application is already running"
    ) {
      throw new Error("An isolated E2E suite is already running");
    }
    throw error;
  }
}

export async function assertE2ESuiteOwnership(
  checkoutRoot: string,
  ownerToken: string | undefined,
  lockRoot?: string,
): Promise<void> {
  if (
    !ownerToken ||
    !(await applicationLockIsOwnedBy(
      e2eSuiteLockPath(checkoutRoot, lockRoot),
      ownerToken,
    ))
  ) {
    throw new Error("Isolated E2E server requires active suite ownership");
  }
}
