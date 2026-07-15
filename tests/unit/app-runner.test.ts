import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nextApplicationArguments } from "../../scripts/run-app";

describe("application scripts", () => {
  it("runs development and production through the shared lock-owning runner", async () => {
    const packageJson = JSON.parse(
      await readFile(join(process.cwd(), "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(packageJson.scripts.dev).toBe("tsx scripts/run-app.ts dev");
    expect(packageJson.scripts.start).toBe("tsx scripts/run-app.ts start");
  });

  it("keeps both Next modes bound to localhost", () => {
    expect(nextApplicationArguments("dev")).toEqual([
      "exec",
      "--",
      "next",
      "dev",
      "-H",
      "127.0.0.1",
    ]);
    expect(nextApplicationArguments("start")).toEqual([
      "exec",
      "--",
      "next",
      "start",
      "-H",
      "127.0.0.1",
    ]);
  });
});
