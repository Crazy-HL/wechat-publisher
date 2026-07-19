import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createWorkflowPublishService } from "@/modules/workflows/publishing";

const inputSchema = z.object({
  scheduledPublishAt: z.number().int().nonnegative(),
});

async function createApplicationWorkflowPublishService() {
  const { database } = await createServerAuthContext();
  return createWorkflowPublishService(database);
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
    const [{ id }, input] = await Promise.all([
      context.params,
      request.json().then((body) => inputSchema.parse(body)),
    ]);
    const run = await (await createApplicationWorkflowPublishService()).scheduleRun(id, input.scheduledPublishAt);
    return NextResponse.json({ run });
  } catch {
    return NextResponse.json(
      { error: "Unable to schedule workflow publish" },
      { status: 400 },
    );
  }
}
