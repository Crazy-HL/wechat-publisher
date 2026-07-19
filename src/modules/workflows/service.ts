import { defaultGzhDesignTheme } from "@/modules/design-themes/catalog";
import type { AppDatabase } from "@/modules/db/client";
import { createWorkflowRepository } from "./repository";
import {
  defaultWorkflowSteps,
  workflowRunCreateSchema,
  workflowTemplateCreateSchema,
  workflowTemplateUpdateSchema,
  workflowTransitionSchema,
  type NewWorkflowTemplate,
  type WorkflowRunStep,
  type WorkflowRunStatus,
  type WorkflowRunCreateInput,
  type WorkflowTemplateCreateInput,
  type WorkflowTemplateUpdateInput,
  type WorkflowTransitionInput,
} from "./schema";

const terminalRunStatuses = new Set<WorkflowRunStatus>(["published", "cancelled"]);

const assistedArticleWorkflowSteps = [
  { key: "topic", name: "选题", type: "topic", executorType: "manual" },
  { key: "writing", name: "AI 写作", type: "writing", executorType: "ai_text" },
  { key: "image", name: "AI 配图", type: "image", executorType: "ai_image" },
  { key: "review", name: "人工审核", type: "review", executorType: "manual" },
  {
    key: "publish",
    name: "发布草稿",
    type: "publish",
    executorType: "wechat_publish",
  },
] satisfies NewWorkflowTemplate["steps"];

const imageTextWorkflowSteps = [
  { key: "topic", name: "素材主题", type: "topic", executorType: "manual" },
  { key: "writing", name: "贴图文案", type: "writing", executorType: "ai_text" },
  { key: "image", name: "贴图素材", type: "image", executorType: "manual" },
  { key: "review", name: "人工审核", type: "review", executorType: "manual" },
  {
    key: "publish",
    name: "发布贴图",
    type: "publish",
    executorType: "wechat_publish",
  },
] satisfies NewWorkflowTemplate["steps"];

const builtInSkillWorkflowTemplates = [
  {
    name: "公众号自动发布流程",
    description: "从选题、写作、配图、审核到发布草稿的默认流程",
    status: "active",
    automationMode: "assisted",
    publishMethod: "api",
    defaultAuthor: "",
    defaultTheme: defaultGzhDesignTheme.id,
    defaultColor: defaultGzhDesignTheme.color,
    steps: assistedArticleWorkflowSteps,
  },
  {
    name: "公众号浏览器发布流程",
    description: "参考 baoyu-post-to-wechat 的浏览器发布路径，通过已登录公众号后台保存草稿。",
    status: "active",
    automationMode: "assisted",
    publishMethod: "browser",
    defaultAuthor: "",
    defaultTheme: defaultGzhDesignTheme.id,
    defaultColor: defaultGzhDesignTheme.color,
    steps: assistedArticleWorkflowSteps,
  },
  {
    name: "公众号远程 API 发布流程",
    description: "参考 baoyu-post-to-wechat 的远程 API 路径，适合本机 IP 不在公众号白名单时使用。",
    status: "active",
    automationMode: "assisted",
    publishMethod: "remote-api",
    defaultAuthor: "",
    defaultTheme: defaultGzhDesignTheme.id,
    defaultColor: defaultGzhDesignTheme.color,
    steps: assistedArticleWorkflowSteps,
  },
  {
    name: "公众号贴图发布流程",
    description: "参考 baoyu-post-to-wechat 的贴图/图文路径，整理多张图片后通过浏览器发布。",
    status: "active",
    automationMode: "assisted",
    publishMethod: "browser",
    defaultAuthor: "",
    defaultTheme: defaultGzhDesignTheme.id,
    defaultColor: defaultGzhDesignTheme.color,
    steps: imageTextWorkflowSteps,
  },
] satisfies NewWorkflowTemplate[];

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
      const templates = await repository.listTemplates();
      for (const template of builtInSkillWorkflowTemplates) {
        const alreadySeeded = templates.some(
          (candidate) =>
            candidate.name === template.name &&
            candidate.automationMode === template.automationMode &&
            candidate.publishMethod === template.publishMethod &&
            candidate.steps.length === template.steps.length &&
            candidate.steps.every((step, index) => {
              const builtInStep = template.steps[index];
              return (
                builtInStep !== undefined &&
                step.key === builtInStep.key &&
                step.type === builtInStep.type &&
                step.executorType === builtInStep.executorType
              );
            }),
        );
        if (alreadySeeded) {
          continue;
        }
        templates.push(await repository.createTemplate(template));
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
      if (current.type === "publish" && current.executorType === "wechat_publish") {
        throw new Error("WeChat publish step must use the publish service");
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
