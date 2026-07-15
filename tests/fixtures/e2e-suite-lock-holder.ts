import { writeFile } from "node:fs/promises";
import { acquireE2ESuiteOwnership } from "../e2e/suite-ownership";

async function main() {
  const checkout = process.env.E2E_FIXTURE_CHECKOUT;
  const port = Number(process.env.E2E_FIXTURE_LOCK_PORT);
  const ready = process.env.E2E_FIXTURE_READY;
  if (!checkout || !Number.isSafeInteger(port) || !ready) {
    throw new Error("Missing E2E lock-holder fixture settings");
  }
  const ownership = await acquireE2ESuiteOwnership(checkout, {
    candidatePorts: [port],
  });
  await writeFile(ready, JSON.stringify({ port: ownership.lockPort }));
  setInterval(() => {}, 1000);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "lock holder failed"}\n`);
  process.exitCode = 1;
});
