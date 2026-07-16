import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function GET() {
  try {
    return NextResponse.json(await (await createApplicationWorkflowService()).list());
  } catch {
    return NextResponse.json(
      { error: "Unable to load workflows" },
      { status: 500 },
    );
  }
}
