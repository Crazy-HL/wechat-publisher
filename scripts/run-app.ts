import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  acquireApplicationLock,
  applicationLockPath,
} from "../src/modules/auth/application-lock";

type ApplicationMode = "dev" | "start";

type RunApplicationDependencies = {
  lockPath: string;
  spawnApplication(mode: ApplicationMode): ChildProcess;
};

const require = createRequire(import.meta.url);

export function nextApplicationArguments(mode: ApplicationMode): string[] {
  return [mode, "-H", "127.0.0.1"];
}

function spawnNextApplication(mode: ApplicationMode): ChildProcess {
  return spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), ...nextApplicationArguments(mode)],
    { stdio: "inherit", shell: false },
  );
}

function parseMode(value: string | undefined): ApplicationMode {
  if (value === "dev" || value === "start") {
    return value;
  }
  throw new Error("Usage: tsx scripts/run-app.ts <dev|start>");
}

export async function runApplicationWithDependencies(
  mode: ApplicationMode,
  dependencies: RunApplicationDependencies,
): Promise<number> {
  const lock = await acquireApplicationLock(dependencies.lockPath);
  let child: ChildProcess | undefined;
  const signalHandlers: Array<{
    signal: NodeJS.Signals;
    handler: () => void;
  }> = [];

  try {
    child = dependencies.spawnApplication(mode);
    const childResult = new Promise<number>((resolveExit, reject) => {
      child?.once("error", reject);
      child?.once("exit", (code) => resolveExit(code ?? 1));
    });

    if (!child.pid) {
      await childResult;
      throw new Error("Application child did not start");
    }
    await lock.transferToProcess(child.pid);

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const handler = () => child?.kill(signal);
      signalHandlers.push({ signal, handler });
      process.once(signal, handler);
    }

    return await childResult;
  } catch (error) {
    if (child?.pid && child.exitCode === null) {
      child.kill("SIGTERM");
    }
    throw error;
  } finally {
    for (const { signal, handler } of signalHandlers) {
      process.off(signal, handler);
    }
    await lock.release();
  }
}

export function runApplication(mode: ApplicationMode): Promise<number> {
  return runApplicationWithDependencies(mode, {
    lockPath: applicationLockPath(),
    spawnApplication: spawnNextApplication,
  });
}

async function main() {
  process.exitCode = await runApplication(parseMode(process.argv[2]));
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Startup failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
