import { defineConfig } from "@playwright/test";
import { e2eTopology } from "./tests/e2e/runtime";

export default defineConfig({
  testDir: "./tests/e2e",
  workers: e2eTopology.workers,
  outputDir: e2eTopology.outputDir,
  use: {
    trace: "retain-on-failure",
  },
  projects: e2eTopology.projects,
  webServer: e2eTopology.webServer,
});
