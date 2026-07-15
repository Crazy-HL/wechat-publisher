import Link from "next/link";
import type { ReactNode } from "react";

const groups = [
  { label: "今日", items: [["今日工作台", "/"], ["内容日历", "/calendar"]] },
  { label: "创作", items: [["AI 创作", "/create"], ["选题库", "/topics"], ["文章库", "/articles"]] },
  { label: "自动化", items: [["工作流", "/workflows"], ["审核队列", "/reviews"], ["发布记录", "/publishing"]] },
  { label: "系统", items: [["设置", "/settings"]] }
] as const;

export type AppShellProps = { children: ReactNode; activePath: string };

export function AppShell({ children, activePath }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/"><span className="brand-mark">文</span><span>文流</span></Link>
        {groups.map((group) => <nav key={group.label} aria-label={group.label}>
          <p className="nav-label">{group.label}</p>
          {group.items.map(([label, href]) => <Link key={href} aria-current={activePath === href ? "page" : undefined} className={activePath === href ? "nav-link active" : "nav-link"} href={href}>{label}</Link>)}
        </nav>)}
      </aside>
      <main className="workspace">{children}</main>
    </div>
  );
}
