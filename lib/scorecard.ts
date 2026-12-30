// Owner: package P7 (types from the build design, section 2; period_report() and shelf_report() return these)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
// The page is the Weekly review since 25 Dec (its address and this file keep the old name, scorecard).
import type { Period, PeriodKind } from "./report-period";
import type { Rag } from "./report-status";
import { periodHref, periodLabel } from "./report-period";
import type { OpportunityReport } from "./opportunity";
import { canPayOut, payOutSum, payoutBatch, shelfRisk, type RiskId, type RiskReport } from "./risk";
import type { BridgeStep } from "@/components/finance/CashBridge";
import type { RankRow } from "@/components/charts/RankBars";
import type { ColumnSeries } from "@/components/charts/ColumnChart";
import type { PartsRow } from "@/components/report/PartsBars";
import { pesos } from "./format";
import { deadlineText, formatManilaDate, manilaParts } from "./time";
export type { Period } from "./report-period";

export type PeriodReport = { run_at: string; period: Period;
  cur: { pcs: number; net_cents: number; gross_cents: number; discounts_cents: number; cogs_cents: number; gross_profit_cents: number;
    expenses_cents: number; tax_cents: number; net_profit_cents: number };
  prev: null | { pcs: number; net_cents: number; cogs_cents: number; gross_profit_cents: number; expenses_cents: number; tax_cents: number; net_profit_cents: number };
  per_day: { net_cents: number | null; prev_net_cents: number | null; pcs: number | null; prev_pcs: number | null; profit_cents: number | null; prev_profit_cents: number | null };
  ratios: { margin_pct: number | null; prev_margin_pct: number | null; price_per_pc_cents: number | null; prev_price_per_pc_cents: number | null;
    cost_per_pc_cents: number | null; prev_cost_per_pc_cents: number | null };
  change: { net_pct: number | null; pcs_pct: number | null; profit_pct: number | null; margin_pts: number | null };  // per day open; null when not comparable
  bridge: null | { start_cents: number; volume_cents: number; price_cents: number; cost_cents: number; expenses_cents: number; end_cents: number };
  // stock_cents: stock paid from the company fund (and loose goods); owner_stock_cents: stock the owners paid the supplier
  // for. made_cents (Cash from running the shop) = in − stock − owner_stock − costs = the sum of why; made_status null for
  // a week, never red (20261207000000_scorecard_cash_and_owed_days.sql).
  // repaid_cents: paid back to the owner in the period (20261208000000; absent in older reports): not in made.
  cash: { start_cents: number; in_cents: number; capital_cents: number; stock_cents: number; costs_cents: number; payouts_cents: number; other_cents: number; end_cents: number;
    repaid_cents?: number; owner_stock_cents: number; made_cents: number; made_status: Rag;
    why: { profit_cents: number; buyers_cents: number; stock_cents: number; supplier_cents: number; tax_cents: number } };
  // Owed in days of sales at the end of the period's last day (and of the period before), by payment date; null days
  // without sales. Status by Risks' rule.
  owed_days: { at_end: number | null; at_prev_end: number | null; sales_a_day_cents: number | null; usual_days: number; status: Rag };
  // owed_owner_cents / can_pay_back_cents: today's, like safe_cents (absent in older reports). owner_capital_cents: kept in
  // the shop, at the period's last day.
  now: { cash_cents: number; safe_cents: number; reserve_cents: number; spare_cents: number; on_the_way_cents: number;
    receivables_cents: number; profit_kept_cents: number; owner_capital_cents: number;
    owed_owner_cents?: number; can_pay_back_cents?: number } };
export type ShelfReport = { run_at: string; period: Period; min_rank_days: 3;
  daily: { day: string; on_shelf: number; full_shelf: number; pcs: number; net_cents: number }[];
  flavours: { product_id: string; product: string; line: string; pcs: number; net_cents: number; shelf_days: number;
    pcs_per_shelf_day: number | null; on_hand: number; share: number | null; rank: number | null }[];
  lines: { line: string; flavours: number; shelf_days: number; pcs: number; net_cents: number;
    net_per_flavour_day_cents: number | null; pcs_per_flavour_day: number | null; rank: number | null }[] };

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The Weekly review's figures, sentences and statuses (Sales → Reports → Weekly review). Pure: everything comes from
// the four reports (period_report, shelf_report, opportunity_report for the same period, risk_report now), so the
// page only lays them out. Statuses come from SQL; the page shows them as chips with words.
//
// Causes, stretches, odds and concentration live on Empty shelves and Risks: nothing here repeats them. The review
// shows only the headline peso figure for empty shelves and the top risk, each with a link.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The four reports the page reads, and the period asked for (the URL's). Empty shelves and Risks may fail on
 *  their own; the page then leaves out their lines (null) and says so once. */
export type Scorecard = {
  p: PeriodReport; s: ShelfReport; o: OpportunityReport | null; r: RiskReport | null;
  asked: { period: PeriodKind; back: number };
};

/** Monday (Manila): the day the Weekly review is due, marked on Reports. */
export function isReviewDay(today: string): boolean {
  return manilaParts(today).weekday === 1;
}

/** Empty shelves for the period on screen. */
export function opportunityHref(sc: Pick<Scorecard, "asked">): string {
  return periodHref("/sales/opportunity", sc.asked.period, sc.asked.back);
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];

// ───────── Formatting ─────────

/** Whole pesos: ₱2,565, −₱6,250. */
export function peso0(cents: number | null | undefined): string {
  return pesos(cents ?? null, 0);
}

/** Whole pesos in centavos (the scorecard shows whole pesos throughout, as its tiles do): half a peso away from ₱0,
 *  as the tiles' ₱ figures round. */
function whole(cents: number): number {
  return Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;
}

/**
 * A walk from a start through its moves to an end (the profit bridge, the cash walk) in whole pesos that add up: the
 * start and the end are rounded on their own, as the tiles show them, and each move is cut down to the peso; the pesos
 * still needed to reach the shown end go one each to the moves with the largest centavos cut off (largest remainder).
 * So ₱21,892.80 − ₱11,706.57 + ₱1,320 − ₱617.63 − ₱740 = ₱10,148.60 shows as ₱21,893 − ₱11,706 + ₱1,320 − ₱618 − ₱740
 * = ₱10,149, not − ₱11,707 (₱1 short of the end). All in centavos.
 */
export function wholeWalk(start: number, moves: number[], end: number): { start: number; moves: number[]; end: number } {
  const s = whole(start);
  const e = whole(end);
  const out = moves.map((m) => Math.floor(m / 100) * 100);
  if (!out.length) return { start: s, moves: out, end: e };
  // Pesos to hand out: 0 to one per move when the report's parts add up to the centavo (they do); if they ever don't,
  // the walk still ends on the shown end.
  let k = Math.round((e - s - out.reduce((a, b) => a + b, 0)) / 100);
  const parts = moves.map((m, i) => ({ i, cut: m - out[i], size: Math.abs(m) }));
  // A peso to add goes to the most centavos cut off; one to take back (only when a start and an end of exactly half a
  // peso fall either side of ₱0) to the fewest, the largest move first, so a ₱0 move never shows −₱1.
  const give = [...parts].sort((a, b) => b.cut - a.cut || b.size - a.size || a.i - b.i).map((x) => x.i);
  const take = [...parts].sort((a, b) => a.cut - b.cut || b.size - a.size || a.i - b.i).map((x) => x.i);
  for (let j = 0; k > 0; j++, k--) out[give[j % give.length]] += 100;
  for (let j = 0; k < 0; j++, k++) out[take[j % take.length]] -= 100;
  return { start: s, moves: out, end: e };
}

