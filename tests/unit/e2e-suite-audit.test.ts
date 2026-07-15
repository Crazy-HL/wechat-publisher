import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertE2ECheckoutUnchanged,
  captureE2ECheckoutState,
} from "../e2e/run-suite";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function createCheckout() {
  const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-audit-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "tsconfig.json"), "original tsconfig\n");
  return directory;
}

describe("E2E checkout audit", () => {
  it("accepts byte-identical root metadata with no configured output residue", async () => {
    const checkout = await createCheckout();
    const before = await captureE2ECheckoutState(checkout);

    await expect(assertE2ECheckoutUnchanged(checkout, before)).resolves.toBeUndefined();
  });

  it("rejects root metadata rewrites and legacy/runtime output residue", async () => {
    const checkout = await createCheckout();
    const before = await captureE2ECheckoutState(checkout);
    await writeFile(join(checkout, "tsconfig.json"), "rewritten tsconfig\n");
    await writeFile(join(checkout, "next-env.d.ts"), "generated next metadata\n");
    await mkdir(join(checkout, ".playwright-runtime"));
    await mkdir(join(checkout, "test-results"));
    await mkdir(join(checkout, "playwright-report"));

    await expect(assertE2ECheckoutUnchanged(checkout, before)).rejects.toThrow(
      /tsconfig\.json.*next-env\.d\.ts.*\.playwright-runtime.*test-results.*playwright-report/s,
    );
  });
});
