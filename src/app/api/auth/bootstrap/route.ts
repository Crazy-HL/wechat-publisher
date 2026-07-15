import { NextResponse } from "next/server";
import { z } from "zod";
import { setSessionCookie } from "@/modules/auth/cookies";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";

const bootstrapSchema = z.object({
  password: z.string().min(12).max(1024),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = bootstrapSchema.parse(await request.json());
    const { auth } = await createServerAuthContext();
    if (await auth.hasAdmin()) {
      return NextResponse.json(
        { error: "Unable to authenticate" },
        { status: 409 },
      );
    }

    const session = await auth.bootstrap(input.password);
    const response = NextResponse.json({ ok: true });
    setSessionCookie(response, session.token);
    return response;
  } catch (error) {
    const conflict =
      error instanceof Error &&
      error.message === "Administrator already exists";
    return NextResponse.json(
      { error: "Unable to authenticate" },
      { status: conflict ? 409 : 400 },
    );
  }
}
