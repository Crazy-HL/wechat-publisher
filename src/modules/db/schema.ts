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
