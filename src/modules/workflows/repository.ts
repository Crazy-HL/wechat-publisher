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
