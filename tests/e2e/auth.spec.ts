import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { loginAsAdmin } from "./helpers/auth";
import { e2eRuntimePaths } from "./runtime";

const password = "test administrator password";
const nextPassword = "updated administrator password";
const runtime = e2eRuntimePaths("auth");
const trustedMutationHeaders = {
  "x-wechat-publisher-request-client": "trusted-non-browser",
};

test.describe("administrator authentication", () => {
  test("bootstraps, logs out, changes the password, and rejects a second bootstrap", async ({
    page,
    request,
  }) => {
    await loginAsAdmin(page, password);
    await expect(
      page.getByRole("heading", { name: "把今天的内容工作放在一处" }),
    ).toBeVisible();

    await expect(readFile(runtime.ownerMarkerPath, "utf8")).resolves.toBe(
      runtime.ownerMarker,
    );
    await expect(
      stat(join(runtime.dataDirectory, "app.db")),
    ).resolves.toBeTruthy();

    const sessionCookie = (await page.context().cookies()).find(
      (cookie) => cookie.name === "wp_session",
    );
    expect(sessionCookie).toMatchObject({
      httpOnly: true,
      sameSite: "Strict",
      secure: false,
      path: "/",
    });
    expect(
      (await stat(join(runtime.dataDirectory, "machine.key"))).mode & 0o777,
    ).toBe(0o600);
    expect(
      (await stat(join(runtime.dataDirectory, "session.key"))).mode & 0o777,
    ).toBe(0o600);

    const secondBootstrap = await request.post("/api/auth/bootstrap", {
      headers: trustedMutationHeaders,
      data: { password: "another secure password" },
    });
    expect(secondBootstrap.status()).toBe(409);
    await expect(secondBootstrap.json()).resolves.toEqual({
      error: "Unable to authenticate",
    });

    const logout = await page.request.post("/api/auth/logout", {
      headers: trustedMutationHeaders,
    });
    expect(logout.ok()).toBe(true);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);

    await loginAsAdmin(page, password);

    const changePassword = await page.request.post(
      "/api/auth/change-password",
      {
        headers: trustedMutationHeaders,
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
    await expect(readFile(runtime.ownerMarkerPath, "utf8")).resolves.toBe(
      runtime.ownerMarker,
    );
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
        url: runtime.baseURL,
      },
    ]);

    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    expect(
      (await context.cookies()).find((cookie) => cookie.name === "wp_session"),
    ).toBeUndefined();
    await expect(readFile(runtime.ownerMarkerPath, "utf8")).resolves.toBe(
      runtime.ownerMarker,
    );
  });
});
