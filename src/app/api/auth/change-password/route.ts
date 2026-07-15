import { NextResponse } from "next/server";
import { z } from "zod";
import { clearSessionCookie } from "@/modules/auth/cookies";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  nextPassword: z.string().min(12).max(1024),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = changePasswordSchema.parse(await request.json());
    const { auth } = await createServerAuthContext();
    await auth.changePassword(input.currentPassword, input.nextPassword);
    const response = NextResponse.json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Unable to authenticate" },
      { status: 401 },
    );
  }
}
