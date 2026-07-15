import { watch } from "node:fs";

const eventSettleDelayMs = 50;

export type DependencyMutationAudit = {
  stopAndAssertUnchanged(): Promise<void>;
};

export async function watchDependencyMutations(
  dependencyDirectory: string,
): Promise<DependencyMutationAudit> {
  const mutations = new Set<string>();
  let watcherError: Error | undefined;
  let stopped = false;
  const watcher = watch(
    dependencyDirectory,
    { recursive: true },
    (eventType, filename) => {
      mutations.add(`${eventType}:${filename?.toString() ?? "unknown"}`);
    },
  );
  watcher.on("error", (error) => {
    watcherError = error;
  });
  await new Promise((resolve) => setTimeout(resolve, eventSettleDelayMs));
  mutations.clear();

  return {
    async stopAndAssertUnchanged() {
      if (stopped) return;
      stopped = true;
      await new Promise((resolve) => setTimeout(resolve, eventSettleDelayMs));
      watcher.close();
      if (watcherError) {
        throw new Error(
          `Unable to audit shared node_modules: ${watcherError.message}`,
        );
      }
      if (mutations.size > 0) {
        throw new Error(
          `Shared node_modules changed during E2E: ${[...mutations].slice(0, 5).join(", ")}`,
        );
      }
    },
  };
}
