import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/app-shell";

describe("AppShell", () => {
  it("renders only the workflow and settings top navigation", () => {
    render(<AppShell activePath="/workflows">content</AppShell>);

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "工作流" })).toHaveAttribute("href", "/workflows");
    expect(screen.getByRole("link", { name: "设置" })).toHaveAttribute("href", "/settings");

    for (const label of ["今日工作台", "内容日历", "AI 创作", "选题库", "文章库", "审核队列", "发布记录"]) {
      expect(screen.queryByRole("link", { name: label })).not.toBeInTheDocument();
    }
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("marks only workflow or settings as the current top navigation link", () => {
    render(<AppShell activePath="/settings">content</AppShell>);

    expect(screen.getByRole("link", { name: "设置" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "工作流" })).not.toHaveAttribute("aria-current");
  });
});
