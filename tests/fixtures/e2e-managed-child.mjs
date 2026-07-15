import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const checkout = process.env.E2E_FIXTURE_CHECKOUT;
const control = process.env.E2E_FIXTURE_CONTROL;
if (!checkout || !control) throw new Error("Missing E2E fixture paths");

await mkdir(join(checkout, ".playwright-runtime", "results"), {
  recursive: true,
});
await writeFile(
  join(checkout, ".playwright-runtime", "results", "fixture.txt"),
  "owned output\n",
);
await mkdir(control, { recursive: true });
await writeFile(join(control, "child.pid"), `${process.pid}\n`);

const fixtureDirectory = dirname(fileURLToPath(import.meta.url));
const server = spawn(
  process.execPath,
  [join(fixtureDirectory, "e2e-detached-server.mjs")],
  {
    detached: true,
    env: process.env,
    stdio: "ignore",
  },
);
server.unref();

if (process.env.E2E_FIXTURE_EXIT_AFTER_SPAWN === "1") {
  process.exit(0);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    if (process.env.E2E_FIXTURE_IGNORE_SIGNALS !== "1") process.exit(0);
  });
}
setInterval(() => {}, 1000);
