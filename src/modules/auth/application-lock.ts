import { createConnection, createServer, type Server } from "node:net";
import { chmod, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

const ownerOnlyMode = 0o600;
const acquireRetryLimit = 3;

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

export function applicationLockPath(cwd = process.cwd()): string {
  return join(cwd, "data", "application.lock");
}

export async function probeApplicationLock(path: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    let settled = false;

    function settle(value: boolean) {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    }

    socket.once("connect", () => {
      socket.end();
      settle(true);
    });
    socket.once("error", (error) => {
      socket.destroy();
      if (hasErrorCode(error, "ENOENT")) {
        settle(false);
        return;
      }
      if (
        hasErrorCode(error, "ECONNREFUSED") ||
        hasErrorCode(error, "ENOTSOCK")
      ) {
        void rm(path, { force: true }).then(
          () => settle(false),
          reject,
        );
        return;
      }
      reject(error);
    });
  });
}

async function listen(server: Server, path: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const handleError = (error: Error) => reject(error);
    server.once("error", handleError);
    server.listen(path, () => {
      server.off("error", handleError);
      resolve();
    });
  });
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}

export type ApplicationLock = {
  release(): Promise<void>;
};

export async function acquireApplicationLock(
  path: string,
): Promise<ApplicationLock> {
  await mkdir(dirname(path), { recursive: true });

  for (let attempt = 0; attempt < acquireRetryLimit; attempt += 1) {
    const server = createServer((socket) => socket.end());
    server.unref();

    try {
      await listen(server, path);
      await chmod(path, ownerOnlyMode);
      let released = false;

      return {
        async release() {
          if (released) {
            return;
          }
          released = true;
          await close(server);
          await rm(path, { force: true });
        },
      };
    } catch (error) {
      if (!hasErrorCode(error, "EADDRINUSE")) {
        throw error;
      }
      if (await probeApplicationLock(path)) {
        throw new Error("Application is already running");
      }
    }
  }

  throw new Error("Unable to acquire application lock");
}
