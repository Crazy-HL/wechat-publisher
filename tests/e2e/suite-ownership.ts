import { createHash, randomBytes } from "node:crypto";
import { chmod, lstat, readdir, rm } from "node:fs/promises";
import net, { type Server } from "node:net";
import { join, resolve } from "node:path";
import { e2eRuntimeRoot } from "./runtime";

export const e2eSuiteTokenEnvironmentVariable =
  "WECHAT_PUBLISHER_E2E_SUITE_TOKEN";
export const e2eSuiteLockPortEnvironmentVariable =
  "WECHAT_PUBLISHER_E2E_SUITE_LOCK_PORT";

export type E2ESuiteOwnershipOptions = {
  candidatePorts?: number[];
};

export type E2ESuiteOwnership = {
  readonly lockPort: number;
  readonly ownerToken: string;
  readonly runtimeRoot: string;
  assertOwned(): Promise<void>;
  resetRuntime(): Promise<void>;
  release(): Promise<void>;
};

type LockAnnouncement = {
  version: 1;
  checkoutIdentity: string;
  ownerToken: string;
};

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function checkoutIdentity(checkoutRoot: string): string {
  return createHash("sha256").update(resolve(checkoutRoot)).digest("hex");
}

function validPort(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 1024 && Number(value) <= 65535;
}

function validAnnouncement(value: unknown): value is LockAnnouncement {
  if (typeof value !== "object" || value === null) return false;
  const announcement = value as Partial<LockAnnouncement>;
  return (
    announcement.version === 1 &&
    typeof announcement.checkoutIdentity === "string" &&
    /^[a-f0-9]{64}$/.test(announcement.checkoutIdentity) &&
    typeof announcement.ownerToken === "string" &&
    /^[A-Za-z0-9_-]{16,128}$/.test(announcement.ownerToken)
  );
}

export function e2eSuiteLockCandidatePorts(
  checkoutRoot = process.cwd(),
): number[] {
  const digest = createHash("sha256").update(resolve(checkoutRoot)).digest();
  const seed = digest.readUInt16BE(0);
  const first = 49_152;
  const count = 16_384;
  return Array.from(
    { length: 64 },
    (_, index) => first + ((seed + index * 4_051) % count),
  );
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return false;
    throw error;
  }
}

async function makeTreeOwnerWritable(path: string): Promise<void> {
  if (!(await pathExists(path))) return;
  const details = await lstat(path);
  if (details.isSymbolicLink()) return;
  if (details.isDirectory()) {
    await chmod(path, 0o700);
    const entries = await readdir(path);
    await Promise.all(entries.map((entry) => makeTreeOwnerWritable(join(path, entry))));
    return;
  }
  await chmod(path, 0o600);
}

async function removeRuntimeTree(path: string): Promise<void> {
  await makeTreeOwnerWritable(path);
  await rm(path, { recursive: true, force: true });
}

function announce(server: Server, announcement: LockAnnouncement) {
  server.on("connection", (socket) => {
    socket.end(`${JSON.stringify(announcement)}\n`);
  });
}

async function listen(server: Server, port: number): Promise<void> {
  await new Promise<void>((resolveListen, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ host: "127.0.0.1", port, exclusive: true });
  });
}

async function close(server: Server): Promise<void> {
  if (!server.listening) return;
  await new Promise<void>((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
  });
}

async function probe(port: number): Promise<LockAnnouncement | undefined> {
  if (!validPort(port)) return undefined;
  return await new Promise<LockAnnouncement | undefined>((resolveProbe) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    let settled = false;
    let contents = "";
    const finish = (value?: LockAnnouncement) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolveProbe(value);
    };
    socket.setEncoding("utf8");
    socket.setTimeout(500, () => finish());
    socket.on("data", (chunk: string) => {
      contents += chunk;
      if (contents.length > 2048) finish();
      const newline = contents.indexOf("\n");
      if (newline < 0) return;
      try {
        const value: unknown = JSON.parse(contents.slice(0, newline));
        finish(validAnnouncement(value) ? value : undefined);
      } catch {
        finish();
      }
    });
    socket.once("error", () => finish());
    socket.once("end", () => {
      if (settled) return;
      try {
        const value: unknown = JSON.parse(contents.trim());
        finish(validAnnouncement(value) ? value : undefined);
      } catch {
        finish();
      }
    });
  });
}

function createOwnership(
  checkoutRoot: string,
  server: Server,
  announcement: LockAnnouncement,
  lockPort: number,
): E2ESuiteOwnership {
  const runtimeRoot = e2eRuntimeRoot(checkoutRoot);
  let released = false;
  let releasePromise: Promise<void> | undefined;

  async function assertOwned() {
    if (released || !server.listening) {
      throw new Error("Isolated E2E suite ownership was lost");
    }
    const observed = await probe(lockPort);
    if (
      observed?.checkoutIdentity !== announcement.checkoutIdentity ||
      observed.ownerToken !== announcement.ownerToken
    ) {
      throw new Error("Isolated E2E suite ownership was lost");
    }
  }

  return {
    lockPort,
    ownerToken: announcement.ownerToken,
    runtimeRoot,
    assertOwned,
    async resetRuntime() {
      await assertOwned();
      await removeRuntimeTree(runtimeRoot);
      await assertOwned();
    },
    release() {
      releasePromise ??= (async () => {
        if (released) return;
        await assertOwned();
        released = true;
        await close(server);
      })();
      return releasePromise;
    },
  };
}

export async function acquireE2ESuiteOwnership(
  checkoutRoot = process.cwd(),
  options: E2ESuiteOwnershipOptions = {},
): Promise<E2ESuiteOwnership> {
  const identity = checkoutIdentity(checkoutRoot);
  const announcement: LockAnnouncement = {
    version: 1,
    checkoutIdentity: identity,
    ownerToken: randomBytes(24).toString("hex"),
  };
  const candidatePorts = options.candidatePorts ?? e2eSuiteLockCandidatePorts(checkoutRoot);
  if (candidatePorts.length === 0 || candidatePorts.some((port) => !validPort(port))) {
    throw new Error("Invalid isolated E2E lock port candidates");
  }

  for (const port of candidatePorts) {
    const server = net.createServer();
    announce(server, announcement);
    try {
      await listen(server, port);
      return createOwnership(checkoutRoot, server, announcement, port);
    } catch (error) {
      server.removeAllListeners();
      await close(server).catch(() => undefined);
      if (!hasErrorCode(error, "EADDRINUSE")) throw error;
      const observed = await probe(port);
      if (observed?.checkoutIdentity === identity) {
        throw new Error("An isolated E2E suite is already running");
      }
    }
  }

  throw new Error("No localhost port is available for isolated E2E ownership");
}

export async function assertE2ESuiteOwnership(
  checkoutRoot: string,
  ownerToken: string | undefined,
  lockPort: number | string | undefined,
): Promise<void> {
  const parsedPort = typeof lockPort === "string" ? Number(lockPort) : lockPort;
  const observed = validPort(parsedPort) ? await probe(parsedPort) : undefined;
  if (
    !ownerToken ||
    observed?.checkoutIdentity !== checkoutIdentity(checkoutRoot) ||
    observed.ownerToken !== ownerToken
  ) {
    throw new Error("Isolated E2E server requires active suite ownership");
  }
}
