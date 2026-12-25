// Owner: package P5 (types from the build design, section 2; opportunity_report() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
// The page is Empty shelves since 25 Dec (its address and this file keep the old name, opportunity).
import type { Rag } from "./report-status";
import type { Period } from "./report-period";
import { pesos } from "./format";
import { formatManilaDate, manilaParts } from "./time";
export type { Rag } from "./report-status";
export type { Period } from "./report-period";

export type CauseKey = "late" | "supplier" | "money" | "unknown";
export type Causes = Record<CauseKey, { days: number; cents: number | null }>;
export type Stretch = {
  started_at: string; ended_at: string | null; is_open: boolean; ended_by: "batch" | "count" | "void" | "other" | null;
  batch_no: number | null; ordered_on: string | null; order_time_known: boolean | null;
  counted_from: string | null; counted_from_time_known: boolean | null;
  latest_on_time: string | null; money_enough_at: string | null; days_late: number | null;
  lead_days: number; lead_guess: boolean;
  days: number; cents: number | null; causes: Causes;               // days in the period, causes first-that-fits
  due_at: string | null; expected_arrival: string | null;
  to_arrival: { cents: number; late_cents: number; money_cents: number; supplier_cents: number } | null };
export type OpportunityReport = {
  run_at: string; period: Period;
  shelf: { full_shelf: number; on_shelf_avg: number | null; shelf_pct: number | null; prev_shelf_pct: number | null;
    empty_days: number; thin_days: number; full_days: number;
    pace_open: number | null; pace_full: number | null; full_pcs_per_day: number | null; thin_pcs_per_day: number | null;
    pcs: number; credit_share: number | null;
    gp_per_pc_cents: number | null; empty_day_cents: number | null; full_day_cents: number | null;
    lead_days: number; lead_guess: boolean; measured_deliveries: number };
  lost: { low_pcs: number | null; high_pcs: number | null; low_sales_cents: number | null; high_sales_cents: number | null;
    low_cents: number | null;        // A1 "about"
    high_cents: number | null;       // A7 "up to" (hint line, no colour)
    saved_low_cents: number | null;  // A2 ordered late
    saved_high_cents: number | null; // A2 top end (+ No order day)
    sellout_cents: number | null };  // A8 a delivery's worth of empty days
  causes: Causes;
  empty_now: null | { since: string; days: number; cents: number | null; batch_no: number | null; due_at: string | null;
    expected_arrival: string | null; to_arrival_cents: number | null };
  stretches: Stretch[];
  other: null | { owed_now_cents: number; owed_avg_30d_cents: number; owed_avg_cost_month_cents: number;
    owed_now_cost_month_cents: number; stock_cents: number; stock_cost_month_cents: number; money_rate_pct_month: number;
    payout: null | { uncovered_cents: number; released_cents: number; released_on: string; next_batch_cents: number; fund_cents: number } };
  status: { lost: Rag; saved: Rag; late: Rag; supplier: Rag; money: Rag; unknown: Rag; payout: Rag; empty_now: Rag };
};

// ───────── The page's figures and sentences (pure; the page only renders them) ─────────
// Money in centavos from the RPC; shown in whole pesos ("about ₱2,565"). Days to 1 decimal. Dates and times in Manila.
/** The four reasons, in the order the page lists them. */
export const CAUSES: CauseKey[] = ["late", "supplier", "money", "unknown"];

export const CAUSE_NAMES: Record<CauseKey, string> = {
  late: "Ordered late",
  supplier: "Supplier slower than usual",
  money: "Waiting for money",
  unknown: "No order day",
};

/** What each reason means, in one line. */
export const CAUSE_MEANS: Record<CauseKey, string> = {
  late: "An order placed by the Order-by day would have had stock on the shelf.",
  supplier: "The order was in on time, but the batch came later than a usual delivery.",
  money: "The fund couldn't pay the order when it was due.",
  unknown: "The batch has no order day, so ordering late and a slow delivery can't be told apart.",
};

/** What to do, shown when a reason is Watch or Act now. */
export const CAUSE_ACTIONS: Record<CauseKey, string> = {
  late: "Order by the day on Stock → Next batch.",
  supplier: "Message the supplier; record the order time.",
  money: "Keep payouts within Can pay out; ask to pay on pick-up; order what the fund pays.",
  unknown: "Record every order with its day.",
};