/** Keeps "−₱6,250" on one line inside a sentence. */
function nobreak(text: string): string {
  return text.replace(/−₱/g, "−\u2060₱");
}

/** "5.4", to one decimal. */
export function f1(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(Number(x)) ? "–" : Number(x).toFixed(1);
}

/** "0.92", to two decimals. */
export function f2(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(Number(x)) ? "–" : Number(x).toFixed(2);
}

/** A share 0..1 as a whole percent: 0.7954 → "80%". */
export function share(x: number | null | undefined): string {
  return x === null || x === undefined || !Number.isFinite(Number(x)) ? "–" : `${Math.round(Number(x) * 100)}%`;
}

/** "1 sale", "17 sales". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "5.4 days", "1.0 day" (to one decimal, the word agreeing with the number as shown). */
export function daysText(d: number): string {
  const s = Math.max(0, d).toFixed(1);
  return `${s} ${s === "1.0" ? "day" : "days"}`;
}

/** "27 Oct" (day and month, no weekday). */
function dayMonth(day: string): string {
  return formatManilaDate(day, { weekday: false, year: false });
}

/** "Sat 28 Nov" from a moment or a day. */
function dayName(iso: string): string {
  return formatManilaDate(iso, { year: false });
}

/** "Mon 30 Nov 18:45" in Manila. */
export function moment(iso: string): string {
  return `${dayName(iso)} ${manilaParts(iso).time}`;
}

const capFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Whole pesos for a screen reader: "21893 pesos". */
function pesosSaid(cents: number): string {
  return `${Math.round(cents / 100)} pesos`;
}

/** Days from a to b (b later = positive). */
function daysBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000;
}

// ───────── The period ─────────

/** "this quarter", "last month". */
export function periodWords(p: Period): string {
  return periodLabel(p.kind, p.back).toLowerCase();
}

/** The period before, in words: "last week", "the week of 16 Nov", "October", "Q3 2026". */
export function prevName(p: Period): string {
  const pf = manilaParts(p.prev_from);
  if (p.kind === "week") return p.back === 0 ? "last week" : `the week of ${dayMonth(p.prev_from)}`;
  if (p.kind === "month") return MONTH_NAMES[pf.month];
  return `Q${Math.floor(pf.month / 3) + 1} ${pf.year}`;
}

/** Under the period chips: "1 Oct to 30 Nov (so far; the quarter ends Thu 31 Dec) · 35 days of trading · as of
 *  Mon 30 Nov 18:45". */
export function periodCaption(p: Period, runAt: string): string {
  const span = p.from === p.to ? dayName(p.from) : `${dayMonth(p.from)} to ${dayMonth(p.to)}`;
  const sofar = p.to < p.last ? ` (so far; the ${p.kind} ends ${dayName(p.last)})` : "";
  const trading = p.days > 0 ? ` · ${plural(p.days, "day")} of trading` : " · the shop wasn't open yet";
  const prev = p.prev_days > 0 ? ` · a day against ${prevName(p)}` : "";
  return `${span}${sofar}${trading}${prev} · as of ${moment(runAt)}`;
}

/** "closed": the shop wasn't open in this period; "ok" otherwise (a period with no sales still has a shelf and cash). */
export function reportState(p: PeriodReport): "closed" | "ok" {
  return p.period.days <= 0 ? "closed" : "ok";
}

/** Nothing sold for money in this period. */
function noSales(p: PeriodReport): boolean {
  return !(p.cur.pcs > 0 && p.cur.net_cents > 0);
}

// ───────── 1. Bottom line ─────────

export type BottomItem = { key: string; rag: Rag; text: string; link?: { href: string; label: string } };

const RISK_HREF = "/sales/risk";
/** Stock → Next batch: by when to order, how much, and the batches on the way. */
const NEXT_BATCH = { href: "/restock", label: "Next batch" };

/** The batch the money and order lines are about: "Batch 4", or "the next batch". */
function nextBatchName(r: RiskReport): string {
  return r.next_batch ? `Batch ${r.next_batch.batch_no}` : "the next batch";
}

/**
 * The profit bridge in the whole pesos it shows: start, Pieces, Price, Cost, Expenses, end, adding up exactly. What those
 * four leave of the change is Stock counts: pieces a count or a loss took off the shelf (counts null when there are none;
 * under a peso is only the parts' own rounding).
 */
function bridgeWhole(b: NonNullable<PeriodReport["bridge"]>) {
  const parts = [b.volume_cents, b.price_cents, b.cost_cents, b.expenses_cents];
  const rest = b.end_cents - b.start_cents - parts.reduce((x, y) => x + y, 0);
  const counted = Math.abs(rest) >= 100;
  const w = wholeWalk(b.start_cents, counted ? [...parts, rest] : parts, b.end_cents);
  const [volume, price, cost, expenses, stock] = w.moves;
  const counts = counted ? { cents: stock, size: rest } : null;
  return { start: w.start, volume, price, cost, expenses, counts, end: w.end, change: w.end - w.start };
}

/**
 * The largest part of the profit bridge that went the way profit went, in words ("selling more pieces a day"), and its
 * pesos as the bridge shows them. A fall is never "mostly from selling more".
 */
function bridgeLead(b: NonNullable<PeriodReport["bridge"]>): { why: string; cents: number } {
  const w = bridgeWhole(b);
  const parts: { cents: number; size: number; up: string; down: string }[] = [
    { cents: w.volume, size: b.volume_cents, up: "selling more pieces a day", down: "selling fewer pieces a day" },
    { cents: w.price, size: b.price_cents, up: "a higher price a piece", down: "a lower price a piece" },
    { cents: w.cost, size: b.cost_cents, up: "stock costing less a piece", down: "stock costing more a piece" },
    { cents: w.expenses, size: b.expenses_cents, up: "lower expenses", down: "higher expenses" },
    ...(w.counts ? [{ ...w.counts, up: "stock count differences", down: "stock count differences" }] : []),
  ];
  const same = parts.filter((x) => x.cents * w.change > 0);
  const top = [...(same.length > 0 ? same : parts)].sort((x, y) => Math.abs(y.size) - Math.abs(x.size))[0];
  return { why: top.size < 0 ? top.down : top.up, cents: top.cents };
}

/**
 * Up to three sentences, the first that apply in this order (spec/1_information_architecture.md, bottom line rules):
 * short for the next order, order due, a batch late, profit moved, the shop empty, late payers, a payout.
 */
