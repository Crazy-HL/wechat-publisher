# Workflow Orchestration MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a persisted `/workflows` MVP where users create workflow templates, create article-task runs from templates, and manually progress runs through the WeChat article workflow.

**Architecture:** Add three SQLite-backed workflow tables, a focused `src/modules/workflows` domain module, guarded App Router API routes, and a `/workflows` page backed by a client workspace component. The first release uses a fixed five-step article workflow while preserving fields for assisted and automatic execution.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5.9, Zod 4, better-sqlite3, Drizzle schema definitions, Vitest, Testing Library, local SQLite.

## Global Constraints

- All mutation API routes must call `guardMutationRequest(request, { body: "json" })` before reading the body.
- Data must persist only to local SQLite; do not add external services or network dependencies.
- Do not store WeChat AppSecret, API keys, article full text, or generated image data in workflow tables.
- Do not call AI providers or `baoyu-post-to-wechat` in this MVP.
- Do not implement background workers, timers, cron jobs, drag-and-drop step editors, multi-account publishing, `/reviews`, or `/publishing`.
- Use the fixed five-step flow: topic, writing, image, review, publish.
- Preserve the user’s existing uncommitted files: `next-env.d.ts`, `src/modules/auth/application-lock.ts`, and `tests/unit/application-lock.test.ts`.
- Prefer isolated execution in a worktree before editing application code.
- Each implementation task must finish with focused tests passing and a commit containing only task-relevant files.

---

## File Structure

Create or modify these files:

- `src/modules/db/schema.ts` — add Drizzle definitions for workflow tables.
- `src/modules/db/migrate.ts` — create workflow tables and indexes idempotently.
- `src/modules/workflows/schema.ts` — Zod schemas, enums, DTO types, default step definitions, transition action schema.
- `src/modules/workflows/repository.ts` — all SQL persistence for templates, runs, and run steps.
- `src/modules/workflows/service.ts` — workflow use cases and state machine transitions.
- `src/app/api/workflows/route.ts` — `GET /api/workflows` aggregate endpoint.
- `src/app/api/workflows/templates/route.ts` — `POST /api/workflows/templates`.
- `src/app/api/workflows/templates/[id]/route.ts` — `PUT /api/workflows/templates/[id]`.
- `src/app/api/workflows/runs/route.ts` — `POST /api/workflows/runs`.
- `src/app/api/workflows/runs/[id]/transition/route.ts` — `POST /api/workflows/runs/[id]/transition`.
- `src/app/workflows/page.tsx` — server page wrapper using `AppShell`.
- `src/app/workflows/workflows-workspace.tsx` — client UI for template forms, run forms, board cards, and transition buttons.
- `src/app/workflows/workflows-workspace.test-helper.ts` — small pure helpers only if the UI needs deterministic grouping/date formatting outside the component.
- `tests/unit/workflow-service.test.ts` — service and state machine tests.
- `tests/integration/workflow-route.test.ts` — route tests with mocked auth context.
- `tests/integration/mutation-route-security.test.ts` — include new mutation routes in the existing guard coverage.
- `tests/unit/workflows-workspace.test.tsx` — UI rendering and interaction tests for the client workspace.

---

### Task 1: Workflow persistence foundation

**Files:**
- Modify: `src/modules/db/schema.ts`
- Modify: `src/modules/db/migrate.ts`
- Create: `src/modules/workflows/schema.ts`
- Create: `src/modules/workflows/repository.ts`
- Test: `tests/unit/workflow-service.test.ts`

**Interfaces:**
- Produces: `defaultWorkflowSteps: WorkflowStepDefinition[]`
- Produces: `workflowTemplateCreateSchema`, `workflowTemplateUpdateSchema`, `workflowRunCreateSchema`, `workflowTransitionSchema`
- Produces: `type WorkflowTemplate`, `type WorkflowRun`, `type WorkflowRunStep`, `type WorkflowRunWithSteps`
- Produces: `createWorkflowRepository(database: AppDatabase): WorkflowRepository`
- Produces repository methods used by Task 2:
  - `listTemplates(): Promise<WorkflowTemplate[]>`
  - `getTemplate(id: string): Promise<WorkflowTemplate | null>`
  - `createTemplate(input: NewWorkflowTemplate): Promise<WorkflowTemplate>`
  - `updateTemplate(id: string, input: WorkflowTemplateUpdate): Promise<WorkflowTemplate | null>`
  - `listRunsWithSteps(): Promise<WorkflowRunWithSteps[]>`
  - `getRunWithSteps(id: string): Promise<WorkflowRunWithSteps | null>`
  - `createRunWithSteps(input: NewWorkflowRun, steps: NewWorkflowRunStep[]): Promise<WorkflowRunWithSteps>`
  - `updateRunAndSteps(run: WorkflowRun, steps: WorkflowRunStep[]): Promise<WorkflowRunWithSteps>`

