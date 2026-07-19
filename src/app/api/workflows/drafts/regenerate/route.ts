import { NextResponse } from "next/server";
import { z } from "zod";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { articleDraftInputSchema } from "@/modules/workflows/drafts";
import { createApplicationWorkflowDraftService } from "../service";

const inputSchema = z.object({
  currentDraft: articleDraftInputSchema,
  instruction: z.string().max(4000).default(""),
  topicPlanItemId: z.string().max(100).optional(),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = inputSchema.parse(await request.json());
    const draft = await (await createApplicationWorkflowDraftService()).regenerateDraft({
      currentDraft: input.currentDraft,
      instruction: input.instruction,
      topicPlanItemId: input.topicPlanItemId,
    });
    return NextResponse.json({ draft });
  } catch {
    return NextResponse.json(
      { error: "Unable to regenerate workflow draft" },
      { status: 400 },
    );
  }
}
