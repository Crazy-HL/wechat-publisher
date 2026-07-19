import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const admins = sqliteTable("admins", {
  id: text("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  keySalt: text("key_salt").notNull(),
  wrappedDataKey: text("wrapped_data_key").notNull(),
  machineWrappedDataKey: text("machine_wrapped_data_key").notNull(),
  sessionGeneration: integer("session_generation").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const encryptedSettings = sqliteTable(
  "encrypted_settings",
  {
    id: text("id").primaryKey(),
    namespace: text("namespace").notNull(),
    key: text("key").notNull(),
    encryptedValue: text("encrypted_value").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    uniqueIndex("setting_namespace_key").on(table.namespace, table.key),
  ],
);

export const brandProfiles = sqliteTable("brand_profiles", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  audience: text("audience").notNull(),
  positioning: text("positioning").notNull(),
  tone: text("tone").notNull(),
  columnsJson: text("columns_json").notNull(),
  keywordsJson: text("keywords_json").notNull(),
  forbiddenPhrasesJson: text("forbidden_phrases_json").notNull(),
  defaultAuthor: text("default_author").notNull(),
  defaultTheme: text("default_theme").notNull(),
  defaultColor: text("default_color").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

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


export const workflowTopicPlans = sqliteTable("workflow_topic_plans", {
  id: text("id").primaryKey(),
  brandProfileId: text("brand_profile_id").notNull(),
  title: text("title").notNull(),
  days: integer("days").notNull(),
  status: text("status").notNull(),
  instruction: text("instruction").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const workflowTopicPlanItems = sqliteTable("workflow_topic_plan_items", {
  id: text("id").primaryKey(),
  planId: text("plan_id").notNull(),
  dayIndex: integer("day_index").notNull(),
  topicTitle: text("topic_title").notNull(),
  logic: text("logic").notNull(),
  columnName: text("column_name").notNull(),
  angle: text("angle").notNull(),
  readerValue: text("reader_value").notNull(),
  draftJson: text("draft_json").notNull(),
  articleHtml: text("article_html").notNull(),
  coverPath: text("cover_path").notNull(),
  coverUrl: text("cover_url").notNull(),
  status: text("status").notNull(),
  workflowRunId: text("workflow_run_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});
