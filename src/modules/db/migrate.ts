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
