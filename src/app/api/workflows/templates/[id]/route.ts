import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const { id } = await context.params;
    const template = await (await createApplicationWorkflowService()).updateTemplate(
      id,
      await request.json(),
    );
    return NextResponse.json({ template });
  } catch {
    return NextResponse.json(
      { error: "Unable to update workflow template" },
      { status: 400 },
    );
  }
}
