import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const { id } = await context.params;
    const run = await (await createApplicationWorkflowService()).transitionRun(
      id,
      await request.json(),
    );
    return NextResponse.json({ run });
  } catch {
    return NextResponse.json(
      { error: "Unable to transition workflow run" },
      { status: 400 },
    );
  }
}
