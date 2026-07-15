import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireApplicationLock,
  probeApplicationLock,
} from "@/modules/auth/application-lock";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

async function createLockPath() {
  const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-lock-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "application.lock");
}

describe("application lock", () => {
  it("reports an acquired lock as active and prevents a second owner", async () => {
    const path = await createLockPath();
    const lock = await acquireApplicationLock(path);
    cleanups.push(() => lock.release());

    await expect(probeApplicationLock(path)).resolves.toBe(true);
    await expect(acquireApplicationLock(path)).rejects.toThrow(
      "Application is already running",
    );
  });

  it("treats a stale lock pathname as inactive and removes it", async () => {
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
});
