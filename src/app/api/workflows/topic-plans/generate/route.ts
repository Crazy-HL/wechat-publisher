import { NextResponse } from "next/server";
import { z } from "zod";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { userFacingDraftGenerationError } from "@/modules/workflows/drafts";
import { createApplicationWorkflowDraftService } from "../../drafts/service";

const inputSchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
  instruction: z.string().max(2000).default(""),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = inputSchema.parse(await request.json());
    const topicPlan = await (
      await createApplicationWorkflowDraftService()
    ).generateTopicPlan(input);
    return NextResponse.json({ topicPlan });
  } catch (error) {
    console.error("Unable to generate workflow topic plan", error);
    return NextResponse.json(
      { error: userFacingDraftGenerationError(error, "topicPlan") },
      { status: 400 },
    );
  }
}
