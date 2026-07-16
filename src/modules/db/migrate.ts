import type { AppDatabase } from "./client";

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
    `);

    const adminColumns = sqlite.pragma("table_info(admins)") as Array<{
      name: string;
    }>;
    if (!adminColumns.some((column) => column.name === "session_generation")) {
      sqlite.exec(
        "alter table admins add column session_generation integer not null default 0",
      );
    }
  });

  migrate();
}
