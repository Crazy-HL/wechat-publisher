import { NextResponse } from "next/server";
import { createBrandService } from "@/modules/brand/service";
import { brandProfileInputSchema } from "@/modules/brand/schema";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";

async function createApplicationBrandService() {
  const { database } = await createServerAuthContext();
  return createBrandService(database);
}

export async function GET() {
  try {
    const profile = await (await createApplicationBrandService()).getActive();
    return NextResponse.json({
      brand: profile ? brandProfileInputSchema.parse(profile) : null,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to load brand settings" },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = brandProfileInputSchema.parse(await request.json());
    const profile = await (await createApplicationBrandService()).save(input);
    return NextResponse.json({
      brand: brandProfileInputSchema.parse(profile),
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to save brand settings" },
      { status: 400 },
    );
  }
}
