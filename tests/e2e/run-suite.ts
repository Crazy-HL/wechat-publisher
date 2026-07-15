import { readFile, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validatePlaywrightArguments } from "./cli-policy";
import { watchDependencyMutations } from "./dependency-audit";
import {
  createTerminationController,
  runManagedChild,
  type ManagedChildCommand,
  type ManagedChildResult,
  type ManagedSignal,
} from "./process-lifecycle";
import {
  createE2EProcessRegistry,
  e2eProcessRegistryEnvironmentVariable,
} from "./process-registry";
import {
  acquireE2ESuiteOwnership,
  e2eSuiteLockPortEnvironmentVariable,
  e2eSuiteTokenEnvironmentVariable,
  type E2ESuiteOwnership,
} from "./suite-ownership";

type OptionalFileState =
  | { exists: false }
  | { exists: true; contents: Buffer };

export type E2ECheckoutState = {
  tsconfig: OptionalFileState;
  nextEnvironment: OptionalFileState;
};

export type E2ESuiteRunOptions = {
  childCommand?: ManagedChildCommand;
  candidatePorts?: number[];
  parentProcessIds?: number[];
  parentPollIntervalMs?: number;
  shutdownGraceMs?: number;
  forceKillGraceMs?: number;
};

const require = createRequire(import.meta.url);
const signalExitCodes: Record<ManagedSignal, number> = {
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143,
};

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
  for (const output of [
    ".playwright-runtime",
    "test-results",
    "playwright-report",
  ] as const) {
    if (await pathExists(join(checkoutRoot, output))) {
      issues.push(`${output} residue remains`);
    }
  }

  if (issues.length > 0) {
    throw new Error(`E2E checkout audit failed: ${issues.join("; ")}`);
  }
}

function defaultPlaywrightCommand(arguments_: string[]): ManagedChildCommand {
  return {
    command: process.execPath,
    arguments: [
      require.resolve("@playwright/test/cli"),
      "test",
      ...arguments_,
    ],
  };
}

function sanitizedEnvironment(
  ownership: E2ESuiteOwnership,
  registryDirectory: string,
): NodeJS.ProcessEnv {
  const environment = { ...process.env };
  for (const name of Object.keys(environment)) {
    if (
      name === "NO_COLOR" ||
      name === "WECHAT_PUBLISHER_E2E_PROCESS_MARKER" ||
      name === "PLAYWRIGHT_HTML_OPEN" ||
      name === "PLAYWRIGHT_HTML_REPORT" ||
      name === "PLAYWRIGHT_LAST_RUN_OUTPUT_FILE" ||
      name === "PLAYWRIGHT_REPORTER" ||
      name === "PW_TEST_DEBUG_REPORTERS" ||
      name === "PW_TEST_HTML_REPORT_OPEN" ||
      name === "PW_TEST_REPORTER" ||
      /^PLAYWRIGHT_(?:BLOB|HTML|JSON|JUNIT)_OUTPUT_(?:DIR|FILE|NAME)$/.test(
        name,
      )
    ) {
      delete environment[name];
    }
  }
  environment[e2eSuiteTokenEnvironmentVariable] = ownership.ownerToken;
  environment[e2eSuiteLockPortEnvironmentVariable] = String(ownership.lockPort);
  environment[e2eProcessRegistryEnvironmentVariable] = registryDirectory;
  return environment;
}

async function assertSuiteOutputPathsAvailable(
  checkoutRoot: string,
): Promise<void> {
  for (const output of ["test-results", "playwright-report"] as const) {
    if (await pathExists(join(checkoutRoot, output))) {
      throw new Error(
        `Isolated E2E suite cannot own existing ${output} output`,
      );
    }
  }
}

async function removeSuiteOwnedOutputs(
  checkoutRoot: string,
  ownership: E2ESuiteOwnership,
): Promise<void> {
  await ownership.assertOwned();
  await Promise.all(
    ["test-results", "playwright-report"].map((output) =>
      rm(join(checkoutRoot, output), { recursive: true, force: true }),
    ),
  );
  await ownership.assertOwned();
}

