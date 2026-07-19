import { afterEach, describe, expect, it } from "vitest";
import { createDatabase } from "@/modules/db/client";
import { migrateDatabase } from "@/modules/db/migrate";
import { createTestDatabase } from "../helpers/database";

type SqliteDatabase = ReturnType<typeof createDatabase>["sqlite"];

type TableInfoRow = {
  name: string;
  type: string;
  notnull: 0 | 1;
  pk: number;
};

type IndexListRow = {
  name: string;
  unique: 0 | 1;
};

type IndexInfoRow = {
  name: string;
  seqno: number;
};

const requiredColumns = {
  admins: [
    "id",
    "password_hash",
    "key_salt",
    "wrapped_data_key",
    "machine_wrapped_data_key",
    "session_generation",
    "created_at",
    "updated_at",
  ],
  encrypted_settings: [
    "id",
    "namespace",
    "key",
    "encrypted_value",
    "updated_at",
  ],
  brand_profiles: [
    "id",
    "name",
    "audience",
    "positioning",
    "tone",
    "columns_json",
    "keywords_json",
    "forbidden_phrases_json",
    "default_author",
    "default_theme",
    "default_color",
    "created_at",
    "updated_at",
  ],
} as const;

const nullIdInserts = [
  {
    table: "admins",
    sql: `insert into admins (
      id, password_hash, key_salt, wrapped_data_key, machine_wrapped_data_key,
      created_at, updated_at
    ) values (null, 'hash', 'salt', 'wrapped', 'machine-wrapped', 1, 1)`,
  },
  {
    table: "encrypted_settings",
    sql: `insert into encrypted_settings values (
      null, 'wechat', 'app_secret', 'ciphertext', 1
    )`,
  },
  {
    table: "brand_profiles",
    sql: `insert into brand_profiles values (
      null, 'Brand', 'Audience', 'Positioning', 'Tone', '[]', '[]', '[]',
      'Author', 'Theme', '#000000', 1, 1
    )`,
  },
] as const;

function getTableInfo(
  sqlite: SqliteDatabase,
  table: keyof typeof requiredColumns,
): TableInfoRow[] {
  return sqlite.pragma(`table_info(${table})`) as TableInfoRow[];
}

