import { join, resolve } from "node:path";

export type E2EProjectName = "auth" | "settings";

const projectDefinitions = [
  { name: "auth", port: 3101, testMatch: "auth.spec.ts" },
  { name: "settings", port: 3102, testMatch: "settings.spec.ts" },
] as const;

export function e2eRuntimePaths(
  projectName: E2EProjectName,
  cwd = process.cwd(),
) {
  const project = projectDefinitions.find(({ name }) => name === projectName);
  if (!project) {
    throw new Error(`Unknown E2E project: ${projectName}`);
  }
  const rootDirectory = resolve(cwd, ".playwright-runtime", project.name);

  return {
    ...project,
    rootDirectory,
    dataDirectory: join(rootDirectory, "data"),
    nextDirectory: join(rootDirectory, "next"),
    ownerMarkerPath: join(rootDirectory, "project-owner.txt"),
    ownerMarker: `owned by ${project.name} Playwright project\n`,
    baseURL: `http://127.0.0.1:${project.port}`,
  };
}

export const e2eTopology = {
  workers: 2,
  projects: projectDefinitions.map((project) => {
    const runtime = e2eRuntimePaths(project.name);
    return {
      name: project.name,
      testMatch: project.testMatch,
      use: { baseURL: runtime.baseURL },
    };
  }),
  webServer: projectDefinitions.map((project) => {
    const runtime = e2eRuntimePaths(project.name);
    return {
      command: `tsx tests/e2e/run-isolated-server.ts ${project.name}`,
      url: runtime.baseURL,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
      timeout: 120_000,
    };
  }),
} as const;
