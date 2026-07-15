import { NextRequest, NextResponse } from "next/server";
import { sessionCookieName } from "@/modules/auth/cookies";
import { createServerAuthContext } from "@/modules/auth/server-context";

const publicPaths = new Set([
  "/login",
  "/api/auth/status",
  "/api/auth/bootstrap",
  "/api/auth/login",
]);

export async function proxy(request: NextRequest) {
  if (publicPaths.has(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(sessionCookieName)?.value;
  try {
    if (!token) {
      throw new Error("Missing session");
    }
    await (await createServerAuthContext()).verifySession(token);
    return NextResponse.next();
  } catch {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.delete(sessionCookieName);
    return response;
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
