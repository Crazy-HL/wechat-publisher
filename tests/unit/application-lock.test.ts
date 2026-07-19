import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireApplicationLock,
  applicationLockIsOwnedBy,
  probeApplicationLock,
  reclaimStaleApplicationLock,
  releaseApplicationLock,
  type ApplicationLockOwner,
} from "@/modules/auth/application-lock";
import * as applicationLockModule from "@/modules/auth/application-lock";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

async function createLockPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-lock-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "application.lock");
}

async function exitedProcess(): Promise<{
  pid: number;
  processIdentity: string;
}> {
  const child = spawn(
    process.execPath,
    ["-e", "process.stdout.write('ready\\n'); setInterval(() => {}, 1000)"],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  if (!child.pid || !child.stdout) {
    child.kill();
    throw new Error("Test child did not start");
  }
  await once(child.stdout, "data");
  const processIdentity = await readProcessIdentity(child.pid);
  const pid = child.pid;
  child.kill("SIGTERM");
  await once(child, "exit");
  return { pid, processIdentity };
}

async function writeOwner(
  path: string,
  owner: unknown,
): Promise<void> {
  await mkdir(path, { mode: 0o700 });
  await writeFile(join(path, "owner.json"), JSON.stringify(owner), {
    mode: 0o600,
  });
}

async function readProcessIdentity(pid: number): Promise<string> {
  const readIdentity = (
    applicationLockModule as typeof applicationLockModule & {
      readApplicationProcessIdentity?: (pid: number) => Promise<string>;
    }
  ).readApplicationProcessIdentity;
  if (!readIdentity) {
    throw new Error("readApplicationProcessIdentity is not implemented");
  }
  return readIdentity(pid);
}

async function startChildOwnedLock(path: string) {
  const lock = await acquireApplicationLock(path);
  const child = spawn(
    process.execPath,
    [
      "-e",
      "process.on('SIGTERM', () => process.exit(0)); process.stdout.write('ready\\n'); setInterval(() => {}, 1000)",
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  if (!child.pid) {
    child.kill();
    throw new Error("Test child did not start");
  }
  if (!child.stdout) {
    child.kill();
    throw new Error("Test child stdout was not captured");
  }
  await once(child.stdout, "data");
  await lock.transferToProcess(child.pid);
  return child;
}

describe("application lock", () => {
  it.runIf(process.platform === "darwin")(
    "retains ownership when macOS reports process start time in a localized format",
    async () => {
      const path = await createLockPath();
      const previousLcAll = process.env.LC_ALL;
      const previousLang = process.env.LANG;

      process.env.LC_ALL = "zh_CN.UTF-8";
      process.env.LANG = "zh_CN.UTF-8";
      try {
        const lock = await acquireApplicationLock(path);
        cleanups.push(() => lock.release());

        await expect(
          lock.transferToProcess(process.pid),
        ).resolves.toBeUndefined();
      } finally {
        if (previousLcAll === undefined) {
          delete process.env.LC_ALL;
        } else {
          process.env.LC_ALL = previousLcAll;
        }
        if (previousLang === undefined) {
          delete process.env.LANG;
        } else {
          process.env.LANG = previousLang;
        }
      }
    },
  );

  it("records a stable process identity with every acquired owner", async () => {
    const path = await createLockPath();
    const lock = await acquireApplicationLock(path);
    cleanups.push(() => lock.release());

    const record = JSON.parse(
      await readFile(join(path, "owner.json"), "utf8"),
    ) as Record<string, unknown>;

    expect(record).toEqual({
      version: 2,
      token: lock.ownerToken,
      pid: process.pid,
      processIdentity: await readProcessIdentity(process.pid),
    });
  });

  it("recognizes a live owner only when PID and process identity both match", async () => {
    const path = await createLockPath();
    await writeOwner(path, {
      version: 2,
      token: "matching-live-owner",
      pid: process.pid,
      processIdentity: await readProcessIdentity(process.pid),
    });

    await expect(probeApplicationLock(path)).resolves.toBe(true);
    await expect(acquireApplicationLock(path)).rejects.toThrow(
      "Application is already running",
    );
  });

  it("recovers when a live reused PID has a different process identity", async () => {
    const path = await createLockPath();
    await writeOwner(path, {
      version: 2,
      token: "reused-live-pid",
      pid: process.pid,
      processIdentity: "different-process-start-identity",
    });

    await expect(probeApplicationLock(path)).resolves.toBe(false);
    const successor = await acquireApplicationLock(path);
    cleanups.push(() => successor.release());
    await expect(probeApplicationLock(path)).resolves.toBe(true);
  });

  it("does not trust a legacy PID-only owner record after upgrade", async () => {
    const path = await createLockPath();
    await writeOwner(path, {
      version: 1,
      token: "legacy-live-pid",
      pid: process.pid,
    });

    await expect(probeApplicationLock(path)).resolves.toBe(false);
    const successor = await acquireApplicationLock(path);
    cleanups.push(() => successor.release());
    await expect(probeApplicationLock(path)).resolves.toBe(true);
  });

  it("quarantines malformed process identity records and safely recovers", async () => {
    const path = await createLockPath();
    await writeOwner(path, {
      version: 2,
      token: "malformed-owner",
      pid: process.pid,
      processIdentity: "",
    });

    await expect(probeApplicationLock(path)).resolves.toBe(false);
    const successor = await acquireApplicationLock(path);
    cleanups.push(() => successor.release());
    await expect(probeApplicationLock(path)).resolves.toBe(true);
  });

  it("reports an acquired lock as active and prevents a second owner", async () => {
    const path = await createLockPath();
    const lock = await acquireApplicationLock(path);
    cleanups.push(() => lock.release());

    await expect(probeApplicationLock(path)).resolves.toBe(true);
    await expect(acquireApplicationLock(path)).rejects.toThrow(
      "Application is already running",
    );
  });

  it("treats a stale legacy pathname as inactive and removes it", async () => {
    const path = await createLockPath();
    await writeFile(path, "stale lock state", { mode: 0o600 });

    await expect(probeApplicationLock(path)).resolves.toBe(false);
    await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reports a released or never-created lock as inactive", async () => {
    const path = await createLockPath();

    await expect(probeApplicationLock(path)).resolves.toBe(false);
    const lock = await acquireApplicationLock(path);
    await lock.release();
    await expect(probeApplicationLock(path)).resolves.toBe(false);
  });

  it("does not let a delayed stale cleanup remove a successor", async () => {
    const path = await createLockPath();
    const exited = await exitedProcess();
    const staleOwner: ApplicationLockOwner = {
      version: 2,
      token: "stale-owner-token",
      ...exited,
    };
    await writeOwner(path, staleOwner);

    await expect(
      reclaimStaleApplicationLock(path, staleOwner),
    ).resolves.toBe(true);
    const successor = await acquireApplicationLock(path);
    cleanups.push(() => successor.release());

    await expect(
      reclaimStaleApplicationLock(path, staleOwner),
    ).resolves.toBe(false);
    await expect(probeApplicationLock(path)).resolves.toBe(true);
    await expect(acquireApplicationLock(path)).rejects.toThrow(
      "Application is already running",
    );
  });

  it("verifies a live lock by owner token without transferring ownership", async () => {
    const path = await createLockPath();
    const lock = await acquireApplicationLock(path);
    cleanups.push(() => lock.release());

    await expect(
      applicationLockIsOwnedBy(path, lock.ownerToken),
    ).resolves.toBe(true);
    await expect(
      applicationLockIsOwnedBy(path, "different-owner-token"),
    ).resolves.toBe(false);
  });

  it("does not let a non-owner release the lock", async () => {
    const path = await createLockPath();
    const lock = await acquireApplicationLock(path);
    cleanups.push(() => lock.release());

    await expect(
      releaseApplicationLock(path, "different-owner-token"),
    ).resolves.toBe(false);
    await expect(probeApplicationLock(path)).resolves.toBe(true);
  });

  it("uses the transferred child PID after the wrapper owner is gone", async () => {
    const path = await createLockPath();
    const child = await startChildOwnedLock(path);

    try {
      await expect(probeApplicationLock(path)).resolves.toBe(true);
      await expect(acquireApplicationLock(path)).rejects.toThrow(
        "Application is already running",
      );

      const childExit = once(child, "exit");
      child.kill("SIGTERM");
      await childExit;

      await expect(probeApplicationLock(path)).resolves.toBe(false);
      await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
      const successor = await acquireApplicationLock(path);
      await successor.release();
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const childExit = once(child, "exit");
        child.kill("SIGKILL");
        await childExit;
      }
    }
  });

  it("publishes only a complete owner record during concurrent acquisition", async () => {
    const path = await createLockPath();
    const attempts = await Promise.allSettled(
      Array.from({ length: 16 }, () => acquireApplicationLock(path)),
    );
    const owners = attempts.filter(
      (attempt): attempt is PromiseFulfilledResult<Awaited<ReturnType<typeof acquireApplicationLock>>> =>
        attempt.status === "fulfilled",
    );

    expect(owners).toHaveLength(1);
    cleanups.push(() => owners[0].value.release());
    const record = JSON.parse(
      await readFile(join(path, "owner.json"), "utf8"),
    ) as ApplicationLockOwner;
    expect(record).toMatchObject({
      version: 2,
      token: owners[0].value.ownerToken,
      pid: process.pid,
      processIdentity: await readProcessIdentity(process.pid),
    });
  });
});
