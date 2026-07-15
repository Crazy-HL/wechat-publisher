import { describe, expect, it, vi } from "vitest";
import { runRegisteredE2EWebServer } from "../e2e/run-isolated-server";

describe("isolated Next web-server wrapper", () => {
  it("registers before the server callback can spawn and unregisters after it stops", async () => {
    const events: string[] = [];
    const unregister = vi.fn(() => events.push("unregister"));

    await expect(
      runRegisteredE2EWebServer(
        async () => {
          events.push("serve");
          return 17;
        },
        () => {
          events.push("register");
          return { recordPath: "/owned/record.json", unregister };
        },
      ),
    ).resolves.toBe(17);

    expect(events).toEqual(["register", "serve", "unregister"]);
    expect(unregister).toHaveBeenCalledOnce();
  });
});
