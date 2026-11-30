// Sales → Daily sales · Dashboard · Finance: the switch at the top of every Sales page owners and managers see.
// Owner: package P4. Each option lights its LinkPending bar the moment it is tapped.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";

export type SalesView = "daily" | "dashboard" | "finance";

const OPTIONS: { id: SalesView; href: string; label: string }[] = [
  { id: "daily", href: "/sales", label: "Daily sales" },
  { id: "dashboard", href: "/sales/dashboard", label: "Dashboard" },
  { id: "finance", href: "/sales/pnl", label: "Finance" },
];

export function SalesNav({ current }: { current: SalesView }) {
  return (
    <nav className="segmented" aria-label="Sales">
      {OPTIONS.map((o) => (
        <Link
          key={o.id}
          className="segmented__option"
          style={{ position: "relative" }}
          href={o.href}
          aria-current={o.id === current ? "page" : undefined}
        >
          {o.label}
          <LinkPending />
        </Link>
      ))}
    </nav>
  );
}
