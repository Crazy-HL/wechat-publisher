import { expect, type Page } from "@playwright/test";

export async function loginAsAdmin(
  page: Page,
  password =
    process.env.E2E_ADMIN_PASSWORD ?? "test administrator password",
): Promise<void> {
  await page.goto("/login");

  await expect(
    page.getByRole("heading", { name: /设置管理员密码|管理员登录/ }),
  ).toBeVisible();

  await expect(
    page.getByRole("button", { name: /创建管理员并进入工作台|登录/ }),
  ).toBeVisible();

  const bootstrapButton = page.getByRole("button", {
    name: "创建管理员并进入工作台",
  });
  if (await bootstrapButton.isVisible()) {
    await page.getByLabel("管理员密码", { exact: true }).fill(password);
    await page.getByLabel("确认管理员密码", { exact: true }).fill(password);
    await bootstrapButton.click();
  } else {
    await page.getByLabel("管理员密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "登录" }).click();
  }

  await expect(page).toHaveURL("/");
}
