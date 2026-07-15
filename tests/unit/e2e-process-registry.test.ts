import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createE2EProcessRegistry,
  readRegisteredE2EProcesses,
  registerE2EProcess,
} from "../e2e/process-registry";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function createRegistry() {
  const root = await mkdtemp(join(tmpdir(), "wechat-e2e-registry-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const suiteToken = "0123456789abcdef0123456789abcdef";
  const registryDirectory = await createE2EProcessRegistry(root, suiteToken);
  return { root, suiteToken, registryDirectory };
}

describe("E2E cooperative process registry", () => {
  it("atomically registers and unregisters an owned PID and process group", async () => {
    const { registryDirectory, suiteToken } = await createRegistry();
    const registration = registerE2EProcess({
      registryDirectory,
      suiteToken,
      pid: 12345,
      processGroupId: 23456,
    });

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual([
      { pid: 12345, processGroupId: 23456 },
    ]);

    registration.unregister();
    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual([]);
  });

  it("ignores malformed, wrong-token, unsafe, and symlink records", async () => {
    const { root, registryDirectory, suiteToken } = await createRegistry();
    const outside = join(root, "outside.json");
    await writeFile(
      outside,
      JSON.stringify({
        version: 1,
        suiteToken,
        pid: 55555,
        processGroupId: 55555,
      }),
    );
    await Promise.all([
      writeFile(join(registryDirectory, "malformed.json"), "not json"),
      writeFile(
        join(registryDirectory, "wrong-token.json"),
        JSON.stringify({
          version: 1,
          suiteToken: `${suiteToken}-other`,
          pid: 11111,
          processGroupId: 11111,
        }),
      ),
      writeFile(
        join(registryDirectory, "unsafe.json"),
        JSON.stringify({
          version: 1,
          suiteToken,
          pid: -1,
          processGroupId: 1,
        }),
      ),
      mkdir(join(registryDirectory, "directory.json")),
      symlink(outside, join(registryDirectory, "linked.json")),
    ]);

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual([]);
  });
});
