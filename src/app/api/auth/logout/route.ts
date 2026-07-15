import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/modules/auth/cookies";
import { guardMutationRequest } from "@/modules/security/mutation-request";

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "none" });
  if (rejection) {
    return rejection;
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
