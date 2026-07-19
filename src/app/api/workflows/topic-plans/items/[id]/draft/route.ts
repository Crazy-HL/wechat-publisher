import { NextResponse } from "next/server";
import { z } from "zod";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { userFacingDraftGenerationError } from "@/modules/workflows/drafts";
import { createApplicationWorkflowDraftService } from "../../../../drafts/service";

const inputSchema = z.object({ instruction: z.string().max(4000).default("") });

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
    const input = inputSchema.parse(await request.json());
    const result = await (await createApplicationWorkflowDraftService()).generateTopicPlanItemDraft({
      itemId: id,
      instruction: input.instruction,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Unable to generate workflow draft", error);
    return NextResponse.json(
      { error: userFacingDraftGenerationError(error) },
      { status: 400 },
    );
  }
}
