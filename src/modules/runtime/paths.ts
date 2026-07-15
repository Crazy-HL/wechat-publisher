import { join, resolve } from "node:path";

export const runtimeDataDirectoryEnvironmentVariable =
  "WECHAT_PUBLISHER_DATA_DIR";

type RuntimeEnvironment = Record<string, string | undefined>;

type RuntimePathOptions = {
  cwd?: string;
  environment?: RuntimeEnvironment;
};

export type RuntimePaths = {
  dataDirectory: string;
  databasePath: string;
  machineKeyPath: string;
  sessionKeyPath: string;
  applicationLockPath: string;
};

export function createRuntimePaths(
  options: RuntimePathOptions = {},
): RuntimePaths {
  const cwd = options.cwd ?? process.cwd();
  const environment = options.environment ?? process.env;
  const configuredDirectory =
    environment[runtimeDataDirectoryEnvironmentVariable]?.trim();
  const dataDirectory = configuredDirectory
    ? resolve(cwd, configuredDirectory)
    : join(cwd, "data");

  return {
    dataDirectory,
    databasePath: join(dataDirectory, "app.db"),
    machineKeyPath: join(dataDirectory, "machine.key"),
    sessionKeyPath: join(dataDirectory, "session.key"),
    applicationLockPath: join(dataDirectory, "application.lock"),
  };
}