export function bottomLine(sc: Scorecard): BottomItem[] {
  const { p, o, r } = sc;
  const out: BottomItem[] = [];
  const nb = r?.next_batch ?? null;

  // Short for the next order (the supplier's terms are not known, so paying at order is the test). A batch already on
  // the way is short if what it still owes were paid today. The payout advice follows the one figure, Can pay out.
  if (r && nb && nb.short_at_order_cents > 0) {
    const can = canPayOut(r.payout);
    const hold = can > 0 ? `Pay out no more than ${peso0(can)}` : "Hold payouts";
    const owed = r.credit.owed_cents > 0;   // nothing to collect when nobody owes
    out.push({
      key: "short",
      rag: nb.status.at_order,
      text:
        nb.source === "on_the_way"
          ? `Batch ${nb.batch_no} still owes ${peso0(nb.cost_cents)} and the fund holds ${peso0(nb.fund_now_cents)}: ` +
            `${peso0(nb.short_at_order_cents)} short if it were paid today. ${hold} ${owed ? "and collect what is owed before pick-up" : "until pick-up"}.`
          : `${capFirst(nextBatchName(r))} will cost about ${peso0(nb.cost_cents)} and the fund holds ${peso0(nb.fund_now_cents)}: ` +
            `${peso0(nb.short_at_order_cents)} short if the supplier asks to be paid when you order. ` +
            `${hold}${owed ? ", collect what is owed," : ""} or ask to pay on pick-up.`,
      link: { href: `${RISK_HREF}#money`, label: "Risks" },
    });
  }

  // Order due within 7 days, or its order-by day passed. The day by the deadline rule, as on Stock → Next batch (a
  // deadline before 06:00 is the evening before).
  if (r && r.stock.order_by) {
    const left = daysBetween(r.run_at, r.stock.order_by);
    // The batch the order-by day is for: the one Next batch plans (reserve_for; with a batch on the way, the one after it).
    const f = r.payout.reserve_for;
    const name = f ? `Batch ${f.batch_no}` : nb && nb.source === "plan" ? `Batch ${nb.batch_no}` : "the next batch";
    if (left < 0)
      out.push({
        key: "order",
        rag: r.stock.order_by_status,
        text: `Order ${name} today: its order-by day was ${deadlineText(r.stock.order_by)}.`,
        link: NEXT_BATCH,
      });
    else if (left <= 7)
      out.push({
        key: "order",
        rag: r.stock.order_by_status,
        text: `Order ${name} by ${deadlineText(r.stock.order_by)}.`,
        link: NEXT_BATCH,
      });
  }

  // A batch on the way at least a day past its due day, in whole days as on Home.
  const late = r?.stock.late_batches.find((b) => b.days_past_due >= 1);
  if (late)
    out.push({
      key: "late-batch",
      rag: late.status,
      text: `Batch ${late.batch_no} is ${plural(Math.floor(late.days_past_due), "day")} late (it was due ${dayName(late.due_at)}): message the supplier.`,
      link: NEXT_BATCH,
    });

  // Profit moved, against the period before at this period's length.
  if (p.bridge && !noSales(p)) {
    const change = bridgeWhole(p.bridge).change;
    if (change !== 0) {
      const lead = bridgeLead(p.bridge);
      out.push({
        key: "profit",
        rag: null,
        text:
          `Net profit ${change > 0 ? "rose" : "fell"} ${peso0(Math.abs(change))} against ${prevName(p.period)}'s pace, ` +
          `mostly from ${lead.why} (${lead.cents >= 0 ? "+" : "−"}${peso0(Math.abs(lead.cents))}).`,
        link: { href: "#profit", label: "Profit" },
      });
    }
  }

  // The shop empty: the headline figure only (the reasons are on Empty shelves).
  if (o && (o.empty_now || (o.shelf.empty_days >= 0.05 && (o.lost.low_cents ?? 0) > 0))) {
    const href = opportunityHref(sc);
    const cost = (o.lost.low_cents ?? 0) > 0 ? ` Empty shelves cost about ${peso0(o.lost.low_cents)} of profit ${periodWords(p.period)}.` : "";
    out.push({
      key: "empty",
      rag: o.empty_now ? o.status.empty_now : o.status.lost,
      text: o.empty_now
        ? `The shelf is empty now, since ${moment(o.empty_now.since)}.${cost}`
        : `The shelf had nothing to sell for ${daysText(o.shelf.empty_days)}: about ${peso0(o.lost.low_cents)} of profit lost.`,
      link: { href, label: "Empty shelves" },
    });
  }

  // Late payers: Owed marks them and lists them first.
  if (r && r.credit.late_cents + r.credit.very_late_cents > 0) {
    const c = r.credit;
    const n = c.late_sales + c.very_late_sales;
    out.push({
      key: "late-payers",
      rag: c.status.buckets,
      text: `${peso0(c.late_cents + c.very_late_cents)} owed is late (${plural(n, "sale")} older than ${plural(c.late_after, "day")}). Collect it first.`,
      link: { href: "/collectibles", label: "Owed" },
    });
  }

  // A payout, once the next batch is covered.
  if (r && canPayOut(r.payout) > 0)
    out.push({
      key: "payout",
      rag: null,
      text: `You can pay out ${peso0(canPayOut(r.payout))}: ${payoutBatch(r.payout)} is covered.`,
      link: { href: "/sales/pnl#distributions", label: "Money" },
    });

  if (out.length === 0)
    return !o || !r
      ? [{ key: "ok", rag: null, text: "Nothing to act on in the figures that loaded; the next order and the shelf couldn't be checked." }]
      : [{ key: "ok", rag: "green", text: "Nothing needs action now: keep the rhythm, order by the Order-by day and collect on time." }];
  return out.slice(0, 3);
}

// ───────── 2. Profit ─────────

export type Delta = { dir: "up" | "down" | "same"; tone: "good" | "bad" | "flat"; text: string };
export type Tile = { key: string; label: string; cents?: number; figure?: string; meta: string; delta: Delta | null;
  note: string | null; alert?: boolean };

/** ▲ 12% a day vs October; a loss after a profit says "a loss", never "197% less". */
function pctDelta(pct: number | null, goodUp: boolean, prev: string): Delta | null {
  if (pct === null || !Number.isFinite(pct)) return null;
  if (pct === 0) return { dir: "same", tone: "flat", text: `same a day as ${prev}` };
  const up = pct > 0;
  return { dir: up ? "up" : "down", tone: up === goodUp ? "good" : "bad", text: `${Math.abs(Math.round(pct))}% ${up ? "more" : "less"} a day than ${prev}` };
}

function ptsDelta(pts: number | null, prev: string): Delta | null {
  if (pts === null || !Number.isFinite(pts)) return null;
  const v = Math.round(pts * 10) / 10;
  if (v === 0) return { dir: "same", tone: "flat", text: `same as ${prev}` };
  const up = v > 0;
  return { dir: up ? "up" : "down", tone: up ? "good" : "bad", text: `${Math.abs(v).toFixed(1)} ${Math.abs(v) === 1 ? "point" : "points"} ${up ? "higher" : "lower"} than ${prev}` };
}

/** What the period before gives to compare with: none (no trading days), nosales (nothing sold), ok. */
function compareState(p: PeriodReport): "none" | "nosales" | "ok" {
  if (!p.prev || p.period.prev_days <= 0) return "none";
  if (!(p.prev.pcs > 0 && p.prev.net_cents > 0)) return "nosales";
  return "ok";
}

