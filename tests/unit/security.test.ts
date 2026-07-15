import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { decodeJwt, SignJWT } from "jose";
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

const base64UrlAlphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function makeNonCanonicalBase64Url(value: string): string {
  const lastCharacter = value.at(-1);
  if (!lastCharacter || value.length % 4 !== 3) {
    throw new Error("Test value must have two unused base64url pad bits");
  }

  const index = base64UrlAlphabet.indexOf(lastCharacter);
  if (index < 0 || (index & 0b11) !== 0) {
    throw new Error("Test value must be canonical base64url");
  }

  return `${value.slice(0, -1)}${base64UrlAlphabet[index | 0b01]}`;
}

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
    const token = await createSessionToken("admin-1", 7, secret);

    expect(token).not.toContain("admin-1");
    const payload = decodeJwt(token);
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(12 * 60 * 60);
    await expect(verifySessionToken(token, secret)).resolves.toEqual({
      adminId: "admin-1",
      sessionGeneration: 7,
    });
    await expect(
      verifySessionToken(token, randomBytes(32)),
    ).rejects.toThrow();
  });

  it("rejects a session without a nonnegative integer session generation", async () => {
    const secret = randomBytes(32);
    const invalidGenerations = [undefined, -1, 1.5, "1"];

    for (const sessionGeneration of invalidGenerations) {
      const token = await new SignJWT({
        adminId: "admin-1",
        sessionGeneration,
      })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("12h")
        .sign(secret);

      await expect(verifySessionToken(token, secret)).rejects.toThrow(
        "Invalid session",
      );
    }
  });

  it("rejects a session without an expiration claim", async () => {
    const secret = randomBytes(32);
    const token = await new SignJWT({
      adminId: "admin-1",
      sessionGeneration: 0,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .sign(secret);

    await expect(verifySessionToken(token, secret)).rejects.toThrow();
  });

  it("rejects a session without an issued-at claim", async () => {
    const secret = randomBytes(32);
    const token = await new SignJWT({
      adminId: "admin-1",
      sessionGeneration: 0,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("12h")
      .sign(secret);

    await expect(verifySessionToken(token, secret)).rejects.toThrow();
  });

  it("rejects an expired session", async () => {
    const secret = randomBytes(32);
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({
      adminId: "admin-1",
      sessionGeneration: 0,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(now - 60)
      .setExpirationTime(now - 1)
      .sign(secret);

    await expect(verifySessionToken(token, secret)).rejects.toThrow();
  });

  it("rejects a session signed with a non-HS256 algorithm", async () => {
    const secret = randomBytes(64);
    const token = await new SignJWT({
      adminId: "admin-1",
      sessionGeneration: 0,
    })
      .setProtectedHeader({ alg: "HS512" })
      .setIssuedAt()
      .setExpirationTime("12h")
      .sign(secret);

    await expect(verifySessionToken(token, secret)).rejects.toThrow();
  });

  it("rejects a session whose declared lifetime exceeds twelve hours", async () => {
    const secret = randomBytes(32);
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({
      adminId: "admin-1",
      sessionGeneration: 0,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(now)
      .setExpirationTime(now + 12 * 60 * 60 + 1)
      .sign(secret);

    await expect(verifySessionToken(token, secret)).rejects.toThrow();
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

  it("rejects malformed encrypted envelope structure and components", async () => {
    const key = randomBytes(32);
    const envelope = await encryptSecret("fixture", key);
    const [version, initializationVector, ciphertext] = envelope.split(".");
    const malformedEnvelopes = [
      `${envelope}.extra`,
      `v2.${initializationVector}.${ciphertext}`,
      `${version}.${initializationVector}!.${ciphertext}`,
      `${version}.AA.${ciphertext}`,
      `${version}.${initializationVector}.${Buffer.alloc(15).toString("base64url")}`,
    ];

    for (const malformedEnvelope of malformedEnvelopes) {
      await expect(decryptSecret(malformedEnvelope, key)).rejects.toThrow(
        "Invalid encrypted value",
      );
    }
  });

  it("rejects a noncanonical base64url initialization vector", async () => {
    const key = randomBytes(32);
    const envelope = await encryptSecret("fixture", key);
    const [version, initializationVector, ciphertext] = envelope.split(".");
    const noncanonicalInitializationVector = `${initializationVector}A`;

    expect(
      Buffer.from(noncanonicalInitializationVector, "base64url"),
    ).toEqual(Buffer.from(initializationVector, "base64url"));
    await expect(
      decryptSecret(
        `${version}.${noncanonicalInitializationVector}.${ciphertext}`,
        key,
      ),
    ).rejects.toThrow("Invalid encrypted value");
  });

  it("rejects noncanonical base64url ciphertext", async () => {
    const key = randomBytes(32);
    const envelope = await encryptSecret("canonicalization", key);
    const [version, initializationVector, ciphertext] = envelope.split(".");
    const noncanonicalCiphertext = makeNonCanonicalBase64Url(ciphertext);

    expect(Buffer.from(noncanonicalCiphertext, "base64url")).toEqual(
      Buffer.from(ciphertext, "base64url"),
    );
    await expect(
      decryptSecret(
        `${version}.${initializationVector}.${noncanonicalCiphertext}`,
        key,
      ),
    ).rejects.toThrow("Invalid encrypted value");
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
    expect(await readdir(join(directory, "nested"))).toEqual(["machine.key"]);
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
    expect(await readdir(directory)).toEqual(["machine.key"]);
  });

  it.each([
    ["empty", new Uint8Array()],
    ["partial", randomBytes(8)],
  ])(
    "waits for an in-progress %s machine-key write",
    async (_state, initialValue) => {
      const directory = await mkdtemp(
        join(tmpdir(), "wechat-publisher-security-in-progress-"),
      );
      temporaryDirectories.push(directory);
      const path = join(directory, "machine.key");
      const expected = randomBytes(32);
      await writeFile(path, initialValue, { mode: 0o644 });

      const writer = new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          writeFile(path, expected).then(() => resolve(), reject);
        }, 25);
      });

      let actual: Uint8Array;
      try {
        actual = await loadOrCreateMachineKey(path);
      } finally {
        await writer;
      }

      expect(actual).toEqual(new Uint8Array(expected));
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    },
  );
});
