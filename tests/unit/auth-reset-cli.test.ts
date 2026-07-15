import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  runResetAdminCli,
  type ResetAdminPrompt,
} from "../../scripts/reset-admin";
import { acquireApplicationLock } from "@/modules/auth/application-lock";
import { runApplicationWithDependencies } from "../../scripts/run-app";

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

async function expectApplicationStartBlocked(lockPath: string): Promise<void> {
  const spawnApplication = vi.fn();
  await expect(
    runApplicationWithDependencies("dev", {
      lockPath,
      spawnApplication,
    }),
  ).rejects.toThrow("Application is already running");
  expect(spawnApplication).not.toHaveBeenCalled();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("runResetAdminCli", () => {
  it("does not reset when the exact confirmation phrase is incorrect", async () => {
    const reset = vi.fn();
    const release = vi.fn().mockResolvedValue(undefined);
    const prompt = createPrompt({
      readLine: vi.fn().mockResolvedValue("reset local admin"),
    });

    await expect(
      runResetAdminCli({
        databasePath: "/tmp/app.db",
        machineKeyPath: "/tmp/machine.key",
        sessionKeyPath: "/tmp/session.key",
        prompt,
        acquireLock: vi.fn().mockResolvedValue({ release }),
        reset,
      }),
    ).rejects.toThrow("Confirmation phrase did not match");

    expect(reset).not.toHaveBeenCalled();
    expect(prompt.readSecret).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("calls the reset service exactly once when both password entries match", async () => {
    const reset = vi.fn().mockResolvedValue(undefined);
    const release = vi.fn().mockResolvedValue(undefined);
    const prompt = createPrompt();

    await runResetAdminCli({
      databasePath: "/tmp/app.db",
      machineKeyPath: "/tmp/machine.key",
      sessionKeyPath: "/tmp/session.key",
      prompt,
      acquireLock: vi.fn().mockResolvedValue({ release }),
      reset,
    });

    expect(reset).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledWith({
      databasePath: "/tmp/app.db",
      machineKeyPath: "/tmp/machine.key",
      sessionKeyPath: "/tmp/session.key",
      nextPassword: "new secure local password",
    });
    expect(release).toHaveBeenCalledTimes(1);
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
          acquireLock: () => acquireApplicationLock(lockPath),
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

  it("holds the exclusive lock through prompts and the reset operation", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-reset-held-lock-"),
    );
    const lockPath = join(directory, "application.lock");
    const confirmation = deferred<boolean>();
    const resetCompletion = deferred<void>();
    const enteredConfirmation = deferred<void>();
    const enteredReset = deferred<void>();
    const prompt = createPrompt({
      confirm: vi.fn().mockImplementation(async () => {
        enteredConfirmation.resolve();
        return confirmation.promise;
      }),
    });
    const reset = vi.fn().mockImplementation(async () => {
      enteredReset.resolve();
      return resetCompletion.promise;
    });

    const run = runResetAdminCli({
      databasePath: "/tmp/app.db",
      machineKeyPath: "/tmp/machine.key",
      sessionKeyPath: "/tmp/session.key",
      prompt,
      acquireLock: () => acquireApplicationLock(lockPath),
      reset,
    });

    try {
      await enteredConfirmation.promise;
      await expectApplicationStartBlocked(lockPath);

      confirmation.resolve(true);
      await enteredReset.promise;
      await expectApplicationStartBlocked(lockPath);

      resetCompletion.resolve();
      await run;

      const application = await acquireApplicationLock(lockPath);
      await application.release();
    } finally {
      confirmation.resolve(true);
      resetCompletion.resolve();
      await run.catch(() => undefined);
      await rm(directory, { recursive: true, force: true });
    }
  });
});