- [ ] **Step 1: Write failing persistence tests**

Add these tests to `tests/unit/workflow-service.test.ts`. They intentionally import repository/schema names before implementation.

```ts
import { describe, expect, it } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { createWorkflowRepository } from "@/modules/workflows/repository";
import { defaultWorkflowSteps } from "@/modules/workflows/schema";

describe("workflow repository", () => {
  it("creates workflow tables during migration", async () => {
    const { sqlite, cleanup } = createTestDatabase();
    try {
      const tables = sqlite
        .prepare("select name from sqlite_master where type = 'table' and name like 'workflow_%' order by name")
        .all() as Array<{ name: string }>;

      expect(tables.map((table) => table.name)).toEqual([
        "workflow_run_steps",
        "workflow_runs",
        "workflow_templates",
      ]);
    } finally {
      cleanup();
    }
  });

  it("persists templates and run step snapshots", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const repository = createWorkflowRepository(database);
      const template = await repository.createTemplate({
        name: "日更文章流程",
        description: "每天创建一篇公众号文章",
        status: "active",
        automationMode: "manual",
        publishMethod: "api",
        defaultAuthor: "编辑部",
        defaultTheme: "default",
        defaultColor: "#ee7246",
        steps: defaultWorkflowSteps,
      });

      const run = await repository.createRunWithSteps(
        {
          templateId: template.id,
          title: "AI 工作流复盘",
          topic: "介绍自动发布流程",
          columnName: "产品笔记",
          status: "draft",
          currentStepKey: defaultWorkflowSteps[0]!.key,
          scheduledPublishAt: null,
          sourceUrl: "",
          articlePath: "",
          coverPath: "",
          notes: "第一篇测试文章",
        },
        defaultWorkflowSteps.map((step, index) => ({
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

      expect(template.steps).toEqual(defaultWorkflowSteps);
      expect(run.steps.map((step) => step.stepKey)).toEqual([
        "topic",
        "writing",
        "image",
        "review",
        "publish",
      ]);
      expect(run.steps.every((step) => step.runId === run.id)).toBe(true);
      expect(await repository.listTemplates()).toHaveLength(1);
      expect(await repository.listRunsWithSteps()).toHaveLength(1);
    } finally {
      cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify RED**

Run:

```bash
npx vitest run tests/unit/workflow-service.test.ts
```

Expected: FAIL because `@/modules/workflows/repository` and `@/modules/workflows/schema` do not exist.

- [ ] **Step 3: Add Drizzle table definitions**

Modify `src/modules/db/schema.ts` by appending these definitions after `brandProfiles`.

```ts
export const workflowTemplates = sqliteTable("workflow_templates", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  status: text("status").notNull(),
  automationMode: text("automation_mode").notNull(),
  publishMethod: text("publish_method").notNull(),
  defaultAuthor: text("default_author").notNull(),
  defaultTheme: text("default_theme").notNull(),
  defaultColor: text("default_color").notNull(),
  stepsJson: text("steps_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const workflowRuns = sqliteTable("workflow_runs", {
  id: text("id").primaryKey(),
  templateId: text("template_id").notNull(),
  title: text("title").notNull(),
  topic: text("topic").notNull(),
  columnName: text("column_name").notNull(),
  status: text("status").notNull(),
  currentStepKey: text("current_step_key").notNull(),
  scheduledPublishAt: integer("scheduled_publish_at", {
    mode: "timestamp_ms",
  }),
  sourceUrl: text("source_url").notNull(),
  articlePath: text("article_path").notNull(),
  coverPath: text("cover_path").notNull(),
  notes: text("notes").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const workflowRunSteps = sqliteTable("workflow_run_steps", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  stepKey: text("step_key").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  executorType: text("executor_type").notNull(),
  status: text("status").notNull(),
  orderIndex: integer("order_index").notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  errorMessage: text("error_message").notNull(),
  notes: text("notes").notNull(),
  outputJson: text("output_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
```

- [ ] **Step 4: Add idempotent migrations**

Modify `src/modules/db/migrate.ts`. Inside the existing `sqlite.exec` block, after `brand_profiles`, add:

```sql
      create table if not exists workflow_templates (
        id text not null primary key,
        name text not null,
        description text not null,
        status text not null,
        automation_mode text not null,
        publish_method text not null,
        default_author text not null,
        default_theme text not null,
        default_color text not null,
        steps_json text not null,
        created_at integer not null,
        updated_at integer not null
      );

      create table if not exists workflow_runs (
        id text not null primary key,
        template_id text not null,
        title text not null,
        topic text not null,
        column_name text not null,
        status text not null,
        current_step_key text not null,
        scheduled_publish_at integer,
        source_url text not null,
        article_path text not null,
        cover_path text not null,
        notes text not null,
        created_at integer not null,
        updated_at integer not null,
        foreign key (template_id) references workflow_templates(id)
      );

      create index if not exists workflow_runs_template_id
        on workflow_runs(template_id);

      create index if not exists workflow_runs_status
        on workflow_runs(status);

      create table if not exists workflow_run_steps (
        id text not null primary key,
        run_id text not null,
        step_key text not null,
        name text not null,
        type text not null,
        executor_type text not null,
        status text not null,
        order_index integer not null,
        started_at integer,
        completed_at integer,
        error_message text not null,
        notes text not null,
        output_json text not null,
        created_at integer not null,
        updated_at integer not null,
        foreign key (run_id) references workflow_runs(id)
      );

      create unique index if not exists workflow_run_steps_run_step
        on workflow_run_steps(run_id, step_key);

      create index if not exists workflow_run_steps_run_order
        on workflow_run_steps(run_id, order_index);
```

- [ ] **Step 5: Add workflow schemas and default steps**

Create `src/modules/workflows/schema.ts` with these exports.

```ts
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
export type WorkflowStepDefinition = z.infer<typeof workflowStepDefinitionSchema>;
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
```

- [ ] **Step 6: Add repository implementation**

Create `src/modules/workflows/repository.ts` with direct SQL using `better-sqlite3`, following the style of existing repositories.

```ts
import { randomUUID } from "node:crypto";
import type { AppDatabase } from "@/modules/db/client";
import {
  workflowAutomationModeSchema,
  workflowExecutorTypeSchema,
  workflowPublishMethodSchema,
  workflowRunStatusSchema,
  workflowStepDefinitionSchema,
  workflowStepStatusSchema,
  workflowStepTypeSchema,
  workflowTemplateStatusSchema,
  type NewWorkflowRun,
  type NewWorkflowRunStep,
  type NewWorkflowTemplate,
  type WorkflowRun,
  type WorkflowRunStep,
  type WorkflowRunWithSteps,
  type WorkflowStepDefinition,
  type WorkflowTemplate,
  type WorkflowTemplateUpdate,
} from "./schema";

// Implement helpers exactly with these names:
// now(): Date
// timestamp(value: Date | null): number | null
// date(value: number | null): Date | null
// parseStepsJson(value: string): WorkflowStepDefinition[]
// rowToTemplate(row: TemplateRow): WorkflowTemplate
// rowToRun(row: RunRow & { template_name: string }): WorkflowRunWithSteps without steps assigned
// rowToStep(row: StepRow): WorkflowRunStep
// createWorkflowRepository(database: AppDatabase): WorkflowRepository
```

Implementation requirements:

- `createTemplate` generates `id` with `randomUUID()` and stores `steps` as JSON in `steps_json`.
- `createRunWithSteps` runs inside `sqlite.transaction`.
- `createRunWithSteps` ignores incoming `runId` values and writes the generated run id into each step.
- `listRunsWithSteps` returns runs sorted by `updated_at desc`, with steps sorted by `order_index asc`.
- `updateRunAndSteps` updates the run row and every supplied step row in one transaction.
- Every parser must use the Zod enum schemas from `schema.ts` so corrupted database values fail fast.

- [ ] **Step 7: Run focused tests to verify GREEN**

Run:

```bash
npx vitest run tests/unit/workflow-service.test.ts
```

Expected: PASS for the two repository tests.

- [ ] **Step 8: Commit Task 1**

Run:

```bash
git add src/modules/db/schema.ts src/modules/db/migrate.ts src/modules/workflows/schema.ts src/modules/workflows/repository.ts tests/unit/workflow-service.test.ts
git commit -m "feat: add workflow persistence foundation"
```

Expected: Commit succeeds and `git status --short` shows only pre-existing unrelated files or files for the next task.

---

### Task 2: Workflow service state machine

**Files:**
- Modify: `src/modules/workflows/schema.ts`
- Modify: `src/modules/workflows/service.ts`
- Modify: `tests/unit/workflow-service.test.ts`

**Interfaces:**
- Consumes: `createWorkflowRepository(database)` from Task 1
- Produces: `createWorkflowService(database: AppDatabase): WorkflowService`
- Produces service methods:
  - `list(): Promise<{ templates: WorkflowTemplate[]; runs: WorkflowRunWithSteps[] }>`
  - `createTemplate(input: WorkflowTemplateCreateInput): Promise<WorkflowTemplate>`
  - `updateTemplate(id: string, input: WorkflowTemplateUpdateInput): Promise<WorkflowTemplate>`
  - `createRun(input: WorkflowRunCreateInput): Promise<WorkflowRunWithSteps>`
  - `transitionRun(id: string, input: WorkflowTransitionInput): Promise<WorkflowRunWithSteps>`

- [ ] **Step 1: Extend tests for service creation and transitions**

Append these tests to `tests/unit/workflow-service.test.ts`.

```ts
import { createWorkflowService } from "@/modules/workflows/service";

describe("workflow service", () => {
  it("creates templates with default steps and parsed defaults", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "日更流程" });

      expect(template.description).toBe("");
      expect(template.status).toBe("active");
      expect(template.automationMode).toBe("manual");
      expect(template.publishMethod).toBe("api");
      expect(template.defaultTheme).toBe("default");
      expect(template.defaultColor).toBe("#ee7246");
      expect(template.steps.map((step) => step.key)).toEqual([
        "topic",
        "writing",
        "image",
        "review",
        "publish",
      ]);
    } finally {
      cleanup();
    }
  });

  it("creates a draft run from a template step snapshot", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "深度长文" });
      await service.updateTemplate(template.id, { name: "深度长文 v2" });

      const run = await service.createRun({
        templateId: template.id,
        title: "自动化发布系统设计",
        topic: "从人工看板开始演进",
        columnName: "产品架构",
      });

      expect(run.status).toBe("draft");
      expect(run.currentStepKey).toBe("topic");
      expect(run.templateName).toBe("深度长文 v2");
      expect(run.steps).toHaveLength(5);
      expect(run.steps.every((step) => step.status === "pending")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("starts and completes steps through review and publish states", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "发布流程" });
      let run = await service.createRun({
        templateId: template.id,
        title: "公众号自动化",
      });

      run = await service.transitionRun(run.id, { action: "start" });
      expect(run.status).toBe("running");
      expect(run.steps[0]!.status).toBe("running");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("running");
      expect(run.currentStepKey).toBe("writing");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.currentStepKey).toBe("image");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("reviewing");
      expect(run.currentStepKey).toBe("review");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("ready_to_publish");
      expect(run.currentStepKey).toBe("publish");

      run = await service.transitionRun(run.id, { action: "complete_current_step" });
      expect(run.status).toBe("published");
      expect(run.steps.every((step) => step.status === "completed")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("blocks and resumes the current step", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "阻塞测试" });
      let run = await service.createRun({ templateId: template.id, title: "卡住的文章" });

      run = await service.transitionRun(run.id, { action: "start" });
      run = await service.transitionRun(run.id, { action: "block", notes: "缺少采访素材" });
      expect(run.status).toBe("blocked");
      expect(run.steps[0]!.status).toBe("blocked");
      expect(run.steps[0]!.notes).toBe("缺少采访素材");

      run = await service.transitionRun(run.id, { action: "resume" });
      expect(run.status).toBe("running");
      expect(run.steps[0]!.status).toBe("running");
    } finally {
      cleanup();
    }
  });

  it("rejects terminal runs and impossible transitions", async () => {
    const { database, cleanup } = createTestDatabase();
    try {
      const service = createWorkflowService(database);
      const template = await service.createTemplate({ name: "非法状态测试" });
      let run = await service.createRun({ templateId: template.id, title: "终态文章" });

      await expect(
        service.transitionRun(run.id, { action: "complete_current_step" }),
      ).rejects.toThrow("Current step is not running");

      run = await service.transitionRun(run.id, { action: "cancel" });
      expect(run.status).toBe("cancelled");

      await expect(
        service.transitionRun(run.id, { action: "start" }),
      ).rejects.toThrow("Workflow run is terminal");
    } finally {
      cleanup();
    }
  });
});
```

- [ ] **Step 2: Run tests to verify RED**

Run:

```bash
npx vitest run tests/unit/workflow-service.test.ts
```

Expected: FAIL because `@/modules/workflows/service` does not exist.

- [ ] **Step 3: Implement service**

Create `src/modules/workflows/service.ts` with these functions and rules.

```ts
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
} from "./schema";

