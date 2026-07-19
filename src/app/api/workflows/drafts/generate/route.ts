import { NextResponse } from "next/server";
import { z } from "zod";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { userFacingDraftGenerationError } from "@/modules/workflows/drafts";
import { createApplicationWorkflowDraftService } from "../service";

const inputSchema = z.object({ instruction: z.string().max(4000).default("") });

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const input = inputSchema.parse(await request.json());
    const draft = await (
      await createApplicationWorkflowDraftService()
    ).generateDraft(input);
    return NextResponse.json({ draft });
  } catch (error) {
    console.error("Unable to generate workflow draft", error);
    return NextResponse.json(
      { error: userFacingDraftGenerationError(error) },
      { status: 400 },
    );
  }
}
