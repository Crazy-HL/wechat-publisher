import { spawn, spawnSync, type ChildProcess } from "node:child_process";

export const e2eProcessMarkerEnvironmentVariable =
  "WECHAT_PUBLISHER_E2E_PROCESS_MARKER";

const managedSignals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
export type ManagedSignal = (typeof managedSignals)[number];

export type ManagedChildCommand = {
  command: string;
  arguments: string[];
  environment?: Record<string, string | undefined>;
};

export type ManagedChildResult = {
  exitCode: number;
  signal?: NodeJS.Signals;
};

export type TerminationController = {
  readonly signal: ManagedSignal | undefined;
  wait(): Promise<ManagedSignal>;
  onRequest(callback: (signal: NodeJS.Signals) => void): () => void;
  dispose(): void;
};

type ProcessRecord = {
  pid: number;
  parentPid: number;
  processGroupId: number;
  state: string;
  command: string;
};

type ManagedProcessTree = {
  signal(signal: NodeJS.Signals): void;
  isAlive(): boolean;
  dispose(): void;
};

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "EPERM")) return true;
    if (hasErrorCode(error, "ESRCH")) return false;
    throw error;
  }
}

function processRecords(): ProcessRecord[] {
  if (process.platform === "win32") return [];
  const result = spawnSync(
    "ps",
    ["eww", "-axo", "pid=,ppid=,pgid=,stat=,command="],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0) return [];
  return result.stdout
    .split("\n")
    .map((line): ProcessRecord | undefined => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
      if (!match) return undefined;
      const [, pidValue, parentPidValue, processGroupIdValue, state, command] =
        match;
      return {
        pid: Number(pidValue),
        parentPid: Number(parentPidValue),
        processGroupId: Number(processGroupIdValue),
        state,
        command,
      };
    })
    .filter((record): record is ProcessRecord => Boolean(record))
    .filter(
      ({ pid, parentPid, processGroupId }) =>
        Number.isSafeInteger(pid) &&
        pid > 0 &&
        Number.isSafeInteger(parentPid) &&
        parentPid >= 0 &&
        Number.isSafeInteger(processGroupId) &&
        processGroupId > 0,
    );
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function processCommandHasExactEnvironmentMarker(
  command: string,
  marker: string,
): boolean {
  if (!marker) return false;
  const token = `${e2eProcessMarkerEnvironmentVariable}=${marker}`;
  return new RegExp(`(?:^|\\s)${escapeRegularExpression(token)}(?:\\s|$)`).test(
    command,
  );
}

function parentProcessId(pid: number): number | undefined {
  return processRecords().find((record) => record.pid === pid)?.parentPid;
}

export function captureAncestorProcessIds(
  initialParent = process.ppid,
): number[] {
  const records = processRecords();
  const parents = new Map(records.map((record) => [record.pid, record.parentPid]));
  const ancestors: number[] = [];
  const observed = new Set<number>();
  let current: number | undefined = initialParent;
  while (current && current > 1 && !observed.has(current)) {
    ancestors.push(current);
    observed.add(current);
    current = parents.get(current) ?? parentProcessId(current);
  }
  return ancestors;
}

export function createTerminationController(options: {
  parentProcessIds?: number[];
  parentPollIntervalMs?: number;
} = {}): TerminationController {
  const callbacks = new Set<(signal: NodeJS.Signals) => void>();
  const parentProcessIds =
    options.parentProcessIds ?? captureAncestorProcessIds();
  const parentPollIntervalMs = options.parentPollIntervalMs ?? 250;
  let requestedSignal: ManagedSignal | undefined;
  let resolveSignal!: (signal: ManagedSignal) => void;
  const signalPromise = new Promise<ManagedSignal>((resolve) => {
    resolveSignal = resolve;
  });

  function request(signal: ManagedSignal) {
    if (requestedSignal) {
      for (const callback of callbacks) callback("SIGKILL");
      return;
    }
    requestedSignal = signal;
    resolveSignal(signal);
    for (const callback of callbacks) callback(signal);
  }

  const handlers = managedSignals.map((signal) => {
    const handler = () => request(signal);
    process.on(signal, handler);
    return { signal, handler };
  });
  const parentMonitor = setInterval(() => {
    if (
      !requestedSignal &&
      parentProcessIds.some((pid) => !isProcessAlive(pid))
    ) {
      request("SIGHUP");
    }
  }, parentPollIntervalMs);

  return {
    get signal() {
      return requestedSignal;
    },
    wait: () => signalPromise,
    onRequest(callback) {
      callbacks.add(callback);
      if (requestedSignal) callback(requestedSignal);
      return () => callbacks.delete(callback);
    },
    dispose() {
      clearInterval(parentMonitor);
      callbacks.clear();
      for (const { signal, handler } of handlers) {
        process.off(signal, handler);
      }
    },
  };
}