const terminalRunStatuses = new Set(["published", "cancelled"]);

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
      const [templates, runs] = await Promise.all([
        repository.listTemplates(),
        repository.listRunsWithSteps(),
      ]);
      return { templates, runs };
    },

    async createTemplate(input: unknown) {
      const parsed = workflowTemplateCreateSchema.parse(input);
      return repository.createTemplate({ ...parsed, steps: defaultWorkflowSteps });
    },

    async updateTemplate(id: string, input: unknown) {
      const parsed = workflowTemplateUpdateSchema.parse(input);
      const updated = await repository.updateTemplate(id, parsed);
      if (!updated) {
        throw new Error("Workflow template not found");
      }
      return updated;
    },

    async createRun(input: unknown) {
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

    async transitionRun(id: string, input: unknown) {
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
```

- [ ] **Step 4: Run focused tests to verify GREEN**

Run:

```bash
npx vitest run tests/unit/workflow-service.test.ts
```

Expected: PASS for repository and service tests.

- [ ] **Step 5: Commit Task 2**

Run:

```bash
git add src/modules/workflows/schema.ts src/modules/workflows/service.ts tests/unit/workflow-service.test.ts
git commit -m "feat: add workflow state machine service"
```

Expected: Commit succeeds.

---

### Task 3: Workflow API routes

**Files:**
- Create: `src/app/api/workflows/route.ts`
- Create: `src/app/api/workflows/templates/route.ts`
- Create: `src/app/api/workflows/templates/[id]/route.ts`
- Create: `src/app/api/workflows/runs/route.ts`
- Create: `src/app/api/workflows/runs/[id]/transition/route.ts`
- Modify: `tests/integration/workflow-route.test.ts`
- Modify: `tests/integration/mutation-route-security.test.ts`

**Interfaces:**
- Consumes: `createWorkflowService(database)` from Task 2
- Produces route response shapes:
  - `GET /api/workflows` -> `{ templates, runs }`
  - `POST /api/workflows/templates` -> `{ template }`
  - `PUT /api/workflows/templates/[id]` -> `{ template }`
  - `POST /api/workflows/runs` -> `{ run }`
  - `POST /api/workflows/runs/[id]/transition` -> `{ run }`

- [ ] **Step 1: Write route tests with mocked auth context**

Create `tests/integration/workflow-route.test.ts`.

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDatabase } from "../helpers/database";
import { trustedNonBrowserRequestHeader, trustedNonBrowserRequestValue } from "@/modules/security/mutation-request";

const authContext = vi.hoisted(() => ({ database: null as unknown }));

vi.mock("@/modules/auth/server-context", () => ({
  createServerAuthContext: vi.fn(async () => ({ database: authContext.database })),
}));

function jsonRequest(path: string, method: string, body: unknown) {
  return new Request(`http://127.0.0.1:3000${path}`, {
    method,
    headers: {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("workflow routes", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("creates templates, runs, transitions, and lists persisted state", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const listRoute = await import("@/app/api/workflows/route");
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const runsRoute = await import("@/app/api/workflows/runs/route");
      const transitionRoute = await import("@/app/api/workflows/runs/[id]/transition/route");

      const templateResponse = await templatesRoute.POST(
        jsonRequest("/api/workflows/templates", "POST", {
          name: "公众号日更",
          description: "每天产出一篇文章",
          publishMethod: "api",
        }),
      );
      expect(templateResponse.status).toBe(200);
      const { template } = (await templateResponse.json()) as { template: { id: string } };

      const runResponse = await runsRoute.POST(
        jsonRequest("/api/workflows/runs", "POST", {
          templateId: template.id,
          title: "第一篇自动化文章",
          topic: "从人工流程开始",
          columnName: "产品笔记",
        }),
      );
      expect(runResponse.status).toBe(200);
      const { run } = (await runResponse.json()) as { run: { id: string; status: string } };
      expect(run.status).toBe("draft");

      const transitionResponse = await transitionRoute.POST(
        jsonRequest(`/api/workflows/runs/${run.id}/transition`, "POST", { action: "start" }),
        { params: Promise.resolve({ id: run.id }) },
      );
      expect(transitionResponse.status).toBe(200);
      const transitioned = (await transitionResponse.json()) as { run: { status: string } };
      expect(transitioned.run.status).toBe("running");

      const listResponse = await listRoute.GET();
      expect(listResponse.status).toBe(200);
      const listed = (await listResponse.json()) as { templates: unknown[]; runs: Array<{ steps: unknown[] }> };
      expect(listed.templates).toHaveLength(1);
      expect(listed.runs).toHaveLength(1);
      expect(listed.runs[0]!.steps).toHaveLength(5);
    } finally {
      cleanup();
    }
  });

  it("rejects invalid template input", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const response = await templatesRoute.POST(
        jsonRequest("/api/workflows/templates", "POST", { name: "" }),
      );
      expect(response.status).toBe(400);
    } finally {
      cleanup();
    }
  });

  it("allows trusted non-browser requests for route tests", async () => {
    const { database, cleanup } = createTestDatabase();
    authContext.database = database;
    try {
      const templatesRoute = await import("@/app/api/workflows/templates/route");
      const response = await templatesRoute.POST(
        new Request("http://127.0.0.1:3000/api/workflows/templates", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            "content-type": "application/json",
            [trustedNonBrowserRequestHeader]: trustedNonBrowserRequestValue,
          },
          body: JSON.stringify({ name: "脚本创建流程" }),
        }),
      );
      expect(response.status).toBe(200);
    } finally {
      cleanup();
    }
  });
});
```

- [ ] **Step 2: Run route test to verify RED**

Run:

```bash
npx vitest run tests/integration/workflow-route.test.ts
```

Expected: FAIL because workflow route files do not exist.

- [ ] **Step 3: Add route helper pattern to each route**

Each new route file should create the service like this:

```ts
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}
```

Implement `src/app/api/workflows/route.ts`:

```ts
import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function GET() {
  try {
    return NextResponse.json(await (await createApplicationWorkflowService()).list());
  } catch {
    return NextResponse.json({ error: "Unable to load workflows" }, { status: 500 });
  }
}
```

- [ ] **Step 4: Add mutation routes**

Implement the four mutation files with `guardMutationRequest`. Use this exact structure for `POST /api/workflows/templates` and adapt method calls for the other three routes.

```ts
import { NextResponse } from "next/server";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { guardMutationRequest } from "@/modules/security/mutation-request";
import { createWorkflowService } from "@/modules/workflows/service";