/** The profit section's lead sentence. */
export function profitLead(p: PeriodReport): string {
  const st = compareState(p);
  const words = periodWords(p.period);
  if (noSales(p)) {
    const np = p.cur.net_profit_cents;
    return `Nothing sold ${words}${p.period.back === 0 ? " yet" : ""}${np !== 0 ? `, so net profit ${p.period.back === 0 ? "is" : "was"} ${peso0(np)} after expenses` : ""}.`;
  }
  if (st === "ok" && p.bridge) {
    const change = bridgeWhole(p.bridge).change;
    const lead = bridgeLead(p.bridge);
    return (
      `Net profit was ${peso0(p.cur.net_profit_cents)}: ${change >= 0 ? "up" : "down"} ${peso0(Math.abs(change))} on ${prevName(p.period)}'s pace, ` +
      `mostly from ${lead.why} (${lead.cents >= 0 ? "+" : "−"}${peso0(Math.abs(lead.cents))}).`
    );
  }
  const margin = p.ratios.margin_pct;
  const tail = st === "none" ? ", with nothing earlier to compare it with yet." : `. Nothing sold in ${prevName(p.period)}, so there is no profit to compare with.`;
  return (
    `Net profit was ${peso0(p.cur.net_profit_cents)} over ${plural(p.period.days, "day")} of trading` +
    (margin !== null ? ` (${f1(margin)}% of each peso of sales left after the cost of the stock)` : "") +
    tail
  );
}

/** Net profit, gross margin, net sales and pieces, each a day against the period before. With nothing sold in the
 *  period (yet), no change lines: the section's lead says "Nothing sold this month yet" and nothing compares. */
export function profitTiles(p: PeriodReport): Tile[] {
  const prev = prevName(p.period);
  const d = p.per_day;
  const quiet = noSales(p);
  const change = (x: Delta | null) => (quiet ? null : x);
  const lossAfterProfit = (d.profit_cents ?? 0) < 0 && (d.prev_profit_cents ?? 0) > 0;
  const profitDelta: Delta | null = change(
    lossAfterProfit
      ? { dir: "down", tone: "bad", text: `a loss, against ${peso0(d.prev_profit_cents)} a day in ${prev}` }
      : pctDelta(p.change.profit_pct, true, prev),
  );
  // A period before that made a loss gives no percentage: say what it was a day. With nothing earlier to compare
  // with, the section's lead says so once (not under every tile).
  const profitNote =
    !quiet && !profitDelta && compareState(p) === "ok" && d.prev_profit_cents !== null ? `against ${peso0(d.prev_profit_cents)} a day in ${prev}` : null;
  return [
    {
      key: "profit",
      label: "Net profit",
      cents: p.cur.net_profit_cents,
      meta: d.profit_cents !== null ? `${peso0(d.profit_cents)} a day` : "",
      delta: profitDelta,
      note: profitDelta ? null : profitNote,
      alert: p.cur.net_profit_cents < 0,
    },
    {
      key: "margin",
      label: "Gross margin",
      figure: p.ratios.margin_pct !== null ? `${f1(p.ratios.margin_pct)}%` : "–",
      meta: p.ratios.margin_pct !== null ? "left after the landed cost of stock" : p.period.back === 0 ? "no sales yet" : "no sales",
      delta: change(ptsDelta(p.change.margin_pts, prev)),
      note: null,
    },
    {
      key: "net",
      label: "Net sales",
      cents: p.cur.net_cents,
      meta: d.net_cents !== null ? `${peso0(d.net_cents)} a day` : "",
      delta: change(pctDelta(p.change.net_pct, true, prev)),
      note: null,
    },
    {
      key: "pcs",
      label: "Pieces sold",
      figure: String(p.cur.pcs),
      meta: d.pcs !== null ? `${f1(d.pcs)} a day` : "",
      delta: change(pctDelta(p.change.pcs_pct, true, prev)),
      note: null,
    },
  ];
}

export type TreeLine = { key: string; label: string; hint: string | null; cents: number; out?: boolean; total?: boolean };

/** Net sales less cost of goods, expenses and tax, and the stock count differences when there are any: parts that add up
 *  to net profit (whole pesos, each rounded on its own, as the tiles show them). */
export function profitTree(p: PeriodReport): TreeLine[] {
  const c = p.cur, r = p.ratios;
  const before = (cents: number | null) => (cents !== null && p.prev ? `; ${peso0(cents)} before` : "");
  const priceHint =
    c.pcs > 0 && r.price_per_pc_cents !== null
      ? `${plural(c.pcs, "piece")} × ${peso0(r.price_per_pc_cents)} a piece${before(r.prev_price_per_pc_cents)}` +
        (c.discounts_cents > 0 ? `, after ${peso0(c.discounts_cents)} of discounts` : "")
      : null;
  const costHint =
    c.pcs > 0 && r.cost_per_pc_cents !== null
      ? `${plural(c.pcs, "piece")} × ${peso0(r.cost_per_pc_cents)} landed cost a piece${before(r.prev_cost_per_pc_cents)}`
      : null;
  // Pieces a count or a loss took off (or put back), as Profit & loss shows them: what the other lines leave.
  const counts = c.net_profit_cents - (c.gross_profit_cents - c.expenses_cents - c.tax_cents);
  return [
    { key: "net", label: "Net sales", hint: priceHint, cents: whole(c.net_cents) },
    { key: "cogs", label: "Cost of goods sold", hint: costHint, cents: whole(c.cogs_cents), out: true },
    { key: "gp", label: "Gross profit", hint: null, cents: whole(c.gross_profit_cents), total: true },
    { key: "opex", label: "Expenses", hint: "rent, pay, utilities and the rest", cents: whole(c.expenses_cents), out: true },
    ...(Math.abs(counts) >= 50
      ? [{ key: "counts", label: "Stock count differences", hint: "counts and losses at landed cost", cents: whole(Math.abs(counts)), out: counts < 0 }]
      : []),
    { key: "tax", label: "Percentage tax estimate", hint: "your rate × net sales", cents: whole(c.tax_cents), out: true },
    { key: "np", label: "Net profit", hint: "before income tax", cents: whole(c.net_profit_cents), total: true },
  ];
}

/** A move of a walk (whole pesos in centavos, signed) as a bridge row: + in, − out. */
function move(label: string, cents: number): BridgeStep {
  return { label, cents: Math.abs(cents), kind: cents < 0 ? "out" : "in" };
}

/** The profit bridge from the period before (scaled to this period's days) to this period, or why there is none (with
 *  nothing sold in the period yet there is nothing to bridge to: the lead says so). Whole pesos that add up exactly
 *  to the start and end shown (wholeWalk). */
