import { describe, expect, it } from "vitest";
import { createBrandService } from "@/modules/brand/service";
import { createTestDatabase } from "../helpers/database";

const baseProfile = {
  name: "产品手记",
  audience: "独立开发者",
  positioning: "可实践的 AI 产品方法",
  tone: "温暖、具体、克制",
  columns: ["产品观察"],
  keywords: ["AI 产品"],
  forbiddenPhrases: ["震惊"],
  defaultAuthor: "HL",
  defaultTheme: "default",
  defaultColor: "#ee7246",
};

describe("brand service", () => {
  it("rejects an invalid brand profile before persistence", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();

    try {
      const service = createBrandService(database);
      await expect(
        service.save({ ...baseProfile, columns: [] }),
      ).rejects.toThrow();
      expect(
        (
          sqlite
            .prepare("select count(*) as count from brand_profiles")
            .get() as { count: number }
        ).count,
      ).toBe(0);
    } finally {
      cleanup();
    }
  });

  it("upserts the single active brand profile", async () => {
    const { database, sqlite, cleanup } = createTestDatabase();

    try {
      const service = createBrandService(database);
      await service.save(baseProfile);
      await service.save({ ...baseProfile, audience: "产品经理" });

      expect(await service.getActive()).toMatchObject({
        audience: "产品经理",
      });
      expect(
        (
          sqlite
            .prepare("select count(*) as count from brand_profiles")
            .get() as { count: number }
        ).count,
      ).toBe(1);
    } finally {
      cleanup();
    }
  });
});
