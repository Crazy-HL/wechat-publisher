import type { AppDatabase } from "@/modules/db/client";
import { createWorkflowRepository } from "./repository";
import {
  defaultWorkflowSteps,
  workflowRunCreateSchema,
  workflowTemplateCreateSchema,
  workflowTemplateUpdateSchema,
  workflowTransitionSchema,
  type WorkflowRunStep,
  type WorkflowRunStatus,
  type WorkflowRunCreateInput,
  type WorkflowTemplateCreateInput,
  type WorkflowTemplateUpdateInput,
  type WorkflowTransitionInput,
} from "./schema";

const terminalRunStatuses = new Set<WorkflowRunStatus>(["published", "cancelled"]);

const defaultOfficialAccountWorkflowTemplate = {
  name: "公众号自动发布流程",
  description: "从选题、写作、配图、审核到发布草稿的默认流程",
  status: "active" as const,
  automationMode: "manual" as const,
  publishMethod: "api" as const,
  defaultAuthor: "",
  defaultTheme: "default",
  defaultColor: "#ee7246",
};

function statusForCurrentStep(step: WorkflowRunStep): WorkflowRunStatus {
  if (step.type === "review") {
    return "reviewing";
  }
  if (step.type === "publish") {
    return "ready_to_publish";
  }
  return "running";
}

export function createWorkflowService(database: AppDatabase) {
  const repository = createWorkflowRepository(database);

  return {
    async list() {
      let templates = await repository.listTemplates();
      if (templates.length === 0) {
        const defaultTemplate = await repository.createTemplate({
          ...defaultOfficialAccountWorkflowTemplate,
          steps: defaultWorkflowSteps,
        });
        templates = [defaultTemplate];
      }
      const runs = await repository.listRunsWithSteps();
      return { templates, runs };
    },

    async createTemplate(input: WorkflowTemplateCreateInput) {
      const parsed = workflowTemplateCreateSchema.parse(input);
      return repository.createTemplate({ ...parsed, steps: defaultWorkflowSteps });
    },

    async updateTemplate(id: string, input: WorkflowTemplateUpdateInput) {
      const parsed = workflowTemplateUpdateSchema.parse(input);
      const updated = await repository.updateTemplate(id, parsed);
      if (!updated) {
        throw new Error("Workflow template not found");
      }
      return updated;
    },

    async createRun(input: WorkflowRunCreateInput) {
      const parsed = workflowRunCreateSchema.parse(input);
      const template = await repository.getTemplate(parsed.templateId);
      if (!template) {
        throw new Error("Workflow template not found");
      }
      if (template.steps.length === 0) {
        throw new Error("Workflow template has no steps");
      }

      return repository.createRunWithSteps(
        {
          templateId: template.id,
          title: parsed.title,
          topic: parsed.topic,
          columnName: parsed.columnName,
          status: "draft",
          currentStepKey: template.steps[0]!.key,
          scheduledPublishAt:
            parsed.scheduledPublishAt === undefined || parsed.scheduledPublishAt === null
              ? null
              : new Date(parsed.scheduledPublishAt),
          sourceUrl: parsed.sourceUrl,
          articlePath: "",
          coverPath: "",
          notes: parsed.notes,
        },
        template.steps.map((step, index) => ({
          runId: "",
          stepKey: step.key,
          name: step.name,
          type: step.type,
          executorType: step.executorType,
          status: "pending",
          orderIndex: index,
          startedAt: null,
          completedAt: null,
          errorMessage: "",
          notes: "",
          outputJson: "{}",
        })),
      );
    },

    async transitionRun(id: string, input: WorkflowTransitionInput) {
      const parsed = workflowTransitionSchema.parse(input);
      const run = await repository.getRunWithSteps(id);
      if (!run) {
        throw new Error("Workflow run not found");
      }
      if (terminalRunStatuses.has(run.status)) {
        throw new Error("Workflow run is terminal");
      }

      const now = new Date();
      const steps = run.steps.map((step) => ({ ...step }));
      const currentIndex = steps.findIndex((step) => step.stepKey === run.currentStepKey);
      if (currentIndex < 0) {
        throw new Error("Current step not found");
      }
      const current = steps[currentIndex]!;
      const nextRun = { ...run, updatedAt: now };

      if (parsed.action === "cancel") {
        nextRun.status = "cancelled";
        return repository.updateRunAndSteps(nextRun, steps);
      }

      if (parsed.action === "start") {
        if (current.status !== "pending") {
          throw new Error("Current step is not pending");
        }
        current.status = "running";
        current.startedAt = current.startedAt ?? now;
        current.updatedAt = now;
        nextRun.status = statusForCurrentStep(current);
        return repository.updateRunAndSteps(nextRun, steps);
      }

      if (parsed.action === "block") {
        if (current.status !== "running") {
          throw new Error("Current step is not running");
        }
        current.status = "blocked";
        current.notes = parsed.notes;
        current.updatedAt = now;
        nextRun.status = "blocked";
        return repository.updateRunAndSteps(nextRun, steps);
      }

      if (parsed.action === "resume") {
        if (current.status !== "blocked") {
          throw new Error("Current step is not blocked");
        }
        current.status = "running";
        current.updatedAt = now;
        nextRun.status = statusForCurrentStep(current);
        return repository.updateRunAndSteps(nextRun, steps);
      }

      if (current.status !== "running") {
        throw new Error("Current step is not running");
      }
      current.status = "completed";
      current.notes = parsed.notes || current.notes;
      current.completedAt = now;
      current.updatedAt = now;

      const nextStep = steps[currentIndex + 1];
      if (!nextStep) {
        nextRun.status = "published";
        return repository.updateRunAndSteps(nextRun, steps);
      }

      nextRun.currentStepKey = nextStep.stepKey;
      nextStep.status = "running";
      nextStep.startedAt = nextStep.startedAt ?? now;
      nextStep.updatedAt = now;
      nextRun.status = statusForCurrentStep(nextStep);
      return repository.updateRunAndSteps(nextRun, steps);
    },
  };
}

export type WorkflowService = ReturnType<typeof createWorkflowService>;
