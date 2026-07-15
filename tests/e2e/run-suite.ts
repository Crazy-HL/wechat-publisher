import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { removeIsolatedE2ERoot } from "./project-root";
import { e2eRuntimeRoot } from "./runtime";

type OptionalFileState =
  | { exists: false }
  | { exists: true; contents: Buffer };

export type E2ECheckoutState = {
  tsconfig: OptionalFileState;
  nextEnvironment: OptionalFileState;
};

const require = createRequire(import.meta.url);

async function readOptionalFile(path: string): Promise<OptionalFileState> {
  try {
    return { exists: true, contents: await readFile(path) };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return { exists: false };
    }
    throw error;
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

function fileStateMatches(
  before: OptionalFileState,
  after: OptionalFileState,
): boolean {
  if (!before.exists || !after.exists) {
    return before.exists === after.exists;
  }
  return before.contents.equals(after.contents);
}

export async function captureE2ECheckoutState(
  checkoutRoot = process.cwd(),
): Promise<E2ECheckoutState> {
  const [tsconfig, nextEnvironment] = await Promise.all([
    readOptionalFile(join(checkoutRoot, "tsconfig.json")),
    readOptionalFile(join(checkoutRoot, "next-env.d.ts")),
  ]);
  return { tsconfig, nextEnvironment };
}

export async function assertE2ECheckoutUnchanged(
  checkoutRoot: string,
  before: E2ECheckoutState,
): Promise<void> {
  const after = await captureE2ECheckoutState(checkoutRoot);
  const issues: string[] = [];

  if (!fileStateMatches(before.tsconfig, after.tsconfig)) {
    issues.push("root tsconfig.json changed");
  }
  if (!fileStateMatches(before.nextEnvironment, after.nextEnvironment)) {
    issues.push("root next-env.d.ts changed");
  }
  for (const output of [".playwright-runtime", "test-results"] as const) {
    if (await pathExists(join(checkoutRoot, output))) {
      issues.push(`${output} residue remains`);
    }
  }

  if (issues.length > 0) {
    throw new Error(`E2E checkout audit failed: ${issues.join("; ")}`);
  }
}

async function runPlaywright(
  checkoutRoot: string,
  arguments_: string[],
): Promise<number> {
  const child = spawn(
    process.execPath,
    [require.resolve("@playwright/test/cli"), "test", ...arguments_],
    { cwd: checkoutRoot, env: process.env, stdio: "inherit" },
  );

  return new Promise<number>((resolveExit, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolveExit(code ?? 1));
  });
}

export async function runAuditedE2ESuite(
  arguments_: string[],
  checkoutRoot = process.cwd(),
): Promise<number> {
  await removeIsolatedE2ERoot(e2eRuntimeRoot(checkoutRoot));
  const before = await captureE2ECheckoutState(checkoutRoot);
  let result = 1;

  try {
    result = await runPlaywright(checkoutRoot, arguments_);
  } finally {
    await removeIsolatedE2ERoot(e2eRuntimeRoot(checkoutRoot));
    await assertE2ECheckoutUnchanged(checkoutRoot, before);
  }

  return result;
}

async function main() {
  process.exitCode = await runAuditedE2ESuite(process.argv.slice(2));
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "E2E suite failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
