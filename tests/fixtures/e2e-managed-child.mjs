import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registerCurrentE2EProcessFromEnvironment } from "../e2e/process-registry.ts";
import { e2eSuiteTokenEnvironmentVariable } from "../e2e/suite-ownership.ts";

const checkout = process.env.E2E_FIXTURE_CHECKOUT;
const control = process.env.E2E_FIXTURE_CONTROL;
if (!checkout || !control) throw new Error("Missing E2E fixture paths");

const launcherRegistration = registerCurrentE2EProcessFromEnvironment();
await mkdir(join(checkout, ".playwright-runtime", "results"), { recursive: true });
await writeFile(join(checkout, ".playwright-runtime", "results", "fixture.txt"), "owned output\n");
await mkdir(control, { recursive: true });
await writeFile(join(control, "child.pid"), `${process.pid}\n`);
await writeFile(
  join(control, "suite-token"),
  `${process.env[e2eSuiteTokenEnvironmentVariable]}\n`,
);

const fixtureDirectory = dirname(fileURLToPath(import.meta.url));
const server = spawn(
  process.execPath,
  [...process.execArgv, join(fixtureDirectory, "e2e-detached-server.mjs")],
  {
    detached: true,
    env: process.env,
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  },
);
await new Promise((resolve, reject) => {
  server.once("message", resolve);
  server.once("error", reject);
  server.once("exit", (code, signal) => {
    reject(new Error(`Detached server exited before registration: ${code ?? signal}`));
  });
});
server.disconnect();
server.unref();

if (process.env.E2E_FIXTURE_EXIT_AFTER_SPAWN === "1") {
  launcherRegistration.unregister();
  process.exit(0);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (process.env.E2E_FIXTURE_IGNORE_SIGNALS !== "1") {
      launcherRegistration.unregister();
      process.exit(0);
    }
  });
}
setInterval(() => {}, 1000);
