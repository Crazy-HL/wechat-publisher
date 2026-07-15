import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password";
import {
  createSessionToken,
  verifySessionToken,
} from "@/modules/auth/session";
import {
  decryptSecret,
  deriveEncryptionKey,
  encryptSecret,
  unwrapDataKey,
  wrapDataKey,
} from "@/modules/security/crypto";
import { loadOrCreateMachineKey } from "@/modules/security/machine-key";

describe("local security", () => {
  const temporaryDirectories: string[] = [];

  afterEach(async () => {
    await Promise.all(
      temporaryDirectories
        .splice(0)
        .map((directory) => rm(directory, { recursive: true, force: true })),
    );
  });

  it("verifies only the correct administrator password", async () => {
    const password = "correct horse battery staple";
    const hash = await hashPassword(password);

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain(password);
    expect(await verifyPassword(hash, password)).toBe(true);
    expect(await verifyPassword(hash, "wrong")).toBe(false);
  });

  it("round-trips a signed administrator session and rejects another secret", async () => {
    const secret = randomBytes(32);
    const token = await createSessionToken("admin-1", secret);

    expect(token).not.toContain("admin-1");
    await expect(verifySessionToken(token, secret)).resolves.toEqual({
      adminId: "admin-1",
    });
    await expect(
      verifySessionToken(token, randomBytes(32)),
    ).rejects.toThrow();
  });

  it("encrypts secrets and rejects a different password-derived key", async () => {
    const salt = new Uint8Array(16).fill(7);
    const key = await deriveEncryptionKey("admin password", salt);
    const envelope = await encryptSecret("sk-secret", key);

    expect(key).toHaveLength(32);
    expect(envelope).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(envelope).not.toContain("sk-secret");
    expect(await decryptSecret(envelope, key)).toBe("sk-secret");
    await expect(
      decryptSecret(envelope, await deriveEncryptionKey("wrong", salt)),
    ).rejects.toThrow();
  });

  it("wraps data keys and rejects a different wrapping key", async () => {
    const dataKey = randomBytes(32);
    const wrappingKey = randomBytes(32);
    const envelope = await wrapDataKey(dataKey, wrappingKey);

    expect(envelope).not.toContain(dataKey.toString("base64url"));
    await expect(unwrapDataKey(envelope, wrappingKey)).resolves.toEqual(
      new Uint8Array(dataKey),
    );
    await expect(
      unwrapDataKey(envelope, randomBytes(32)),
    ).rejects.toThrow();
  });

  it("rejects malformed encrypted envelopes", async () => {
    await expect(decryptSecret("not-an-envelope", randomBytes(32))).rejects.toThrow(
      "Invalid encrypted value",
    );
  });

  it("creates one machine key with owner-only permissions", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-security-"),
    );
    temporaryDirectories.push(directory);
    const path = join(directory, "nested", "machine.key");

    const first = await loadOrCreateMachineKey(path);
    const second = await loadOrCreateMachineKey(path);

    expect(first).toHaveLength(32);
    expect(second).toEqual(first);
    expect(new Uint8Array(await readFile(path))).toEqual(first);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it("returns the same machine key to concurrent first-time callers", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "wechat-publisher-security-race-"),
    );
    temporaryDirectories.push(directory);
    const path = join(directory, "machine.key");

    const keys = await Promise.all(
      Array.from({ length: 4 }, () => loadOrCreateMachineKey(path)),
    );

    for (const key of keys) {
      expect(key).toEqual(keys[0]);
    }
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});
