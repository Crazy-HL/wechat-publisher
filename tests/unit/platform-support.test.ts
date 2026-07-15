import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertSupportedResetPlatform } from "../../scripts/reset-admin";

describe("supported local toolchain platform", () => {
  it("declares the supported Node, npm, macOS, and Linux boundary", async () => {
    const [packageText, lockText, nodeVersion, readme] = await Promise.all([
      readFile(join(process.cwd(), "package.json"), "utf8"),
      readFile(join(process.cwd(), "package-lock.json"), "utf8"),
      readFile(join(process.cwd(), ".node-version"), "utf8"),
      readFile(join(process.cwd(), "README.md"), "utf8"),
    ]);
    const packageJson = JSON.parse(packageText) as {
      engines?: Record<string, string>;
      os?: string[];
      packageManager?: string;
    };
    const packageLock = JSON.parse(lockText) as {
      packages: Record<
        string,
        { engines?: Record<string, string>; os?: string[] }
      >;
    };

    expect(packageJson.engines?.node).toBe(">=24 <25");
    expect(packageJson.os).toEqual(["darwin", "linux"]);
    expect(packageJson.packageManager).toBe("npm@11.16.0");
    expect(packageLock.packages[""].engines?.node).toBe(">=24 <25");
    expect(packageLock.packages[""].os).toEqual(["darwin", "linux"]);
    expect(nodeVersion.trim()).toBe("24.18.0");
    expect(readme).toContain("Node.js 24.x");
    expect(readme).toContain("macOS and Linux");
    expect(readme).toContain("POSIX");
  });

  it("rejects the POSIX-only reset flow on unsupported operating systems", () => {
    expect(() => assertSupportedResetPlatform("darwin")).not.toThrow();
    expect(() => assertSupportedResetPlatform("linux")).not.toThrow();
    expect(() => assertSupportedResetPlatform("win32")).toThrow(
      /admin:reset requires macOS or Linux.*POSIX.*stty.*win32/i,
    );
  });
});
