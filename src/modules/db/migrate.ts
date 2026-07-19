import type { AppDatabase } from "./client";

type SqliteDatabase = AppDatabase["sqlite"];

type ForeignKeyListRow = {
  table: string;
  from: string;
};

function rebuildTopicPlanItemsWithoutWorkflowRunForeignKey(
  sqlite: SqliteDatabase,
): void {
  const foreignKeys = sqlite.pragma(
    "foreign_key_list(workflow_topic_plan_items)",
  ) as ForeignKeyListRow[];
  const hasLegacyWorkflowRunForeignKey = foreignKeys.some(
    (foreignKey) =>
      foreignKey.table === "workflow_runs" &&
      foreignKey.from === "workflow_run_id",
  );

  if (!hasLegacyWorkflowRunForeignKey) {
    return;
  }

  sqlite.exec(`
    drop index if exists workflow_topic_plan_items_plan_day;
    drop index if exists workflow_topic_plan_items_status;

    alter table workflow_topic_plan_items
      rename to workflow_topic_plan_items_legacy;

    create table workflow_topic_plan_items (
      id text not null primary key,
      plan_id text not null,
      day_index integer not null,
      topic_title text not null,
      logic text not null,
      column_name text not null,
      angle text not null,
      reader_value text not null,
      draft_json text not null,
      article_html text not null,
      cover_path text not null,
      cover_url text not null,
      status text not null,
      workflow_run_id text not null,
      created_at integer not null,
      updated_at integer not null,
      foreign key (plan_id) references workflow_topic_plans(id)
    );

    insert into workflow_topic_plan_items (
      id, plan_id, day_index, topic_title, logic, column_name, angle,
      reader_value, draft_json, article_html, cover_path, cover_url, status,
      workflow_run_id, created_at, updated_at
    )
    select
      id, plan_id, day_index, topic_title, logic, column_name, angle,
      reader_value, draft_json, article_html, cover_path, cover_url, status,
      workflow_run_id, created_at, updated_at
    from workflow_topic_plan_items_legacy;

    drop table workflow_topic_plan_items_legacy;

    create unique index workflow_topic_plan_items_plan_day
      on workflow_topic_plan_items(plan_id, day_index);

    create index workflow_topic_plan_items_status
      on workflow_topic_plan_items(status);
  `);
}

export function migrateDatabase({ sqlite }: AppDatabase): void {
  const migrate = sqlite.transaction(() => {
    sqlite.exec(`
      create table if not exists admins (
        id text not null primary key,
        password_hash text not null,
        key_salt text not null,
        wrapped_data_key text not null,
        machine_wrapped_data_key text not null,
        session_generation integer not null default 0,
        created_at integer not null,
        updated_at integer not null
      );

      create table if not exists encrypted_settings (
        id text not null primary key,
        namespace text not null,
        key text not null,
        encrypted_value text not null,
        updated_at integer not null
      );

      create unique index if not exists setting_namespace_key
        on encrypted_settings(namespace, key);

      create table if not exists brand_profiles (
        id text not null primary key,
        name text not null,
        audience text not null,
        positioning text not null,
        tone text not null,
        columns_json text not null,
        keywords_json text not null,
        forbidden_phrases_json text not null,
        default_author text not null,
        default_theme text not null,
        default_color text not null,
        created_at integer not null,
        updated_at integer not null
      );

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


      create table if not exists workflow_topic_plans (
        id text not null primary key,
        brand_profile_id text not null,
        title text not null,
        days integer not null,
        status text not null,
        instruction text not null,
        created_at integer not null,
        updated_at integer not null
      );

      create index if not exists workflow_topic_plans_status_updated
        on workflow_topic_plans(status, updated_at);

      create table if not exists workflow_topic_plan_items (
        id text not null primary key,
        plan_id text not null,
        day_index integer not null,
        topic_title text not null,
        logic text not null,
        column_name text not null,
        angle text not null,
        reader_value text not null,
        draft_json text not null,
        article_html text not null,
        cover_path text not null,
        cover_url text not null,
        status text not null,
        workflow_run_id text not null,
        created_at integer not null,
        updated_at integer not null,
        foreign key (plan_id) references workflow_topic_plans(id)
      );

      create unique index if not exists workflow_topic_plan_items_plan_day
        on workflow_topic_plan_items(plan_id, day_index);

      create index if not exists workflow_topic_plan_items_status
        on workflow_topic_plan_items(status);
    `);

    const adminColumns = sqlite.pragma("table_info(admins)") as Array<{
      name: string;
    }>;
    if (!adminColumns.some((column) => column.name === "session_generation")) {
      sqlite.exec(
        "alter table admins add column session_generation integer not null default 0",
      );
    }

    rebuildTopicPlanItemsWithoutWorkflowRunForeignKey(sqlite);
  });

  migrate();
}
