import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowRepository } from "@/modules/workflows/repository";

export async function GET() {
  try {
    const { database } = await createServerAuthContext();
    const topicPlan = await createWorkflowRepository(database).getActiveTopicPlanWithItems();
    return NextResponse.json({ topicPlan });
  } catch {
    return NextResponse.json(
      { error: "Unable to load workflow topic plan" },
      { status: 400 },
    );
  }
}
