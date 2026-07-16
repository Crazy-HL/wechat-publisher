import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "happy-dom",
    setupFiles: ["./tests/setup.ts"],
    exclude: [
      ...configDefaults.exclude,
      "**/tests/e2e/**",
      "**/.worktrees/**",
    ],
  },
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
});