async function createApplicationWorkflowService() {
  const { database } = await createServerAuthContext();
  return createWorkflowService(database);
}

export async function POST(request: Request) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const template = await (await createApplicationWorkflowService()).createTemplate(
      await request.json(),
    );
    return NextResponse.json({ template });
  } catch {
    return NextResponse.json({ error: "Unable to create workflow template" }, { status: 400 });
  }
}
```

For `PUT /api/workflows/templates/[id]`, use this signature:

```ts
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rejection = guardMutationRequest(request, { body: "json" });
  if (rejection) {
    return rejection;
  }

  try {
    const { id } = await context.params;
    const template = await (await createApplicationWorkflowService()).updateTemplate(
      id,
      await request.json(),
    );
    return NextResponse.json({ template });
  } catch {
    return NextResponse.json({ error: "Unable to update workflow template" }, { status: 400 });
  }
}
```

For `POST /api/workflows/runs`, call `createRun` and return `{ run }`.

For `POST /api/workflows/runs/[id]/transition`, use the dynamic signature above, call `transitionRun(id, await request.json())`, and return `{ run }`.

- [ ] **Step 5: Extend mutation route security coverage**

Modify `tests/integration/mutation-route-security.test.ts`:

1. Add bodies:

```ts
workflowTemplateCreate: { name: "日更流程" },
workflowRunCreate: { templateId: "template-id", title: "测试文章" },
workflowTransition: { action: "start" },
```

2. Add imports in `beforeAll`:

```ts
const [
  bootstrap,
  login,
  changePassword,
  logout,
  providers,
  providerTest,
  brand,
  workflowTemplates,
  workflowRuns,
  workflowTransition,
] = await Promise.all([
  import("@/app/api/auth/bootstrap/route"),
  import("@/app/api/auth/login/route"),
  import("@/app/api/auth/change-password/route"),
  import("@/app/api/auth/logout/route"),
  import("@/app/api/settings/providers/route"),
  import("@/app/api/settings/providers/test/route"),
  import("@/app/api/settings/brand/route"),
  import("@/app/api/workflows/templates/route"),
  import("@/app/api/workflows/runs/route"),
  import("@/app/api/workflows/runs/[id]/transition/route"),
]);
```

3. Push routes:

```ts
{
  name: "workflowTemplateCreate",
  path: "/api/workflows/templates",
  body: jsonBodyByRoute.workflowTemplateCreate,
  invoke: workflowTemplates.POST,
},
{
  name: "workflowRunCreate",
  path: "/api/workflows/runs",
  body: jsonBodyByRoute.workflowRunCreate,
  invoke: workflowRuns.POST,
},
{
  name: "workflowTransition",
  path: "/api/workflows/runs/run-id/transition",
  body: jsonBodyByRoute.workflowTransition,
  invoke: (request) => workflowTransition.POST(request, { params: Promise.resolve({ id: "run-id" }) }),
},
```

4. Include the three names in the `rejects a foreign Origin` and `requires application/json` arrays.

- [ ] **Step 6: Run route and security tests to verify GREEN**

Run:

```bash
npx vitest run tests/integration/workflow-route.test.ts tests/integration/mutation-route-security.test.ts
```

Expected: PASS for both files.

- [ ] **Step 7: Commit Task 3**

Run:

```bash
git add src/app/api/workflows tests/integration/workflow-route.test.ts tests/integration/mutation-route-security.test.ts
git commit -m "feat: add workflow API routes"
```

Expected: Commit succeeds.

---

### Task 4: Workflows UI page and client workspace

**Files:**
- Create: `src/app/workflows/page.tsx`
- Create: `src/app/workflows/workflows-workspace.tsx`
- Create: `tests/unit/workflows-workspace.test.tsx`

**Interfaces:**
- Consumes: `GET /api/workflows`, `POST /api/workflows/templates`, `POST /api/workflows/runs`, `POST /api/workflows/runs/[id]/transition`
- Produces: `/workflows` page with template creation, run creation, status summaries, grouped board, step progress, and transition buttons.

- [ ] **Step 1: Write UI tests**

Create `tests/unit/workflows-workspace.test.tsx`.

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkflowsWorkspace } from "@/app/workflows/workflows-workspace";

const template = {
  id: "template-1",
  name: "公众号日更",
  description: "每天发布一篇文章",
  status: "active",
  automationMode: "manual",
  publishMethod: "api",
  defaultAuthor: "编辑部",
  defaultTheme: "default",
  defaultColor: "#ee7246",
  steps: [
    { key: "topic", name: "选题", type: "topic", executorType: "manual" },
    { key: "writing", name: "写作", type: "writing", executorType: "manual" },
    { key: "image", name: "配图", type: "image", executorType: "manual" },
    { key: "review", name: "审核", type: "review", executorType: "manual" },
    { key: "publish", name: "发布草稿", type: "publish", executorType: "manual" },
  ],
  createdAt: new Date("2026-07-16T00:00:00Z"),
  updatedAt: new Date("2026-07-16T00:00:00Z"),
} as const;

const run = {
  id: "run-1",
  templateId: "template-1",
  templateName: "公众号日更",
  title: "自动发布工作流",
  topic: "从人工看板到自动化",
  columnName: "产品笔记",
  status: "running",
  currentStepKey: "writing",
  scheduledPublishAt: null,
  sourceUrl: "",
  articlePath: "",
  coverPath: "",
  notes: "",
  createdAt: new Date("2026-07-16T00:00:00Z"),
  updatedAt: new Date("2026-07-16T00:00:00Z"),
  steps: [
    { id: "s1", runId: "run-1", stepKey: "topic", name: "选题", type: "topic", executorType: "manual", status: "completed", orderIndex: 0, startedAt: null, completedAt: null, errorMessage: "", notes: "", outputJson: "{}", createdAt: new Date(), updatedAt: new Date() },
    { id: "s2", runId: "run-1", stepKey: "writing", name: "写作", type: "writing", executorType: "manual", status: "running", orderIndex: 1, startedAt: null, completedAt: null, errorMessage: "", notes: "", outputJson: "{}", createdAt: new Date(), updatedAt: new Date() },
  ],
} as const;

describe("WorkflowsWorkspace", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders summary, templates, runs, and step progress", () => {
    render(<WorkflowsWorkspace initialTemplates={[template]} initialRuns={[run]} />);

    expect(screen.getByRole("heading", { name: "工作流中心" })).toBeInTheDocument();
    expect(screen.getByText("活跃模板")).toBeInTheDocument();
    expect(screen.getByText("公众号日更")).toBeInTheDocument();
    expect(screen.getByText("自动发布工作流")).toBeInTheDocument();
    expect(screen.getByText("✓ 选题")).toBeInTheDocument();
    expect(screen.getByText("→ 写作")).toBeInTheDocument();
  });

  it("creates a workflow template", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ template: { ...template, id: "template-2", name: "深度长文" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[]} initialRuns={[]} />);
    fireEvent.change(screen.getByLabelText("模板名称"), { target: { value: "深度长文" } });
    fireEvent.click(screen.getByRole("button", { name: "新建工作流模板" }));

    await waitFor(() => expect(screen.getByText("深度长文")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workflows/templates",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("transitions a run from a card action", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ run: { ...run, status: "reviewing" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkflowsWorkspace initialTemplates={[template]} initialRuns={[run]} />);
    fireEvent.click(screen.getByRole("button", { name: "完成当前步骤" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/workflows/runs/run-1/transition",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });
});
```

