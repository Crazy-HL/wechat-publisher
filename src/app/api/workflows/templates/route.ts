import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const template = await (await createApplicationWorkflowService()).createTemplate(
      await request.json(),
    );
    return NextResponse.json({ template });
  } catch {
    return NextResponse.json(
      { error: "Unable to create workflow template" },
      { status: 400 },
    );
  }
}
