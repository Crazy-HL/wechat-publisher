import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validatePlaywrightArguments } from "../e2e/cli-policy";
import { runAuditedE2ESuite } from "../e2e/run-suite";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()?.();
});

describe("Playwright CLI argument policy", () => {
  it("allows test selection, filtering, project, and worker controls", () => {
    const arguments_ = [
      "tests/e2e/settings.spec.ts",
      "--grep",
      "settings workspace",
      "--grep-invert=forged",
      "--project=settings",
      "--workers",
      "2",
      "--shard=1/2",
      "--retries",
      "1",
      "--last-failed",
    ];

    expect(validatePlaywrightArguments(arguments_)).toEqual(arguments_);
  });

  it.each([
    ["reporter", ["--reporter", "html"]],
    ["reporter equals", ["--reporter=html"]],
    ["output", ["--output", "../escaped-results"]],
    ["output equals", ["--output=../escaped-results"]],
    ["config", ["--config", "../playwright.config.ts"]],
    ["config equals", ["--config=../playwright.config.ts"]],
    ["config short", ["-c", "../playwright.config.ts"]],
    ["config short equals", ["-c=../playwright.config.ts"]],
    ["snapshot update", ["--update-snapshots"]],
    ["snapshot update equals", ["--update-snapshots=all"]],
    ["unknown option", ["--snapshot-path-template=../{arg}{ext}"]],
  ])("rejects the %s override", (_name, arguments_) => {
    expect(() => validatePlaywrightArguments(arguments_)).toThrow(
      /not allowed by the isolated E2E runner/i,
    );
  });

  it("removes inherited Playwright output paths and conflicting color control before launching the managed child", async () => {
    const root = await mkdtemp(join(tmpdir(), "wechat-e2e-cli-environment-"));
    const checkout = join(root, "checkout");
    const capturePath = join(root, "captured-environment.json");
    await mkdir(join(checkout, "node_modules"), { recursive: true });
    cleanups.push(() => rm(root, { recursive: true, force: true }));

    const unsafeEnvironment = {
      PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: join(root, "escaped-last-run.json"),
      PLAYWRIGHT_HTML_REPORT: join(root, "escaped-html"),
      PLAYWRIGHT_BLOB_OUTPUT_DIR: join(root, "escaped-blob"),
      PLAYWRIGHT_JSON_OUTPUT_FILE: join(root, "escaped-json.json"),
      PLAYWRIGHT_JUNIT_OUTPUT_NAME: "escaped-junit.xml",
      PW_TEST_REPORTER: "html",
      PLAYWRIGHT_REPORTER: "html",
      PW_TEST_DEBUG_REPORTERS: "1",
      NO_COLOR: "1",
    };
    for (const [name, value] of Object.entries(unsafeEnvironment)) {
      vi.stubEnv(name, value);
    }

    await expect(
      runAuditedE2ESuite([], checkout, {
        childCommand: {
          command: process.execPath,
          arguments: [
            "-e",
            `const { writeFileSync } = require("node:fs");
             const { mkdirSync } = require("node:fs");
             const names = ${JSON.stringify(Object.keys(unsafeEnvironment))};
             if (process.env.PW_TEST_REPORTER) mkdirSync("playwright-report", { recursive: true });
             writeFileSync(process.env.E2E_CAPTURE_PATH, JSON.stringify(Object.fromEntries(names.map((name) => [name, process.env[name] ?? null]))));`,
          ],
          environment: { E2E_CAPTURE_PATH: capturePath },
        },
        lockRoot: join(root, "locks"),
      }),
    ).resolves.toMatchObject({ exitCode: 0 });
    await expect(readFile(capturePath, "utf8")).resolves.toBe(
      JSON.stringify(
        Object.fromEntries(
          Object.keys(unsafeEnvironment).map((name) => [name, null]),
        ),
      ),
    );
    await expect(stat(join(checkout, "playwright-report"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("removes suite-owned reporter residue before returning a child failure", async () => {
    const root = await mkdtemp(join(tmpdir(), "wechat-e2e-reporter-cleanup-"));
    const checkout = join(root, "checkout");
    await mkdir(join(checkout, "node_modules"), { recursive: true });
    cleanups.push(() => rm(root, { recursive: true, force: true }));

    await expect(
      runAuditedE2ESuite([], checkout, {
        childCommand: {
          command: process.execPath,
          arguments: [
            "-e",
            `require("node:fs").mkdirSync("playwright-report", { recursive: true }); process.exit(1);`,
          ],
        },
        lockRoot: join(root, "locks"),
      }),
    ).resolves.toMatchObject({ exitCode: 1 });
    await expect(stat(join(checkout, "playwright-report"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("rejects an unsafe wrapper argument before acquiring ownership or deleting runtime", async () => {
    const root = await mkdtemp(join(tmpdir(), "wechat-e2e-cli-boundary-"));
    const checkout = join(root, "checkout");
    const sentinel = join(checkout, ".playwright-runtime", "existing.txt");
    await mkdir(join(checkout, ".playwright-runtime"), { recursive: true });
    await writeFile(sentinel, "not owned by this invocation\n");
    cleanups.push(() => rm(root, { recursive: true, force: true }));

    await expect(
      runAuditedE2ESuite(["--output=../escaped-results"], checkout, {
        lockRoot: join(root, "locks"),
      }),
    ).rejects.toThrow(/--output.*not allowed/i);
    await expect(readFile(sentinel, "utf8")).resolves.toBe(
      "not owned by this invocation\n",
    );
  });
});
