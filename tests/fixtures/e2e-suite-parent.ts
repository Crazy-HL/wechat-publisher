import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

async function main() {
  const checkout = process.env.E2E_FIXTURE_CHECKOUT;
  const control = process.env.E2E_FIXTURE_CONTROL;
  const lockRoot = process.env.E2E_FIXTURE_LOCK_ROOT;
  if (!checkout || !control || !lockRoot) {
    throw new Error("Missing E2E fixture parent paths");
  }
  const fixtureDirectory = dirname(fileURLToPath(import.meta.url));
  await mkdir(control, { recursive: true });
  const host = spawn(
    process.execPath,
    ["--import", "tsx", join(fixtureDirectory, "e2e-suite-host.ts")],
    {
      env: {
        ...process.env,
        E2E_FIXTURE_CHECKOUT: checkout,
        E2E_FIXTURE_CONTROL: control,
        E2E_FIXTURE_LOCK_ROOT: lockRoot,
      },
      stdio: "ignore",
    },
  );
  if (!host.pid) throw new Error("Fixture host did not start");
  await writeFile(join(control, "host.pid"), `${host.pid}\n`);
  setInterval(() => {}, 1000);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "parent failed"}\n`);
  process.exitCode = 1;
});
