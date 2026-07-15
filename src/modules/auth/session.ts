import { jwtVerify, SignJWT } from "jose";

export async function createSessionToken(
  adminId: string,
  secret: Uint8Array,
): Promise<string> {
  return new SignJWT({ adminId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(secret);
}

export async function verifySessionToken(
  token: string,
  secret: Uint8Array,
): Promise<{ adminId: string }> {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
  });

  if (typeof payload.adminId !== "string") {
    throw new Error("Invalid session");
  }

  return { adminId: payload.adminId };
}
