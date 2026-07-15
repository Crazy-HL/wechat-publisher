import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  e2eProcessMarkerEnvironmentVariable,
  processCommandHasExactEnvironmentMarker,
} from "../e2e/process-lifecycle";

const cleanups: Array<() => Promise<void>> = [];
const children: ChildProcess[] = [];
const fixtureProcessIds = new Set<number>();

afterEach(async () => {
  for (const pid of fixtureProcessIds) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {}
  }
  fixtureProcessIds.clear();
  for (const child of children.splice(0)) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
      child.kill("SIGKILL");
    }
  }
  while (cleanups.length) await cleanups.pop()?.();
});

async function createHarness() {
  const root = await mkdtemp(join(tmpdir(), "wechat-e2e-lifecycle-"));
  const checkout = join(root, "checkout");
  const control = join(root, "control");
  const lockRoot = join(root, "locks");
  await mkdir(join(checkout, "node_modules"), { recursive: true });
  await writeFile(join(checkout, "tsconfig.json"), "{}\n");
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  return { root, checkout, control, lockRoot };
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

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === "ESRCH") return false;
    throw error;
  }
}

async function waitForDead(pid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Process ${pid} remained alive`);
}

async function expectPortClosed(port: number): Promise<void> {
  await expect(
    new Promise<void>((resolve, reject) => {
      const socket = net.connect({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        reject(new Error(`Port ${port} is still open`));
      });
      socket.once("error", () => resolve());
    }),
  ).resolves.toBeUndefined();
}

async function expectNoResidue(checkout: string) {
  for (const path of [".playwright-runtime", "test-results", "playwright-report"]) {
    await expect(stat(join(checkout, path))).rejects.toMatchObject({ code: "ENOENT" });
  }
}

const describePosix = process.platform === "win32" ? describe.skip : describe;

describe("E2E process marker matching", () => {
  it("matches only the exact inherited environment token", () => {
    const marker = "0123456789abcdef";
    const name = e2eProcessMarkerEnvironmentVariable;
    expect(
      processCommandHasExactEnvironmentMarker(
        `node fixture.js ${name}=${marker} OTHER=value`,
        marker,
      ),
    ).toBe(true);
    expect(
      processCommandHasExactEnvironmentMarker(
        `node fixture.js ${name}=${marker}-suffix OTHER=value`,
        marker,
      ),
    ).toBe(false);
    expect(
      processCommandHasExactEnvironmentMarker(
        `node fixture.js ${name}=prefix-${marker} OTHER=value`,
        marker,
      ),
    ).toBe(false);
    expect(
      processCommandHasExactEnvironmentMarker(
        `node fixture.js OTHER_${name}=${marker} OTHER=value`,
        marker,
      ),
    ).toBe(false);
  });
});

describePosix("isolated E2E suite subprocess lifecycle", () => {
  it("finds and terminates a marker-owned detached server after its managed parent exits immediately", async () => {
    const harness = await createHarness();
    const unrelatedControl = join(harness.root, "unrelated-control");
    await mkdir(unrelatedControl, { recursive: true });
    const unrelated = spawn(
      process.execPath,
      [join(process.cwd(), "tests/fixtures/e2e-detached-server.mjs")],
      {
        detached: true,
        env: {
          ...process.env,
          E2E_FIXTURE_CONTROL: unrelatedControl,
          WECHAT_PUBLISHER_E2E_PROCESS_MARKER: "unrelated-exact-marker",
        },
        stdio: "ignore",
      },
    );
    children.push(unrelated);
    if (!unrelated.pid) throw new Error("Unrelated fixture did not start");
    fixtureProcessIds.add(unrelated.pid);
    await waitForFile(join(unrelatedControl, "ready"));
    const unrelatedPort = Number(
      await readFile(join(unrelatedControl, "port"), "utf8"),
    );

    const host = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        join(process.cwd(), "tests/fixtures/e2e-suite-host.ts"),
      ],
      {
        detached: true,
        env: {
          ...process.env,
          E2E_FIXTURE_CHECKOUT: harness.checkout,
          E2E_FIXTURE_CONTROL: harness.control,
          E2E_FIXTURE_LOCK_ROOT: harness.lockRoot,
          E2E_FIXTURE_EXIT_AFTER_SPAWN: "1",
        },
        stdio: "ignore",
      },
    );
    children.push(host);
    if (!host.pid) throw new Error("Fixture host did not start");
    const [code, signal] = await once(host, "exit");
    expect({ code, signal }).toEqual({ code: 0, signal: null });

    const serverPid = Number(
      await waitForFile(join(harness.control, "server.pid")),
    );
    const port = Number(await readFile(join(harness.control, "port"), "utf8"));
    fixtureProcessIds.add(serverPid);
    await waitForDead(serverPid);
    fixtureProcessIds.delete(serverPid);
    await expectPortClosed(port);
    await expectNoResidue(harness.checkout);

    expect(isAlive(unrelated.pid)).toBe(true);
    await expect(
      new Promise<void>((resolve, reject) => {
        const socket = net.connect({ host: "127.0.0.1", port: unrelatedPort });
        socket.once("connect", () => {
          socket.destroy();
          resolve();
        });
        socket.once("error", reject);
      }),
    ).resolves.toBeUndefined();
  });
  it("forwards a foreground process-group interrupt and cleans every owned resource", async () => {
    const harness = await createHarness();
    const host = spawn(
      process.execPath,
      ["--import", "tsx", join(process.cwd(), "tests/fixtures/e2e-suite-host.ts")],
      {
        detached: true,
        env: {
          ...process.env,
          E2E_FIXTURE_CHECKOUT: harness.checkout,
          E2E_FIXTURE_CONTROL: harness.control,
          E2E_FIXTURE_LOCK_ROOT: harness.lockRoot,
        },
        stdio: "ignore",
      },
    );
    children.push(host);
    if (!host.pid) throw new Error("Fixture host did not start");
    await waitForFile(join(harness.control, "ready"));
    const childPid = Number(
      await readFile(join(harness.control, "child.pid"), "utf8"),
    );
    const serverPid = Number(
      await readFile(join(harness.control, "server.pid"), "utf8"),
    );
    fixtureProcessIds.add(childPid);
    fixtureProcessIds.add(serverPid);
    const port = Number(await readFile(join(harness.control, "port"), "utf8"));

    const hostExit = once(host, "exit");
    process.kill(-host.pid, "SIGINT");
    const [code, signal] = await hostExit;

    expect({ code, signal }).toEqual({ code: null, signal: "SIGINT" });
    await waitForDead(childPid);
    await waitForDead(serverPid);
    fixtureProcessIds.delete(childPid);
    fixtureProcessIds.delete(serverPid);
    await expectPortClosed(port);
    await expectNoResidue(harness.checkout);
  });

  it("detects parent-only termination and does not orphan its child or runtime", async () => {
    const harness = await createHarness();
    const parent = spawn(
      process.execPath,
      ["--import", "tsx", join(process.cwd(), "tests/fixtures/e2e-suite-parent.ts")],
      {
        detached: true,
        env: {
          ...process.env,
          E2E_FIXTURE_CHECKOUT: harness.checkout,
          E2E_FIXTURE_CONTROL: harness.control,
          E2E_FIXTURE_LOCK_ROOT: harness.lockRoot,
        },
        stdio: "ignore",
      },
    );
    children.push(parent);
    if (!parent.pid) throw new Error("Fixture parent did not start");
    const hostPid = Number(await waitForFile(join(harness.control, "host.pid")));
    fixtureProcessIds.add(hostPid);
    await waitForFile(join(harness.control, "ready"));
    const childPid = Number(
      await readFile(join(harness.control, "child.pid"), "utf8"),
    );
    const serverPid = Number(
      await readFile(join(harness.control, "server.pid"), "utf8"),
    );
    fixtureProcessIds.add(childPid);
    fixtureProcessIds.add(serverPid);
    const port = Number(await readFile(join(harness.control, "port"), "utf8"));

    const parentExit = once(parent, "exit");
    parent.kill("SIGKILL");
    await parentExit;

    await waitForDead(hostPid);
    fixtureProcessIds.delete(hostPid);
    await waitForDead(childPid);
    await waitForDead(serverPid);
    fixtureProcessIds.delete(childPid);
    fixtureProcessIds.delete(serverPid);
    await expectPortClosed(port);
    await expectNoResidue(harness.checkout);
  });

  it("escalates a resisted termination within the configured shutdown bound", async () => {
    const harness = await createHarness();
    const host = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        join(process.cwd(), "tests/fixtures/e2e-suite-host.ts"),
      ],
      {
        detached: true,
        env: {
          ...process.env,
          E2E_FIXTURE_CHECKOUT: harness.checkout,
          E2E_FIXTURE_CONTROL: harness.control,
          E2E_FIXTURE_LOCK_ROOT: harness.lockRoot,
          E2E_FIXTURE_IGNORE_SIGNALS: "1",
        },
        stdio: "ignore",
      },
    );
    children.push(host);
    if (!host.pid) throw new Error("Fixture host did not start");
    await waitForFile(join(harness.control, "ready"));
    const childPid = Number(
      await readFile(join(harness.control, "child.pid"), "utf8"),
    );
    const serverPid = Number(
      await readFile(join(harness.control, "server.pid"), "utf8"),
    );
    fixtureProcessIds.add(childPid);
    fixtureProcessIds.add(serverPid);
    const port = Number(await readFile(join(harness.control, "port"), "utf8"));

    const startedAt = Date.now();
    const hostExit = once(host, "exit");
    process.kill(-host.pid, "SIGTERM");
    const [code, signal] = await hostExit;

    expect({ code, signal }).toEqual({ code: null, signal: "SIGTERM" });
    expect(Date.now() - startedAt).toBeLessThan(4_000);
    await waitForDead(childPid);
    await waitForDead(serverPid);
    fixtureProcessIds.delete(childPid);
    fixtureProcessIds.delete(serverPid);
    await expectPortClosed(port);
    await expectNoResidue(harness.checkout);
  });
});
