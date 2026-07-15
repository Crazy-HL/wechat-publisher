import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  nextApplicationArguments,
  runApplicationWithDependencies,
} from "../../scripts/run-app";
import { probeApplicationLock } from "@/modules/auth/application-lock";

async function waitForRecordedPid(path: string, pid: number): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const owner = JSON.parse(
        await readFile(join(path, "owner.json"), "utf8"),
      ) as { pid: number };
      if (owner.pid === pid) {
        return;
      }
    } catch {
      // The runner may still be acquiring or transferring the lock.
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Next child PID was not recorded in the application lock");
}

describe("application scripts", () => {
  it("runs development and production through the shared lock-owning runner", async () => {
    const packageJson = JSON.parse(
      await readFile(join(process.cwd(), "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(packageJson.scripts.dev).toBe("tsx scripts/run-app.ts dev");
    expect(packageJson.scripts.start).toBe("tsx scripts/run-app.ts start");
  });

  it("keeps both Next modes bound to localhost", () => {
    expect(nextApplicationArguments("dev")).toEqual([
      "dev",
      "-H",
      "127.0.0.1",
    ]);
    expect(nextApplicationArguments("start")).toEqual([
      "start",
      "-H",
      "127.0.0.1",
    ]);
  });

  it("transfers lock liveness to the actual spawned application child", async () => {
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-runner-"));
    const lockPath = join(directory, "application.lock");
    let childPid = 0;
    let child: ReturnType<typeof spawn> | undefined;
    let childReady: Promise<unknown> = Promise.resolve();
    let resolveSpawned!: () => void;
    const spawned = new Promise<void>((resolve) => {
      resolveSpawned = resolve;
    });

    const run = runApplicationWithDependencies("dev", {
      lockPath,
      spawnApplication() {
        child = spawn(
          process.execPath,
          [
            "-e",
            "process.on('SIGTERM', () => process.exit(0)); process.stdout.write('ready\\n'); setInterval(() => {}, 1000)",
          ],
          { stdio: ["ignore", "pipe", "ignore"] },
        );
        childPid = child.pid ?? 0;
        childReady = child.stdout ? once(child.stdout, "data") : Promise.resolve();
        resolveSpawned();
        return child;
      },
    });

    try {
      await spawned;
      expect(childPid).toBeGreaterThan(0);
      await waitForRecordedPid(lockPath, childPid);
      await childReady;
      await expect(probeApplicationLock(lockPath)).resolves.toBe(true);

      child?.kill("SIGTERM");
      await expect(run).resolves.toBe(0);
      await expect(probeApplicationLock(lockPath)).resolves.toBe(false);
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) {
        const childExit = once(child, "exit");
        child.kill("SIGKILL");
        await childExit;
      }
      await run.catch(() => undefined);
      await rm(directory, { recursive: true, force: true });
    }
  });
});
