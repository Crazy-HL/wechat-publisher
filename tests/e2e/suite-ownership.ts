import { createHash } from "node:crypto";
import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  acquireApplicationLock,
  applicationLockIsOwnedBy,
  type ApplicationLock,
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
    async release() {
      if (released) return;
      await lock.release();
      released = true;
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
    return createOwnership(checkoutRoot, lockPath, lock);
  } catch (error) {
    if (error instanceof Error && error.message === "Application is already running") {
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
