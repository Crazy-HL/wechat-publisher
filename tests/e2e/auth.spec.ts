import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";

const dataDirectory = join(process.cwd(), "data");
const runtimeFiles = [
  "app.db",
  "app.db-shm",
  "app.db-wal",
  "machine.key",
  "session.key",
];
const password = "test administrator password";

test.describe.serial("administrator authentication", () => {
  test.beforeAll(async () => {
    await Promise.all(
      runtimeFiles.map((file) =>
        rm(join(dataDirectory, file), { force: true }),
      ),
    );
  });

  test("bootstraps, logs out, changes the password, and rejects a second bootstrap", async ({
    page,
    request,
  }) => {
    await loginAsAdmin(page, password);
    await expect(
      page.getByRole("heading", { name: "把今天的内容工作放在一处" }),
    ).toBeVisible();

    const sessionCookie = (await page.context().cookies()).find(
      (cookie) => cookie.name === "wp_session",
    );
    expect(sessionCookie).toMatchObject({
      httpOnly: true,
      sameSite: "Strict",
      secure: false,
      path: "/",
    });
    expect((await stat(join(dataDirectory, "machine.key"))).mode & 0o777).toBe(
      0o600,
    );
    expect((await stat(join(dataDirectory, "session.key"))).mode & 0o777).toBe(
      0o600,
    );

    const secondBootstrap = await request.post("/api/auth/bootstrap", {
      data: { password: "another secure password" },
    });
    expect(secondBootstrap.status()).toBe(409);
    await expect(secondBootstrap.json()).resolves.toEqual({
      error: "Unable to authenticate",
    });

    const logout = await page.request.post("/api/auth/logout");
    expect(logout.ok()).toBe(true);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);

    await loginAsAdmin(page, password);

    const nextPassword = "updated administrator password";
    const changePassword = await page.request.post(
      "/api/auth/change-password",
      {
        data: {
          currentPassword: password,
          nextPassword,
        },
      },
    );
    expect(changePassword.ok()).toBe(true);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel("管理员密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page.getByText("登录失败，请检查管理员密码。")).toBeVisible();

    await page.getByLabel("管理员密码", { exact: true }).fill(nextPassword);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL("/");
  });

  test("redirects a forged session cookie and clears it", async ({
    context,
    page,
  }) => {
    await context.clearCookies();
    await context.addCookies([
      {
        name: "wp_session",
        value: "forged-session-token",
        url: "http://127.0.0.1:3000",
      },
    ]);

    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    expect(
      (await context.cookies()).find((cookie) => cookie.name === "wp_session"),
    ).toBeUndefined();
  });
});
