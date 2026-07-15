import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createAuthService } from "@/modules/auth/service";
import { loadApplicationDataKey } from "@/modules/security/data-key";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()?.();
  }
});

describe("AuthService", () => {
  it("bootstraps one administrator and rewraps the same data key on password change", async () => {
    const { database, cleanup } = createTestDatabase();
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-auth-"));
    const machineKeyPath = join(directory, "machine.key");
    cleanups.push(
      () => {
        cleanup();
      },
      () => rm(directory, { recursive: true, force: true }),
    );

    const service = createAuthService(database, {
      sessionSecret: new Uint8Array(32).fill(4),
      machineKeyPath,
    });

    expect(await service.hasAdmin()).toBe(false);
    await service.bootstrap("a secure local password");
    expect(await service.hasAdmin()).toBe(true);

    const originalDataKey = await loadApplicationDataKey(
      database,
      machineKeyPath,
    );
    const originalMachineWrap = database.sqlite
      .prepare("select machine_wrapped_data_key from admins")
      .pluck()
      .get();

    expect(await service.login("a secure local password")).toMatchObject({
      adminId: expect.any(String),
      token: expect.any(String),
    });

    await service.changePassword(
      "a secure local password",
      "a newer secure password",
    );

    await expect(service.login("a secure local password")).rejects.toThrow(
      "Invalid password",
    );
    await expect(service.login("a newer secure password")).resolves.toMatchObject(
      { adminId: expect.any(String), token: expect.any(String) },
    );
    expect(await loadApplicationDataKey(database, machineKeyPath)).toEqual(
      originalDataKey,
    );
    expect(
      database.sqlite
        .prepare("select machine_wrapped_data_key from admins")
        .pluck()
        .get(),
    ).toBe(originalMachineWrap);

    await expect(service.bootstrap("another password")).rejects.toThrow(
      "Administrator already exists",
    );
  });

  it("invalidates every previously issued session when the password changes", async () => {
    const { database, cleanup } = createTestDatabase();
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-auth-"));
    const machineKeyPath = join(directory, "machine.key");
    cleanups.push(
      () => {
        cleanup();
      },
      () => rm(directory, { recursive: true, force: true }),
    );

    const service = createAuthService(database, {
      sessionSecret: new Uint8Array(32).fill(8),
      machineKeyPath,
    });
    const firstBrowser = await service.bootstrap("original secure password");
    const secondBrowser = await (async () => {
      const distinctIssuedAt = Date.now() - 1_000;
      const now = vi.spyOn(Date, "now").mockReturnValue(distinctIssuedAt);
      try {
        return await service.login("original secure password");
      } finally {
        now.mockRestore();
      }
    })();

    expect(secondBrowser.token).not.toBe(firstBrowser.token);
    await expect(service.verifySession(firstBrowser.token)).resolves.toEqual({
      adminId: firstBrowser.adminId,
    });
    await expect(service.verifySession(secondBrowser.token)).resolves.toEqual({
      adminId: firstBrowser.adminId,
    });

    await service.changePassword(
      "original secure password",
      "replacement secure password",
    );

    await expect(service.verifySession(firstBrowser.token)).rejects.toThrow(
      "Invalid session",
    );
    await expect(service.verifySession(secondBrowser.token)).rejects.toThrow(
      "Invalid session",
    );
    await expect(service.login("original secure password")).rejects.toThrow(
      "Invalid password",
    );
    const nextSession = await service.login("replacement secure password");
    await expect(service.verifySession(nextSession.token)).resolves.toEqual({
      adminId: firstBrowser.adminId,
    });
  });

  it("does not change credentials when session invalidation cannot commit", async () => {
    const { database, cleanup } = createTestDatabase();
    const directory = await mkdtemp(join(tmpdir(), "wechat-publisher-auth-"));
    const machineKeyPath = join(directory, "machine.key");
    cleanups.push(
      () => {
        cleanup();
      },
      () => rm(directory, { recursive: true, force: true }),
    );

    const service = createAuthService(database, {
      sessionSecret: new Uint8Array(32).fill(9),
      machineKeyPath,
    });
    const session = await service.bootstrap("original secure password");
    database.sqlite.exec(`
      create trigger fail_session_invalidation
      before update of session_generation on admins
      when new.session_generation > old.session_generation
      begin
        select raise(abort, 'session generation publication failed');
      end;
    `);

    await expect(
      service.changePassword(
        "original secure password",
        "replacement secure password",
      ),
    ).rejects.toThrow("session generation publication failed");

    await expect(
      service.login("original secure password"),
    ).resolves.toMatchObject({
      adminId: session.adminId,
    });
    await expect(service.login("replacement secure password")).rejects.toThrow(
      "Invalid password",
    );
    await expect(service.verifySession(session.token)).resolves.toEqual({
      adminId: session.adminId,
    });
  });

});
