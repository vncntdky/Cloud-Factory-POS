// Week · Month · Quarter, then This · Last: the period picker of Opportunity cost and Scorecard. Owner: package P4.
// Plain links (?period=&back=), so the page stays a server component and the URL says what is on screen.
import Link from "next/link";
import { LinkPending } from "@/components/LinkPending";
import { PERIOD_KINDS, periodHref, periodLabel, type PeriodKind } from "@/lib/report-period";

export function PeriodChips({
  basePath,
  period,
  back,
  extra,
}: {
  basePath: string;
  period: PeriodKind;
  back: number;
  /** Other query values the page keeps when the period changes. */
  extra?: Record<string, string | null | undefined>;
}) {
  return (
    <div className="stack stack-2">
      <nav className="filter-row" aria-label="Period length">
        {PERIOD_KINDS.map((k) => (
          <Link
            key={k.id}
            className="filter-chip"
            href={periodHref(basePath, k.id, back, extra)}
            aria-current={k.id === period ? "true" : undefined}
          >
            {k.label}
            <LinkPending />
          </Link>
        ))}
      </nav>
      <nav className="filter-row" aria-label="This or last">
        {[0, 1].map((b) => (
          <Link
            key={b}
            className="filter-chip"
            href={periodHref(basePath, period, b, extra)}
            aria-current={b === (back ? 1 : 0) ? "true" : undefined}
          >
            {periodLabel(period, b)}
            <LinkPending />
          </Link>
        ))}
      </nav>
    </div>
  );
}
