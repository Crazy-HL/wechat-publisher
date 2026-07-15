import {
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  readdir,
  rm,
  symlink,
} from "node:fs/promises";
import { join } from "node:path";
import type { E2ERuntimePaths } from "./runtime";

const writableProjectFiles = [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "next.config.ts",
  "postcss.config.mjs",
] as const;

const copiedProjectDirectories = ["src"] as const;
const optionalCopiedDirectories = ["public"] as const;
const linkedProjectDirectories = ["node_modules"] as const;

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}

async function makeTreeReadOnly(path: string): Promise<void> {
  const details = await lstat(path);
  if (details.isDirectory()) {
    const entries = await readdir(path);
    await Promise.all(
      entries.map((entry) => makeTreeReadOnly(join(path, entry))),
    );
    await chmod(path, 0o555);
    return;
  }
  if (!details.isSymbolicLink()) {
    await chmod(path, 0o444);
  }
}

async function copyReadOnlyDirectory(source: string, destination: string) {
  await cp(source, destination, { recursive: true });
  await makeTreeReadOnly(destination);
}

async function makeTreeOwnerWritable(path: string): Promise<void> {
  if (!(await pathExists(path))) return;
  const details = await lstat(path);
  if (details.isSymbolicLink()) return;
  if (details.isDirectory()) {
    await chmod(path, 0o700);
    const entries = await readdir(path);
    await Promise.all(
      entries.map((entry) => makeTreeOwnerWritable(join(path, entry))),
    );
    return;
  }
  await chmod(path, 0o600);
}

export async function removeIsolatedE2ERoot(path: string): Promise<void> {
  await makeTreeOwnerWritable(path);
  await rm(path, { recursive: true, force: true });
}

export async function prepareIsolatedE2EProject(
  runtime: E2ERuntimePaths,
  checkoutRoot = process.cwd(),
): Promise<void> {
  await mkdir(runtime.appDirectory, { recursive: true });

  await Promise.all(
    writableProjectFiles.map((file) =>
      copyFile(join(checkoutRoot, file), join(runtime.appDirectory, file)),
    ),
  );
  await Promise.all(
    copiedProjectDirectories.map((directory) =>
      copyReadOnlyDirectory(
        join(checkoutRoot, directory),
        join(runtime.appDirectory, directory),
      ),
    ),
  );
  await Promise.all(
    optionalCopiedDirectories.map(async (directory) => {
      const source = join(checkoutRoot, directory);
      if (await pathExists(source)) {
        await copyReadOnlyDirectory(
          source,
          join(runtime.appDirectory, directory),
        );
      }
    }),
  );
  await Promise.all(
    linkedProjectDirectories.map((directory) =>
      symlink(
        join(checkoutRoot, directory),
        join(runtime.appDirectory, directory),
        "dir",
      ),
    ),
  );
}
