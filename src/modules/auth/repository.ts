import { eq, sql } from "drizzle-orm";
import type { AppDatabase } from "../db/client";
import { admins } from "../db/schema";

export type Administrator = {
  id: string;
  passwordHash: string;
  keySalt: string;
  wrappedDataKey: string;
  machineWrappedDataKey: string;
  sessionGeneration: number;
  createdAt: Date;
  updatedAt: Date;
};

export type NewAdministrator = Omit<
  Administrator,
  "createdAt" | "updatedAt" | "sessionGeneration"
>;

export type PasswordUpdate = Pick<
  Administrator,
  "passwordHash" | "keySalt" | "wrappedDataKey"
>;

export function createAdminRepository(database: AppDatabase) {
  return {
    count(): Promise<number> {
      const row = database.sqlite
        .prepare("select count(*) as count from admins")
        .get() as { count: number };
      return Promise.resolve(row.count);
    },

    async getOnly(): Promise<Administrator | undefined> {
      const rows = database.db.select().from(admins).limit(2).all();
      if (rows.length > 1) {
        throw new Error("Multiple administrators are configured");
      }
      return rows[0];
    },

    async getById(id: string): Promise<Administrator | undefined> {
      return database.db.select().from(admins).where(eq(admins.id, id)).get();
    },

    async insert(input: NewAdministrator): Promise<Administrator> {
      const now = new Date();
      const administrator: Administrator = {
        ...input,
        sessionGeneration: 0,
        createdAt: now,
        updatedAt: now,
      };

      database.sqlite.transaction(() => {
        const row = database.sqlite
          .prepare("select count(*) as count from admins")
          .get() as { count: number };
        if (row.count !== 0) {
          throw new Error("Administrator already exists");
        }

        database.db.insert(admins).values(administrator).run();
      })();

      return administrator;
    },

    async updatePassword(
      id: string,
      update: PasswordUpdate,
    ): Promise<void> {
      const result = database.db
        .update(admins)
        .set({
          passwordHash: update.passwordHash,
          keySalt: update.keySalt,
          wrappedDataKey: update.wrappedDataKey,
          sessionGeneration: sql`${admins.sessionGeneration} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(admins.id, id))
        .run();

      if (result.changes !== 1) {
        throw new Error("Administrator is not configured");
      }
    },
  };
}

export type AdminRepository = ReturnType<typeof createAdminRepository>;
