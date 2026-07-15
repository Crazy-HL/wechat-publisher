import { randomUUID } from "node:crypto";
import type { AppDatabase } from "../db/client";
import type { BrandProfileInput } from "./schema";

export type StoredBrandProfile = Omit<
  BrandProfileInput,
  "columns" | "keywords" | "forbiddenPhrases"
> & {
  id: string;
  columns: unknown;
  keywords: unknown;
  forbiddenPhrases: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type BrandProfileRow = {
  id: string;
  name: string;
  audience: string;
  positioning: string;
  tone: string;
  columnsJson: string;
  keywordsJson: string;
  forbiddenPhrasesJson: string;
  defaultAuthor: string;
  defaultTheme: string;
  defaultColor: string;
  createdAt: number;
  updatedAt: number;
};

function mapRow(row: BrandProfileRow): StoredBrandProfile {
  return {
    id: row.id,
    name: row.name,
    audience: row.audience,
    positioning: row.positioning,
    tone: row.tone,
    columns: JSON.parse(row.columnsJson) as unknown,
    keywords: JSON.parse(row.keywordsJson) as unknown,
    forbiddenPhrases: JSON.parse(row.forbiddenPhrasesJson) as unknown,
    defaultAuthor: row.defaultAuthor,
    defaultTheme: row.defaultTheme,
    defaultColor: row.defaultColor,
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
  };
}

export function createBrandRepository(database: AppDatabase) {
  return {
    async getActive(): Promise<StoredBrandProfile | undefined> {
      const rows = database.sqlite
        .prepare(
          `select id, name, audience, positioning, tone,
             columns_json as columnsJson,
             keywords_json as keywordsJson,
             forbidden_phrases_json as forbiddenPhrasesJson,
             default_author as defaultAuthor,
             default_theme as defaultTheme,
             default_color as defaultColor,
             created_at as createdAt,
             updated_at as updatedAt
           from brand_profiles
           order by created_at asc
           limit 2`,
        )
        .all() as BrandProfileRow[];

      if (rows.length > 1) {
        throw new Error("Multiple brand profiles are configured");
      }
      return rows[0] ? mapRow(rows[0]) : undefined;
    },

    async upsert(input: BrandProfileInput): Promise<StoredBrandProfile> {
      return database.sqlite.transaction(() => {
        const rows = database.sqlite
          .prepare(
            `select id, created_at as createdAt
             from brand_profiles
             order by created_at asc
             limit 2`,
          )
          .all() as Array<{ id: string; createdAt: number }>;

        if (rows.length > 1) {
          throw new Error("Multiple brand profiles are configured");
        }

        const now = Date.now();
        const id = rows[0]?.id ?? randomUUID();
        const createdAt = rows[0]?.createdAt ?? now;
        database.sqlite
          .prepare(
            `insert into brand_profiles (
               id, name, audience, positioning, tone, columns_json,
               keywords_json, forbidden_phrases_json, default_author,
               default_theme, default_color, created_at, updated_at
             ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             on conflict(id) do update set
               name = excluded.name,
               audience = excluded.audience,
               positioning = excluded.positioning,
               tone = excluded.tone,
               columns_json = excluded.columns_json,
               keywords_json = excluded.keywords_json,
               forbidden_phrases_json = excluded.forbidden_phrases_json,
               default_author = excluded.default_author,
               default_theme = excluded.default_theme,
               default_color = excluded.default_color,
               updated_at = excluded.updated_at`,
          )
          .run(
            id,
            input.name,
            input.audience,
            input.positioning,
            input.tone,
            JSON.stringify(input.columns),
            JSON.stringify(input.keywords),
            JSON.stringify(input.forbiddenPhrases),
            input.defaultAuthor,
            input.defaultTheme,
            input.defaultColor,
            createdAt,
            now,
          );

        return {
          id,
          ...input,
          createdAt: new Date(createdAt),
          updatedAt: new Date(now),
        };
      })();
    },
  };
}

export type BrandRepository = ReturnType<typeof createBrandRepository>;