- [ ] **Step 2: Run UI test to verify RED**

Run:

```bash
npx vitest run tests/unit/workflows-workspace.test.tsx
```

Expected: FAIL because `src/app/workflows/workflows-workspace.tsx` does not exist.

- [ ] **Step 3: Add server page**

Create `src/app/workflows/page.tsx`.

```tsx
import { AppShell } from "@/components/app-shell";
import { createServerAuthContext } from "@/modules/auth/server-context";
import { createWorkflowService } from "@/modules/workflows/service";
import { WorkflowsWorkspace } from "./workflows-workspace";

export const dynamic = "force-dynamic";

async function loadWorkflows() {
  try {
    const { database } = await createServerAuthContext();
    return await createWorkflowService(database).list();
  } catch {
    return { templates: [], runs: [] };
  }
}

export default async function WorkflowsPage() {
  const { templates, runs } = await loadWorkflows();

  return (
    <AppShell activePath="/workflows">
      <WorkflowsWorkspace initialTemplates={templates} initialRuns={runs} />
    </AppShell>
  );
}
```

- [ ] **Step 4: Add client workspace component**

Create `src/app/workflows/workflows-workspace.tsx` with:

- `"use client"` directive.
- Props: `{ initialTemplates: WorkflowTemplate[]; initialRuns: WorkflowRunWithSteps[] }`.
- Local state for templates, runs, template form, run form, pending action, and error.
- Summary cards computed from local state.
- Template form with labels exactly: `模板名称`, `模板描述`, `发布方式`, `默认作者`, `默认主题`, `默认颜色`.
- Button label exactly: `新建工作流模板`.
- Run form attached to each template card with labels: `文章标题`, `选题说明`, `所属栏目` and button `创建文章任务`.
- Run action buttons with exact accessible names: `开始/继续`, `完成当前步骤`, `标记阻塞`, `恢复`, `取消`.
- `fetch` requests with `content-type: application/json`.
- On successful template create, append the returned template.
- On successful run create, prepend the returned run.
- On successful transition, replace that run in local state.

