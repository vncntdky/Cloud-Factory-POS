// A section's sub-menu under the page title: two to four links as one segmented switch (Sales: components/sales/SalesNav,
// Stock: components/inventory/StockNav). Each link lights its LinkPending bar the moment it is tapped.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";

export type SubNavOption<T extends string> = { id: T; href: string; label: string };

export function SubNav<T extends string>({ label, options, current }: { label: string; options: SubNavOption<T>[]; current: T }) {
  return (
    <nav className={`segmented${options.length > 3 ? " segmented--4" : ""}`} aria-label={label}>
      {options.map((o) => (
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