export function profitBridge(p: PeriodReport): { steps: BridgeStep[]; label: string } | { none: string } {
  const st = compareState(p);
  if (!p.bridge || st !== "ok" || noSales(p)) {
    if (st === "none") return { none: `Nothing earlier to compare with yet: this is the shop's first ${p.period.kind} of trading.` };
    if (st === "nosales") return { none: `Nothing sold in ${prevName(p.period)}, so there is no profit a piece to compare with.` };
    return { none: `Nothing sold ${periodWords(p.period)}${p.period.back === 0 ? " yet" : ""}.` };
  }
  const w = bridgeWhole(p.bridge);
  const steps: BridgeStep[] = [
    { label: "Before, scaled", cents: w.start, kind: "total" },
    move("Pieces", w.volume),
    move("Price", w.price),
    move("Cost", w.cost),
    move("Expenses", w.expenses),
    ...(w.counts ? [move("Stock counts", w.counts.cents)] : []),
    { label: periodLabel(p.period.kind, p.period.back), cents: w.end, kind: "total" },
  ];
  return {
    steps,
    label: `Profit bridge: ${prevName(p.period)} at this period's length ${pesosSaid(w.start)}, ${periodWords(p.period)} ${pesosSaid(w.end)}`,
  };
}

// ───────── 3. Shelf ─────────

/** The shelf section's lead sentence. */
export function shelfLead(o: OpportunityReport): string {
  const s = o.shelf;
  if (s.full_pcs_per_day !== null && s.thin_pcs_per_day !== null && s.full_days >= 1 && s.thin_days >= 1 && s.full_pcs_per_day > s.thin_pcs_per_day)
    // This period's own full and thin days, not the 90-day full-shelf pace in the tile below it.
    return `On ${periodWords(o.period)}'s full-shelf days the shop sold ${f1(s.full_pcs_per_day)} pieces a day, ${f1(s.thin_pcs_per_day)} on thin ones: sales followed the shelf.`;
  if (s.on_shelf_avg === 0) return `The shelf was empty all ${o.period.kind}${o.period.back === 0 ? " so far" : ""}.`;
  const held = `The shelf held ${f1(s.on_shelf_avg)} of ${plural(s.full_shelf, "flavour")} on an average day`;
  if (s.empty_days >= 0.05) return `${held}, and had nothing to sell for ${daysText(s.empty_days)}.`;
  if (s.empty_days > 0) return `${held}, and had nothing to sell for about an hour or less.`;
  return `${held}, and always had something to sell.`;
}

/** Shelf filled, empty / thin / full days, the usual pace and the full-shelf pace (both over 90 days, so their labels
 *  say so: the lead's pieces a day are this period's own). */
export function shelfTiles(o: OpportunityReport): Tile[] {
  const s = o.shelf;
  const prev = prevName(o.period);
  const pts = s.shelf_pct !== null && s.prev_shelf_pct !== null ? s.shelf_pct - s.prev_shelf_pct : null;
  const emptyFig = s.empty_days >= 0.05 ? f1(s.empty_days) : s.empty_days > 0 ? "< 0.1" : "0";
  return [
    {
      key: "filled",
      label: "Shelf filled",
      figure: s.shelf_pct !== null ? `${Math.round(s.shelf_pct)}%` : "–",
      meta: s.on_shelf_avg !== null ? `${f1(s.on_shelf_avg)} of ${plural(s.full_shelf, "flavour")} on an average day` : "",
      delta: ptsDelta(pts, prev),
      note: null,
    },
    {
      key: "empty",
      label: "Days with nothing to sell",
      figure: emptyFig,
      meta: `${f1(s.thin_days)} days thin · ${f1(s.full_days)} days full`,
      delta: null,
      note: null,
    },
    {
      key: "pace",
      label: "Usual pace (90\u00a0days)", // "(90 days)" kept on one line on a phone
      figure: f1(s.pace_open),
      meta: "pieces a day while there is stock",
      delta: null,
      note: null,
    },
    {
      key: "full-pace",
      label: "Full-shelf pace (90\u00a0days)",
      figure: f1(s.pace_full),
      meta: "pieces a day with a full shelf",
      delta: null,
      note: null,
    },
  ];
}

/** The daily chart: flavours on the shelf (to a full shelf), pieces sold in the tooltip and the table. */
export function shelfChart(s: ShelfReport): {
  labels: string[]; series: ColumnSeries[]; tooltips: string[][]; table: { head: string[]; rows: string[][] }; full: number;
} {
  const full = Math.max(1, ...s.daily.map((d) => d.full_shelf));
  const on = s.daily.map((d) => Math.round(Math.max(0, d.on_shelf) * 10) / 10);
  return {
    full,
    labels: s.daily.map((d) => dayMonth(d.day)),
    series: [
      { key: "on", label: "On the shelf", color: "accent", values: on },
      { key: "gap", label: "Missing from a full shelf", color: "muted", values: s.daily.map((d, i) => Math.max(0, Math.round((d.full_shelf - on[i]) * 10) / 10)) },
    ],
    tooltips: s.daily.map((d, i) => [
      dayName(d.day),
      `${f1(on[i])} of ${plural(d.full_shelf, "flavour")} on the shelf`,
      `${plural(d.pcs, "piece")} sold · ${peso0(d.net_cents)}`,
    ]),
    table: {
      // Short heads and "1 Nov" days, so the four columns fit a 360 px phone without scrolling sideways.
      head: ["Day", "Flavours", "Pieces", "Sales"],
      rows: s.daily.map((d, i) => [dayMonth(d.day), f1(on[i]), String(d.pcs), peso0(d.net_cents)]),
    },
  };
}

/** The one line that points to Empty shelves: the headline figure only. */
export function lostLine(o: OpportunityReport): { rag: Rag; text: string } {
  const s = o.shelf;
  const low = o.lost.low_cents ?? 0;
  if (s.empty_days > 0 && low > 0) return { rag: o.status.lost, text: `Profit lost to empty shelves: about ${peso0(low)}` };
  if (s.empty_days > 0) return { rag: o.status.lost, text: `Nothing to sell for ${s.empty_days >= 0.05 ? daysText(s.empty_days) : "about an hour or less"}` };
  return { rag: o.status.lost, text: `The shelf was never empty ${periodWords(o.period)}` };
}

// ───────── 4. Collections ─────────

/** What is owed now, in one sentence. */
export function owedLead(r: RiskReport): string {
  const c = r.credit;
  if (c.owed_cents <= 0) return "Nothing is owed to the shop right now.";
  const late = c.late_cents + c.very_late_cents;
  if (late > 0) return `${peso0(c.owed_cents)} is still owed; ${peso0(late)} of it is later than buyers usually pay.`;
  return `${peso0(c.owed_cents)} is still owed, all within the time buyers usually take to pay.`;
}

/** Usual / Late / Very late as one bar to scale, with its legend and table. */
export function owedBars(r: RiskReport): {
  rows: PartsRow[]; legend: { key: string; name: string; alert?: boolean }[]; table: { head: string[]; rows: string[][] };
} {
  const c = r.credit;
  const usualSales = Math.max(0, c.owed_sales - c.late_sales - c.very_late_sales);
  const groups = [
    { key: "sc-usual", name: "Usual", span: `up to ${plural(c.late_after, "day")}`, cents: c.usual_cents, sales: usualSales },
    { key: "sc-late", name: "Late", span: `${c.late_after + 1} to ${c.very_late_after} days`, cents: c.late_cents, sales: c.late_sales },
    { key: "sc-very-late", name: "Very late", span: `over ${plural(c.very_late_after, "day")}`, cents: c.very_late_cents, sales: c.very_late_sales },
  ];
  const total = Math.max(1, c.owed_cents);
  return {
    rows: [
      {
        label: "Owed now",
        parts: groups.map((g) => ({
          key: g.key,
          name: `${g.name} (${g.span})`,
          cents: g.cents,
          share: `${Math.round((g.cents / total) * 100)}%`,
          text: `${peso0(g.cents)} on ${plural(g.sales, "sale")}`,
        })),
      },
    ],
    legend: groups.map((g) => ({ key: g.key, name: `${g.name} ${peso0(g.cents)}`, alert: g.key !== "sc-usual" && g.cents > 0 })),
    table: { head: ["Group", "Owed", "Sales"], rows: groups.map((g) => [`${g.name} (${g.span})`, peso0(g.cents), String(g.sales)]) },
  };
}

