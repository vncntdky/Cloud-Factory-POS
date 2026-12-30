"use client";

// App shell navigation: side rail/sidebar (≥768) and bottom tab bar (phone), the .app frame and
// desktop keyboard shortcuts.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { LinkPending } from "@/components/LinkPending";
import { ThemeToggle } from "@/components/ThemeToggle";
import { initials } from "@/lib/format";
import { roleLabel } from "@/lib/permissions";

/**
 * The menu button lit on a page: its own, or the one the page is under. Restock's pages are under Stock, except Expenses
 * (Sales → Expenses); "/" is Home for owners and managers and Sell for staff.
 */
function litHref(pathname: string, manager: boolean): string | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (pathname === "/") return manager ? "/" : "/sell";
  if (under("/restock/expenses")) return "/sales";
  if (under("/restock")) return "/inventory";
  return ["/sell", "/sales", "/inventory", "/collectibles", "/settings", "/activity", "/help"].find(under) ?? null;
}

export type ShellUser = {
  name: string;
  role: string;
  /** Owner: staff settings, and the Activity log (side nav only; on a phone it is under Settings & staff). */
  owner: boolean;
  /** Owner or manager: Home, and Settings off the phone's bar (its button is at the top of Home). */
  manager: boolean;
};

export type ShellCounts = {
  /** Sales not paid yet that are Very late (Risk's rule): the only mark on the menu. */
  veryLate: number | null;
};

type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  count?: number | null;
  /** Screen-reader text after the count: ", 2 very late". */
  countText?: string;
  /** Side nav only, not the phone tab bar. */
  sideOnly?: boolean;
};

/** Owner and manager: Home · Sell · Sales · Stock · Owed, and Settings on the side menu. Staff: Settings in place of Home. */
function navItems(counts: ShellCounts, user: ShellUser): NavItem[] {
  return [
    ...(user.manager ? [{ href: "/", label: "Home", icon: "home" as const }] : []),
    { href: "/sell", label: "Sell", icon: "cart" },
    { href: "/sales", label: "Sales", icon: "receipt" },
    { href: "/inventory", label: "Stock", icon: "box" },
    { href: "/collectibles", label: "Owed", icon: "wallet", count: counts.veryLate, countText: "very late" },
    { href: "/settings", label: user.owner ? "Settings & staff" : "Settings", icon: "settings", sideOnly: user.manager },
    ...(user.owner ? [{ href: "/activity", label: "Activity log", icon: "clock" as const, sideOnly: true }] : []),
  ];
}

export function AppFrame({ children }: { children: ReactNode }) {
  return <div className="app">{children}</div>;
}

function Who({ user }: { user: ShellUser }) {
  return (
    <div className="sidenav__who">
      <span className="avatar avatar--sm" aria-hidden="true">
        {initials(user.name)}
      </span>
      <div className="stack stack-2">
        <span className="t-sm">{user.name}</span>
        <span className="chip chip--role">{roleLabel(user.role)}</span>
      </div>
    </div>
  );
}

export function SideNav({
  user,
  counts,
  theme,
  shopName,
}: {
  user: ShellUser;
  counts: ShellCounts;
  theme: string | null;
  shopName: string;
}) {
  const lit = litHref(usePathname() ?? "/", user.manager);
  return (
    <nav className="sidenav" aria-label="Main">
      <Link className="sidenav__brand" href="/" aria-label={`${shopName}, ${user.manager ? "Home" : "Sell"}`}>
        <span className="logo" aria-hidden="true">
          {initials(shopName).slice(0, 1)}
        </span>
        <span className="wordmark">{shopName}</span>
      </Link>
      <ul className="sidenav__list" role="list">
        {navItems(counts, user).map((item) => {
          const count = item.count ?? 0;
          return (
            <li key={item.href}>
              <Link className="sidenav__link" href={item.href} aria-current={item.href === lit ? "page" : undefined}>
                <Icon name={item.icon} />
                <span className="sidenav__label">{item.label}</span>
                <LinkPending />
                {count > 0 && (
                  <>
                    <span className="count-badge sidenav__count count-badge--attention" aria-hidden="true">
                      {count}
                    </span>
                    <span className="sr-only">
                      , {count} {item.countText}
                    </span>
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="sidenav__footer">
        <Who user={user} />
        <Link className="btn btn--ghost btn--sm sidenav__signout" href="/help" aria-current={lit === "/help" ? "page" : undefined}>
          <Icon name="help" />
          <span className="sidenav__label">Help &amp; SOPs</span>
        </Link>
        <ThemeToggle initial={theme} />
        <form action="/auth/signout" method="post">
          <button type="submit" className="btn btn--ghost btn--sm sidenav__signout">
            <Icon name="signout" />
            <span className="sidenav__label">Sign out</span>
          </button>
        </form>
      </div>
    </nav>
  );
}

/** Bottom tab bar (phone). Theme and sign out live on the Settings page. */
export function PhoneNav({ user, counts }: { user: ShellUser; counts: ShellCounts }) {
  const lit = litHref(usePathname() ?? "/", user.manager);
  return (
    <nav className="tabbar" aria-label="Main">
      {navItems(counts, user).filter((item) => !item.sideOnly).map((item) => {
        const count = item.count ?? 0;
        return (
          <Link
            key={item.href}
            className="tabbar__item"
            href={item.href}
            aria-current={item.href === lit ? "page" : undefined}
          >
            <LinkPending />
            <span className="tabbar__icon">
              <Icon name={item.icon} />
              {count > 0 && <span className="attention-dot" aria-hidden="true" />}
            </span>
            {item.label}
            {count > 0 && (
              <span className="sr-only">
                , {count} {item.countText}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Desktop shortcut: "/" focuses the page search (on Sell, the scan / search box). Esc is native on <dialog>. */
export function ShellKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "/") {
        const input = document.querySelector<HTMLInputElement>("main .search input");
        if (input) {
          e.preventDefault();
          input.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
