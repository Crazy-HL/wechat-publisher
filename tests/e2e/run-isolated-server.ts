import { mkdir, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runApplication } from "../../scripts/run-app";
import { prepareIsolatedE2EProject } from "./project-root";
import { registerCurrentE2EProcessFromEnvironment } from "./process-registry";
import {
  assertE2ESuiteOwnership,
  e2eSuiteLockPortEnvironmentVariable,
  e2eSuiteTokenEnvironmentVariable,
} from "./suite-ownership";
import { e2eRuntimePaths, type E2EProjectName } from "./runtime";

function parseProjectName(value: string | undefined): E2EProjectName {
  if (value === "auth" || value === "settings") {
    return value;
  }
  throw new Error(
    "Usage: tsx tests/e2e/run-isolated-server.ts <auth|settings>",
  );
}

export async function runRegisteredE2EWebServer<T>(
  serve: () => Promise<T>,
  register = registerCurrentE2EProcessFromEnvironment,
): Promise<T> {
  const registration = register();
  try {
    return await serve();
  } finally {
    registration.unregister();
  }
}

export async function runIsolatedE2EServer(
  projectName: E2EProjectName,
): Promise<number> {
  const checkoutRoot = process.cwd();
  const runtime = e2eRuntimePaths(projectName, checkoutRoot);
  await assertE2ESuiteOwnership(
    checkoutRoot,
    process.env[e2eSuiteTokenEnvironmentVariable],
    process.env[e2eSuiteLockPortEnvironmentVariable],
  );
  return await runRegisteredE2EWebServer(async () => {
    await mkdir(runtime.rootDirectory, { recursive: true });
    await prepareIsolatedE2EProject(runtime, checkoutRoot);
    await writeFile(runtime.ownerMarkerPath, runtime.ownerMarker, "utf8");

    process.env.WECHAT_PUBLISHER_DATA_DIR = runtime.dataDirectory;
    process.env.WECHAT_PUBLISHER_NEXT_PROJECT_ROOT = checkoutRoot;
    process.env.WECHAT_PUBLISHER_NEXT_DIST_DIR = relative(
      runtime.appDirectory,
      runtime.nextDirectory,
    );
    process.env.PORT = String(runtime.port);
    process.chdir(runtime.appDirectory);

    try {
      return await runApplication("dev");
    } finally {
      process.chdir(checkoutRoot);
    }
  });
}

async function main() {
  process.exitCode = await runIsolatedE2EServer(
    parseProjectName(process.argv[2]),
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main().catch((error: unknown) => {
    const message =
      error instanceof Error ? error.message : "E2E server failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
