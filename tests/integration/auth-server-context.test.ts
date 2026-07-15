import { execFile } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

describe("createServerAuthContext", () => {
  it("starts from a clean checkout when the data directory is genuinely absent", async () => {
    const projectRoot = process.cwd();
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-clean-start-"),
    );
    cleanups.push(() => rm(directory, { recursive: true, force: true }));

    const moduleUrl = pathToFileURL(
      join(projectRoot, "src/modules/auth/server-context.ts"),
    ).href;
    const script = `import(${JSON.stringify(moduleUrl)}).then(({ createServerAuthContext }) => createServerAuthContext()).then(() => process.exit(0));`;

    await execFileAsync(
      join(projectRoot, "node_modules/.bin/tsx"),
      ["-e", script],
      {
        cwd: directory,
      },
    );

    await expect(stat(join(directory, "data"))).resolves.toMatchObject({
      isDirectory: expect.any(Function),
    });
    await expect(stat(join(directory, "data", "app.db"))).resolves.toBeTruthy();
    await expect(
      stat(join(directory, "data", "machine.key")),
    ).resolves.toBeTruthy();
    await expect(
      stat(join(directory, "data", "session.key")),
    ).resolves.toBeTruthy();
  });
  it("uses the configured runtime directory for database and key files", async () => {
    const projectRoot = process.cwd();
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-configured-start-"),
    );
    const runtimeDirectory = join(directory, "isolated-runtime");
    cleanups.push(() => rm(directory, { recursive: true, force: true }));

    const moduleUrl = pathToFileURL(
      join(projectRoot, "src/modules/auth/server-context.ts"),
    ).href;
    const script = `import(${JSON.stringify(moduleUrl)}).then(({ createServerAuthContext }) => createServerAuthContext()).then(() => process.exit(0));`;

    await execFileAsync(
      join(projectRoot, "node_modules/.bin/tsx"),
      ["-e", script],
      {
        cwd: directory,
        env: {
          ...process.env,
          WECHAT_PUBLISHER_DATA_DIR: runtimeDirectory,
        },
      },
    );

    await expect(stat(runtimeDirectory)).resolves.toMatchObject({
      isDirectory: expect.any(Function),
    });
    await expect(stat(join(runtimeDirectory, "app.db"))).resolves.toBeTruthy();
    await expect(
      stat(join(runtimeDirectory, "machine.key")),
    ).resolves.toBeTruthy();
    await expect(
      stat(join(runtimeDirectory, "session.key")),
    ).resolves.toBeTruthy();
    await expect(stat(join(directory, "data"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
