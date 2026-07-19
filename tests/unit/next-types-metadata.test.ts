import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const nextEnvironmentHeader = `/// <reference types="next" />
/// <reference types="next/image-types/global" />`;
const nextEnvironmentFooter = `

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
`;
const expectedNextEnvironments = [
  `${nextEnvironmentHeader}
import "./.next/types/routes.d.ts";${nextEnvironmentFooter}`,
  `${nextEnvironmentHeader}
import "./.next/dev/types/routes.d.ts";${nextEnvironmentFooter}`,
] as const;

describe("Next.js TypeScript build metadata", () => {
  it("tracks the canonical declarations and both production and development route types", async () => {
    const root = process.cwd();
    const [nextEnvironment, tsconfigText, packageText] = await Promise.all([
      readFile(join(root, "next-env.d.ts"), "utf8"),
      readFile(join(root, "tsconfig.json"), "utf8"),
      readFile(join(root, "package.json"), "utf8"),
    ]);
    const tsconfig = JSON.parse(tsconfigText) as {
      compilerOptions: {
        strict?: boolean;
        paths?: Record<string, string[]>;
      };
      include?: string[];
    };
    const packageJson = JSON.parse(packageText) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };

    expect(packageJson.dependencies?.next).toBe("16.2.10");
    expect(packageJson.scripts?.prebuild).toBe(
      "tsx scripts/check-next-types.ts",
    );
    expect(expectedNextEnvironments).toContain(nextEnvironment);
    expect(tsconfig.compilerOptions.strict).toBe(true);
    expect(tsconfig.compilerOptions.paths?.["@/*"]).toEqual(["./src/*"]);
    expect(tsconfig.include).toEqual(
      expect.arrayContaining([
        "next-env.d.ts",
        ".next/types/**/*.ts",
        ".next/dev/types/**/*.ts",
      ]),
    );
  });
});