describe("database migrations", () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

  it("creates the administrator, setting, and brand tables", () => {
    const { sqlite, cleanup } = createTestDatabase();
    cleanups.push(cleanup);
    const rows = sqlite
      .prepare("select name from sqlite_master where type='table'")
      .all() as Array<{ name: string }>;
    const names = rows.map((row) => row.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "admins",
        "encrypted_settings",
        "brand_profiles",
      ]),
    );
  });

  it.each(Object.keys(requiredColumns) as Array<keyof typeof requiredColumns>)(
    "defines %s.id as an explicitly non-null primary key",
    (table) => {
      const { sqlite, cleanup } = createTestDatabase();
      cleanups.push(cleanup);

      const id = getTableInfo(sqlite, table).find(
        (column) => column.name === "id",
      );

      expect(id).toMatchObject({
        name: "id",
        type: "TEXT",
        notnull: 1,
        pk: 1,
      });
    },
  );

  it.each(nullIdInserts)("rejects a NULL ID in $table", ({ sql }) => {
    const { sqlite, cleanup } = createTestDatabase();
    cleanups.push(cleanup);

    expect(() => sqlite.exec(sql)).toThrow();
  });

  it("creates every required column as NOT NULL", () => {
    const { sqlite, cleanup } = createTestDatabase();
    cleanups.push(cleanup);

    for (const [table, columns] of Object.entries(requiredColumns) as Array<
      [keyof typeof requiredColumns, readonly string[]]
    >) {
      const tableInfo = getTableInfo(sqlite, table);
      expect(tableInfo.map((column) => column.name)).toEqual(columns);
      expect(tableInfo.every((column) => column.notnull === 1)).toBe(true);
    }
  });

  it("creates a unique namespace and key setting index", () => {
    const { sqlite, cleanup } = createTestDatabase();
    cleanups.push(cleanup);

    const indexes = sqlite.pragma(
      "index_list(encrypted_settings)",
    ) as IndexListRow[];
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "setting_namespace_key",
          unique: 1,
        }),
      ]),
    );

    const indexColumns = sqlite.pragma(
      "index_info(setting_namespace_key)",
    ) as IndexInfoRow[];
    expect(
      indexColumns
        .sort((left, right) => left.seqno - right.seqno)
        .map((column) => column.name),
    ).toEqual(["namespace", "key"]);
  });

  it("can run the migration twice", () => {
    const database = createDatabase(":memory:");
    cleanups.push(() => database.sqlite.close());

    expect(() => {
      migrateDatabase(database);
      migrateDatabase(database);
    }).not.toThrow();
  });

  it("adds session generation to an existing Phase 1 administrator table", () => {
    const database = createDatabase(":memory:");
    cleanups.push(() => database.sqlite.close());
    database.sqlite.exec(`
      create table admins (
        id text not null primary key,
        password_hash text not null,
        key_salt text not null,
        wrapped_data_key text not null,
        machine_wrapped_data_key text not null,
        created_at integer not null,
        updated_at integer not null
      );
      insert into admins values (
        'admin-1', 'hash', 'salt', 'wrapped', 'machine-wrapped', 1, 1
      );
    `);

    migrateDatabase(database);

    expect(
      database.sqlite
        .prepare("select session_generation from admins where id=?")
        .pluck()
        .get("admin-1"),
    ).toBe(0);
    expect(
      getTableInfo(database.sqlite, "admins").find(
        (column) => column.name === "session_generation",
      ),
    ).toMatchObject({ type: "INTEGER", notnull: 1 });
  });


  it("removes the legacy workflow run foreign key from topic plan items", () => {
    const database = createDatabase(":memory:");
    cleanups.push(() => database.sqlite.close());

    database.sqlite.pragma("foreign_keys = OFF");
    database.sqlite.exec(`
      create table workflow_topic_plans (
        id text not null primary key,
        brand_profile_id text not null,
        title text not null,
        days integer not null,
        status text not null,
        instruction text not null,
        created_at integer not null,
        updated_at integer not null
      );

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
        foreign key (plan_id) references workflow_topic_plans(id),
        foreign key (workflow_run_id) references workflow_runs(id)
      );

      create unique index workflow_topic_plan_items_plan_day
        on workflow_topic_plan_items(plan_id, day_index);

      create index workflow_topic_plan_items_status
        on workflow_topic_plan_items(status);

      insert into workflow_topic_plans values (
        'plan-1', 'brand-1', '七天计划', 7, 'active', '', 1, 1
      );
      insert into workflow_topic_plan_items values (
        'item-1', 'plan-1', 1, '主题一', '逻辑一', '栏目一', '角度一',
        '价值一', '{}', '', '', '', 'planned', '', 1, 1
      );
    `);
    database.sqlite.pragma("foreign_keys = ON");

    migrateDatabase(database);

    const foreignKeys = database.sqlite.pragma(
      "foreign_key_list(workflow_topic_plan_items)",
    ) as Array<{ table: string; from: string }>;
    expect(foreignKeys).toEqual([
      expect.objectContaining({ table: "workflow_topic_plans", from: "plan_id" }),
    ]);

    expect(
      database.sqlite
        .prepare("select topic_title from workflow_topic_plan_items where id=?")
        .pluck()
        .get("item-1"),
    ).toBe("主题一");

    expect(() => {
      database.sqlite.exec(`
        insert into workflow_topic_plan_items values (
          'item-2', 'plan-1', 2, '主题二', '逻辑二', '栏目二', '角度二',
          '价值二', '{}', '', '', '', 'planned', '', 2, 2
        )
      `);
    }).not.toThrow();
  });

  it("rolls back all schema changes when migration fails", () => {
    const database = createDatabase(":memory:");
    cleanups.push(() => database.sqlite.close());
    database.sqlite.exec(
      "create view encrypted_settings as select 'collision' as id",
    );

    expect(() => migrateDatabase(database)).toThrow();

    const tables = database.sqlite
      .prepare("select name from sqlite_master where type='table'")
      .all() as Array<{ name: string }>;
    expect(tables.map((table) => table.name)).not.toContain("admins");
  });
});
