import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createRuntimePaths } from "@/modules/runtime/paths";

describe("runtime paths", () => {
  it("keeps the product default under the checkout data directory", () => {
    const cwd = resolve("/workspace/wechat-publisher");
    const paths = createRuntimePaths({ cwd, environment: {} });

    expect(paths).toEqual({
      dataDirectory: join(cwd, "data"),
      databasePath: join(cwd, "data", "app.db"),
      machineKeyPath: join(cwd, "data", "machine.key"),
      sessionKeyPath: join(cwd, "data", "session.key"),
      applicationLockPath: join(cwd, "data", "application.lock"),
    });
  });

  it("places every runtime file under one configured data directory", () => {
    const cwd = resolve("/workspace/wechat-publisher");
    const configuredDirectory = ".runtime/settings";
    const paths = createRuntimePaths({
      cwd,
      environment: { WECHAT_PUBLISHER_DATA_DIR: configuredDirectory },
    });
    const expectedDirectory = resolve(cwd, configuredDirectory);

    expect(paths.dataDirectory).toBe(expectedDirectory);
    expect(
      [
        paths.databasePath,
        paths.machineKeyPath,
        paths.sessionKeyPath,
        paths.applicationLockPath,
      ].map(dirname),
    ).toEqual(Array(4).fill(expectedDirectory));
  });
});
