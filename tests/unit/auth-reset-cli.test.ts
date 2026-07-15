import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  runResetAdminCli,
  type ResetAdminPrompt,
} from "../../scripts/reset-admin";
import {
  acquireApplicationLock,
  probeApplicationLock,
} from "@/modules/auth/application-lock";

function createPrompt(overrides: Partial<ResetAdminPrompt> = {}): ResetAdminPrompt {
  return {
    write: vi.fn(),
    confirm: vi.fn().mockResolvedValue(true),
    readLine: vi.fn().mockResolvedValue("RESET LOCAL ADMIN"),
    readSecret: vi
      .fn()
      .mockResolvedValueOnce("new secure local password")
      .mockResolvedValueOnce("new secure local password"),
    ...overrides,
  };
}

describe("runResetAdminCli", () => {
  it("does not reset when the exact confirmation phrase is incorrect", async () => {
    const reset = vi.fn();
    const prompt = createPrompt({
      readLine: vi.fn().mockResolvedValue("reset local admin"),
    });

    await expect(
      runResetAdminCli({
        databasePath: "/tmp/app.db",
        machineKeyPath: "/tmp/machine.key",
        sessionKeyPath: "/tmp/session.key",
        prompt,
        isAppLockActive: vi.fn().mockResolvedValue(false),
        reset,
      }),
    ).rejects.toThrow("Confirmation phrase did not match");

    expect(reset).not.toHaveBeenCalled();
    expect(prompt.readSecret).not.toHaveBeenCalled();
  });

  it("calls the reset service exactly once when both password entries match", async () => {
    const reset = vi.fn().mockResolvedValue(undefined);
    const prompt = createPrompt();

    await runResetAdminCli({
      databasePath: "/tmp/app.db",
      machineKeyPath: "/tmp/machine.key",
      sessionKeyPath: "/tmp/session.key",
      prompt,
      isAppLockActive: vi.fn().mockResolvedValue(false),
      reset,
    });

    expect(reset).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledWith({
      databasePath: "/tmp/app.db",
      machineKeyPath: "/tmp/machine.key",
      sessionKeyPath: "/tmp/session.key",
      nextPassword: "new secure local password",
    });
  });

  it("refuses to reset while the real application lock is active", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-reset-lock-"),
    );
    const lockPath = join(directory, "application.lock");
    const lock = await acquireApplicationLock(lockPath);
    const reset = vi.fn();
    const prompt = createPrompt();

    try {
      await expect(
        runResetAdminCli({
          databasePath: "/tmp/app.db",
          machineKeyPath: "/tmp/machine.key",
          sessionKeyPath: "/tmp/session.key",
          prompt,
          isAppLockActive: () => probeApplicationLock(lockPath),
          reset,
        }),
      ).rejects.toThrow("application is running");

      expect(reset).not.toHaveBeenCalled();
      expect(prompt.confirm).not.toHaveBeenCalled();
    } finally {
      await lock.release();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
