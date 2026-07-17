import { describe, expect, it } from "vitest";
import { getGzhDesignTheme, gzhDesignThemes } from "@/modules/design-themes/catalog";

describe("gzh design theme catalog", () => {
  it("embeds the six registered themes from isjiamu/gzh-design-skill", () => {
    expect(gzhDesignThemes.map((theme) => theme.id)).toEqual([
      "moyu-green",
      "red-white",
      "graphite-minimal",
      "zen-whitespace",
      "moyu-ticket",
      "olive-journal",
    ]);
    expect(gzhDesignThemes[0]).toMatchObject({
      name: "摸鱼绿",
      color: "#059669",
      source: "isjiamu/gzh-design-skill",
      componentLibraryPath: "references/theme-moyu-green.md",
    });
  });

  it("looks up a theme by id for workflow template rendering", () => {
    expect(getGzhDesignTheme("red-white")).toMatchObject({
      name: "红白色系",
      color: "#DC2626",
      underlineCss: "border-bottom:2px solid #FECACA;font-weight:600;",
    });
    expect(getGzhDesignTheme("unknown-theme")).toBeUndefined();
  });
});
