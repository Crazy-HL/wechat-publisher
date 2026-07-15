import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createDatabase } from "../src/modules/db/client";
import { migrateDatabase } from "../src/modules/db/migrate";
import { resetAdministratorPassword } from "../src/modules/auth/reset";
import { createRuntimePaths } from "../src/modules/runtime/paths";
import {
  acquireApplicationLock,
  type ApplicationLock,
} from "../src/modules/auth/application-lock";

export type ResetAdminPrompt = {
  write(message: string): void;
  confirm(message: string): Promise<boolean>;
  readLine(message: string): Promise<string>;
  readSecret(message: string): Promise<string>;
};

type ResetPaths = {
  databasePath: string;
  machineKeyPath: string;
};

type RunResetAdminCliOptions = ResetPaths & {
  prompt: ResetAdminPrompt;
  acquireLock(): Promise<Pick<ApplicationLock, "release">>;
  reset(options: ResetPaths & { nextPassword: string }): Promise<void>;
};

export function assertSupportedResetPlatform(
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform !== "darwin" && platform !== "linux") {
    throw new Error(
      `admin:reset requires macOS or Linux because secure password input depends on POSIX stty; current platform: ${platform}`,
    );
  }
}

export async function runResetAdminCli(
  options: RunResetAdminCliOptions,
): Promise<void> {
  let lock: Pick<ApplicationLock, "release">;
  try {
    lock = await options.acquireLock();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Application is already running"
    ) {
      throw new Error(
        "Refusing to reset while the application is running. Stop it first.",
      );
    }
    throw error;
  }

  try {
    options.prompt.write(`Database: ${options.databasePath}`);
    options.prompt.write(
      "Warning: this irreversibly replaces local administrator access and signs out every browser session.",
    );

    if (
      !(await options.prompt.confirm(
        "Continue with local administrator reset?",
      ))
    ) {
      throw new Error("Administrator reset cancelled");
    }

    const phrase = await options.prompt.readLine(
      "Type RESET LOCAL ADMIN to continue: ",
    );
    if (phrase !== "RESET LOCAL ADMIN") {
      throw new Error("Confirmation phrase did not match");
    }

    const nextPassword = await options.prompt.readSecret("New password: ");
    const confirmation = await options.prompt.readSecret(
      "Repeat new password: ",
    );
    if (nextPassword !== confirmation) {
      throw new Error("Password entries did not match");
    }
    if (nextPassword.length < 12) {
      throw new Error("Password must contain at least 12 characters");
    }

    await options.reset({
      databasePath: options.databasePath,
      machineKeyPath: options.machineKeyPath,
      nextPassword,
    });
    options.prompt.write("Local administrator password reset complete.");
  } finally {
    await lock.release();
  }
}

type TerminalInput = NodeJS.ReadStream & {
  fd: number;
  isTTY?: boolean;
};

type TerminalOutput = Pick<NodeJS.WriteStream, "write">;

function runStty(input: TerminalInput, arguments_: string[]): string {
  return execFileSync("stty", arguments_, {
    encoding: "utf8",
    stdio: [input.fd, "pipe", "pipe"],
  }).trim();
}

type HiddenReadLifecycle = {
  onInterrupt(): void;
  onSuspend(): void;
  onContinue(): void;
};

