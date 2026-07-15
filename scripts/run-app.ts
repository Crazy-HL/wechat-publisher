import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  acquireApplicationLock,
  applicationLockPath,
} from "../src/modules/auth/application-lock";

type ApplicationMode = "dev" | "start";

export function nextApplicationArguments(mode: ApplicationMode): string[] {
  return ["exec", "--", "next", mode, "-H", "127.0.0.1"];
}

function parseMode(value: string | undefined): ApplicationMode {
  if (value === "dev" || value === "start") {
    return value;
  }
  throw new Error("Usage: tsx scripts/run-app.ts <dev|start>");
}

export async function runApplication(mode: ApplicationMode): Promise<number> {
  const lock = await acquireApplicationLock(applicationLockPath());
  try {
    const child = spawn(
      "npm",
      nextApplicationArguments(mode),
      { stdio: "inherit", shell: false },
    );

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.once(signal, () => child.kill(signal));
    }

    return await new Promise<number>((resolveExit, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolveExit(code ?? 1));
    });
  } finally {
    await lock.release();
  }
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
