// Sales → Finance chips: Overview · Scorecard · Opportunity cost · Risk · Profit & loss · Cash flow · Balance ·
// Batches · Report (owner). Owner: package P4. The new report pages sit right after Overview so they are on screen
// on a phone without scrolling the chip row. Each chip lights its LinkPending bar the moment it is tapped.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { ScrollToCurrent } from "@/components/ScrollToCurrent";
import type { Profile } from "@/lib/auth";
import { can } from "@/lib/permissions";

export type FinanceView =
  | "overview"
  | "scorecard"
  | "opportunity"
  | "risk"
  | "pl"
  | "cash"
  | "balance"
  | "batches"
  | "report";

/** The statement views of /sales/pnl (?view=), in chip order. */
const STATEMENTS = new Set<FinanceView>(["overview", "pl", "cash", "balance", "batches"]);

const CHIPS: { id: FinanceView; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "scorecard", label: "Scorecard" },
  { id: "opportunity", label: "Opportunity cost" },
  { id: "risk", label: "Risk" },
  { id: "pl", label: "Profit & loss" },
  { id: "cash", label: "Cash flow" },
  { id: "balance", label: "Balance" },
  { id: "batches", label: "Batches" },
  { id: "report", label: "Report" },
];

/**
 * Where a chip goes. `period` is the month picked on Finance (?period=YYYY-MM): the statement views keep it
 * (Batches has no period), the other pages have their own.
 */
export function financeHref(id: FinanceView, period?: string): string {
  if (id === "scorecard") return "/sales/scorecard";
  if (id === "opportunity") return "/sales/opportunity";
  if (id === "risk") return "/sales/risk";
  if (id === "report") return "/sales/report";
  const q = new URLSearchParams();
  if (id !== "overview") q.set("view", id);
  if (period && id !== "batches") q.set("period", period);
  const s = q.toString();
  return `/sales/pnl${s ? `?${s}` : ""}`;
}

export function FinanceNav({
  current,
  profile,
  period,
}: {
  current: FinanceView;
  profile: Pick<Profile, "role" | "active">;
  /** Finance's month (?period=) to keep when moving between the statement views. */
  period?: string;
}) {
  const chips = CHIPS.filter((c) => (c.id === "report" ? can(profile, "seeReports") : can(profile, "seeCosts")));
  return (
    <nav className="filter-row fin-views" aria-label="Finance">
      {chips.map((c) => (
        <Link
          key={c.id}
          className="filter-chip"
          href={financeHref(c.id, STATEMENTS.has(current) ? period : undefined)}
          aria-current={c.id === current ? "page" : undefined}
        >
          {c.label}
          <LinkPending />
        </Link>
      ))}
      <ScrollToCurrent />
    </nav>
  );
}