function readLineWithoutReadlineEcho(
  input: TerminalInput,
  onReady: () => void,
  lifecycle: HiddenReadLifecycle,
): Promise<string> {
  return new Promise((resolveAnswer, rejectAnswer) => {
    const readline = createInterface({
      input,
      crlfDelay: Infinity,
      terminal: false,
    });
    let settled = false;
    let suspending = false;
    const interruptSignals = [
      "SIGINT",
      "SIGTERM",
      "SIGHUP",
      "SIGQUIT",
    ] as const;

    const cleanup = () => {
      readline.off("line", onLine);
      readline.off("close", onClose);
      input.off("error", onError);
      for (const signal of interruptSignals) {
        process.off(signal, onInterruptSignal);
      }
      process.off("SIGTSTP", onSuspendSignal);
      process.off("SIGCONT", onContinueSignal);
      readline.close();
    };
    const settle = (action: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      action();
    };
    const onLine = (answer: string) => settle(() => resolveAnswer(answer));
    const onClose = () =>
      settle(() => rejectAnswer(new Error("Password input closed")));
    const onError = (error: Error) => settle(() => rejectAnswer(error));
    const onInterruptSignal = () => {
      try {
        lifecycle.onInterrupt();
        settle(() => rejectAnswer(new Error("Password input interrupted")));
      } catch (error) {
        settle(() => rejectAnswer(error));
      }
    };
    const onSuspendSignal = () => {
      if (settled || suspending) {
        return;
      }
      suspending = true;
      try {
        lifecycle.onSuspend();
        process.kill(process.pid, "SIGSTOP");
      } catch (error) {
        settle(() => rejectAnswer(error));
      } finally {
        suspending = false;
      }
    };
    const onContinueSignal = () => {
      if (settled) {
        return;
      }
      try {
        lifecycle.onContinue();
      } catch (error) {
        settle(() => rejectAnswer(error));
      }
    };

    readline.once("line", onLine);
    readline.once("close", onClose);
    input.once("error", onError);
    for (const signal of interruptSignals) {
      process.on(signal, onInterruptSignal);
    }
    process.on("SIGTSTP", onSuspendSignal);
    process.on("SIGCONT", onContinueSignal);

    try {
      onReady();
    } catch (error) {
      settle(() => rejectAnswer(error));
    }
  });
}

export async function readHiddenLine(
  message: string,
  input: TerminalInput = process.stdin,
  output: TerminalOutput = process.stdout,
): Promise<string> {
  if (input.isTTY !== true) {
    throw new Error("Password input requires an interactive terminal");
  }

  const originalState = runStty(input, ["-g"]);
  let echoDisabled = false;
  const disableEcho = () => {
    if (echoDisabled) {
      return;
    }
    runStty(input, ["-echo"]);
    echoDisabled = true;
  };
  const restoreOriginalState = () => {
    if (!echoDisabled) {
      return;
    }
    runStty(input, [originalState]);
    echoDisabled = false;
  };

  try {
    disableEcho();
    return await readLineWithoutReadlineEcho(
      input,
      () => {
        output.write(message);
      },
      {
        onInterrupt: restoreOriginalState,
        onSuspend: restoreOriginalState,
        onContinue: disableEcho,
      },
    );
  } finally {
    try {
      restoreOriginalState();
    } finally {
      output.write("\n");
    }
  }
}

function readVisibleLine(message: string): Promise<string> {
  return new Promise((resolveAnswer) => {
    const readline = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    readline.question(message, (answer) => {
      readline.close();
      resolveAnswer(answer);
    });
  });
}

function createTerminalPrompt(): ResetAdminPrompt {
  return {
    write(message) {
      process.stdout.write(`${message}\n`);
    },
    async confirm(message) {
      return (
        (await readVisibleLine(`${message} [y/N] `)).trim().toLowerCase() ===
        "y"
      );
    },
    readLine(message) {
      return readVisibleLine(message);
    },
    readSecret(message) {
      return readHiddenLine(message);
    },
  };
}

async function resetFromPaths(
  options: ResetPaths & { nextPassword: string },
): Promise<void> {
  const database = createDatabase(options.databasePath);
  try {
    migrateDatabase(database);
    await resetAdministratorPassword(database, options);
  } finally {
    database.sqlite.close();
  }
}

async function main() {
  assertSupportedResetPlatform();
  const paths = createRuntimePaths();
  await runResetAdminCli({
    databasePath: paths.databasePath,
    machineKeyPath: paths.machineKeyPath,
    prompt: createTerminalPrompt(),
    acquireLock: () => acquireApplicationLock(paths.applicationLockPath),
    reset: resetFromPaths,
  });
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Reset failed";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
