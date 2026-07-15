import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppShell } from "@/components/app-shell";

describe("AppShell", () => {
  it("renders the approved primary navigation", () => {
    render(<AppShell activePath="/">content</AppShell>);
    for (const label of ["今日工作台", "内容日历", "AI 创作", "选题库", "文章库", "工作流", "审核队列", "发布记录", "设置"]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("marks only the active navigation link as the current page", () => {
    render(<AppShell activePath="/calendar">content</AppShell>);

    expect(screen.getByRole("link", { name: "内容日历" })).toHaveAttribute("aria-current", "page");
    for (const label of ["今日工作台", "AI 创作", "选题库", "文章库", "工作流", "审核队列", "发布记录", "设置"]) {
      expect(screen.getByRole("link", { name: label })).not.toHaveAttribute("aria-current");
    }
  });
});
