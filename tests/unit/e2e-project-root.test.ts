import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { prepareIsolatedE2EProject } from "../e2e/project-root";
import { acquireE2ESuiteOwnership } from "../e2e/suite-ownership";
import { e2eRuntimePaths } from "../e2e/runtime";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

describe("isolated E2E project root", () => {
  it("copies writable metadata and links application inputs into the disposable app root", async () => {
    const checkout = await mkdtemp(join(tmpdir(), "wechat-publisher-checkout-"));
    cleanups.push(() => rm(checkout, { recursive: true, force: true }));
    for (const file of [
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
    ]) {
      await writeFile(join(checkout, file), `${file} contents\n`, "utf8");
    }
    for (const directory of ["src", "public", "node_modules"]) {
      await mkdir(join(checkout, directory));
    }
    await writeFile(join(checkout, "src", "page.ts"), "export default 1;\n");
    await writeFile(join(checkout, "public", "asset.txt"), "asset\n");

    const runtime = e2eRuntimePaths("settings", checkout);
    const ownership = await acquireE2ESuiteOwnership(checkout, {
      lockRoot: join(checkout, "locks"),
    });
    cleanups.push(() => ownership.release());
    cleanups.push(() => ownership.resetRuntime());
    await prepareIsolatedE2EProject(runtime, checkout);

    for (const file of [
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
    ]) {
      await expect(readFile(join(runtime.appDirectory, file), "utf8")).resolves.toBe(
        `${file} contents\n`,
      );
      expect((await lstat(join(runtime.appDirectory, file))).isSymbolicLink()).toBe(
        false,
      );
    }
    for (const directory of ["src", "public"]) {
      const copiedDirectory = join(runtime.appDirectory, directory);
      expect((await lstat(copiedDirectory)).isSymbolicLink()).toBe(false);
      expect((await lstat(copiedDirectory)).mode & 0o222).toBe(0);
    }
    expect(
      (await lstat(join(runtime.appDirectory, "src", "page.ts"))).mode & 0o222,
    ).toBe(0);
    expect(
      (await lstat(join(runtime.appDirectory, "public", "asset.txt"))).mode &
        0o222,
    ).toBe(0);
    expect(
      (await lstat(join(runtime.appDirectory, "node_modules"))).isSymbolicLink(),
    ).toBe(true);
  });
});
