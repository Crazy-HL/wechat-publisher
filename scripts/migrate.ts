import { mkdirSync } from "node:fs";
import { createDatabase } from "../src/modules/db/client";
import { migrateDatabase } from "../src/modules/db/migrate";
import { createRuntimePaths } from "../src/modules/runtime/paths";

const paths = createRuntimePaths();
mkdirSync(paths.dataDirectory, { recursive: true });

const database = createDatabase(paths.databasePath);

try {
  migrateDatabase(database);
} finally {
  database.sqlite.close();
}
