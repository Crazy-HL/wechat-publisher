import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("responsive application shell CSS", () => {
  it("uses a full-width workspace with a compact top rail instead of a sidebar", async () => {
    const css = await readFile(join(process.cwd(), "src/app/globals.css"), "utf8");

    expect(css).toMatch(/\.app-shell\s*\{[^}]*grid-template-rows:\s*auto\s+1fr/);
    expect(css).toMatch(/\.top-rail\s*\{/);
    expect(css).not.toMatch(/grid-template-columns:\s*220px\s+1fr/);
    expect(css).not.toMatch(/\.sidebar\s*\{/);
    expect(css).toMatch(/@media\s*\(max-width:\s*720px\)/);
    expect(css).toMatch(/\.workspace\s*\{[^}]*min-width:\s*0/);
  });
});
