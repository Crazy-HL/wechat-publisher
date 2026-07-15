import { describe, expect, it } from "vitest";
import {
  createManagedProcessOwnershipTracker,
  type ManagedProcessRecord,
} from "../e2e/process-lifecycle";

function record(
  pid: number,
  parentPid: number,
  processGroupId: number,
  startedAt: string,
): ManagedProcessRecord {
  return { pid, parentPid, processGroupId, state: "S", startedAt };
}

describe("managed E2E process ownership", () => {
  it("does not adopt a reused root PID after the initial identity capture window", () => {
    const reusedRoot = record(200, 100, 200, "later-unrelated-start");
    const tracker = createManagedProcessOwnershipTracker(reusedRoot.pid);

    tracker.refresh([], []);
    tracker.refresh([reusedRoot], []);

    expect(tracker.verifiedProcessGroupIds([reusedRoot])).toEqual([]);
  });

  it("drops a registered group when its stable process identity disappears", () => {
    const root = record(200, 100, 200, "root-start");
    const detached = record(400, 1, 400, "detached-start");
    const tracker = createManagedProcessOwnershipTracker(root.pid);

    tracker.refresh([root, detached], [detached]);
    expect(tracker.verifiedProcessGroupIds([root, detached])).toEqual([
      200, 400,
    ]);

    tracker.refresh([root], []);
    expect(tracker.verifiedProcessGroupIds([root])).toEqual([200]);
  });

  it("drops authorization when a registered process leaves its verified group", () => {
    const root = record(200, 100, 200, "root-start");
    const detached = record(400, 1, 400, "detached-start");
    const moved = record(400, 1, 500, "detached-start");
    const tracker = createManagedProcessOwnershipTracker(root.pid);

    tracker.refresh([root, detached], [detached]);
    tracker.refresh([root, moved], []);

    expect(tracker.verifiedProcessGroupIds([root, moved])).toEqual([200]);
  });

  it("does not authorize reused PID and group numbers with a changed start identity", () => {
    const root = record(200, 100, 200, "root-start");
    const detached = record(400, 1, 400, "detached-start");
    const reused = record(400, 1, 400, "unrelated-later-start");
    const tracker = createManagedProcessOwnershipTracker(root.pid);

    tracker.refresh([root, detached], [detached]);
    tracker.refresh([root, reused], []);

    expect(tracker.verifiedProcessGroupIds([root, reused])).toEqual([200]);
    expect(tracker.isAlive([root, reused])).toBe(true);
  });
});
