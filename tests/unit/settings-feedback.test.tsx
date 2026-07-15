import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrandProfileForm } from "@/app/settings/brand-profile-form";
import { ProviderSettingsForm } from "@/app/settings/provider-settings-form";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("settings feedback announcements", () => {
  it("announces provider success politely", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({ ok: true }),
    );
    render(<ProviderSettingsForm />);

    const save = await screen.findByRole("button", { name: "保存文本模型" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "文本模型设置已保存。",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("announces provider failures assertively", async () => {
    mockFetch(
      jsonResponse({ text: null, image: null }),
      jsonResponse({ error: "failed" }, 502),
    );
    render(<ProviderSettingsForm />);

    const testConnection = await screen.findByRole("button", {
      name: "测试文本模型",
    });
    await waitFor(() => expect(testConnection).toBeEnabled());
    fireEvent.click(testConnection);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "文本模型连接失败，请检查设置后重试。",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("announces brand success politely", async () => {
    const savedBrand = {
      name: "文流",
      audience: "内容团队",
      positioning: "本地优先",
      tone: "温暖",
      columns: [],
      keywords: [],
      forbiddenPhrases: [],
      defaultAuthor: "编辑部",
      defaultTheme: "default",
      defaultColor: "#ee7246",
    };
    mockFetch(jsonResponse({ brand: null }), jsonResponse({ brand: savedBrand }));
    render(<BrandProfileForm />);

    const save = await screen.findByRole("button", { name: "保存品牌档案" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.submit(save.closest("form")!);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "品牌档案已保存。",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("announces brand failures assertively", async () => {
    mockFetch(
      jsonResponse({ brand: null }),
      jsonResponse({ error: "failed" }, 400),
    );
    render(<BrandProfileForm />);

    const save = await screen.findByRole("button", { name: "保存品牌档案" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.submit(save.closest("form")!);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "品牌档案保存失败，请检查必填项后重试。",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
