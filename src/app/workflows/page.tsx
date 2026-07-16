import { AppShell } from "@/components/app-shell";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowService } from "@/modules/workflows/service";
import { WorkflowsWorkspace } from "./workflows-workspace";

export const dynamic = "force-dynamic";

async function loadWorkflows() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database).list();
}

export default async function WorkflowsPage() {
  const { templates, runs } = await loadWorkflows();

  return (
    <AppShell activePath="/workflows">
      <WorkflowsWorkspace initialTemplates={templates} initialRuns={runs} />
    </AppShell>
  );
}
