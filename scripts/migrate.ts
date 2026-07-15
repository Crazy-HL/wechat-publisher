import { mkdirSync } from "node:fs";
import path from "node:path";
import { createDatabase } from "../src/modules/db/client";
import { migrateDatabase } from "../src/modules/db/migrate";

const dataDirectory = path.join(process.cwd(), "data");
mkdirSync(dataDirectory, { recursive: true });

const database = createDatabase(
  path.join(dataDirectory, "wechat-publisher.db"),
);

try {
  migrateDatabase(database);
} finally {
  database.sqlite.close();
}
