import Link from "next/link";
import type { ReactNode } from "react";

const navItems = [
  ["工作流", "/workflows"],
  ["设置", "/settings"],
] as const;

export type AppShellProps = { children: ReactNode; activePath: string };

function isActive(activePath: string, href: string) {
  return activePath === href || (href !== "/" && activePath.startsWith(`${href}/`));
}

export function AppShell({ children, activePath }: AppShellProps) {
  return (
    <div className="app-shell">
      <header className="top-rail">
        <Link className="brand" href="/workflows" aria-label="文流工作流">
          <span className="brand-mark" aria-hidden="true">
            文
          </span>
          <span>文流</span>
        </Link>
        <nav className="top-nav" aria-label="主导航">
          {navItems.map(([label, href]) => {
            const active = isActive(activePath, href);
            return (
              <Link
                key={href}
                aria-current={active ? "page" : undefined}
                className={active ? "nav-link active" : "nav-link"}
                href={href}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <p className="shell-note">本机私有工作台</p>
      </header>
      <main className="workspace">{children}</main>
    </div>
  );
}