function combineErrors(errors: unknown[]): Error | undefined {
  const failures = errors.filter((error) => error !== undefined);
  if (failures.length === 0) return undefined;
  if (failures.length === 1) {
    return failures[0] instanceof Error
      ? failures[0]
      : new Error("Isolated E2E suite failed");
  }
  return new AggregateError(failures, "Isolated E2E suite cleanup failed");
}

export async function runAuditedE2ESuite(
  arguments_: string[],
  checkoutRoot = process.cwd(),
  options: E2ESuiteRunOptions = {},
): Promise<ManagedChildResult> {
  const playwrightArguments = validatePlaywrightArguments(arguments_);
  const controller = createTerminationController({
    parentProcessIds: options.parentProcessIds,
    parentPollIntervalMs: options.parentPollIntervalMs,
  });
  let ownership;
  let before: E2ECheckoutState | undefined;
  let registryDirectory: string | undefined;
  let dependencyAudit;
  let result: ManagedChildResult | undefined;
  let ownsSuiteOutputs = false;
  let primaryError: unknown;
  const cleanupErrors: unknown[] = [];

  try {
    ownership = await acquireE2ESuiteOwnership(checkoutRoot, {
      candidatePorts: options.candidatePorts,
    });
    await ownership.resetRuntime();
    registryDirectory = await createE2EProcessRegistry(
      ownership.runtimeRoot,
      ownership.ownerToken,
    );
    before = await captureE2ECheckoutState(checkoutRoot);
    await assertSuiteOutputPathsAvailable(checkoutRoot);
    ownsSuiteOutputs = true;
    dependencyAudit = await watchDependencyMutations(
      join(checkoutRoot, "node_modules"),
    );
    result = await runManagedChild(
      options.childCommand ?? defaultPlaywrightCommand(playwrightArguments),
      controller,
      {
        cwd: checkoutRoot,
        environment: sanitizedEnvironment(ownership, registryDirectory),
        shutdownGraceMs: options.shutdownGraceMs,
        forceKillGraceMs: options.forceKillGraceMs,
      },
    );
  } catch (error) {
    primaryError = error;
  } finally {
    if (dependencyAudit) {
      try {
        await dependencyAudit.stopAndAssertUnchanged();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (ownership) {
      try {
        await ownership.resetRuntime();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (ownership && ownsSuiteOutputs) {
      try {
        await removeSuiteOwnedOutputs(checkoutRoot, ownership);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (before) {
      try {
        await assertE2ECheckoutUnchanged(checkoutRoot, before);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    if (ownership) {
      try {
        await ownership.release();
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    controller.dispose();
  }

  const failure = combineErrors([primaryError, ...cleanupErrors]);
  if (failure) throw failure;
  if (!result) throw new Error("Playwright did not produce an exit result");
  return controller.signal ? { exitCode: 128, signal: controller.signal } : result;
}

export async function runE2ESuiteCli(
  arguments_: string[],
  checkoutRoot = process.cwd(),
  options: E2ESuiteRunOptions = {},
): Promise<void> {
  const result = await runAuditedE2ESuite(arguments_, checkoutRoot, options);
  if (result.signal && result.signal in signalExitCodes) {
    const signal = result.signal as ManagedSignal;
    process.removeAllListeners(signal);
    const fallback = setTimeout(
      () => process.exit(signalExitCodes[signal]),
      100,
    );
    process.kill(process.pid, signal);
    await new Promise<void>((resolve) => {
      fallback.unref();
      setTimeout(resolve, 150);
    });
    process.exitCode = signalExitCodes[signal];
    return;
  }
  process.exitCode = result.exitCode;
}

async function main() {
  await runE2ESuiteCli(process.argv.slice(2));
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
