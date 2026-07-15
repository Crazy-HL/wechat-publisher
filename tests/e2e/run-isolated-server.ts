import { mkdir, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runApplication } from "../../scripts/run-app";
import { e2eRuntimePaths, type E2EProjectName } from "./runtime";

function parseProjectName(value: string | undefined): E2EProjectName {
  if (value === "auth" || value === "settings") {
    return value;
  }
  throw new Error(
    "Usage: tsx tests/e2e/run-isolated-server.ts <auth|settings>",
  );
}

export async function runIsolatedE2EServer(
  projectName: E2EProjectName,
): Promise<number> {
  const runtime = e2eRuntimePaths(projectName);
  await rm(runtime.rootDirectory, { recursive: true, force: true });
  await mkdir(runtime.rootDirectory, { recursive: true });
  await writeFile(runtime.ownerMarkerPath, runtime.ownerMarker, "utf8");

  process.env.WECHAT_PUBLISHER_DATA_DIR = runtime.dataDirectory;
  process.env.WECHAT_PUBLISHER_NEXT_DIST_DIR = relative(
    process.cwd(),
    runtime.nextDirectory,
  );
  process.env.PORT = String(runtime.port);

  try {
    return await runApplication("dev");
  } finally {
    await rm(runtime.rootDirectory, { recursive: true, force: true });
  }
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
