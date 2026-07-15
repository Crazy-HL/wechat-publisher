import { afterEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "../helpers/database";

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
});
