import Link from "next/link";
import type { ReactNode } from "react";

const groups = [
  {
    label: "今日",
    items: [
      ["今日工作台", "/"],
      ["内容日历", "/calendar"],
    ],
  },
  {
    label: "创作",
    items: [
      ["AI 创作", "/create"],
      ["选题库", "/topics"],
      ["文章库", "/articles"],
    ],
  },
  {
    label: "自动化",
    items: [
      ["工作流", "/workflows"],
      ["审核队列", "/reviews"],
      ["发布记录", "/publishing"],
    ],
  },
  { label: "系统", items: [["设置", "/settings"]] },
] as const;

export type AppShellProps = { children: ReactNode; activePath: string };

export function AppShell({ children, activePath }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="文流今日工作台">
          <span className="brand-mark" aria-hidden="true">
            文
          </span>
          <span>文流</span>
        </Link>
        <div aria-label="主导航">
          {groups.map((group) => (
            <nav key={group.label} aria-label={group.label}>
              <p className="nav-label">{group.label}</p>
              {group.items.map(([label, href]) => (
                <Link
                  key={href}
                  aria-current={activePath === href ? "page" : undefined}
                  className={
                    activePath === href ? "nav-link active" : "nav-link"
                  }
                  href={href}
                >
                  {label}
                </Link>
              ))}
            </nav>
          ))}
        </div>
        <p
          style={{
            margin: "28px 10px 0",
            paddingTop: 18,
            borderTop: "1px solid rgba(75, 53, 38, .12)",
            color: "var(--muted)",
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          本机私有工作台
          <br />
          管理员会话已保护
        </p>
      </aside>
      <main className="workspace">{children}</main>
    </div>
  );
}
