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

function createPrompt(
  overrides: Partial<ResetAdminPrompt> = {},
): ResetAdminPrompt {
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

const hiddenReaderPtyRegression = String.raw`
import errno
import fcntl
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

if not hasattr(termios, "TIOCSCTTY"):
    raise SystemExit(77)

try:
    master, slave = pty.openpty()
except OSError as error:
    unsupported = {errno.ENOSYS, errno.ENOTSUP}
    if hasattr(errno, "EOPNOTSUPP"):
        unsupported.add(errno.EOPNOTSUPP)
    if error.errno in unsupported:
        raise SystemExit(77)
    raise

os.setsid()
fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
original_terminal_state = termios.tcgetattr(slave)
scenario = sys.argv[3]
reader_sources = {
    "baseline": r'''
import { readSync } from "node:fs";
import { readHiddenLine } from "./scripts/reset-admin.ts";
const checkpointBuffer = Buffer.alloc(1);
const waitForCheckpoint = () => readSync(Number(process.env.PTY_CHECKPOINT_FD), checkpointBuffer, 0, 1, null);
await readHiddenLine("First hidden: ");
await readHiddenLine("Second hidden: ");
try {
  await readHiddenLine("Interrupted hidden: ");
} catch {
  process.stdout.write("interrupted\n");
}
process.stdout.write("complete\n");
waitForCheckpoint();
''',
    "sigquit": r'''
import { readSync } from "node:fs";
import { readHiddenLine } from "./scripts/reset-admin.ts";
const checkpointBuffer = Buffer.alloc(1);
const waitForCheckpoint = () => readSync(Number(process.env.PTY_CHECKPOINT_FD), checkpointBuffer, 0, 1, null);
try {
  await readHiddenLine("Quit hidden: ");
} catch {
  process.stdout.write("quit-interrupted\n");
}
waitForCheckpoint();
await readHiddenLine("After quit hidden: ");
process.stdout.write("complete\n");
waitForCheckpoint();
''',
    "job-control": r'''
import { readSync } from "node:fs";
import { readHiddenLine } from "./scripts/reset-admin.ts";
const checkpointBuffer = Buffer.alloc(1);
const waitForCheckpoint = () => readSync(Number(process.env.PTY_CHECKPOINT_FD), checkpointBuffer, 0, 1, null);
await readHiddenLine("Suspend hidden: ");
process.stdout.write("complete\n");
waitForCheckpoint();
''',
}


def configure_child_terminal():
    os.setpgid(0, 0)


release_read, release_write = os.pipe()
checkpoint_read, checkpoint_write = os.pipe()
node_arguments = [
    sys.argv[1],
    "--import",
    "tsx",
    "--input-type=module",
    "--eval",
    reader_sources[scenario],
]
wrapper_source = "import os, sys; fd = int(sys.argv[1]); os.read(fd, 1); os.close(fd); os.execv(sys.argv[2], sys.argv[2:])"
process = subprocess.Popen(
    [sys.executable, "-c", wrapper_source, str(release_read), *node_arguments],
    cwd=sys.argv[2],
    stdin=slave,
    stdout=slave,
    stderr=slave,
    close_fds=True,
    pass_fds=(release_read, checkpoint_read),
    preexec_fn=configure_child_terminal,
    env={**os.environ, "PTY_CHECKPOINT_FD": str(checkpoint_read)},
)
os.close(release_read)
os.close(checkpoint_read)
os.tcsetpgrp(slave, process.pid)
signal.signal(signal.SIGHUP, signal.SIG_IGN)
os.write(release_write, b"1")
os.close(release_write)
transcript = bytearray()
sentinel = secrets.token_urlsafe(32).encode()


def read_available():
    ready, _, _ = select.select([master], [], [], 0.05)
    if not ready:
        return False
    try:
        chunk = os.read(master, 4096)
    except OSError as error:
        if error.errno == errno.EIO:
            return False
        raise
    if not chunk:
        return False
    transcript.extend(chunk)
    return True


def read_until(marker, timeout=10):
    deadline = time.monotonic() + timeout
    while marker not in transcript and time.monotonic() < deadline:
        if not read_available() and process.poll() is not None:
            break
    return marker in transcript


def terminal_state():
    try:
        return termios.tcgetattr(slave)
    except termios.error:
        return None


def echo_enabled():
    state = terminal_state()
    return state is not None and bool(state[3] & termios.ECHO)


def wait_for_stopped(timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        waited_pid, status = os.waitpid(process.pid, os.WUNTRACED | os.WNOHANG)
        if waited_pid == process.pid and os.WIFSTOPPED(status):
            return True
        read_available()
    return False


def wait_for_echo(enabled, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if echo_enabled() is enabled:
            return True
        read_available()
    return False


def finish(summary):
    completed = read_until(b"complete")
    final_terminal_state = terminal_state()
    if completed and process.poll() is None:
        os.write(checkpoint_write, b"1")
    os.close(checkpoint_write)
    try:
        exit_code = process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        exit_code = process.wait(timeout=5)
    summary.update({
        "sentinelEchoed": sentinel in transcript,
        "restoredOriginalState": final_terminal_state == original_terminal_state,
        "completed": completed,
        "exitCode": exit_code,
    })
    os.close(master)
    os.close(slave)
    print(json.dumps(summary))


if scenario == "baseline":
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
        os.kill(process.pid, signal.SIGINT)

    read_until(b"interrupted")
    finish({
        "firstPrompt": first_prompt,
        "firstEchoDisabled": first_echo_disabled,
        "secondPrompt": second_prompt,
        "secondEchoDisabled": second_echo_disabled,
        "interruptPrompt": interrupt_prompt,
        "interruptEchoDisabled": interrupt_echo_disabled,
        "restoredAfterInterrupt": echo_enabled(),
    })
elif scenario == "sigquit":
    quit_prompt = read_until(b"Quit hidden: ")
    quit_echo_disabled = quit_prompt and not echo_enabled()
    if quit_prompt:
        os.write(master, b"\x1c")

    quit_interrupted = read_until(b"quit-interrupted")
    restored_after_quit = quit_interrupted and terminal_state() == original_terminal_state
    if quit_interrupted:
        os.write(checkpoint_write, b"1")

    after_quit_prompt = read_until(b"After quit hidden: ")
    after_quit_echo_disabled = after_quit_prompt and not echo_enabled()
    if after_quit_prompt:
        os.write(master, sentinel + b"\n")

    finish({
        "quitPrompt": quit_prompt,
        "quitEchoDisabled": quit_echo_disabled,
        "quitInterrupted": quit_interrupted,
        "restoredAfterQuit": restored_after_quit,
        "afterQuitPrompt": after_quit_prompt,
        "afterQuitEchoDisabled": after_quit_echo_disabled,
    })
elif scenario == "job-control":
    suspend_prompt = read_until(b"Suspend hidden: ")
    suspend_echo_disabled = suspend_prompt and not echo_enabled()
    if suspend_prompt:
        os.write(master, b"\x1a")

    stopped = wait_for_stopped()
    echo_enabled_while_stopped = stopped and echo_enabled()
    restored_while_stopped = stopped and terminal_state() == original_terminal_state
    if stopped:
        os.kill(process.pid, signal.SIGCONT)

    echo_disabled_after_continue = stopped and wait_for_echo(False)
    if echo_disabled_after_continue:
        os.write(master, sentinel + b"\n")

    finish({
        "suspendPrompt": suspend_prompt,
        "suspendEchoDisabled": suspend_echo_disabled,
        "stopped": stopped,
        "echoEnabledWhileStopped": echo_enabled_while_stopped,
        "restoredWhileStopped": restored_while_stopped,
        "echoDisabledAfterContinue": echo_disabled_after_continue,
    })
else:
    raise RuntimeError("unknown scenario")
`;

function runHiddenReaderPtyScenario(scenario: string) {
  return spawnSync(
    "python3",
    [
      "-c",
      hiddenReaderPtyRegression,
      process.execPath,
      process.cwd(),
      scenario,
    ],
    { encoding: "utf8", timeout: 30_000 },
  );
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

  it("disables terminal echo for both secrets and restores it after interruption", ({
    skip,
  }) => {
    const result = runHiddenReaderPtyScenario("baseline");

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
  }, 35_000);

  it("restores the exact terminal state before rejecting Ctrl-backslash", ({
    skip,
  }) => {
    const result = runHiddenReaderPtyScenario("sigquit");

    if (result.status === 77) {
      skip("pseudo-terminal support is unavailable on this operating system");
      return;
    }
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      quitPrompt: true,
      quitEchoDisabled: true,
      quitInterrupted: true,
      restoredAfterQuit: true,
      afterQuitPrompt: true,
      afterQuitEchoDisabled: true,
      sentinelEchoed: false,
      restoredOriginalState: true,
      completed: true,
      exitCode: 0,
    });
  }, 35_000);

  it("restores on Ctrl-Z and disables echo again after SIGCONT", ({ skip }) => {
    const result = runHiddenReaderPtyScenario("job-control");

    if (result.status === 77) {
      skip("pseudo-terminal support is unavailable on this operating system");
      return;
    }
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      suspendPrompt: true,
      suspendEchoDisabled: true,
      stopped: true,
      echoEnabledWhileStopped: true,
      restoredWhileStopped: true,
      echoDisabledAfterContinue: true,
      sentinelEchoed: false,
      restoredOriginalState: true,
      completed: true,
      exitCode: 0,
    });
  }, 35_000);
});