/** A reason under this many days (about an hour) is left out of the sentences but counted in the totals. */
export const SMALL_DAYS = 0.05;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** "5.4" (days to 1 decimal). */
export function fmtDays(d: number | null | undefined): string {
  if (d === null || d === undefined) return "–";
  return d <= 0 ? "0" : round1(d).toFixed(1);
}

/** "5.4 days", "1.0 day". */
export function daysText(d: number): string {
  if (d <= 0) return "0 days";
  const s = fmtDays(d);
  return `${s} ${s === "1.0" ? "day" : "days"}`;
}

/** Whole pesos: "₱2,565"; "–" when it can't be worked out. */
export function peso(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || Number.isNaN(Number(cents))) return "–";
  return pesos(Math.round(Number(cents) / 100) * 100);
}

/** Centavos rounded to whole pesos (for <Money/>). */
export function wholeCents(cents: number | null | undefined): number | null {
  return cents === null || cents === undefined ? null : Math.round(Number(cents) / 100) * 100;
}

/** Up to the whole peso: what the next batch costs, as Next batch, Money and Home show it. */
const up = (cents: number) => Math.ceil(Number(cents) / 100) * 100;

/** "Thu 26 Nov 11:16" (Manila). */
export function moment(ts: string): string {
  return `${formatManilaDate(ts)} ${manilaParts(ts).time}`;
}

/** "Sat 21 Nov" for a date or a moment (Manila). */
export function dayName(dateOrTs: string): string {
  return formatManilaDate(dateOrTs);
}

