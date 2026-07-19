import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createBrandService } from "@/modules/brand/service";
import { createWorkflowRepository } from "@/modules/workflows/repository";
import { createWorkflowService } from "@/modules/workflows/service";
import { WorkflowsWorkspace } from "../../workflows-workspace";

export const dynamic = "force-dynamic";

type WorkflowItemPageProps = {
  params: Promise<{ id: string }>;
};

async function loadWorkflows() {
  const { database } = await createServerAuthContext();
  const [workflowState, brand, topicPlan] = await Promise.all([
    createWorkflowService(database).list(),
    createBrandService(database).getActive(),
    createWorkflowRepository(database).getActiveTopicPlanWithItems(),
  ]);
  return { ...workflowState, brand, topicPlan };
}

export default async function WorkflowItemPage({ params }: WorkflowItemPageProps) {
  const { id } = await params;
  const { templates, runs, brand, topicPlan } = await loadWorkflows();
  const selectedItem = topicPlan?.items.find((item) => item.id === id);

  if (topicPlan && !selectedItem) {
    notFound();
  }

  return (
    <AppShell activePath="/workflows">
      <WorkflowsWorkspace
        initialBrand={brand}
        initialTemplates={templates}
        initialRuns={runs}
        initialTopicPlan={topicPlan}
        initialWorkspaceMode="article"
        initialSelectedTopicItemId={id}
      />
    </AppShell>
  );
}
