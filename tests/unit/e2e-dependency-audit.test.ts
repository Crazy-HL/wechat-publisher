import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watchDependencyMutations } from "../e2e/dependency-audit";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function createDependencies() {
  const root = await mkdtemp(join(tmpdir(), "wechat-e2e-deps-"));
  const dependencies = join(root, "node_modules");
  await mkdir(join(dependencies, "example"), { recursive: true });
  await writeFile(join(dependencies, "example", "index.js"), "original\n");
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  return dependencies;
}

describe("shared dependency mutation audit", () => {
  it("accepts a dependency tree with no observed writes", async () => {
    const dependencies = await createDependencies();
    const audit = await watchDependencyMutations(dependencies);

    await expect(audit.stopAndAssertUnchanged()).resolves.toBeUndefined();
  });

  it("fails when the shared dependency tree is changed during a suite", async () => {
    const dependencies = await createDependencies();
    const audit = await watchDependencyMutations(dependencies);
    await writeFile(join(dependencies, "example", "index.js"), "changed\n");

    await expect(audit.stopAndAssertUnchanged()).rejects.toThrow(
      /shared node_modules changed/i,
    );
  });
});
