import { NextResponse } from "next/server";
import { z } from "zod";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { articleDraftInputSchema } from "@/modules/workflows/drafts";
import { createApplicationWorkflowDraftService } from "../service";

const inputSchema = z.object({
  currentDraft: articleDraftInputSchema,
  topicPlanItemId: z.string().max(100).optional(),
  scheduledPublishAt: z.number().int().nonnegative().nullable().optional(),
});

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = inputSchema.parse(await request.json());
    const run = await (await createApplicationWorkflowDraftService()).confirmDraft({
      currentDraft: input.currentDraft,
      topicPlanItemId: input.topicPlanItemId,
      scheduledPublishAt: input.scheduledPublishAt,
    });
    return NextResponse.json({ run });
  } catch {
    return NextResponse.json(
      { error: "Unable to confirm workflow draft" },
      { status: 400 },
    );
  }
}
