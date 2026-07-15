import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createE2EProcessRegistry,
  readRegisteredE2EProcesses,
  registerCurrentE2EProcess,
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

async function currentRecordTemplate(
  registryDirectory: string,
  suiteToken: string,
) {
  const registration = registerCurrentE2EProcess({
    registryDirectory,
    suiteToken,
  });
  const record = JSON.parse(
    await readFile(registration.recordPath, "utf8"),
  ) as {
    version: number;
    suiteToken: string;
    pid: number;
    processGroupId: number;
    startedAt: string;
  };
  registration.unregister();
  return record;
}

describe("E2E cooperative process registry", () => {
  it("atomically registers only the current process identity and unregisters it", async () => {
    const { registryDirectory, suiteToken } = await createRegistry();
    const registration = registerCurrentE2EProcess({
      registryDirectory,
      suiteToken,
    });

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual([
      {
        pid: process.pid,
        processGroupId: expect.any(Number),
        startedAt: expect.any(String),
      },
    ]);

    registration.unregister();
    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual(
      [],
    );
  });

  it("rejects special PID and process-group identifiers independently", async () => {
    const { registryDirectory, suiteToken } = await createRegistry();
    const template = await currentRecordTemplate(registryDirectory, suiteToken);
    const records = [
      { ...template, pid: 0 },
      { ...template, pid: 1 },
      { ...template, processGroupId: 0 },
      { ...template, processGroupId: 1 },
    ];
    await Promise.all(
      records.map((record, index) =>
        writeFile(
          join(registryDirectory, `${String(index).padStart(32, "a")}.json`),
          JSON.stringify(record),
        ),
      ),
    );

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual(
      [],
    );
  });

  it("rejects a record whose PID does not belong to the claimed process group", async () => {
    const { registryDirectory, suiteToken } = await createRegistry();
    const template = await currentRecordTemplate(registryDirectory, suiteToken);
    await writeFile(
      join(registryDirectory, "b".repeat(32) + ".json"),
      JSON.stringify({
        ...template,
        processGroupId: template.processGroupId + 1,
      }),
    );

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual(
      [],
    );
  });

  it("rejects reused numeric identifiers when the stable process identity changed", async () => {
    const { registryDirectory, suiteToken } = await createRegistry();
    const template = await currentRecordTemplate(registryDirectory, suiteToken);
    await writeFile(
      join(registryDirectory, "c".repeat(32) + ".json"),
      JSON.stringify({
        ...template,
        startedAt: `${template.startedAt} reused`,
      }),
    );

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual(
      [],
    );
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

    expect(readRegisteredE2EProcesses(registryDirectory, suiteToken)).toEqual(
      [],
    );
  });
});