/** How Usual, Late and Very late are set, from the shop's own buyers. */
export function owedRule(r: RiskReport): string {
  const c = r.credit;
  if (c.guess)
    return `Until 10 sales are paid in full (${c.paid_count} so far), Late is after ${plural(c.late_after, "day")} and Very late after ${c.very_late_after}.`;
  return `From ${plural(c.paid_count, "sale")} paid in full: half within ${plural(c.usual_days, "day")}. Late after ${plural(c.late_after, "day")}, Very late after ${c.very_late_after}.`;
}

/** A figure with its status and what it counts, for a report block (StatusRow). */
export type StatusLine = { label: string; figure: string; rag: Rag; hint: string };

/** Days the shop had been open by the period's last day (the 30-day sales window is shorter before that). It counts
 *  from period.first_day (the first sale or stock movement), while sales_a_day_on counts from the first completed sale;
 *  they differ only if stock came in before the first sale (not on this shop: both 27 Oct), and then only the words
 *  "since opening" / "over the last 30 days" could be off for a few days, never the figure. */
function openDays(p: PeriodReport): number {
  return Math.round(daysBetween(p.period.first_day, p.period.to)) + 1;
}

/**
 * Owed in days of sales at the end of the period: what buyers owed at the end of its last day ÷ sales a day over the 30
 * days to it, with Risks' label, one decimal and status rule (Risks shows the same figure as of now; for This period the
 * two agree). The line under it: the same at the end of the period before. null without sales to divide by.
 */
export function owedDaysRow(p: PeriodReport): (StatusLine & { prev: string | null }) | null {
  const o = p.owed_days;
  if (!o || o.at_end === null || o.at_end === undefined) return null;
  const what =
    p.period.back === 0
      ? `what buyers owe now (${peso0(p.now.receivables_cents)})`
      : `what buyers owed at the end of ${dayName(p.period.to)}`;
  const perDay =
    o.sales_a_day_cents !== null
      ? ` (${peso0(o.sales_a_day_cents)} a day ${openDays(p) < 30 ? "since opening" : "over the last 30 days"})`
      : "";
  return {
    label: "Owed in days of sales",
    figure: daysText(o.at_end),
    rag: o.status,
    hint: `${what}, in days of sales${perDay}. On track up to ${plural(o.usual_days, "day")}, the usual time to collect.`,
    prev: o.at_prev_end !== null && o.at_prev_end !== undefined ? `${daysText(o.at_prev_end)} at the end of ${prevName(p.period)}` : null,
  };
}

/** The period's credit share (Empty shelves' shelf figures carry it). */
export function creditShareLine(p: PeriodReport, o: OpportunityReport | null): string | null {
  if (!o) return null;
  if (noSales(p) || o.shelf.credit_share === null) return `No sales ${periodWords(p.period)}${p.period.back === 0 ? " yet" : ""}.`;
  return `${share(o.shelf.credit_share)} of ${periodWords(p.period)}'s sales were sold on credit (rung up as Not paid yet).`;
}

// ───────── 5. Cash and payouts ─────────

/** Stock the owners paid the supplier for in the period (0 from a report made before the field existed). */
function ownerStock(p: PeriodReport): number {
  return p.cash.owner_stock_cents ?? 0;
}

/**
 * The cash walk's amounts in whole pesos that add up exactly (wholeWalk): the moves signed, + in and − out. Stock the
 * owners paid the supplier for shows on both sides, in Owners in and in Stock, so the end is unchanged and Collected −
 * Stock − Expenses is Cash from running the shop. Paid back to the owner is its own move (0 from an older report).
 */
function cashWhole(p: PeriodReport) {
  const c = p.cash;
  const os = ownerStock(p);
  const w = wholeWalk(
    c.start_cents,
    [c.in_cents, c.capital_cents + os, -(c.stock_cents + os), -c.costs_cents, -c.payouts_cents, -(c.repaid_cents ?? 0), c.other_cents],
    c.end_cents,
  );
  const [collected, capital, stock, costs, payouts, repaid, other] = w.moves;
  return { start: w.start, end: w.end, collected, capital, stock, costs, payouts, repaid, other };
}

/** Where the cash went, in one sentence, naming only what moved (the walk's whole pesos, so the two agree). */
export function cashLead(p: PeriodReport): string {
  const w = cashWhole(p);
  const os = ownerStock(p);
  const ins: string[] = [];
  if (w.collected !== 0) ins.push(`${peso0(w.collected)} came in`);
  if (w.capital !== 0) {
    const stockPart =
      os <= 0 ? "" : p.cash.capital_cents === 0 ? " (stock they paid the supplier for)" : ` (${peso0(os)} of it stock they paid the supplier for)`;
    ins.push(`${peso0(w.capital)} was put in by the owners${stockPart}`);
  }
  const outs: string[] = [];
  const outParts: [number, string][] = [[-w.stock, "stock"], [-w.costs, "expenses"], [-w.payouts, "payouts"], [-w.repaid, "pay the owner back"]];
  outParts.filter(([v]) => v !== 0).forEach(([v, x], i) => outs.push(`${peso0(v)} ${i === 0 ? "went " : ""}to ${x}`));
  const join = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  const other = w.other !== 0 ? `${ins.length || outs.length ? "; " : ""}other changes ${w.other > 0 ? "+" : ""}${peso0(w.other)}` : "";
  if (!ins.length && !outs.length && !other)
    return `Cash stayed at ${peso0(w.end)}: no cash came in or went out${p.period.back === 0 ? " yet" : ""}.`;
  return `Cash went from ${peso0(w.start)} to ${peso0(w.end)}: ${join(ins)}${ins.length && outs.length ? "; " : ""}${join(outs)}${other}.`;
}

/** The cash walk: start, what came in and went out, end, in whole pesos that add up exactly (wholeWalk). Owners in, Paid
 *  back (to the owner) and Other show only when they are not ₱0. */
export function cashBridge(p: PeriodReport): { steps: BridgeStep[]; label: string } {
  const w = cashWhole(p);
  const out = (label: string, cents: number): BridgeStep => ({ label, cents: Math.abs(cents), kind: cents > 0 ? "in" : "out" });
  const steps: BridgeStep[] = [{ label: "Start", cents: w.start, kind: "total" }, move("Collected", w.collected)];
  if (w.capital !== 0) steps.push(move("Owners in", w.capital));
  steps.push(out("Stock", w.stock), out("Expenses", w.costs), out("Payouts", w.payouts));
  if (w.repaid !== 0) steps.push(out("Paid back", w.repaid));
  if (w.other !== 0) steps.push(move("Other", w.other));
  steps.push({ label: "End", cents: w.end, kind: "total" });
  return { steps, label: `Cash: ${pesosSaid(w.start)} at the start, ${pesosSaid(w.end)} at the end` };
}

