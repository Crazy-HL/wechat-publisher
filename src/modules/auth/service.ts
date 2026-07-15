import { randomBytes, randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";
import {
  deriveEncryptionKey,
  unwrapDataKey,
  wrapDataKey,
} from "../security/crypto";
import { loadOrCreateMachineKey } from "../security/machine-key";
import { hashPassword, verifyPassword } from "./password";
import { createAdminRepository } from "./repository";
import { createSessionToken, verifySessionToken } from "./session";

export type AuthOptions = {
  sessionSecret: Uint8Array;
  machineKeyPath: string;
};

export type AuthResult = {
  adminId: string;
  token: string;
};

export type AuthService = {
  hasAdmin(): Promise<boolean>;
  bootstrap(password: string): Promise<AuthResult>;
  login(password: string): Promise<AuthResult>;
  verifySession(token: string): Promise<{ adminId: string }>;
  changePassword(current: string, next: string): Promise<void>;
};

function decodeSalt(value: string): Uint8Array {
  const salt = Buffer.from(value, "base64url");
  if (salt.length !== 16 || salt.toString("base64url") !== value) {
    throw new Error("Invalid administrator credentials");
  }
  return salt;
}

export function createAuthService(
  database: AppDatabase,
  options: AuthOptions,
): AuthService {
  const repository = createAdminRepository(database);

  return {
    async hasAdmin() {
      const count = await repository.count();
      if (count > 1) {
        throw new Error("Multiple administrators are configured");
      }
      return count === 1;
    },

    async bootstrap(password: string) {
      if (await repository.count()) {
        throw new Error("Administrator already exists");
      }

      const adminId = randomUUID();
      const dataKey = randomBytes(32);
      const keySalt = randomBytes(16);
      const passwordKey = await deriveEncryptionKey(password, keySalt);
      const machineKey = await loadOrCreateMachineKey(options.machineKeyPath);

      await repository.insert({
        id: adminId,
        passwordHash: await hashPassword(password),
        keySalt: Buffer.from(keySalt).toString("base64url"),
        wrappedDataKey: await wrapDataKey(dataKey, passwordKey),
        machineWrappedDataKey: await wrapDataKey(dataKey, machineKey),
      });

      return {
        adminId,
        token: await createSessionToken(adminId, 0, options.sessionSecret),
      };
    },

    async login(password: string) {
      const administrator = await repository.getOnly();
      if (
        !administrator ||
        !(await verifyPassword(administrator.passwordHash, password))
      ) {
        throw new Error("Invalid password");
      }

      await unwrapDataKey(
        administrator.wrappedDataKey,
        await deriveEncryptionKey(password, decodeSalt(administrator.keySalt)),
      );

      return {
        adminId: administrator.id,
        token: await createSessionToken(
          administrator.id,
          administrator.sessionGeneration,
          options.sessionSecret,
        ),
      };
    },

    async verifySession(token: string) {
      const session = await verifySessionToken(token, options.sessionSecret);
      const administrator = await repository.getById(session.adminId);
      if (
        !administrator ||
        administrator.sessionGeneration !== session.sessionGeneration
      ) {
        throw new Error("Invalid session");
      }
      return { adminId: session.adminId };
    },

    async changePassword(current: string, next: string) {
      const administrator = await repository.getOnly();
      if (
        !administrator ||
        !(await verifyPassword(administrator.passwordHash, current))
      ) {
        throw new Error("Invalid password");
      }

      const dataKey = await unwrapDataKey(
        administrator.wrappedDataKey,
        await deriveEncryptionKey(current, decodeSalt(administrator.keySalt)),
      );
      const nextSalt = randomBytes(16);

      await repository.updatePassword(administrator.id, {
        passwordHash: await hashPassword(next),
        keySalt: Buffer.from(nextSalt).toString("base64url"),
        wrappedDataKey: await wrapDataKey(
          dataKey,
          await deriveEncryptionKey(next, nextSalt),
        ),
      });
    },
  };
}
