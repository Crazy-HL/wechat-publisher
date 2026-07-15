import { spawnSync } from "node:child_process";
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

  it(
    "disables terminal echo for both secrets and restores it after interruption",
    ({ skip }) => {
      const ptyRegression = String.raw`
import errno
import json
import os
import secrets
import select
import signal
import subprocess
import sys
import time

try:
    import pty
    import termios
except ImportError:
    if os.name != "posix":
        raise SystemExit(77)
    raise

try:
    master, slave = pty.openpty()
except OSError as error:
    unsupported = {errno.ENOSYS, errno.ENOTSUP}
    if hasattr(errno, "EOPNOTSUPP"):
        unsupported.add(errno.EOPNOTSUPP)
    if error.errno in unsupported:
        raise SystemExit(77)
    raise

original_terminal_state = termios.tcgetattr(slave)
reader_source = r'''
import { readHiddenLine } from "./scripts/reset-admin.ts";
await readHiddenLine("First hidden: ");
await readHiddenLine("Second hidden: ");
try {
  await readHiddenLine("Interrupted hidden: ");
} catch {
  process.stdout.write("interrupted\n");
}
process.stdout.write("complete\n");
'''

process = subprocess.Popen(
    [
        sys.argv[1],
        "--import",
        "tsx",
        "--input-type=module",
        "--eval",
        reader_source,
    ],
    cwd=sys.argv[2],
    stdin=slave,
    stdout=slave,
    stderr=slave,
    close_fds=True,
)
transcript = bytearray()


def read_until(marker, timeout=10):
    deadline = time.monotonic() + timeout
    while marker not in transcript and time.monotonic() < deadline:
        ready, _, _ = select.select([master], [], [], 0.05)
        if ready:
            try:
                chunk = os.read(master, 4096)
            except OSError as error:
                if error.errno == errno.EIO:
                    break
                raise
            if not chunk:
                break
            transcript.extend(chunk)
        elif process.poll() is not None:
            break
    return marker in transcript


def echo_enabled():
    return bool(termios.tcgetattr(slave)[3] & termios.ECHO)


sentinel = secrets.token_urlsafe(32).encode()
first_prompt = read_until(b"First hidden: ")
first_echo_disabled = first_prompt and not echo_enabled()
if first_prompt:
    os.write(master, sentinel + b"\n")

second_prompt = read_until(b"Second hidden: ")
second_echo_disabled = second_prompt and not echo_enabled()
if second_prompt:
    os.write(master, sentinel + b"\n")

interrupt_prompt = read_until(b"Interrupted hidden: ")
interrupt_echo_disabled = interrupt_prompt and not echo_enabled()
if interrupt_prompt:
    process.send_signal(signal.SIGINT)

read_until(b"complete")
try:
    exit_code = process.wait(timeout=5)
except subprocess.TimeoutExpired:
    process.kill()
    exit_code = process.wait(timeout=5)

summary = {
    "firstPrompt": first_prompt,
    "firstEchoDisabled": first_echo_disabled,
    "secondPrompt": second_prompt,
    "secondEchoDisabled": second_echo_disabled,
    "interruptPrompt": interrupt_prompt,
    "interruptEchoDisabled": interrupt_echo_disabled,
    "sentinelEchoed": sentinel in transcript,
    "restoredAfterInterrupt": echo_enabled(),
    "restoredOriginalState": termios.tcgetattr(slave) == original_terminal_state,
    "completed": b"complete" in transcript,
    "exitCode": exit_code,
}
os.close(master)
os.close(slave)
print(json.dumps(summary))
`;
      const result = spawnSync(
        "python3",
        ["-c", ptyRegression, process.execPath, process.cwd()],
        { encoding: "utf8", timeout: 20_000 },
      );

      if (result.status === 77) {
        skip("pseudo-terminal support is unavailable on this operating system");
        return;
      }
      expect(result.error).toBeUndefined();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        firstPrompt: true,
        firstEchoDisabled: true,
        secondPrompt: true,
        secondEchoDisabled: true,
        interruptPrompt: true,
        interruptEchoDisabled: true,
        sentinelEchoed: false,
        restoredAfterInterrupt: true,
        restoredOriginalState: true,
        completed: true,
        exitCode: 0,
      });
    },
    25_000,
  );

});
