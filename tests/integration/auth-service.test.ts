import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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
});
