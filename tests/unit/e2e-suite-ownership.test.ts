import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acquireApplicationLock } from "@/modules/auth/application-lock";
import {
  acquireE2ESuiteOwnership,
  assertE2ESuiteOwnership,
  e2eSuiteLockPath,
} from "../e2e/suite-ownership";
import { e2eRuntimeRoot } from "../e2e/runtime";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function createWorkspace() {
  const workspace = await mkdtemp(join(tmpdir(), "wechat-e2e-owner-"));
  const checkout = join(workspace, "checkout");
  const lockRoot = join(workspace, "locks");
  await mkdir(checkout);
  cleanups.push(() => rm(workspace, { recursive: true, force: true }));
  return { checkout, lockRoot };
}

async function exitedProcessId(): Promise<number> {
  const child = spawn(process.execPath, ["-e", "process.exit(0)"], {
    stdio: "ignore",
  });
  await once(child, "exit");
  if (!child.pid) throw new Error("Test child did not start");
  return child.pid;
}

describe("E2E suite ownership", () => {
  it("rejects a concurrent suite without deleting the active owner's runtime", async () => {
    const { checkout, lockRoot } = await createWorkspace();
    const first = await acquireE2ESuiteOwnership(checkout, { lockRoot });
    cleanups.push(() => first.release());
    const sentinel = join(e2eRuntimeRoot(checkout), "active-owner.txt");
    await mkdir(e2eRuntimeRoot(checkout));
    await writeFile(sentinel, "owned by first suite\n");

    await expect(
      acquireE2ESuiteOwnership(checkout, { lockRoot }),
    ).rejects.toThrow(/isolated E2E suite is already running/i);
    await expect(readFile(sentinel, "utf8")).resolves.toBe(
      "owned by first suite\n",
    );
  });

  it("reclaims a stale suite lock before cleaning the stale runtime", async () => {
    const { checkout, lockRoot } = await createWorkspace();
    const lockPath = e2eSuiteLockPath(checkout, lockRoot);
    await acquireApplicationLock(lockPath, await exitedProcessId());
    const sentinel = join(e2eRuntimeRoot(checkout), "stale-owner.txt");
    await mkdir(e2eRuntimeRoot(checkout));
    await writeFile(sentinel, "stale runtime\n");

    const ownership = await acquireE2ESuiteOwnership(checkout, { lockRoot });
    cleanups.push(() => ownership.release());
    await ownership.resetRuntime();

    await expect(stat(e2eRuntimeRoot(checkout))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("removes its released quarantine and garbage-collects stale E2E tombstones without touching product locks", async () => {
    const { checkout, lockRoot } = await createWorkspace();
    const lockPath = e2eSuiteLockPath(checkout, lockRoot);
    const productLockPath = join(lockRoot, "product", "application.lock");
    const productLock = await acquireApplicationLock(productLockPath);
    await productLock.release();
    const productEntriesBefore = await readdir(dirname(productLockPath));

    await acquireApplicationLock(lockPath, await exitedProcessId());
    const first = await acquireE2ESuiteOwnership(checkout, { lockRoot });
    const entriesWhileOwned = await readdir(dirname(lockPath));
    expect(
      entriesWhileOwned.filter((entry) =>
        entry.startsWith(".suite.lock.quarantine."),
      ),
    ).toEqual([]);
    await first.release();

    for (let iteration = 0; iteration < 4; iteration += 1) {
      const ownership = await acquireE2ESuiteOwnership(checkout, { lockRoot });
      await ownership.release();
    }

    const concurrent = await acquireE2ESuiteOwnership(checkout, { lockRoot });
    await expect(
      Promise.all([concurrent.release(), concurrent.release()]),
    ).resolves.toEqual([undefined, undefined]);

    const entriesAfterRuns = await readdir(dirname(lockPath));
    expect(
      entriesAfterRuns.filter((entry) =>
        entry.startsWith(".suite.lock.quarantine."),
      ),
    ).toEqual([]);
    await expect(readdir(dirname(productLockPath))).resolves.toEqual(
      productEntriesBefore,
    );
  });

  it("requires the active owner token before a server can use the runtime", async () => {
    const { checkout, lockRoot } = await createWorkspace();
    const ownership = await acquireE2ESuiteOwnership(checkout, { lockRoot });
    cleanups.push(() => ownership.release());

    await expect(
      assertE2ESuiteOwnership(checkout, ownership.ownerToken, lockRoot),
    ).resolves.toBeUndefined();
    await expect(
      assertE2ESuiteOwnership(checkout, "different-owner-token", lockRoot),
    ).rejects.toThrow(/requires active suite ownership/i);

    await ownership.release();
    await expect(
      assertE2ESuiteOwnership(checkout, ownership.ownerToken, lockRoot),
    ).rejects.toThrow(/requires active suite ownership/i);
    await expect(stat(ownership.lockPath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
