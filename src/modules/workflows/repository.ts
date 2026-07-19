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
  workflowTopicPlanItemStatusSchema,
  workflowTopicPlanStatusSchema,
  type NewWorkflowRun,
  type NewWorkflowRunStep,
  type NewWorkflowTemplate,
  type NewWorkflowTopicPlan,
  type WorkflowRun,
  type WorkflowRunStep,
  type WorkflowRunWithSteps,
  type WorkflowStepDefinition,
  type WorkflowTemplate,
  type WorkflowTemplateUpdate,
  type WorkflowTopicPlanItem,
  type WorkflowTopicPlanItemStatus,
  type WorkflowTopicPlanWithItems,
} from "./schema";

type TemplateRow = {
  id: string;
  name: string;
  description: string;
  status: string;
  automation_mode: string;
  publish_method: string;
  default_author: string;
  default_theme: string;
  default_color: string;
  steps_json: string;
  created_at: number;
  updated_at: number;
};

type RunRow = {
  id: string;
  template_id: string;
  title: string;
  topic: string;
  column_name: string;
  status: string;
  current_step_key: string;
  scheduled_publish_at: number | null;
  source_url: string;
  article_path: string;
  cover_path: string;
  notes: string;
  created_at: number;
  updated_at: number;
};

type StepRow = {
  id: string;
  run_id: string;
  step_key: string;
  name: string;
  type: string;
  executor_type: string;
  status: string;
  order_index: number;
  started_at: number | null;
  completed_at: number | null;
  error_message: string;
  notes: string;
  output_json: string;
  created_at: number;
  updated_at: number;
};

type TopicPlanRow = {
  id: string;
  brand_profile_id: string;
  title: string;
  days: number;
  status: string;
  instruction: string;
  created_at: number;
  updated_at: number;
};

type TopicPlanItemRow = {
  id: string;
  plan_id: string;
  day_index: number;
  topic_title: string;
  logic: string;
  column_name: string;
  angle: string;
  reader_value: string;
  draft_json: string;
  article_html: string;
  cover_path: string;
  cover_url: string;
  status: string;
  workflow_run_id: string;
  created_at: number;
  updated_at: number;
};

function now(): Date {
  return new Date();
}

function timestamp(value: Date | null): number | null {
  return value ? value.getTime() : null;
}

function date(value: number | null): Date | null {
  return value === null ? null : new Date(value);
}

function parseStepsJson(value: string): WorkflowStepDefinition[] {
  return workflowStepDefinitionSchema.array().parse(JSON.parse(value));
}

