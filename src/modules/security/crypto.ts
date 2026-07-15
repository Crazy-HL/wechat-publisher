import {
  randomBytes,
  scrypt as scryptCallback,
  webcrypto,
} from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const subtle = webcrypto.subtle;
const envelopeVersion = "v1";
const initializationVectorLength = 12;
const base64UrlPattern = /^[A-Za-z0-9_-]+$/;

function decodeCanonicalBase64Url(value: string): Buffer {
  if (!base64UrlPattern.test(value)) {
    throw new Error("Invalid encrypted value");
  }

  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) {
    throw new Error("Invalid encrypted value");
  }

  return decoded;
}

export async function deriveEncryptionKey(
  password: string,
  salt: Uint8Array,
): Promise<Uint8Array> {
  return new Uint8Array((await scrypt(password, salt, 32)) as Buffer);
}

async function encryptBytes(
  plaintext: Uint8Array,
  keyBytes: Uint8Array,
): Promise<string> {
  const initializationVector = randomBytes(initializationVectorLength);
  const key = await subtle.importKey(
    "raw",
    keyBytes,
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const ciphertext = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv: initializationVector },
      key,
      plaintext,
    ),
  );

  return [
    envelopeVersion,
    Buffer.from(initializationVector).toString("base64url"),
    Buffer.from(ciphertext).toString("base64url"),
  ].join(".");
}

async function decryptBytes(
  envelope: string,
  keyBytes: Uint8Array,
): Promise<Uint8Array> {
  const parts = envelope.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted value");
  }

  const [version, initializationVectorValue, ciphertextValue] = parts;
  if (
    version !== envelopeVersion ||
    !initializationVectorValue ||
    !ciphertextValue
  ) {
    throw new Error("Invalid encrypted value");
  }

  const initializationVector = decodeCanonicalBase64Url(
    initializationVectorValue,
  );
  const ciphertext = decodeCanonicalBase64Url(ciphertextValue);
  if (
    initializationVector.length !== initializationVectorLength ||
    ciphertext.length < 16
  ) {
    throw new Error("Invalid encrypted value");
  }

  const key = await subtle.importKey(
    "raw",
    keyBytes,
    "AES-GCM",
    false,
    ["decrypt"],
  );
  return new Uint8Array(
    await subtle.decrypt(
      { name: "AES-GCM", iv: initializationVector },
      key,
      ciphertext,
    ),
  );
}

export function encryptSecret(
  plaintext: string,
  keyBytes: Uint8Array,
): Promise<string> {
  return encryptBytes(new TextEncoder().encode(plaintext), keyBytes);
}

export async function decryptSecret(
  envelope: string,
  keyBytes: Uint8Array,
): Promise<string> {
  return new TextDecoder().decode(await decryptBytes(envelope, keyBytes));
}

export function wrapDataKey(
  dataKey: Uint8Array,
  wrappingKey: Uint8Array,
): Promise<string> {
  return encryptBytes(dataKey, wrappingKey);
}

export function unwrapDataKey(
  envelope: string,
  wrappingKey: Uint8Array,
): Promise<Uint8Array> {
  return decryptBytes(envelope, wrappingKey);
}