/** Cash from running the shop in whole pesos: the walk's own Collected − Stock − Expenses, so the row and the walk agree
 *  to the peso (it equals cash.made_cents rounded). */
function madeWhole(p: PeriodReport): number {
  const w = cashWhole(p);
  return w.collected + w.stock + w.costs;
}

/** The period by name: "November" for a month, "this week", "last week", "this quarter". */
function periodName(p: Period): string {
  return p.kind === "month" ? MONTH_NAMES[manilaParts(p.from).month] : periodWords(p);
}

/**
 * Cash from running the shop: its figure, its status from SQL (On track when it covers the payouts, otherwise Watch;
 * never Act now; null for a week, shown without a chip) and what it counts. null from a report made before the field
 * existed.
 */
export function madeRow(p: PeriodReport): { label: string; cents: number; rag: Rag; hint: string } | null {
  if (p.cash.made_cents === undefined || p.cash.made_cents === null) return null;
  const payouts = Math.abs(cashWhole(p).payouts);
  const rule =
    p.period.kind === "week" ? "" : payouts > 0 ? ` On track when it covers the payouts (${peso0(payouts)}).` : " On track at ₱0 or more.";
  return {
    label: "Cash from running the shop",
    cents: madeWhole(p),
    rag: p.period.kind === "week" ? null : p.cash.made_status,
    hint: `money collected, less stock (whoever paid for it), expenses and tax. Owner money and payouts are left out.${rule}`,
  };
}

/**
 * Why profit and Cash from running the shop differ, in one sentence: the gap, then its parts by size, each in words by
 * its effect on cash (more owed by buyers, more stock, the supplier paid ahead or later, tax not paid yet). Whole pesos
 * from wholeWalk(profit, parts, cash), so the parts named add up to the gap: those that pushed the gap's way first, then
 * any that went against it ("partly offset by"). Every part's wording is a noun phrase ("₱X …"), so either list reads
 * right. When the two are equal, the parts that cancel out are still named. The owners' stock payments get their own
 * sentence.
 */
export function madeWhy(p: PeriodReport): string | null {
  const c = p.cash;
  if (!c.why) return null;
  const y = c.why;
  const w = wholeWalk(y.profit_cents, [y.buyers_cents, y.stock_cents, y.supplier_cents, y.tax_cents], madeWhole(p));
  const [buyers, stock, supplier, tax] = w.moves;
  const parts = [
    { cents: buyers, more: `${peso0(buyers)} collected from buyers on earlier sales`, less: `${peso0(-buyers)} more owed by buyers` },
    { cents: stock, more: `${peso0(stock)} of stock sold down`, less: `${peso0(-stock)} more stock on the shelf and on the way` },
    { cents: supplier, more: `${peso0(supplier)} not paid to the supplier yet`, less: `${peso0(-supplier)} paid to the supplier for an earlier order` },
    { cents: tax, more: `${peso0(tax)} of tax not paid yet`, less: `${peso0(-tax)} of tax paid for an earlier period` },
  ]
    .filter((x) => x.cents !== 0)
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents));
  const words = (xs: typeof parts) => xs.map((x) => (x.cents > 0 ? x.more : x.less)).join(", ");
  const gap = w.end - w.start;
  const pp = p.period;
  const name = periodName(pp);
  const inName = pp.kind === "month" ? `in ${name}` : name;
  let first: string;
  if (gap === 0) {
    const same = `Profit and cash from running the shop ${pp.back === 0 ? "are the same so far" : "were the same"}`;
    if (!parts.length && w.start === 0 && noSales(p)) first = `Nothing sold or spent ${pp.back === 0 ? "yet" : inName}.`;
    else if (!parts.length) first = `${same}.`;
    else first = `${same}: ${words(parts.filter((x) => x.cents < 0))}, offset by ${words(parts.filter((x) => x.cents > 0))}.`;
  } else {
    const lead =
      gap < 0
        ? `${peso0(-gap)} of ${name}'s profit ${pp.back === 0 ? "isn't cash yet" : `wasn't cash by the end of the ${pp.kind}`}`
        : `${peso0(gap)} more cash than profit ${inName}`;
    const withGap = parts.filter((x) => Math.sign(x.cents) === Math.sign(gap));
    const against = parts.filter((x) => Math.sign(x.cents) !== Math.sign(gap));
    first = `${lead}: ${words(withGap)}${against.length ? `; partly offset by ${words(against)}` : ""}.`;
  }
  const os = ownerStock(p);
  return os > 0
    ? `${first} Cash from running the shop takes off the ${peso0(os)} of stock the owners paid the supplier for, as if the shop paid it; in the chart above, it shows under both Owners in and Stock.`
    : first;
}

/**
 * Can pay out, what is set aside for the next batch, what is owed to the owner (when anything is) and owner capital, now.
 * Can pay out is the one payout figure (risk_report's, as on Home and Money); without that report only the app's own limit
 * is known, so the line says so.
 */
export function cashNowLines(p: PeriodReport, r: RiskReport | null): TreeLine[] {
  const n = p.now;
  const owed = n.owed_owner_cents ?? 0;
  const lines: TreeLine[] = [
    r
      ? { key: "can", label: "Can pay out now", hint: payOutSum(r.payout), cents: whole(canPayOut(r.payout)) }
      : { key: "safe", label: "The app allows a payout up to", hint: "Can pay out couldn't be worked out just now", cents: whole(n.safe_cents) },
    { key: "reserve", label: "Set aside for the next batch", hint: "kept back for the next order", cents: whole(n.reserve_cents) },
  ];
  if (owed > 0)
    lines.push({
      key: "owed",
      label: "Owed to the owner now",
      hint: nobreak(`to be paid back before any payout; ${peso0(n.can_pay_back_cents ?? 0)} can be paid back now`),
      cents: whole(owed),
    });
  lines.push({ key: "capital", label: "Owner capital", hint: "money and stock the owners keep in the shop", cents: whole(n.owner_capital_cents) });
  return lines;
}

const RISK_TITLES: Record<Exclude<RiskId, "R1">, (batch: string) => string> = {
  R2: (b) => `the fund may be short on ${b}'s pick-up`,
  R3: () => "percentage tax may be due at 3%",
  R4: () => "the supplier may be slower than the usual delivery",
  R5: () => "the supplier may not supply for a week",
  R6: () => "a payout may leave the next order short",
  R7: () => "bad debt on what buyers owe",
};

/** One line that points to Risks: the top risk and its expected pesos. */
export function topRiskLine(r: RiskReport): { rag: Rag; text: string } {
  const top = r.register[0];
  if (!top) return { rag: null, text: "No risks to weigh up yet" };
  if (top.status === "green" || top.status === null || top.expected_cents <= 0) return { rag: "green", text: "No risk needs action now" };
  const what = top.id === "R1" ? shelfRisk(r) : RISK_TITLES[top.id](nextBatchName(r));
  return { rag: top.status, text: `Top risk: ${what}, about ${peso0(top.expected_cents)} expected` };
}

