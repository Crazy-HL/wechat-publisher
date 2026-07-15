import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Writable } from "node:stream";
import { join, resolve } from "node:path";
import { createDatabase } from "../src/modules/db/client";
import { migrateDatabase } from "../src/modules/db/migrate";
import { resetAdministratorPassword } from "../src/modules/auth/reset";
import {
  acquireApplicationLock,
  applicationLockPath,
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
  sessionKeyPath: string;
};

type RunResetAdminCliOptions = ResetPaths & {
  prompt: ResetAdminPrompt;
  acquireLock(): Promise<Pick<ApplicationLock, "release">>;
  reset(options: ResetPaths & { nextPassword: string }): Promise<void>;
};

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
      sessionKeyPath: options.sessionKeyPath,
      nextPassword,
    });
    options.prompt.write("Local administrator password reset complete.");
  } finally {
    await lock.release();
  }
}

function createTerminalPrompt(): ResetAdminPrompt {
  function ask(message: string, hidden: boolean): Promise<string> {
    return new Promise((resolveAnswer) => {
      let muted = false;
      const output = new Writable({
        write(chunk, encoding, callback) {
          if (!muted) {
            process.stdout.write(chunk, encoding as BufferEncoding);
          }
          callback();
        },
      });
      const readline = createInterface({ input: process.stdin, output });
      process.stdout.write(message);
      muted = hidden;
      readline.question("", (answer) => {
        readline.close();
        if (hidden) {
          process.stdout.write("\n");
        }
        resolveAnswer(answer);
      });
    });
  }

  return {
    write(message) {
      process.stdout.write(`${message}\n`);
    },
    async confirm(message) {
      return (await ask(`${message} [y/N] `, false)).trim().toLowerCase() === "y";
    },
    readLine(message) {
      return ask(message, false);
    },
    readSecret(message) {
      return ask(message, true);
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
  const dataDirectory = join(process.cwd(), "data");
  await runResetAdminCli({
    databasePath: join(dataDirectory, "app.db"),
    machineKeyPath: join(dataDirectory, "machine.key"),
    sessionKeyPath: join(dataDirectory, "session.key"),
    prompt: createTerminalPrompt(),
    acquireLock: () => acquireApplicationLock(applicationLockPath()),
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