Use these helper functions inside the component file:

```tsx
function stepMarker(status: string, isCurrent: boolean) {
  if (status === "completed") {
    return "✓";
  }
  if (isCurrent) {
    return "→";
  }
  if (status === "blocked") {
    return "!";
  }
  return "○";
}

function statusLabel(status: string) {
  return {
    draft: "草稿",
    running: "进行中",
    blocked: "已阻塞",
    reviewing: "待审核",
    ready_to_publish: "准备发布",
    published: "已发布",
    failed: "失败",
    cancelled: "已取消",
  }[status] ?? status;
}
```

- [ ] **Step 5: Run UI test to verify GREEN**

Run:

```bash
npx vitest run tests/unit/workflows-workspace.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit Task 4**

Run:

```bash
git add src/app/workflows/page.tsx src/app/workflows/workflows-workspace.tsx tests/unit/workflows-workspace.test.tsx
git commit -m "feat: add workflows workspace UI"
```

Expected: Commit succeeds.

---

### Task 5: Integration hardening and release verification

**Files:**
- Modify only files required to fix failures from the commands in this task.
- Do not modify `next-env.d.ts`, `src/modules/auth/application-lock.ts`, or `tests/unit/application-lock.test.ts` unless the user separately confirms those files belong to this workflow feature.

**Interfaces:**
- Consumes all previous task outputs.
- Produces a verified feature branch ready for review.

- [ ] **Step 1: Run all workflow-focused tests**

Run:

```bash
npx vitest run tests/unit/workflow-service.test.ts tests/integration/workflow-route.test.ts tests/unit/workflows-workspace.test.tsx
```

Expected: PASS.

- [ ] **Step 2: Run route security tests**

Run:

```bash
npx vitest run tests/integration/mutation-route-security.test.ts
```

Expected: PASS.

- [ ] **Step 3: Run full unit and integration test suite**

Run:

```bash
npm test
```

Expected: PASS for all Vitest files.

- [ ] **Step 4: Run typecheck**

Run:

```bash
npm run typecheck
```

Expected: exit code 0 with no TypeScript diagnostics.

- [ ] **Step 5: Run lint**

Run:

```bash
npm run lint
```

Expected: exit code 0 with no lint diagnostics.

- [ ] **Step 6: Run production build**

Run:

```bash
npm run build
```

Expected: exit code 0. A pre-existing Next.js multiple-lockfile warning may appear because this repository contains nested worktrees; do not change lockfiles in response to that warning.

- [ ] **Step 7: Check whitespace and changed files**

Run:

```bash
git diff --check
git status --short
git diff --name-only HEAD~4...HEAD
```

Expected:

- `git diff --check` exits 0.
- `git status --short` contains no unexpected workflow files after fixes are committed, except the three pre-existing unrelated modified files if working in the main checkout.
- The branch diff contains only workflow MVP files and plan/spec docs.

- [ ] **Step 8: Commit verification fixes if any were required**

If Step 1 through Step 7 required code changes, run:

```bash
git add <only-files-changed-for-verification-fixes>
git commit -m "fix: harden workflow MVP verification"
```

Expected: Commit succeeds. If no fixes were required, do not create an empty commit.

---

## Self-Review Notes

Spec coverage:

- Templates, runs, run steps, SQLite persistence: Tasks 1 and 2.
- Manual transitions and state machine constraints: Task 2.
- API routes and mutation guarding: Task 3.
- `/workflows` page, summary, template cards, run cards, step progress: Task 4.
- No AI calls, no WeChat publishing calls, no background worker: Global Constraints and task boundaries.
- Full verification: Task 5.

Type consistency:

- `WorkflowRunWithSteps` includes `templateName`, used by API and UI.
- `defaultWorkflowSteps` keys match service transition expectations and UI progress labels.
- Route response object keys match UI fetch handling: `{ template }`, `{ run }`, `{ templates, runs }`.

Execution guidance:

- Recommended execution is one task per subagent using `superpowers:subagent-driven-development`, because Tasks 1 through 4 have clear review gates.
- Inline execution is also safe if the executor follows the checkboxes exactly and commits after each task.
