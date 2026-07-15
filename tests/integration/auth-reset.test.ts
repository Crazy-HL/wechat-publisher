import { randomBytes } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAuthService } from "@/modules/auth/service";
import { resetAdministratorPassword } from "@/modules/auth/reset";
import { verifySessionToken } from "@/modules/auth/session";
import { createDatabase } from "@/modules/db/client";
import { migrateDatabase } from "@/modules/db/migrate";
import { loadApplicationDataKey } from "@/modules/security/data-key";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

async function createBootstrappedAuthFixture() {
  const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-reset-"));
  const databasePath = join(directory, "app.db");
  const machineKeyPath = join(directory, "machine.key");
  const sessionKeyPath = join(directory, "session.key");
  const database = createDatabase(databasePath);
  migrateDatabase(database);

  const initialSessionKey = randomBytes(32);
  await writeFile(sessionKeyPath, initialSessionKey, { mode: 0o600 });
  await chmod(sessionKeyPath, 0o600);

  const auth = createAuthService(database, {
    sessionSecret: initialSessionKey,
    machineKeyPath,
  });
  const originalSession = await auth.bootstrap("original local password");

  cleanups.push(
    () => {
      database.sqlite.close();
    },
    () => rm(directory, { recursive: true, force: true }),
  );

  return {
    database,
    machineKeyPath,
    sessionKeyPath,
    originalSession,
    readSessionKey: () => readFile(sessionKeyPath),
    async reopenAuth() {
      const sessionSecret = await readFile(sessionKeyPath);
      return createAuthService(database, {
        sessionSecret,
        machineKeyPath,
      });
    },
  };
}

describe("resetAdministratorPassword", () => {
  it("resets the password from the local machine key without changing the settings data key", async () => {
    const fixture = await createBootstrappedAuthFixture();
    const before = await loadApplicationDataKey(
      fixture.database,
      fixture.machineKeyPath,
    );
    const machineWrapBefore = fixture.database.sqlite
      .prepare("select machine_wrapped_data_key from admins")
      .pluck()
      .get();
    const sessionKeyBefore = await fixture.readSessionKey();

    await resetAdministratorPassword(fixture.database, {
      machineKeyPath: fixture.machineKeyPath,
      sessionKeyPath: fixture.sessionKeyPath,
      nextPassword: "new local password",
    });

    expect(
      await loadApplicationDataKey(fixture.database, fixture.machineKeyPath),
    ).toEqual(before);
    expect(
      fixture.database.sqlite
        .prepare("select machine_wrapped_data_key from admins")
        .pluck()
        .get(),
    ).toBe(machineWrapBefore);

    const authAfterReset = await fixture.reopenAuth();
    await expect(
      authAfterReset.login("original local password"),
    ).rejects.toThrow("Invalid password");
    await expect(
      authAfterReset.login("new local password"),
    ).resolves.toMatchObject({ adminId: expect.any(String) });

    const sessionKeyAfter = await fixture.readSessionKey();
    expect(sessionKeyAfter).not.toEqual(sessionKeyBefore);
    await expect(
      verifySessionToken(fixture.originalSession.token, sessionKeyAfter),
    ).rejects.toThrow();
  });
});
