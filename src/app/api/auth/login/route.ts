import { NextResponse } from "next/server";
import { z } from "zod";
import { setSessionCookie } from "@/modules/auth/cookies";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const loginSchema = z.object({
  password: z.string().min(1).max(1024),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = loginSchema.parse(await request.json());
    const { auth } = await createServerAuthContext();
    const session = await auth.login(input.password);
    const response = NextResponse.json({ ok: true });
    setSessionCookie(response, session.token);
    return response;
  } catch {
    return NextResponse.json(
      { error: "Unable to authenticate" },
      { status: 401 },
    );
  }
}
