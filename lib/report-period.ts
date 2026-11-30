// Week / Month / Quarter × This / Last, shared by Opportunity cost and Scorecard. Owner: package P4.
// URL: ?period=week|month|quarter&back=0|1 (default month, 0). The RPCs validate it again (22023).
export type PeriodKind = "week" | "month" | "quarter";

/** The period as the report RPCs return it (opportunity_report, period_report, shelf_report). */
export type Period = {
  kind: PeriodKind; back: number; today: string; first_day: string;
  from: string; last: string; to: string; days: number;
  prev_from: string; prev_to: string; prev_days: number; window_from: string;
};

export const PERIOD_KINDS: { id: PeriodKind; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
];

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export function parsePeriod(sp: SearchParams): { period: PeriodKind; back: 0 | 1 } {
  const p = first(sp.period);
  const period: PeriodKind = p === "week" || p === "quarter" ? p : "month";
  const back = first(sp.back) === "1" ? 1 : 0;
  return { period, back };
}

/** "This week", "Last month", "This quarter". */
export function periodLabel(period: PeriodKind, back: number): string {
  return `${back ? "Last" : "This"} ${period}`;
}

/**
 * The link for a period: `${basePath}?period=week&back=1`. Both values are always written, so the URL says what
 * is on screen. `extra` adds other query values (left out when empty).
 */
export function periodHref(
  basePath: string,
  period: PeriodKind,
  back: number,
  extra?: Record<string, string | null | undefined>,
): string {
  const q = new URLSearchParams({ period, back: back ? "1" : "0" });
  for (const [k, v] of Object.entries(extra ?? {})) if (v) q.set(k, v);
  return `${basePath}?${q.toString()}`;
}
