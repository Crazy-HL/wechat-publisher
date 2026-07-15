import { randomBytes } from "node:crypto";
import { chmod, mkdir, open, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createDatabase, type AppDatabase } from "../db/client";
import { migrateDatabase } from "../db/migrate";
import { loadOrCreateMachineKey } from "../security/machine-key";
import { createAdminRepository } from "./repository";
import { createAuthService, type AuthService } from "./service";
import { verifySessionToken } from "./session";

const privateKeyLength = 32;
const ownerReadWriteMode = 0o600;

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

async function readPrivateKey(path: string): Promise<Uint8Array> {
  const value = await readFile(path);
  if (value.length !== privateKeyLength) {
    throw new Error("Invalid session key");
  }
  await chmod(path, ownerReadWriteMode);
  return new Uint8Array(value);
}

export async function loadOrCreateSessionKey(
  path: string,
): Promise<Uint8Array> {
  try {
    return await readPrivateKey(path);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) {
      throw error;
    }
  }

  await mkdir(dirname(path), { recursive: true });
  const key = randomBytes(privateKeyLength);
  try {
    const file = await open(path, "wx", ownerReadWriteMode);
    try {
      await file.writeFile(key);
      await file.sync();
    } finally {
      await file.close();
    }
    await chmod(path, ownerReadWriteMode);
    return new Uint8Array(key);
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) {
      throw error;
    }
    return readPrivateKey(path);
  }
}

export type ServerAuthContext = {
  database: AppDatabase;
  auth: AuthService;
  verifySession(token: string): Promise<{ adminId: string }>;
};

let applicationDatabase: AppDatabase | undefined;

function loadApplicationDatabase(databasePath: string): AppDatabase {
  if (!applicationDatabase) {
    applicationDatabase = createDatabase(databasePath);
    migrateDatabase(applicationDatabase);
  }
  return applicationDatabase;
}

export async function createServerAuthContext(): Promise<ServerAuthContext> {
  const dataDirectory = join(process.cwd(), "data");
  const databasePath = join(dataDirectory, "app.db");
  const machineKeyPath = join(dataDirectory, "machine.key");
  const sessionKeyPath = join(dataDirectory, "session.key");
  const database = loadApplicationDatabase(databasePath);
  const sessionSecret = await loadOrCreateSessionKey(sessionKeyPath);

  await loadOrCreateMachineKey(machineKeyPath);

  return {
    database,
    auth: createAuthService(database, { sessionSecret, machineKeyPath }),
    async verifySession(token: string) {
      const session = await verifySessionToken(token, sessionSecret);
      const administrator = await createAdminRepository(database).getById(
        session.adminId,
      );
      if (!administrator) {
        throw new Error("Invalid session");
      }
      return session;
    },
  };
}
