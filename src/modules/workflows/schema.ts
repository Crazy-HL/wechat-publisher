import { z } from "zod";

export const workflowTemplateStatusSchema = z.enum(["active", "paused"]);
export const workflowAutomationModeSchema = z.enum([
  "manual",
  "assisted",
  "automatic",
]);
export const workflowPublishMethodSchema = z.enum([
  "api",
  "browser",
  "remote-api",
]);
export const workflowRunStatusSchema = z.enum([
  "draft",
  "running",
  "blocked",
  "reviewing",
  "ready_to_publish",
  "published",
  "failed",
  "cancelled",
]);
export const workflowStepTypeSchema = z.enum([
  "topic",
  "writing",
  "image",
  "review",
  "publish",
]);
export const workflowExecutorTypeSchema = z.enum([
  "manual",
  "ai_text",
  "ai_image",
  "wechat_publish",
]);
export const workflowStepStatusSchema = z.enum([
  "pending",
  "running",
  "blocked",
  "completed",
  "failed",
  "skipped",
]);
export const workflowTransitionActionSchema = z.enum([
  "start",
  "complete_current_step",
  "block",
  "resume",
  "cancel",
]);

export const workflowStepDefinitionSchema = z.object({
  key: z.string().min(1).max(50),
  name: z.string().min(1).max(80),
  type: workflowStepTypeSchema,
  executorType: workflowExecutorTypeSchema,
});

export type WorkflowStepDefinition = z.infer<typeof workflowStepDefinitionSchema>;

export const defaultWorkflowSteps = [
  { key: "topic", name: "选题", type: "topic", executorType: "manual" },
  { key: "writing", name: "写作", type: "writing", executorType: "manual" },
  { key: "image", name: "配图", type: "image", executorType: "manual" },
  { key: "review", name: "审核", type: "review", executorType: "manual" },
  { key: "publish", name: "发布草稿", type: "publish", executorType: "manual" },
] satisfies WorkflowStepDefinition[];

export const workflowTemplateCreateSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(""),
  status: workflowTemplateStatusSchema.default("active"),
  automationMode: workflowAutomationModeSchema.default("manual"),
  publishMethod: workflowPublishMethodSchema.default("api"),
  defaultAuthor: z.string().max(64).default(""),
  defaultTheme: z.string().min(1).max(40).default("default"),
  defaultColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ee7246"),
});

export const workflowTemplateUpdateSchema = workflowTemplateCreateSchema.partial();

export const workflowRunCreateSchema = z.object({
  templateId: z.string().min(1),
  title: z.string().min(1).max(160),
  topic: z.string().max(2000).default(""),
  columnName: z.string().max(80).default(""),
  scheduledPublishAt: z.number().int().nonnegative().nullable().optional(),
  sourceUrl: z.string().max(2048).default(""),
  notes: z.string().max(4000).default(""),
});

export const workflowTransitionSchema = z.object({
  action: workflowTransitionActionSchema,
  notes: z.string().max(4000).default(""),
});

export type WorkflowTemplateStatus = z.infer<typeof workflowTemplateStatusSchema>;
export type WorkflowAutomationMode = z.infer<typeof workflowAutomationModeSchema>;
export type WorkflowPublishMethod = z.infer<typeof workflowPublishMethodSchema>;
export type WorkflowRunStatus = z.infer<typeof workflowRunStatusSchema>;
export type WorkflowStepType = z.infer<typeof workflowStepTypeSchema>;
export type WorkflowExecutorType = z.infer<typeof workflowExecutorTypeSchema>;
export type WorkflowStepStatus = z.infer<typeof workflowStepStatusSchema>;
export type WorkflowTransitionAction = z.infer<typeof workflowTransitionActionSchema>;
export type WorkflowTemplateCreateInput = z.input<typeof workflowTemplateCreateSchema>;
export type WorkflowTemplateUpdateInput = z.input<typeof workflowTemplateUpdateSchema>;
export type WorkflowRunCreateInput = z.input<typeof workflowRunCreateSchema>;
export type WorkflowTransitionInput = z.input<typeof workflowTransitionSchema>;

export type WorkflowTemplate = {
  id: string;
  name: string;
  description: string;
  status: WorkflowTemplateStatus;
  automationMode: WorkflowAutomationMode;
  publishMethod: WorkflowPublishMethod;
  defaultAuthor: string;
  defaultTheme: string;
  defaultColor: string;
  steps: WorkflowStepDefinition[];
  createdAt: Date;
  updatedAt: Date;
};

export type WorkflowRun = {
  id: string;
  templateId: string;
  title: string;
  topic: string;
  columnName: string;
  status: WorkflowRunStatus;
  currentStepKey: string;
  scheduledPublishAt: Date | null;
  sourceUrl: string;
  articlePath: string;
  coverPath: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkflowRunStep = {
  id: string;
  runId: string;
  stepKey: string;
  name: string;
  type: WorkflowStepType;
  executorType: WorkflowExecutorType;
  status: WorkflowStepStatus;
  orderIndex: number;
  startedAt: Date | null;
  completedAt: Date | null;
  errorMessage: string;
  notes: string;
  outputJson: string;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkflowRunWithSteps = WorkflowRun & {
  steps: WorkflowRunStep[];
  templateName: string;
};

export type NewWorkflowTemplate = Omit<
  WorkflowTemplate,
  "id" | "createdAt" | "updatedAt"
>;
export type WorkflowTemplateUpdate = Partial<NewWorkflowTemplate>;
export type NewWorkflowRun = Omit<WorkflowRun, "id" | "createdAt" | "updatedAt">;
export type NewWorkflowRunStep = Omit<
  WorkflowRunStep,
  "id" | "createdAt" | "updatedAt"
>;

export const workflowTopicPlanStatusSchema = z.enum(["draft", "active", "completed", "archived"]);
export const workflowTopicPlanItemStatusSchema = z.enum([
  "planned",
  "drafted",
  "cover_ready",
  "ready_to_publish",
  "scheduled",
  "published",
  "publish_failed",
]);

export type WorkflowTopicPlanStatus = z.infer<typeof workflowTopicPlanStatusSchema>;
export type WorkflowTopicPlanItemStatus = z.infer<typeof workflowTopicPlanItemStatusSchema>;

export type WorkflowTopicPlanItem = {
  id: string;
  planId: string;
  dayIndex: number;
  title: string;
  topicTitle: string;
  logic: string;
  columnName: string;
  angle: string;
  readerValue: string;
  draftJson: string;
  articleHtml: string;
  coverPath: string;
  coverUrl: string;
  status: WorkflowTopicPlanItemStatus;
  workflowRunId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkflowTopicPlan = {
  id: string;
  brandProfileId: string;
  title: string;
  days: number;
  status: WorkflowTopicPlanStatus;
  instruction: string;
  createdAt: Date;
  updatedAt: Date;
};

export type WorkflowTopicPlanWithItems = WorkflowTopicPlan & {
  items: WorkflowTopicPlanItem[];
};

export type NewWorkflowTopicPlanItem = Omit<
  WorkflowTopicPlanItem,
  "id" | "planId" | "title" | "draftJson" | "articleHtml" | "coverPath" | "coverUrl" | "status" | "workflowRunId" | "createdAt" | "updatedAt"
>;

export type NewWorkflowTopicPlan = Omit<
  WorkflowTopicPlan,
  "id" | "createdAt" | "updatedAt"
> & {
  items: NewWorkflowTopicPlanItem[];
};