/** A usual delivery: "7" or "6.5". */
function leadWord(d: number): string {
  const r = round1(d);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** "1 to 30 Nov", "1 Oct to 30 Nov", "28 Dec 2026 to 3 Jan 2027". */
function range(from: string, to: string): string {
  const a = manilaParts(from);
  const b = manilaParts(to);
  const year = a.year !== b.year;
  if (a.date === b.date) return formatManilaDate(from, { weekday: false, year: year || undefined });
  const left =
    a.year === b.year && a.month === b.month
      ? String(a.day)
      : formatManilaDate(from, { weekday: false, year: year || undefined });
  return `${left} to ${formatManilaDate(to, { weekday: false, year: year || undefined })}`;
}

/** The caption under the period chips: "1 to 30 Nov · 30 days open". */
export function periodCaption(p: Period): string {
  if (p.days <= 0) return `${range(p.from, p.last)} · the shop wasn't open`;
  return `${range(p.from, p.to)} · ${p.days} ${p.days === 1 ? "day" : "days"} open`;
}

/** "this month", "last week". */
export function periodWords(p: Pick<Period, "kind" | "back">): string {
  return `${p.back ? "last" : "this"} ${p.kind}`;
}

/** What the page shows instead of the report: nothing (the report), a period before opening, or no sales yet. */
export function reportState(r: OpportunityReport): "report" | "closed" | "no-sales" {
  if (r.period.days <= 0) return "closed";
  if (r.shelf.pace_open === null || r.shelf.gp_per_pc_cents === null) return "no-sales";
  return "report";
}

/** "The shelf is empty now, since Fri 4 Dec 22:10 (about ₱410 so far). Batch 4 is due Mon 7 Dec." */
export function emptyNowLine(r: OpportunityReport): { title: string; text: string | null } | null {
  const n = r.empty_now;
  if (!n) return null;
  const sofar = n.cents === null ? `${daysText(n.days)} so far` : `about ${peso(n.cents)} so far`;
  const title = `The shelf is empty now, since ${moment(n.since)} (${sofar}).`;
  let next: string;
  if (n.batch_no === null) next = "Nothing is on the way: order today (Stock → Next batch).";
  else if (n.due_at && new Date(n.due_at) < new Date(r.run_at))
    next = `Batch ${n.batch_no} was due ${dayName(n.due_at)}: message the supplier.`;
  else if (n.due_at) next = `Batch ${n.batch_no} is due ${dayName(n.due_at)}.`;
  else next = `Batch ${n.batch_no} is on the way.`;
  const by =
    n.expected_arrival && n.to_arrival_cents !== null
      ? ` If it comes on ${moment(n.expected_arrival)}, this empty stretch costs about ${peso(n.to_arrival_cents)} in all.`
      : "";
  return { title: `${title} ${next}`, text: by ? by.trim() : null };
}

const MAIN_REASON: Record<CauseKey, string> = {
  late: "ordering late",
  supplier: "the supplier being slower than usual",
  money: "waiting for money",
  unknown: "no order day recorded",
};

/** The answer line at the top, with its status. */
export function answerLine(r: OpportunityReport): { rag: Rag; text: string } {
  const words = periodWords(r.period);
  const s = r.shelf;
  if (s.empty_days <= 0 && !r.empty_now) return { rag: r.status.lost, text: `The shelf was never empty ${words}.` };
  if (r.lost.low_cents === null)
    return { rag: r.status.lost, text: `The shelf was empty for ${daysText(s.empty_days)} ${words}.` };
  let text = `Empty shelves cost about ${peso(r.lost.low_cents)} of profit ${words} (${daysText(s.empty_days)}).`;
  if ((r.lost.saved_low_cents ?? 0) > 0 && r.causes.late.days >= SMALL_DAYS) {
    text += ` Ordering on time would have saved ${peso(r.lost.saved_low_cents)}.`;
  } else {
    const top = CAUSES.filter((k) => r.causes[k].days >= SMALL_DAYS).sort((a, b) => r.causes[b].days - r.causes[a].days)[0];
    if (top) text += ` The main reason was ${MAIN_REASON[top]}: ${peso(r.causes[top].cents)}.`;
  }
  return { rag: r.status.lost, text };
}

export type OppKpi = {
  key: "lost" | "saved" | "days" | "sellout";
  label: string;
  /** Money (centavos, whole pesos) or a plain figure. */
  cents?: number | null;
  figure?: string;
  about?: boolean;
  meta: string;
  rag: Rag;
};

/** The four tiles: A1 profit lost, A2 saved, empty days, A8 ordering at sell-out. */
export function kpis(r: OpportunityReport): OppKpi[] {
  const s = r.shelf;
  const l = r.lost;
  const perWeek = r.period.days > 0 ? (s.empty_days / r.period.days) * 7 : 0;
  const savedHigh = l.saved_high_cents ?? 0;
  const savedLow = l.saved_low_cents ?? 0;
  return [
    {
      key: "lost",
      label: "Profit lost to empty shelves",
      cents: wholeCents(l.low_cents),
      about: (l.low_cents ?? 0) > 0,
      // "at about": both figures are rounded, so they don't multiply out exactly to the pesos above.
      meta: `${daysText(s.empty_days)} at about ${peso(s.empty_day_cents)} an empty day`,
      rag: r.status.lost,
    },
    {
      key: "saved",
      label: "Ordering on time would have saved",
      cents: wholeCents(l.saved_low_cents),
      meta:
        savedHigh > savedLow
          ? `up to ${peso(savedHigh)} if the time with no order day was also ordered late`
          : savedLow > 0
            ? "the days it was ordered late"
            : "nothing was ordered late",
      rag: r.status.saved,
    },
    {
      key: "days",
      label: "Empty days",
      figure: fmtDays(s.empty_days),
      meta: `${fmtDays(perWeek)} a week`,
      rag: null,
    },
    {
      key: "sellout",
      label: "Ordering only at sell-out costs",
      cents: wholeCents(l.sellout_cents),
      meta: `a batch, ${leadWord(s.lead_days)}-day delivery${s.lead_guess ? " (a guess)" : ""}`,
      rag: null,
    },
  ];
}

export type CauseRow = {
  key: CauseKey;
  name: string;
  days: number;
  daysText: string;
  cents: number | null;
  rag: Rag;
  means: string;
  /** What to do, only when the reason is Watch or Act now. */
  action: string | null;
};

/** One line per reason, in the page's order. */
export function causeRows(r: OpportunityReport): CauseRow[] {
  return CAUSES.map((k) => {
    const c = r.causes[k];
    const rag = r.status[k];
    return {
      key: k,
      name: CAUSE_NAMES[k],
      days: c.days,
      daysText: daysText(c.days),
      cents: wholeCents(c.cents),
      rag,
      means: CAUSE_MEANS[k],
      action: rag === "amber" || rag === "red" ? CAUSE_ACTIONS[k] : null,
    };
  });
}

/** The empty days split by reason, drawn to scale (PartsBars), with its legend and table. */
export function causeBars(r: OpportunityReport) {
  const total = CAUSES.reduce((a, k) => a + Math.max(0, r.causes[k].days), 0);
  const parts = CAUSES.map((k) => {
    const c = r.causes[k];
    const share = total > 0 ? Math.round((c.days / total) * 100) : 0;
    return {
      key: `opp-${k}`,
      name: CAUSE_NAMES[k],
      // Days to scale (the bar's size), not money.
      cents: Math.max(0, Math.round(c.days * 1000)),
      share: `${share}%`,
      text: `${daysText(c.days)}, ${peso(c.cents)}`,
    };
  });
  return {
    rows: [{ label: daysText(r.shelf.empty_days), parts }],
    legend: CAUSES.map((k) => ({
      key: `opp-${k}`,
      name: CAUSE_NAMES[k],
      alert: r.status[k] === "red" || r.status[k] === "amber",
    })),
    table: {
      head: ["Reason", "Days", "Profit lost"],
      rows: [
        ...CAUSES.map((k) => [CAUSE_NAMES[k], fmtDays(r.causes[k].days), peso(r.causes[k].cents)]),
        ["All empty time", fmtDays(r.shelf.empty_days), peso(r.lost.low_cents)],
      ],
    },
  };
}

/** A stretch's heading: when it was, then batch · days · pesos. */
export function stretchHead(s: Stretch): { when: string; meta: string } {
  const when = `${moment(s.started_at)} to ${s.ended_at && !s.is_open ? moment(s.ended_at) : "now"}`;
  const batch = s.batch_no === null ? "No batch" : `Batch ${s.batch_no}`;
  const days = `${daysText(s.days)}${s.is_open ? " so far" : ""}`;
  const cost = s.cents === null ? null : `about ${peso(s.cents)}`;
  return { when, meta: [batch, days, cost].filter(Boolean).join(" · ") };
}

/**
 * The one paragraph that explains a stretch, reasons in the order they happen (waiting for money, ordered late, then
 * the supplier), each with its days and pesos. "Ordered late" and the supplier sentence stay in the same paragraph.
 * A reason under 0.05 day is left out.
 */
export function stretchStory(s: Stretch): string {
  const shown = (k: CauseKey) => s.causes[k].days >= SMALL_DAYS;
  const cost = (k: CauseKey) => peso(s.causes[k].cents);
  const out: string[] = [];
  const usual = `usual delivery ${leadWord(s.lead_days)} days${s.lead_guess ? ", a guess" : ""}`;

  if (shown("money")) {
    const enough = s.money_enough_at ? ` (the fund had enough from ${moment(s.money_enough_at)})` : "";
    out.push(`Waiting for money, ${daysText(s.causes.money.days)}${enough}: ${cost("money")}.`);
  }
  if (shown("late")) {
    const by = s.latest_on_time ? ` (it had to be ordered by ${moment(s.latest_on_time)})` : "";
    out.push(`${out.length ? "Then it was ordered late" : "Ordered late"}, ${daysText(s.causes.late.days)}${by}: ${cost("late")}.`);
  }
  if (shown("supplier")) {
    const due = s.due_at ? ` (it was due ${moment(s.due_at)})` : "";
    out.push(
      out.length
        ? `Then the supplier was slower than usual, ${daysText(s.causes.supplier.days)}: ${cost("supplier")}.`
        : `The supplier was slower than usual, ${daysText(s.causes.supplier.days)}${due}: ${cost("supplier")}.`,
    );
    if (s.counted_from) {
      out.push(
        `The delivery counts from the payment on ${moment(s.counted_from)}${s.counted_from_time_known === false ? " (its time isn't recorded)" : ""}.`,
      );
    } else if (s.order_time_known === false && s.ordered_on) {
      out.push(`That part only shows because the order counts from noon on ${dayName(s.ordered_on)} (its time isn't recorded).`);
    }
  }
  if (shown("unknown")) {
    out.push(
      out.length
        ? `Then no order day recorded, ${daysText(s.causes.unknown.days)}: ${cost("unknown")}. Ordering late and delivery time can't be told apart (${usual}).`
        : `No order day recorded, so ordering late and delivery time can't be told apart (${usual}).`,
    );
  }
  if (!out.length) out.push("Under an hour of empty time, too short to give a reason.");

  if (s.is_open) {
    if (s.batch_no === null) out.push("Nothing is on the way: order today (Stock → Next batch).");
    else if (s.expected_arrival && s.to_arrival)
      out.push(
        `Batch ${s.batch_no} is expected ${moment(s.expected_arrival)}; by then this stretch costs about ${peso(s.to_arrival.cents)}.`,
      );
  } else if (s.ended_by === "count") out.push("It ended when a count put pieces back.");
  else if (s.ended_by === "void") out.push("It ended when a voided sale put pieces back.");
  else if (s.ended_by === "other") out.push("It ended when stock came back without its batch arriving.");
  return out.join(" ");
}

/** Stretches newest first. */
export function stretchesNewestFirst(r: OpportunityReport): Stretch[] {
  return [...r.stretches].sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
}

export type OtherLine = {
  key: "payout" | "owed" | "stock";
  label: string;
  value: string;
  cents: number | null;
  hint: string;
  rag: Rag;
  action: string | null;
};

/** Section D (This period only): a payout made before the next order was covered, money tied up in what buyers owe and in stock. */
export function otherLines(r: OpportunityReport): OtherLine[] {
  const o = r.other;
  if (!o) return [];
  const rate = `${o.money_rate_pct_month}% a month, the owners' cost of money`;
  const lines: OtherLine[] = [];
  const p = o.payout;
  if (p && p.uncovered_cents > 0) {
    lines.push({
      key: "payout",
      label: "A payout made before the next order was covered",
      value: peso(up(p.uncovered_cents)),
      cents: up(p.uncovered_cents),
      hint: `${peso(up(p.uncovered_cents))} of the ${peso(p.released_cents)} paid out on ${dayName(p.released_on)}. The next batch costs about ${peso(up(p.next_batch_cents))}; the fund holds ${peso(p.fund_cents)}.`,
      rag: r.status.payout,
      action: r.status.payout === "red" || r.status.payout === "amber" ? "Set money aside for the next order before any payout." : null,
    });
  }
  lines.push({
    key: "owed",
    label: "Money tied up in what buyers owe",
    value: `about ${peso(o.owed_avg_cost_month_cents)} a month`,
    cents: wholeCents(o.owed_avg_cost_month_cents),
    hint: `${peso(o.owed_avg_30d_cents)} on average over 30 days, at ${rate}. At today's ${peso(o.owed_now_cents)}: ${peso(o.owed_now_cost_month_cents)} a month.`,
    rag: null,
    action: null,
  });
  if (o.stock_cents > 0) {
    lines.push({
      key: "stock",
      label: "Money tied up in stock",
      value: `about ${peso(o.stock_cost_month_cents)} a month`,
      cents: wholeCents(o.stock_cost_month_cents),
      hint: `${peso(o.stock_cents)} of stock at landed cost, at ${rate}.`,
      rag: null,
      action: null,
    });
  }
  return lines;
}

/** The muted hint line A7: "Up to ₱14,609 if thin shelves lose sales too." */
export function upToLine(r: OpportunityReport): string | null {
  const hi = r.lost.high_cents;
  if (hi === null || hi <= (r.lost.low_cents ?? 0)) return null;
  return `Up to ${peso(hi)} if thin shelves lose sales too.`;
}

/** "How it's worked out", one plain sentence each. */
export function howItWorks(r: OpportunityReport): string[] {
  const s = r.shelf;
  const gp = s.gp_per_pc_cents === null ? "–" : pesos(s.gp_per_pc_cents, 2);
  const window = range(r.period.window_from, r.period.to);
  return [
    `Pace: ${fmtDays(s.pace_open)} pieces a day on days with stock, ${window} (at most the 90 days to the period's last day; a day with stock and no sale counts as 0).`,
    `Profit a piece: ${gp}, the gross profit on Profit & loss (net sales less landed cost) for the same days ÷ pieces sold. An empty day costs pace × profit a piece = ${peso(s.empty_day_cents)}.`,
    "Each empty minute gets the first reason that fits: the supplier was slower than usual (an order in on time hadn't come), waiting for money (the fund couldn't pay an order placed in time), no order day (the batch has none), else ordered late.",
    `An order counts from the time it was entered if that was on its order day, else from noon of that day. Usual delivery: ${leadWord(s.lead_days)} days (${s.lead_guess ? "a guess until deliveries are measured" : `from ${s.measured_deliveries} measured ${s.measured_deliveries === 1 ? "delivery" : "deliveries"}`}).`,
    `"About": some of those sales may only have been delayed, not lost. "Up to" also counts thin shelves (under 70% of a full shelf of ${s.full_shelf} flavours) at the full-shelf pace${s.pace_full === null ? "" : `, ${fmtDays(s.pace_full)} a day`}.`,
    "Each period uses its own pace and profit a piece, so the weeks don't add up to the month or the quarter.",
    r.other
      ? `Other costs use ${r.other.money_rate_pct_month}% a month, the owners' cost of money. They show for This period only.`
      : "Other costs (a payout made too early, money tied up in what buyers owe and in stock) show for This period only.",
  ];
}
