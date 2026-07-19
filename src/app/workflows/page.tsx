import { AppShell } from "@/components/app-shell";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createBrandService } from "@/modules/brand/service";
import { createWorkflowRepository } from "@/modules/workflows/repository";
import { createWorkflowService } from "@/modules/workflows/service";
import { WorkflowsWorkspace } from "./workflows-workspace";

export const dynamic = "force-dynamic";

async function loadWorkflows() {
  const { database } = await createServerAuthContext();
  const [workflowState, brand, topicPlan] = await Promise.all([
    createWorkflowService(database).list(),
    createBrandService(database).getActive(),
    createWorkflowRepository(database).getActiveTopicPlanWithItems(),
  ]);
  return { ...workflowState, brand, topicPlan };
}

export default async function WorkflowsPage() {
  const { templates, runs, brand, topicPlan } = await loadWorkflows();

  return (
    <AppShell activePath="/workflows">
      <WorkflowsWorkspace
        initialBrand={brand}
        initialTemplates={templates}
        initialRuns={runs}
        initialTopicPlan={topicPlan}
      />
    </AppShell>
  );
}
