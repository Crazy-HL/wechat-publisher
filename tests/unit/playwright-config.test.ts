import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { e2eRuntimePaths, e2eTopology } from "../e2e/runtime";

describe("Playwright runtime isolation", () => {
  it("runs auth and settings against independent non-reused servers", () => {
    expect(e2eTopology.workers).toBe(2);
    expect(e2eTopology.outputDir).toBe(
      resolve(process.cwd(), ".playwright-runtime", "results"),
    );
    expect(e2eTopology.projects.map((project) => project.name)).toEqual([
      "auth",
      "settings",
    ]);
    expect(e2eTopology.projects.map((project) => project.use.baseURL)).toEqual([
      "http://127.0.0.1:3101",
      "http://127.0.0.1:3102",
    ]);
    expect(e2eTopology.webServer).toHaveLength(2);
    expect(e2eTopology.webServer.map((server) => server.command)).toEqual([
      "node --import tsx tests/e2e/run-isolated-server.ts auth",
      "node --import tsx tests/e2e/run-isolated-server.ts settings",
    ]);
    expect(
      e2eTopology.webServer.every(
        (server) => server.reuseExistingServer === false,
      ),
    ).toBe(true);
    expect(e2eTopology.webServer.map((server) => server.url)).toEqual([
      "http://127.0.0.1:3101",
      "http://127.0.0.1:3102",
    ]);
    expect(
      e2eTopology.webServer.map((server) => server.gracefulShutdown),
    ).toEqual([
      { signal: "SIGTERM", timeout: 10_000 },
      { signal: "SIGTERM", timeout: 10_000 },
    ]);
  });

  it("keeps every project-owned database, key, lock, and build outside product data", () => {
    const cwd = resolve("/workspace/wechat-publisher");
    const productDataDirectory = createRuntimePaths({
      cwd,
      environment: {},
    }).dataDirectory;
    const auth = e2eRuntimePaths("auth", cwd);
    const settings = e2eRuntimePaths("settings", cwd);

    expect([auth.rootDirectory, settings.rootDirectory]).toEqual([
      join(cwd, ".playwright-runtime", "auth"),
      join(cwd, ".playwright-runtime", "settings"),
    ]);
    expect(auth.rootDirectory).not.toBe(settings.rootDirectory);
    for (const runtime of [auth, settings]) {
      expect(runtime.appDirectory).toBe(join(runtime.rootDirectory, "app"));
      expect(runtime.dataDirectory).toBe(join(runtime.rootDirectory, "data"));
      expect(runtime.nextDirectory).toBe(join(runtime.appDirectory, ".next"));
      expect(runtime.dataDirectory).not.toBe(productDataDirectory);
    }
  });

  it("runs Playwright through the checkout-auditing suite wrapper", async () => {
    const packageJson = JSON.parse(
      await readFile(join(process.cwd(), "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(packageJson.scripts["test:e2e"]).toBe(
      "node --import tsx tests/e2e/run-suite.ts",
    );
  });
});
