import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireE2ESuiteOwnership,
  assertE2ESuiteOwnership,
} from "../e2e/suite-ownership";
import { e2eRuntimeRoot } from "../e2e/runtime";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function createWorkspace(name = "checkout") {
  const workspace = await mkdtemp(join(tmpdir(), "wechat-e2e-owner-"));
  const checkout = join(workspace, name);
  await mkdir(checkout);
  cleanups.push(() => rm(workspace, { recursive: true, force: true }));
  return { workspace, checkout };
}

async function freePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

async function waitForFile(path: string, timeoutMs = 5_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (!(typeof error === "object" && error && "code" in error && error.code === "ENOENT")) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Timed out waiting for ${path}`);
}

describe("E2E suite kernel ownership", () => {
  it("rejects a concurrent suite without deleting the active owner's runtime", async () => {
    const { checkout } = await createWorkspace();
    const port = await freePort();
    const first = await acquireE2ESuiteOwnership(checkout, { candidatePorts: [port] });
    cleanups.push(() => first.release());
    const sentinel = join(e2eRuntimeRoot(checkout), "active-owner.txt");
    await mkdir(e2eRuntimeRoot(checkout));
    await writeFile(sentinel, "owned by first suite\n");

    await expect(
      acquireE2ESuiteOwnership(checkout, { candidatePorts: [port] }),
    ).rejects.toThrow(/isolated E2E suite is already running/i);
    await expect(readFile(sentinel, "utf8")).resolves.toBe("owned by first suite\n");
  });

  it("skips an occupied candidate owned by another checkout", async () => {
    const firstWorkspace = await createWorkspace("first-checkout");
    const secondWorkspace = await createWorkspace("second-checkout");
    const firstPort = await freePort();
    let secondPort = await freePort();
    while (secondPort === firstPort) secondPort = await freePort();
    const first = await acquireE2ESuiteOwnership(firstWorkspace.checkout, {
      candidatePorts: [firstPort],
    });
    cleanups.push(() => first.release());

    const second = await acquireE2ESuiteOwnership(secondWorkspace.checkout, {
      candidatePorts: [firstPort, secondPort],
    });
    cleanups.push(() => second.release());

    expect(first.lockPort).toBe(firstPort);
    expect(second.lockPort).toBe(secondPort);
  });

  it("skips an unrelated localhost listener instead of treating it as suite ownership", async () => {
    const { checkout } = await createWorkspace();
    const occupiedPort = await freePort();
    let lockPort = await freePort();
    while (lockPort === occupiedPort) lockPort = await freePort();
    const unrelated = net.createServer((socket) => socket.end("not an e2e lock\n"));
    await new Promise<void>((resolve, reject) => {
      unrelated.once("error", reject);
      unrelated.listen(occupiedPort, "127.0.0.1", resolve);
    });
    cleanups.push(
      () => new Promise<void>((resolve) => unrelated.close(() => resolve())),
    );

    const ownership = await acquireE2ESuiteOwnership(checkout, {
      candidatePorts: [occupiedPort, lockPort],
    });
    cleanups.push(() => ownership.release());
    expect(ownership.lockPort).toBe(lockPort);
  });

  it("releases automatically when the owner process crashes and leaves no lock files", async () => {
    const { workspace, checkout } = await createWorkspace();
    const port = await freePort();
    const readyPath = join(workspace, "ready.json");
    const holder = spawn(
      process.execPath,
      ["--import", "tsx", join(process.cwd(), "tests/fixtures/e2e-suite-lock-holder.ts")],
      {
        env: {
          ...process.env,
          E2E_FIXTURE_CHECKOUT: checkout,
          E2E_FIXTURE_LOCK_PORT: String(port),
          E2E_FIXTURE_READY: readyPath,
        },
        stdio: "ignore",
      },
    );
    if (!holder.pid) throw new Error("Lock holder did not start");
    await waitForFile(readyPath);
    const holderExit = once(holder, "exit");
    holder.kill("SIGKILL");
    await holderExit;

    const ownership = await acquireE2ESuiteOwnership(checkout, {
      candidatePorts: [port],
    });
    expect("lockPath" in ownership).toBe(false);
    await ownership.release();

    expect(await readdir(checkout)).toEqual([]);
  });

  it("requires the live lock port and exact owner token before a server can use the runtime", async () => {
    const { checkout } = await createWorkspace();
    const port = await freePort();
    const ownership = await acquireE2ESuiteOwnership(checkout, {
      candidatePorts: [port],
    });
    cleanups.push(() => ownership.release());

    await expect(
      assertE2ESuiteOwnership(checkout, ownership.ownerToken, ownership.lockPort),
    ).resolves.toBeUndefined();
    await expect(
      assertE2ESuiteOwnership(checkout, "different-owner-token", ownership.lockPort),
    ).rejects.toThrow(/requires active suite ownership/i);

    await ownership.release();
    await expect(
      assertE2ESuiteOwnership(checkout, ownership.ownerToken, ownership.lockPort),
    ).rejects.toThrow(/requires active suite ownership/i);
  });
});
