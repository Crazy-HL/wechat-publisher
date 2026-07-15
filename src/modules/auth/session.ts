import { jwtVerify, SignJWT } from "jose";

const sessionLifetimeSeconds = 12 * 60 * 60;

export async function createSessionToken(
  adminId: string,
  sessionGeneration: number,
  secret: Uint8Array,
): Promise<string> {
  const issuedAt = Math.floor(Date.now() / 1000);
  return new SignJWT({ adminId, sessionGeneration })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + sessionLifetimeSeconds)
    .sign(secret);
}

export async function verifySessionToken(
  token: string,
  secret: Uint8Array,
): Promise<{ adminId: string; sessionGeneration: number }> {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
    maxTokenAge: sessionLifetimeSeconds,
    requiredClaims: ["iat", "exp"],
  });

  if (
    typeof payload.adminId !== "string" ||
    !Number.isSafeInteger(payload.sessionGeneration) ||
    (payload.sessionGeneration as number) < 0 ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number" ||
    payload.exp - payload.iat > sessionLifetimeSeconds
  ) {
    throw new Error("Invalid session");
  }

  return {
    adminId: payload.adminId,
    sessionGeneration: payload.sessionGeneration as number,
  };
}
