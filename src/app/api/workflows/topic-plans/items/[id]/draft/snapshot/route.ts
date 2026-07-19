import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { articleDraftInputSchema } from "@/modules/workflows/drafts";
import { createWorkflowRepository } from "@/modules/workflows/repository";

const inputSchema = z.object({ currentDraft: articleDraftInputSchema });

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
    const item = await createWorkflowRepository((await createServerAuthContext()).database).updateTopicPlanItemDraft(id, {
      draftJson: JSON.stringify(input.currentDraft),
      articleHtml: input.currentDraft.articleHtml,
      coverPath: input.currentDraft.coverPath,
      coverUrl: input.currentDraft.coverUrl,
      status: input.currentDraft.coverPath ? "cover_ready" : "drafted",
    });
    return NextResponse.json({ item });
  } catch {
    return NextResponse.json(
      { error: "Unable to save workflow draft snapshot" },
      { status: 400 },
    );
  }
}
