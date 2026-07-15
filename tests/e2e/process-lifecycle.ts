import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  e2eProcessRegistryEnvironmentVariable,
  readRegisteredE2EProcesses,
  type RegisteredE2EProcess,
} from "./process-registry";
import {
  e2eSuiteLockPortEnvironmentVariable,
  e2eSuiteTokenEnvironmentVariable,
} from "./suite-ownership";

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

export type ManagedProcessRecord = {
  pid: number;
  parentPid: number;
  processGroupId: number;
  state: string;
  startedAt: string;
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

function processRecords(): ManagedProcessRecord[] {
  if (process.platform === "win32") return [];
  const result = spawnSync("ps", ["-axo", "pid=,ppid=,pgid=,stat=,lstart="], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) return [];
  return result.stdout
    .split("\n")
    .map((line): ManagedProcessRecord | undefined => {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/);
      if (!match) return undefined;
      const [
        ,
        pidValue,
        parentPidValue,
        processGroupIdValue,
        state,
        startedAtValue,
      ] = match;
      return {
        pid: Number(pidValue),
        parentPid: Number(parentPidValue),
        processGroupId: Number(processGroupIdValue),
        state,
        startedAt: startedAtValue.trim().replace(/\s+/g, " "),
      };
    })
    .filter((record): record is ManagedProcessRecord => Boolean(record))
    .filter(
      ({ pid, parentPid, processGroupId }) =>
        Number.isSafeInteger(pid) &&
        pid > 1 &&
        Number.isSafeInteger(parentPid) &&
        parentPid >= 0 &&
        Number.isSafeInteger(processGroupId) &&
        processGroupId > 1,
    );
}

function parentProcessId(pid: number): number | undefined {
  return processRecords().find((record) => record.pid === pid)?.parentPid;
}