function createManagedProcessTree(
  child: ChildProcess,
  processMarker: string,
): ManagedProcessTree {
  const knownProcessIds = new Set<number>();
  const knownProcessGroupIds = new Set<number>();
  const rootProcessId = child.pid;
  if (rootProcessId) knownProcessIds.add(rootProcessId);

  function refresh(records = processRecords()) {
    if (process.platform === "win32" || !rootProcessId) return;
    for (const record of records) {
      if (
        processCommandHasExactEnvironmentMarker(record.command, processMarker)
      ) {
        knownProcessIds.add(record.pid);
        knownProcessGroupIds.add(record.processGroupId);
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (const record of records) {
        if (
          knownProcessIds.has(record.pid) ||
          knownProcessIds.has(record.parentPid) ||
          knownProcessGroupIds.has(record.processGroupId)
        ) {
          if (!knownProcessIds.has(record.pid)) {
            knownProcessIds.add(record.pid);
            changed = true;
          }
          if (!knownProcessGroupIds.has(record.processGroupId)) {
            knownProcessGroupIds.add(record.processGroupId);
            changed = true;
          }
        }
      }
    }
  }

  refresh();
  const tracker = setInterval(refresh, 250);

  return {
    signal(signal) {
      if (!rootProcessId) return;
      if (process.platform === "win32") {
        child.kill(signal);
        return;
      }
      refresh();
      for (const processGroupId of knownProcessGroupIds) {
        try {
          process.kill(-processGroupId, signal);
        } catch (error) {
          if (!hasErrorCode(error, "ESRCH") && !hasErrorCode(error, "EPERM")) {
            throw error;
          }
        }
      }
    },
    isAlive() {
      if (!rootProcessId) return false;
      if (process.platform === "win32") {
        return child.exitCode === null && child.signalCode === null;
      }
      const records = processRecords();
      refresh(records);
      return records.some(
        (record) =>
          (processCommandHasExactEnvironmentMarker(
            record.command,
            processMarker,
          ) ||
            knownProcessIds.has(record.pid) ||
            knownProcessGroupIds.has(record.processGroupId)) &&
          !record.state.startsWith("Z"),
      );
    },
    dispose() {
      clearInterval(tracker);
    },
  };
}

async function waitForProcessTreeStop(
  tree: ManagedProcessTree,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!tree.isAlive()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return !tree.isAlive();
}

async function stopProcessTree(
  tree: ManagedProcessTree,
  initialSignal: NodeJS.Signals,
  shutdownGraceMs: number,
  forceKillGraceMs: number,
): Promise<void> {
  tree.signal(initialSignal);
  if (await waitForProcessTreeStop(tree, shutdownGraceMs)) return;
  if (initialSignal !== "SIGTERM") {
    tree.signal("SIGTERM");
    if (await waitForProcessTreeStop(tree, shutdownGraceMs)) return;
  }
  tree.signal("SIGKILL");
  if (!(await waitForProcessTreeStop(tree, forceKillGraceMs))) {
    throw new Error("Playwright process tree did not stop after SIGKILL");
  }
}

export async function runManagedChild(
  childCommand: ManagedChildCommand,
  controller: TerminationController,
  options: {
    cwd: string;
    environment: NodeJS.ProcessEnv;
    shutdownGraceMs?: number;
    forceKillGraceMs?: number;
  },
): Promise<ManagedChildResult> {
  const shutdownGraceMs = options.shutdownGraceMs ?? 15_000;
  const forceKillGraceMs = options.forceKillGraceMs ?? 2_000;
  const processMarker = options.environment[e2eProcessMarkerEnvironmentVariable];
  if (!processMarker) {
    throw new Error("Managed E2E child requires a process marker");
  }
  const child = spawn(childCommand.command, childCommand.arguments, {
    cwd: options.cwd,
    detached: process.platform !== "win32",
    env: {
      ...options.environment,
      ...childCommand.environment,
      [e2eProcessMarkerEnvironmentVariable]: processMarker,
    },
    stdio: "inherit",
  });
  const tree = createManagedProcessTree(child, processMarker);
  const exit = new Promise<ManagedChildResult>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      resolve({
        exitCode: code ?? (signal ? 128 : 1),
        signal: signal ?? undefined,
      });
    });
  });
  const unsubscribe = controller.onRequest((signal) => {
    tree.signal(signal);
  });

  try {
    const outcome = await Promise.race([
      exit.then((result) => ({ type: "exit" as const, result })),
      controller.wait().then((signal) => ({ type: "signal" as const, signal })),
    ]);

    if (outcome.type === "signal") {
      await stopProcessTree(
        tree,
        outcome.signal,
        shutdownGraceMs,
        forceKillGraceMs,
      );
      await exit;
      return { exitCode: 128, signal: outcome.signal };
    }

    if (!(await waitForProcessTreeStop(tree, shutdownGraceMs))) {
      await stopProcessTree(
        tree,
        "SIGTERM",
        shutdownGraceMs,
        forceKillGraceMs,
      );
    }
    return outcome.result;
  } finally {
    unsubscribe();
    if (tree.isAlive()) {
      await stopProcessTree(
        tree,
        "SIGTERM",
        shutdownGraceMs,
        forceKillGraceMs,
      );
    }
    tree.dispose();
  }
}