function rowToTemplate(row: TemplateRow): WorkflowTemplate {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: workflowTemplateStatusSchema.parse(row.status),
    automationMode: workflowAutomationModeSchema.parse(row.automation_mode),
    publishMethod: workflowPublishMethodSchema.parse(row.publish_method),
    defaultAuthor: row.default_author,
    defaultTheme: row.default_theme,
    defaultColor: row.default_color,
    steps: parseStepsJson(row.steps_json),
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function rowToRun(row: RunRow & { template_name: string }): WorkflowRunWithSteps {
  return {
    id: row.id,
    templateId: row.template_id,
    title: row.title,
    topic: row.topic,
    columnName: row.column_name,
    status: workflowRunStatusSchema.parse(row.status),
    currentStepKey: row.current_step_key,
    scheduledPublishAt: date(row.scheduled_publish_at),
    sourceUrl: row.source_url,
    articlePath: row.article_path,
    coverPath: row.cover_path,
    notes: row.notes,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    templateName: row.template_name,
    steps: [],
  };
}

function rowToStep(row: StepRow): WorkflowRunStep {
  return {
    id: row.id,
    runId: row.run_id,
    stepKey: row.step_key,
    name: row.name,
    type: workflowStepTypeSchema.parse(row.type),
    executorType: workflowExecutorTypeSchema.parse(row.executor_type),
    status: workflowStepStatusSchema.parse(row.status),
    orderIndex: row.order_index,
    startedAt: date(row.started_at),
    completedAt: date(row.completed_at),
    errorMessage: row.error_message,
    notes: row.notes,
    outputJson: row.output_json,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function rowToTopicPlan(row: TopicPlanRow): Omit<WorkflowTopicPlanWithItems, "items"> {
  return {
    id: row.id,
    brandProfileId: row.brand_profile_id,
    title: row.title,
    days: row.days,
    status: workflowTopicPlanStatusSchema.parse(row.status),
    instruction: row.instruction,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function rowToTopicPlanItem(row: TopicPlanItemRow): WorkflowTopicPlanItem {
  return {
    id: row.id,
    planId: row.plan_id,
    dayIndex: row.day_index,
    title: row.topic_title,
    topicTitle: row.topic_title,
    logic: row.logic,
    columnName: row.column_name,
    angle: row.angle,
    readerValue: row.reader_value,
    draftJson: row.draft_json,
    articleHtml: row.article_html,
    coverPath: row.cover_path,
    coverUrl: row.cover_url,
    status: workflowTopicPlanItemStatusSchema.parse(row.status),
    workflowRunId: row.workflow_run_id,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export function createWorkflowRepository(database: AppDatabase) {
  const { sqlite } = database;

  function getTemplateRow(id: string): TemplateRow | undefined {
    return sqlite
      .prepare("select * from workflow_templates where id = ?")
      .get(id) as TemplateRow | undefined;
  }

  function listStepsForRun(runId: string): WorkflowRunStep[] {
    const rows = sqlite
      .prepare(
        `select *
         from workflow_run_steps
         where run_id = ?
         order by order_index asc`,
      )
      .all(runId) as StepRow[];
    return rows.map(rowToStep);
  }

  function getRunRow(id: string): (RunRow & { template_name: string }) | undefined {
    return sqlite
      .prepare(
        `select workflow_runs.*, workflow_templates.name as template_name
         from workflow_runs
         join workflow_templates on workflow_templates.id = workflow_runs.template_id
         where workflow_runs.id = ?`,
      )
      .get(id) as (RunRow & { template_name: string }) | undefined;
  }

  function getRunWithStepsById(id: string): WorkflowRunWithSteps | null {
    const row = getRunRow(id);
    if (!row) {
      return null;
    }
    const run = rowToRun(row);
    run.steps = listStepsForRun(run.id);
    return run;
  }

  function listTopicPlanItems(planId: string): WorkflowTopicPlanItem[] {
    const rows = sqlite
      .prepare(
        `select *
         from workflow_topic_plan_items
         where plan_id = ?
         order by day_index asc`,
      )
      .all(planId) as TopicPlanItemRow[];
    return rows.map(rowToTopicPlanItem);
  }

  function getTopicPlanWithItemsById(id: string): WorkflowTopicPlanWithItems | null {
    const row = sqlite
      .prepare("select * from workflow_topic_plans where id = ?")
      .get(id) as TopicPlanRow | undefined;
    if (!row) {
      return null;
    }
    return { ...rowToTopicPlan(row), items: listTopicPlanItems(row.id) };
  }

  function getTopicPlanItemById(id: string): WorkflowTopicPlanItem | null {
    const row = sqlite
      .prepare("select * from workflow_topic_plan_items where id = ?")
      .get(id) as TopicPlanItemRow | undefined;
    return row ? rowToTopicPlanItem(row) : null;
  }

  function insertStep(input: NewWorkflowRunStep, runId: string, createdAt: Date): void {
    sqlite
      .prepare(
        `insert into workflow_run_steps (
           id, run_id, step_key, name, type, executor_type, status,
           order_index, started_at, completed_at, error_message, notes,
           output_json, created_at, updated_at
         ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        runId,
        input.stepKey,
        input.name,
        input.type,
        input.executorType,
        input.status,
        input.orderIndex,
        timestamp(input.startedAt),
        timestamp(input.completedAt),
        input.errorMessage,
        input.notes,
        input.outputJson,
        createdAt.getTime(),
        createdAt.getTime(),
      );
  }

  return {
    async createTopicPlan(input: NewWorkflowTopicPlan): Promise<WorkflowTopicPlanWithItems> {
      const createdAt = now();
      const planId = randomUUID();

      sqlite.transaction(() => {
        if (input.status === "active") {
          sqlite
            .prepare(
              `update workflow_topic_plans
               set status = 'archived', updated_at = ?
               where status = 'active'`,
            )
            .run(createdAt.getTime());
        }

        sqlite
          .prepare(
            `insert into workflow_topic_plans (
               id, brand_profile_id, title, days, status, instruction, created_at, updated_at
             ) values (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            planId,
            input.brandProfileId,
            input.title,
            input.days,
            input.status,
            input.instruction,
            createdAt.getTime(),
            createdAt.getTime(),
          );

        const insertItem = sqlite.prepare(
          `insert into workflow_topic_plan_items (
             id, plan_id, day_index, topic_title, logic, column_name, angle, reader_value,
             draft_json, article_html, cover_path, cover_url, status, workflow_run_id, created_at, updated_at
           ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const item of input.items) {
          insertItem.run(
            randomUUID(),
            planId,
            item.dayIndex,
            item.topicTitle,
            item.logic,
            item.columnName,
            item.angle,
            item.readerValue,
            "",
            "",
            "",
            "",
            "planned",
            "",
            createdAt.getTime(),
            createdAt.getTime(),
          );
        }
      })();

      const plan = getTopicPlanWithItemsById(planId);
      if (!plan) {
        throw new Error("Failed to create workflow topic plan");
      }
      return plan;
    },

    async getActiveTopicPlanWithItems(): Promise<WorkflowTopicPlanWithItems | null> {
      const row = sqlite
        .prepare(
          `select *
           from workflow_topic_plans
           where status = 'active'
           order by updated_at desc
           limit 1`,
        )
        .get() as TopicPlanRow | undefined;
      return row ? { ...rowToTopicPlan(row), items: listTopicPlanItems(row.id) } : null;
    },

    async getTopicPlanWithItems(id: string): Promise<WorkflowTopicPlanWithItems | null> {
      return getTopicPlanWithItemsById(id);
    },

    async getTopicPlanItem(id: string): Promise<WorkflowTopicPlanItem | null> {
      return getTopicPlanItemById(id);
    },

    async updateTopicPlanItemDraft(
      id: string,
      input: {
        draftJson?: string;
        articleHtml?: string;
        coverPath?: string;
        coverUrl?: string;
        status?: WorkflowTopicPlanItemStatus;
        workflowRunId?: string;
      },
    ): Promise<WorkflowTopicPlanItem> {
      const existing = getTopicPlanItemById(id);
      if (!existing) {
        throw new Error(`Workflow topic plan item ${id} not found`);
      }

      const updatedAt = now();
      const assignments: string[] = [];
      const params: unknown[] = [];
      const add = (column: string, value: unknown) => {
        assignments.push(`${column} = ?`);
        params.push(value);
      };

      if (input.draftJson !== undefined) add("draft_json", input.draftJson);
      if (input.articleHtml !== undefined) add("article_html", input.articleHtml);
      if (input.coverPath !== undefined) add("cover_path", input.coverPath);
      if (input.coverUrl !== undefined) add("cover_url", input.coverUrl);
      if (input.status !== undefined) add("status", input.status);
      if (input.workflowRunId !== undefined) add("workflow_run_id", input.workflowRunId);
      add("updated_at", updatedAt.getTime());

      sqlite.transaction(() => {
        const result = sqlite
          .prepare(`update workflow_topic_plan_items set ${assignments.join(", ")} where id = ?`)
          .run(...params, id);
        if (result.changes !== 1) {
          throw new Error(`Failed to update workflow topic plan item ${id}`);
        }

        sqlite
          .prepare(
            `update workflow_topic_plans
             set updated_at = ?
             where id = ?`,
          )
          .run(updatedAt.getTime(), existing.planId);
      })();

      const updated = getTopicPlanItemById(id);
      if (!updated) {
        throw new Error(`Workflow topic plan item ${id} not found after update`);
      }
      return updated;
    },

    async updateTopicPlanItemStatusByRunId(
      workflowRunId: string,
      status: WorkflowTopicPlanItemStatus,
    ): Promise<number> {
      const updatedAt = now();
      const rows = sqlite
        .prepare("select id, plan_id from workflow_topic_plan_items where workflow_run_id = ?")
        .all(workflowRunId) as Array<{ id: string; plan_id: string }>;
      if (rows.length === 0) {
        return 0;
      }

      sqlite.transaction(() => {
        const updateItem = sqlite.prepare(
          "update workflow_topic_plan_items set status = ?, updated_at = ? where id = ?",
        );
        for (const row of rows) {
          updateItem.run(status, updatedAt.getTime(), row.id);
        }

        const updatePlan = sqlite.prepare(
          "update workflow_topic_plans set updated_at = ? where id = ?",
        );
        for (const planId of new Set(rows.map((row) => row.plan_id))) {
          updatePlan.run(updatedAt.getTime(), planId);
        }
      })();

      return rows.length;
    },

    async listTemplates(): Promise<WorkflowTemplate[]> {
      const rows = sqlite
        .prepare("select * from workflow_templates order by created_at asc")
        .all() as TemplateRow[];
      return rows.map(rowToTemplate);
    },

    async getTemplate(id: string): Promise<WorkflowTemplate | null> {
      const row = getTemplateRow(id);
      return row ? rowToTemplate(row) : null;
    },

    async createTemplate(input: NewWorkflowTemplate): Promise<WorkflowTemplate> {
      const createdAt = now();
      const id = randomUUID();
      sqlite
        .prepare(
          `insert into workflow_templates (
             id, name, description, status, automation_mode, publish_method,
             default_author, default_theme, default_color, steps_json,
             created_at, updated_at
           ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name,
          input.description,
          input.status,
          input.automationMode,
          input.publishMethod,
          input.defaultAuthor,
          input.defaultTheme,
          input.defaultColor,
          JSON.stringify(input.steps),
          createdAt.getTime(),
          createdAt.getTime(),
        );

      const row = getTemplateRow(id);
      if (!row) {
        throw new Error("Failed to create workflow template");
      }
      return rowToTemplate(row);
    },

    async updateTemplate(
      id: string,
      input: WorkflowTemplateUpdate,
    ): Promise<WorkflowTemplate | null> {
      const existing = getTemplateRow(id);
      if (!existing) {
        return null;
      }

      const assignments: string[] = [];
      const params: unknown[] = [];
      const add = (column: string, value: unknown) => {
        assignments.push(`${column} = ?`);
        params.push(value);
      };

      if (input.name !== undefined) add("name", input.name);
      if (input.description !== undefined) add("description", input.description);
      if (input.status !== undefined) add("status", input.status);
      if (input.automationMode !== undefined) {
        add("automation_mode", input.automationMode);
      }
      if (input.publishMethod !== undefined) {
        add("publish_method", input.publishMethod);
      }
      if (input.defaultAuthor !== undefined) {
        add("default_author", input.defaultAuthor);
      }
      if (input.defaultTheme !== undefined) add("default_theme", input.defaultTheme);
      if (input.defaultColor !== undefined) add("default_color", input.defaultColor);
      if (input.steps !== undefined) add("steps_json", JSON.stringify(input.steps));

      add("updated_at", now().getTime());
      sqlite
        .prepare(`update workflow_templates set ${assignments.join(", ")} where id = ?`)
        .run(...params, id);

      const row = getTemplateRow(id);
      return row ? rowToTemplate(row) : null;
    },

    async listRunsWithSteps(): Promise<WorkflowRunWithSteps[]> {
      const rows = sqlite
        .prepare(
          `select workflow_runs.*, workflow_templates.name as template_name
           from workflow_runs
           join workflow_templates on workflow_templates.id = workflow_runs.template_id
           order by workflow_runs.updated_at desc`,
        )
        .all() as Array<RunRow & { template_name: string }>;
      return rows.map((row) => {
        const run = rowToRun(row);
        run.steps = listStepsForRun(run.id);
        return run;
      });
    },

    async getRunWithSteps(id: string): Promise<WorkflowRunWithSteps | null> {
      return getRunWithStepsById(id);
    },

    async claimRunForPublishing(id: string): Promise<WorkflowRunWithSteps | null> {
      const claimedAt = now();
      return sqlite.transaction(() => {
        const runResult = sqlite
          .prepare(
            `update workflow_runs set status = ?, updated_at = ?
             where id = ? and status = ? and current_step_key = ?`,
          )
          .run("running", claimedAt.getTime(), id, "ready_to_publish", "publish");
        if (runResult.changes !== 1) {
          return null;
        }

        const stepResult = sqlite
          .prepare(
            `update workflow_run_steps set updated_at = ?
             where run_id = ?
               and step_key = ?
               and status = ?
               and executor_type = ?`,
          )
          .run(claimedAt.getTime(), id, "publish", "running", "wechat_publish");
        if (stepResult.changes !== 1) {
          throw new Error(`Workflow publish step not claimable for run ${id}`);
        }

        return getRunWithStepsById(id);
      })();
    },

    async createRunWithSteps(
      input: NewWorkflowRun,
      steps: NewWorkflowRunStep[],
    ): Promise<WorkflowRunWithSteps> {
      const id = randomUUID();
      const createdAt = now();

      sqlite.transaction(() => {
        sqlite
          .prepare(
            `insert into workflow_runs (
               id, template_id, title, topic, column_name, status,
               current_step_key, scheduled_publish_at, source_url,
               article_path, cover_path, notes, created_at, updated_at
             ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            id,
            input.templateId,
            input.title,
            input.topic,
            input.columnName,
            input.status,
            input.currentStepKey,
            timestamp(input.scheduledPublishAt),
            input.sourceUrl,
            input.articlePath,
            input.coverPath,
            input.notes,
            createdAt.getTime(),
            createdAt.getTime(),
          );

        for (const step of steps) {
          insertStep(step, id, createdAt);
        }
      })();

      const run = getRunWithStepsById(id);
      if (!run) {
        throw new Error("Failed to create workflow run");
      }
      return run;
    },

    async updateRunAndSteps(
      run: WorkflowRun,
      steps: WorkflowRunStep[],
    ): Promise<WorkflowRunWithSteps> {
      sqlite.transaction(() => {
        const runResult = sqlite
          .prepare(
            `update workflow_runs set
               template_id = ?,
               title = ?,
               topic = ?,
               column_name = ?,
               status = ?,
               current_step_key = ?,
               scheduled_publish_at = ?,
               source_url = ?,
               article_path = ?,
               cover_path = ?,
               notes = ?,
               created_at = ?,
               updated_at = ?
             where id = ?`,
          )
          .run(
            run.templateId,
            run.title,
            run.topic,
            run.columnName,
            run.status,
            run.currentStepKey,
            timestamp(run.scheduledPublishAt),
            run.sourceUrl,
            run.articlePath,
            run.coverPath,
            run.notes,
            run.createdAt.getTime(),
            run.updatedAt.getTime(),
            run.id,
          );
        if (runResult.changes !== 1) {
          throw new Error(`Failed to update workflow run ${run.id}`);
        }

        const updateStep = sqlite.prepare(
          `update workflow_run_steps set
             run_id = ?,
             step_key = ?,
             name = ?,
             type = ?,
             executor_type = ?,
             status = ?,
             order_index = ?,
             started_at = ?,
             completed_at = ?,
             error_message = ?,
             notes = ?,
             output_json = ?,
             created_at = ?,
             updated_at = ?
           where id = ? and run_id = ?`,
        );

        for (const step of steps) {
          const stepResult = updateStep.run(
            run.id,
            step.stepKey,
            step.name,
            step.type,
            step.executorType,
            step.status,
            step.orderIndex,
            timestamp(step.startedAt),
            timestamp(step.completedAt),
            step.errorMessage,
            step.notes,
            step.outputJson,
            step.createdAt.getTime(),
            step.updatedAt.getTime(),
            step.id,
            run.id,
          );
          if (stepResult.changes !== 1) {
            throw new Error(`Failed to update workflow run step ${step.id}`);
          }
        }
      })();

      const updated = getRunWithStepsById(run.id);
      if (!updated) {
        throw new Error("Failed to update workflow run");
      }
      return updated;
    },
  };
}

export type WorkflowRepository = ReturnType<typeof createWorkflowRepository>;
