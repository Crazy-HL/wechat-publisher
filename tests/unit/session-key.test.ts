import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadOrCreateSessionKey } from "@/modules/auth/server-context";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

async function createSessionKeyPath(): Promise<string> {
  const directory = await mkdtemp(
    join(tmpdir(), "wechat-publisher-session-key-"),
  );
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  return join(directory, "session.key");
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

describe("loadOrCreateSessionKey", () => {
  it("waits for an in-progress session key publication to complete", async () => {
    const path = await createSessionKeyPath();
    const expected = new Uint8Array(32).fill(7);
    await writeFile(path, expected.subarray(0, 8), { mode: 0o600 });
    const completeWrite = delay(10).then(() => writeFile(path, expected));

    try {
      await expect(loadOrCreateSessionKey(path)).resolves.toEqual(expected);
    } finally {
      await completeWrite;
    }
  });

  it("publishes one complete key under concurrent first creation", async () => {
    const path = await createSessionKeyPath();

    const keys = await Promise.all(
      Array.from({ length: 32 }, () => loadOrCreateSessionKey(path)),
    );

    for (const key of keys) {
      expect(key).toEqual(keys[0]);
    }
    expect(await readFile(path)).toEqual(Buffer.from(keys[0]));
    expect(await readdir(join(path, ".."))).toEqual(["session.key"]);
  });
});