export function captureAncestorProcessIds(
  initialParent = process.ppid,
): number[] {
  const records = processRecords();
  const parents = new Map(
    records.map((record) => [record.pid, record.parentPid]),
  );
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

export function createTerminationController(
  options: {
    parentProcessIds?: number[];
    parentPollIntervalMs?: number;
  } = {},
): TerminationController {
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

export function createManagedProcessOwnershipTracker(rootProcessId: number) {
  const knownIdentities = new Map<
    number,
    Pick<ManagedProcessRecord, "pid" | "processGroupId" | "startedAt">
  >();
  let rootIdentity:
    | Pick<ManagedProcessRecord, "pid" | "processGroupId" | "startedAt">
    | undefined;
  let rootCaptureAttempted = false;

  function isSameAuthorization(
    record: Pick<ManagedProcessRecord, "pid" | "processGroupId" | "startedAt">,
    identity: Pick<
      ManagedProcessRecord,
      "pid" | "processGroupId" | "startedAt"
    >,
  ) {
    return (
      record.pid === identity.pid &&
      record.processGroupId === identity.processGroupId &&
      record.startedAt === identity.startedAt
    );
  }

  function liveRecords(records: ManagedProcessRecord[]) {
    return records.filter(
      (record) =>
        record.pid > 1 &&
        record.processGroupId > 1 &&
        !record.state.startsWith("Z"),
    );
  }

  function refresh(
    records: ManagedProcessRecord[],
    registeredProcesses: RegisteredE2EProcess[],
  ) {
    const currentRecords = liveRecords(records);
    const currentByPid = new Map(
      currentRecords.map((record) => [record.pid, record]),
    );

    for (const [pid, identity] of knownIdentities) {
      const current = currentByPid.get(pid);
      if (!current || !isSameAuthorization(current, identity)) {
        knownIdentities.delete(pid);
      }
    }

    const currentRoot = currentByPid.get(rootProcessId);
    if (!rootCaptureAttempted) {
      rootCaptureAttempted = true;
      if (currentRoot) {
        rootIdentity = {
          pid: currentRoot.pid,
          processGroupId: currentRoot.processGroupId,
          startedAt: currentRoot.startedAt,
        };
      }
    }
    if (
      currentRoot &&
      rootIdentity &&
      isSameAuthorization(currentRoot, rootIdentity)
    ) {
      knownIdentities.set(currentRoot.pid, rootIdentity);
    }

    for (const registered of registeredProcesses) {
      const current = currentByPid.get(registered.pid);
      if (
        current &&
        current.processGroupId === registered.processGroupId &&
        current.startedAt === registered.startedAt
      ) {
        knownIdentities.set(current.pid, {
          pid: current.pid,
          processGroupId: current.processGroupId,
          startedAt: current.startedAt,
        });
      }
    }

    let changed = true;
    while (changed) {
      changed = false;
      const authorizedGroups = new Set<number>();
      for (const [pid, identity] of knownIdentities) {
        const current = currentByPid.get(pid);
        if (current && isSameAuthorization(current, identity)) {
          authorizedGroups.add(current.processGroupId);
        }
      }
      for (const record of currentRecords) {
        if (knownIdentities.has(record.pid)) continue;
        const parentIdentity = knownIdentities.get(record.parentPid);
        const parent = currentByPid.get(record.parentPid);
        if (
          (parentIdentity &&
            parent &&
            isSameAuthorization(parent, parentIdentity)) ||
          authorizedGroups.has(record.processGroupId)
        ) {
          knownIdentities.set(record.pid, {
            pid: record.pid,
            processGroupId: record.processGroupId,
            startedAt: record.startedAt,
          });
          changed = true;
        }
      }
    }
  }

  function verifiedProcessGroupIds(records: ManagedProcessRecord[]) {
    const currentByPid = new Map(
      liveRecords(records).map((record) => [record.pid, record]),
    );
    const groups = new Set<number>();
    for (const [pid, identity] of knownIdentities) {
      const current = currentByPid.get(pid);
      if (current && isSameAuthorization(current, identity)) {
        groups.add(current.processGroupId);
      }
    }
    return [...groups];
  }

  function isAlive(records: ManagedProcessRecord[]) {
    return verifiedProcessGroupIds(records).length > 0;
  }

  return { refresh, verifiedProcessGroupIds, isAlive };
}

function createManagedProcessTree(
  child: ChildProcess,
  registryDirectory: string,
  suiteToken: string,
): ManagedProcessTree {
  const rootProcessId = child.pid;
  const tracker = rootProcessId
    ? createManagedProcessOwnershipTracker(rootProcessId)
    : undefined;

  function refresh(records = processRecords()) {
    if (process.platform === "win32" || !tracker) return records;
    tracker.refresh(
      records,
      readRegisteredE2EProcesses(registryDirectory, suiteToken),
    );
    return records;
  }

  refresh();
  const interval = setInterval(refresh, 100);

  return {
    signal(signal) {
      if (!rootProcessId) return;
      if (process.platform === "win32") {
        child.kill(signal);
        return;
      }
      const records = refresh();
      for (const processGroupId of tracker?.verifiedProcessGroupIds(records) ??
        []) {
        const freshRecords = refresh();
        if (
          !tracker
            ?.verifiedProcessGroupIds(freshRecords)
            .includes(processGroupId)
        ) {
          continue;
        }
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
      const records = refresh();
      return tracker?.isAlive(records) ?? false;
    },
    dispose() {
      clearInterval(interval);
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
  const registryDirectory =
    options.environment[e2eProcessRegistryEnvironmentVariable];
  const suiteToken = options.environment[e2eSuiteTokenEnvironmentVariable];
  const lockPort = options.environment[e2eSuiteLockPortEnvironmentVariable];
  if (!registryDirectory || !suiteToken || !lockPort) {
    throw new Error(
      "Managed E2E child requires a cooperative process registry",
    );
  }
  const child = spawn(childCommand.command, childCommand.arguments, {
    cwd: options.cwd,
    detached: process.platform !== "win32",
    env: {
      ...options.environment,
      ...childCommand.environment,
      [e2eProcessRegistryEnvironmentVariable]: registryDirectory,
      [e2eSuiteTokenEnvironmentVariable]: suiteToken,
      [e2eSuiteLockPortEnvironmentVariable]: lockPort,
    },
    stdio: "inherit",
  });
  const tree = createManagedProcessTree(child, registryDirectory, suiteToken);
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
      await stopProcessTree(tree, "SIGTERM", shutdownGraceMs, forceKillGraceMs);
    }
    return outcome.result;
  } finally {
    unsubscribe();
    if (tree.isAlive()) {
      await stopProcessTree(tree, "SIGTERM", shutdownGraceMs, forceKillGraceMs);
    }
    tree.dispose();
  }
}
