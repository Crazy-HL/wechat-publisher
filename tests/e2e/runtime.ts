import { join, resolve } from "node:path";

export type E2EProjectName = "auth" | "settings";

export function e2eRuntimeRoot(cwd = process.cwd()) {
  return resolve(cwd, ".playwright-runtime");
}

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
  const rootDirectory = join(e2eRuntimeRoot(cwd), project.name);
  const appDirectory = join(rootDirectory, "app");

  return {
    ...project,
    rootDirectory,
    appDirectory,
    dataDirectory: join(rootDirectory, "data"),
    nextDirectory: join(appDirectory, ".next"),
    ownerMarkerPath: join(rootDirectory, "project-owner.txt"),
    ownerMarker: `owned by ${project.name} Playwright project\n`,
    baseURL: `http://127.0.0.1:${project.port}`,
  };
}

export type E2ERuntimePaths = ReturnType<typeof e2eRuntimePaths>;

export const e2eTopology = {
  workers: 2,
  outputDir: join(e2eRuntimeRoot(), "results"),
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
      command: `node --import tsx tests/e2e/run-isolated-server.ts ${project.name}`,
      url: runtime.baseURL,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
      timeout: 120_000,
    };
  }),
} as const;
