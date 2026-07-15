import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";

export async function GET() {
  try {
    const { auth } = await createServerAuthContext();
    return NextResponse.json({ hasAdmin: await auth.hasAdmin() });
  } catch {
    return NextResponse.json(
      { error: "Unable to authenticate" },
      { status: 500 },
    );
  }
}
