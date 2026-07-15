import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const machineKeyLength = 32;
const ownerReadWriteMode = 0o600;
const readRetryLimit = 20;
const readRetryDelayMilliseconds = 5;

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function readMachineKey(
  path: string,
  retriesRemaining = 0,
): Promise<Uint8Array> {
  const value = await readFile(path);
  if (value.length !== machineKeyLength) {
    if (retriesRemaining > 0) {
      await delay(readRetryDelayMilliseconds);
      return readMachineKey(path, retriesRemaining - 1);
    }
    throw new Error("Invalid machine key");
  }

  await chmod(path, ownerReadWriteMode);
  return new Uint8Array(value);
}

export async function loadOrCreateMachineKey(
  path: string,
): Promise<Uint8Array> {
  try {
    return await readMachineKey(path);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) {
      throw error;
    }
  }

  await mkdir(dirname(path), { recursive: true });
  const key = randomBytes(machineKeyLength);

  try {
    await writeFile(path, key, {
      flag: "wx",
      mode: ownerReadWriteMode,
    });
    await chmod(path, ownerReadWriteMode);
    return new Uint8Array(key);
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) {
      throw error;
    }
    return readMachineKey(path, readRetryLimit);
  }
}
