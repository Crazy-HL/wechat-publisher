import { createDatabase } from "@/modules/db/client";
import { migrateDatabase } from "@/modules/db/migrate";

export function createTestDatabase() {
  const database = createDatabase(":memory:");
  migrateDatabase(database);
  return {
    database,
    sqlite: database.sqlite,
    cleanup: () => database.sqlite.close(),
  };
}
