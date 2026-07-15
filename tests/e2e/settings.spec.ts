import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";
import { createRuntimePaths } from "@/modules/runtime/paths";
import { loginAsAdmin } from "./helpers/auth";
import { e2eRuntimePaths } from "./runtime";

const currentPassword = "settings workspace administrator password";
const nextPassword = "settings workspace rotated password";
const runtime = e2eRuntimePaths("settings");

test.describe("settings workspace", () => {
  test("saves brand and provider settings, then requires the new password", async ({
    page,
  }) => {
    expect(runtime.dataDirectory).not.toBe(createRuntimePaths().dataDirectory);
    await loginAsAdmin(page, currentPassword);
    await expect(readFile(runtime.ownerMarkerPath, "utf8")).resolves.toBe(
      runtime.ownerMarker,
    );
    await expect(
      stat(join(runtime.dataDirectory, "app.db")),
    ).resolves.toBeTruthy();

    for (const label of ["配置品牌档案", "配置文本模型", "配置图片模型"]) {
      await expect(page.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        "/settings",
      );
    }

    await page.getByRole("link", { name: "设置" }).click();
    await expect(
      page.getByRole("heading", { name: "设置工作台" }),
    ).toBeVisible();

    await page.getByLabel("品牌名称").fill("产品手记");
    await page.getByLabel("目标读者").fill("独立开发者与产品经理");
    await page.getByLabel("内容定位").fill("可实践的 AI 产品方法");
    await page.getByLabel("写作语气").fill("温暖、具体、克制");
    await page.getByLabel("栏目（一行一个）").fill("产品观察\n实践手记");
    await page.getByLabel("关键词（一行一个）").fill("AI 产品\n独立开发");
    await page.getByLabel("禁用表达（一行一个）").fill("震惊\n颠覆");
    await page.getByLabel("默认作者").fill("HL");
    await page.getByLabel("默认排版主题").fill("default");
    await page.getByLabel("默认主色").fill("#ee7246");
    await page.getByRole("button", { name: "保存品牌档案" }).click();
    await expect(
      page.getByText("品牌档案已保存。", { exact: true }),
    ).toBeVisible();

    await page.getByLabel("文本 Base URL").fill("https://text.example/v1");
    await page.getByLabel("文本模型名").fill("editorial-text-model");
    await page.getByLabel("文本 API Key").fill("text-secret-key");
    await page.getByRole("button", { name: "保存文本模型" }).click();
    await expect(
      page.getByText("文本模型设置已保存。", { exact: true }),
    ).toBeVisible();

    await page.getByLabel("图片 Base URL").fill("https://image.example/v1");
    await page.getByLabel("图片模型名").fill("editorial-image-model");
    await page.getByLabel("图片 API Key").fill("image-secret-key");
    await page.getByRole("button", { name: "保存图片模型" }).click();
    await expect(
      page.getByText("图片模型设置已保存。", { exact: true }),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("品牌名称")).toHaveValue("产品手记");
    await expect(page.getByLabel("目标读者")).toHaveValue(
      "独立开发者与产品经理",
    );
    await expect(page.getByLabel("栏目（一行一个）")).toHaveValue(
      "产品观察\n实践手记",
    );
    await expect(page.getByLabel("文本 Base URL")).toHaveValue(
      "https://text.example/v1",
    );
    await expect(page.getByLabel("文本模型名")).toHaveValue(
      "editorial-text-model",
    );
    await expect(page.getByLabel("文本 API Key")).toHaveValue("");
    await expect(page.getByLabel("图片 Base URL")).toHaveValue(
      "https://image.example/v1",
    );
    await expect(page.getByLabel("图片模型名")).toHaveValue(
      "editorial-image-model",
    );
    await expect(page.getByLabel("图片 API Key")).toHaveValue("");

    await page.getByLabel("当前管理员密码").fill(currentPassword);
    await page.getByLabel("新管理员密码", { exact: true }).fill(nextPassword);
    await page.getByLabel("确认新管理员密码").fill(nextPassword);
    await page.getByRole("button", { name: "修改密码并重新登录" }).click();
    await expect(page).toHaveURL(/\/login$/);

    const unauthenticatedBrand = await page.request.get("/api/settings/brand", {
      maxRedirects: 0,
    });
    expect(unauthenticatedBrand.status()).toBeGreaterThanOrEqual(300);
    expect(unauthenticatedBrand.status()).toBeLessThan(400);
    expect(unauthenticatedBrand.headers().location).toContain("/login");

    await page.getByLabel("管理员密码", { exact: true }).fill(currentPassword);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByText("登录失败，请检查管理员密码。")).toBeVisible();

    await page.getByLabel("管理员密码", { exact: true }).fill(nextPassword);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL("/");

    await page.getByRole("link", { name: "设置" }).click();
    await expect(
      page.getByRole("heading", { name: "设置工作台" }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("品牌名称")).toHaveValue("产品手记");
    await expect(page.getByLabel("文本模型名")).toHaveValue(
      "editorial-text-model",
    );
    await expect(page.getByLabel("图片模型名")).toHaveValue(
      "editorial-image-model",
    );

    const database = new Database(join(runtime.dataDirectory, "app.db"), {
      readonly: true,
    });
    try {
      expect(
        database.prepare("select count(*) as count from brand_profiles").get(),
      ).toEqual({ count: 1 });
      const encryptedValues = database
        .prepare("select encrypted_value from encrypted_settings")
        .all() as Array<{ encrypted_value: string }>;
      expect(encryptedValues).toHaveLength(4);
      expect(
        encryptedValues.some(({ encrypted_value }) =>
          encrypted_value.includes("text-secret-key"),
        ),
      ).toBe(false);
      expect(
        encryptedValues.some(({ encrypted_value }) =>
          encrypted_value.includes("image-secret-key"),
        ),
      ).toBe(false);
    } finally {
      database.close();
    }
    await expect(readFile(runtime.ownerMarkerPath, "utf8")).resolves.toBe(
      runtime.ownerMarker,
    );
  });
});
