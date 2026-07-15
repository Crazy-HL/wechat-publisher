import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runE2ESuiteCli } from "../e2e/run-suite";

async function main() {
  const checkout = process.env.E2E_FIXTURE_CHECKOUT;
  const control = process.env.E2E_FIXTURE_CONTROL;
  if (!checkout || !control) {
    throw new Error("Missing E2E fixture host paths");
  }
  const fixtureDirectory = dirname(fileURLToPath(import.meta.url));
  const require = createRequire(import.meta.url);

  await runE2ESuiteCli([], checkout, {
    childCommand: {
      command: process.execPath,
      arguments: [
        "--import",
        require.resolve("tsx"),
        join(fixtureDirectory, "e2e-managed-child.mjs"),
      ],
      environment: {
        E2E_FIXTURE_CHECKOUT: checkout,
        E2E_FIXTURE_CONTROL: control,
      },
    },
    parentPollIntervalMs: 25,
    shutdownGraceMs: 500,
    forceKillGraceMs: 500,
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "host failed"}\n`);
  process.exitCode = 1;
});
