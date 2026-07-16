import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createVitest } from "vitest/node";
import vitestConfig from "../../vitest.config";

const temporaryRoots: string[] = [];

async function createTestFile(root: string, relativePath: string) {
  const filePath = path.join(root, relativePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, "");
}

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) =>
      rm(root, {
        recursive: true,
        force: true,
      }),
    ),
  );
});

describe("Vitest test discovery", () => {
  it("keeps root tests while excluding local worktrees and nested dependency or E2E tests", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "vitest-discovery-"));
    temporaryRoots.push(root);

    await Promise.all(
      [
        "tests/unit/root-unit.test.ts",
        "tests/integration/root-integration.test.ts",
        "tests/e2e/root-e2e.spec.ts",
        ".worktrees/local/tests/unit/worktree-unit.test.ts",
        ".worktrees/local/tests/e2e/worktree-e2e.spec.ts",
        ".worktrees/local/node_modules/example/dependency.test.ts",
        "packages/example/node_modules/example/dependency.test.ts",
        "packages/example/tests/e2e/nested-e2e.spec.ts",
      ].map((file) => createTestFile(root, file)),
    );

    const vitest = await createVitest(
      "test",
      { config: false, root, run: true },
      {
        ...vitestConfig,
        test: {
          ...vitestConfig.test,
          setupFiles: [],
        },
      },
    );

    try {
      const specifications = await vitest.globTestSpecifications();
      const discoveredFiles = specifications
        .map((specification) =>
          path.relative(root, specification.moduleId).split(path.sep).join("/"),
        )
        .sort();

      expect(discoveredFiles).toEqual([
        "tests/integration/root-integration.test.ts",
        "tests/unit/root-unit.test.ts",
      ]);
    } finally {
      await vitest.close();
    }
  });
});