// ───────── 6. Products ─────────

export type TooFew = { key: string; name: string; text: string; kind: "line" | "flavour" };

/** "1 line and 13 flavours". */
export function tooFewCount(rows: TooFew[]): string {
  const l = rows.filter((r) => r.kind === "line").length;
  const f = rows.length - l;
  return [l > 0 ? plural(l, "line") : "", f > 0 ? plural(f, "flavour") : ""].filter(Boolean).join(" and ");
}

/** The products section's lead sentence: the fastest and slowest line (or flavour) with enough days to rank. */
export function productsLead(s: ShelfReport): string {
  const lines = s.lines.filter((l) => l.rank !== null && l.net_per_flavour_day_cents !== null).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  if (lines.length > 1) {
    const a = lines[0], b = lines[lines.length - 1];
    return `${a.line} sold ${peso0(a.net_per_flavour_day_cents)} a day for each flavour on the shelf, against ${peso0(b.net_per_flavour_day_cents)} for ${b.line}: the faster line sells more from the same shelf space.`;
  }
  const fl = rankedFlavours(s);
  if (fl.length > 1) {
    const top = fl[0], low = fl[fl.length - 1];
    return `${top.product} sold fastest, ${f2(top.pcs_per_shelf_day)} a day on the shelf; ${low.product} slowest, ${f2(low.pcs_per_shelf_day)}.`;
  }
  if (fl.length === 1) return `${fl[0].product} sold ${f2(fl[0].pcs_per_shelf_day)} a day on the shelf.`;
  return s.flavours.length
    ? `No flavour was on the shelf for ${s.min_rank_days} days or more ${periodWords(s.period)}, too few to rank them.`
    : `No flavour was on the shelf ${periodWords(s.period)}.`;
}

function rankedFlavours(s: ShelfReport) {
  return s.flavours.filter((f) => f.rank !== null && f.pcs_per_shelf_day !== null).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
}

/** Lines by net sales a flavour-day (ranked ones only). */
export function lineRows(s: ShelfReport): RankRow[] {
  return s.lines
    .filter((l) => l.rank !== null && l.net_per_flavour_day_cents !== null)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
    .map((l) => ({
      key: l.line,
      label: l.line,
      value: l.net_per_flavour_day_cents ?? 0,
      valueText: `${peso0(l.net_per_flavour_day_cents)} a day`,
      meta: `${plural(l.flavours, "flavour")} · ${f1(l.shelf_days)} days on the shelf, all flavours together · ${plural(l.pcs, "piece")} sold`,
    }));
}

/** Flavours by pieces a day on the shelf (ranked ones only). */
export function flavourRows(s: ShelfReport): RankRow[] {
  return rankedFlavours(s).map((f) => ({
    key: f.product_id,
    label: f.product,
    value: f.pcs_per_shelf_day ?? 0,
    valueText: `${f2(f.pcs_per_shelf_day)} a day`,
    meta: `${f.line} · ${plural(f.pcs, "piece")} sold in ${daysText(f.shelf_days)}`,
  }));
}

/** Lines and flavours with under min_rank_days on the shelf: listed, not ranked (the rate shows when there is one). */
export function tooFew(s: ShelfReport): TooFew[] {
  const lines = s.lines
    .filter((l) => l.rank === null)
    .map((l) => ({
      key: `line:${l.line}`,
      kind: "line" as const,
      name: `${l.line} (line)`,
      text:
        (l.net_per_flavour_day_cents !== null ? `${peso0(l.net_per_flavour_day_cents)} a day over ` : "") +
        `${f1(l.shelf_days)} days on the shelf, all flavours together · ${plural(l.pcs, "piece")} sold`,
    }));
  const flavours = s.flavours
    .filter((f) => f.rank === null)
    .sort((a, b) => (b.pcs_per_shelf_day ?? -1) - (a.pcs_per_shelf_day ?? -1) || a.product.localeCompare(b.product))
    .map((f) => ({
      key: f.product_id,
      kind: "flavour" as const,
      name: f.product,
      text:
        (f.pcs_per_shelf_day !== null ? `${f2(f.pcs_per_shelf_day)} a day over ` : "under an hour on the shelf · ") +
        (f.pcs_per_shelf_day !== null ? daysText(f.shelf_days) : "") +
        ` · ${plural(f.pcs, "piece")} sold`,
    }));
  return [...lines, ...flavours];
}

// ───────── How it's worked out ─────────

export function howLines(s: ShelfReport): string[] {
  return [
    "Weeks run Monday to Sunday, months and quarters by the calendar, in Manila time. A period still running counts its days so far.",
    "Changes compare amounts a day, over the days the shop was trading, so a partial week or the shop's first days compare fairly.",
    "Landed cost: what a piece cost plus its batch's restocking fees (shipping, tax, MOOE, other) shared over the pieces received.",
    "Profit bridge: the period before, scaled to this period's days. Pieces: more or fewer pieces at the earlier profit a piece. Price: the change in price a piece. Cost: the change in landed cost a piece. Expenses: the change in expenses and tax. Stock counts, when there are any: the change in what counts and losses cost. Both bridges show whole pesos, rounded so the steps add up to the totals shown.",
    "Shelf filled: the average number of flavours on the shelf, by the clock, against a full shelf (the most the shop has had out at once in 90 days). Full means at least 7 in 10 of them, thin 3 in 10 or fewer.",
    "Usual pace: pieces sold a day while there is stock, over the last 90 days. What each empty day costs, and why the shelf was empty, are on Empty shelves.",
    "Still owed counts every sale not paid in full yet. Usual, Late and Very late come from how long the shop's own buyers took to pay in full (sales paid in full in the last 180 days): half within the usual days, Late once 4 in 5 had been paid, Very late once 19 in 20 had been paid and at least a week after Late (7 and 30 days until 10 are paid).",
    "Owed in days of sales: what buyers owed at the end of the period, counting each payment on the day it was made, divided by the sales a day over the 30 days to that day (since opening, in the shop's first 30 days). On track up to the usual days to collect, Watch up to 14 days, Act now above: the same rule as Risks, which shows it as of now.",
    "Cash from running the shop: money collected, less stock paid to the supplier (from the fund or by the owners), expenses and tax paid; it is Collected − Stock − Expenses in the cash chart above. Owner money put in, pay-backs to the owner and payouts are left out. A month or quarter is On track when it is ₱0 or more and at least the payouts made in it, otherwise Watch. Weeks have no colour: a week the supplier is paid is usually below ₱0.",
    "Can pay out: the same figure as on Home and Money. Cash less tax, what is owed to suppliers and the next batch (the most of its Suggested cost, its Minimum and what is set aside), never above the profit kept, and ₱0 until the owner is paid back.",
    `Products: each flavour by pieces sold a day while it was on the shelf, each line by net sales a day for each flavour on the shelf. Under ${s.min_rank_days} days on the shelf is too few to rank.`,
    "Bottom line: up to three things to act on, in this order: money for the next order, ordering, a late batch, profit, empty shelves, late payers, a payout.",
  ];
}
