import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const expectedNextVersion = "16.2.10";

const nextEnvironmentHeader = `/// <reference types="next" />
/// <reference types="next/image-types/global" />`;
const nextEnvironmentFooter = `

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
`;

export const expectedNextEnvironments = [
  `${nextEnvironmentHeader}
import "./.next/types/routes.d.ts";${nextEnvironmentFooter}`,
  `${nextEnvironmentHeader}
import "./.next/dev/types/routes.d.ts";${nextEnvironmentFooter}`,
] as const;

function requireIncludes(include: unknown, required: string[]): void {
  if (!Array.isArray(include)) {
    throw new Error("tsconfig.json must define an include array");
  }
  const missing = required.filter((entry) => !include.includes(entry));
  if (missing.length > 0) {
    throw new Error(
      `tsconfig.json is missing required Next.js type metadata: ${missing.join(", ")}`,
    );
  }
}

export async function assertNextTypeMetadata(
  root = process.cwd(),
): Promise<void> {
  let nextEnvironment: string;
  let tsconfigText: string;
  let packageText: string;
  try {
    [nextEnvironment, tsconfigText, packageText] = await Promise.all([
      readFile(resolve(root, "next-env.d.ts"), "utf8"),
      readFile(resolve(root, "tsconfig.json"), "utf8"),
      readFile(resolve(root, "package.json"), "utf8"),
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Next.js TypeScript metadata preflight failed: ${detail}`);
  }

  const tsconfig = JSON.parse(tsconfigText) as {
    compilerOptions?: {
      strict?: boolean;
      paths?: Record<string, string[]>;
    };
    include?: string[];
  };
  const packageJson = JSON.parse(packageText) as {
    dependencies?: Record<string, string>;
  };

  if (packageJson.dependencies?.next !== expectedNextVersion) {
    throw new Error(
      `Expected pinned Next.js ${expectedNextVersion}; found ${packageJson.dependencies?.next ?? "no dependency"}`,
    );
  }
  if (!expectedNextEnvironments.includes(nextEnvironment as (typeof expectedNextEnvironments)[number])) {
    throw new Error(
      `next-env.d.ts does not match the production or development declarations for Next.js ${expectedNextVersion}`,
    );
  }
  if (tsconfig.compilerOptions?.strict !== true) {
    throw new Error("tsconfig.json must preserve strict TypeScript checking");
  }
  if (tsconfig.compilerOptions.paths?.["@/*"]?.[0] !== "./src/*") {
    throw new Error("tsconfig.json must preserve the @/* project alias");
  }
  requireIncludes(tsconfig.include, [
    "next-env.d.ts",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts",
  ]);
}

async function main(): Promise<void> {
  await assertNextTypeMetadata();
  process.stdout.write(
    `Next.js ${expectedNextVersion} TypeScript metadata is canonical.\n`,
  );
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}
