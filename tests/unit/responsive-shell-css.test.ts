import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("responsive application shell CSS", () => {
  it("reflows the 220px sidebar into a warm horizontally scrollable top rail", async () => {
    const css = await readFile(
      join(process.cwd(), "src/app/globals.css"),
      "utf8",
    );

    expect(css).toMatch(/@media\s*\(max-width:\s*720px\)/);
    expect(css).toMatch(
      /@media[\s\S]*?\.app-shell\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
    );
    expect(css).toMatch(
      /\.sidebar\s*>\s*div\[aria-label="主导航"\]\s*\{[^}]*overflow-x:\s*auto/,
    );
    expect(css).toMatch(/\.workspace\s*\{[^}]*min-width:\s*0/);
  });
});
