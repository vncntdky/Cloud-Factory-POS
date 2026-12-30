// Home (/, owners and managers): home_report()'s type, and the page's words. What to do, Can pay out and the next batch
// come from home_today() (lib/risk.ts). Every rule and status is worked out in the database
// (supabase/migrations/20261225040000_home.sql); these functions only put them in words. Pure: "today", "so far" and
// "3 days late" are counted from the report's own day, so the page reads the same however late it is opened.
import { podsDevices } from "./batch-plan";
import { pesos } from "./format";
import type { Rag } from "./report-status";
import { batchesToPay, canPayOut, payOutHint, type HomeToday, type ToDo } from "./risk";
import { deadlineDay, formatManilaDate, formatManilaTime, manilaParts } from "./time";
import { placeName } from "./wallets";

/** A figure of the month and the same one of the month before (null: not known, or no month before). */
export type Pair = { cur: number | null; prev: number | null };
export type RatedPair = Pair & { status: Rag };

/** home_report(): what no other report returns, and the month. Amounts in centavos, days as "YYYY-MM-DD". */
export type HomeReport = {
  run_at: string; today: string;
  cash: { cents: number; register_cents: number; gcash_cents: number; maya_cents: number; bank_cents: number };
  sold: { today_cents: number; yesterday_cents: number };
  // soon_cents: likely in from buyers by soon_by, the 7th day counted with today; to the nearest ₱100, never above cents.
  owed: { cents: number; sales: number; buyers: number; soon_cents: number; soon_by: string };
  // The newest batch that arrived: pods sold since, against the lowest and highest of the batches before it at the same
  // age. status null with fewer than 3 to compare; batch null while none has arrived.
  batch: null | { batch_no: number; batch_id: string; days: number; sold: number; low: number | null; high: number | null;
    earlier: number; status: "usual" | "faster" | "slower" | null };
  // back 1 on days 1 to 7 of a month: the month before, against the one before it.
  month: { back: number; from: string; to: string; prev_from: string | null; prev_to: string | null;
    net_profit: Pair; sold_a_day: Pair; margin_pct: Pair; lost: RatedPair; made: RatedPair;
    owed_days: RatedPair & { usual: number | null } };
};

/** home_today()'s answer, or null when it isn't one. */
export function readToday(data: unknown): HomeToday | null {
  const r = data as HomeToday | null;
  return r && Array.isArray(r.to_do) && typeof r.payout?.can_pay_out_cents === "number" ? r : null;
}

/** home_report()'s answer, or null when it isn't one. */
export function readHome(data: unknown): HomeReport | null {
  const h = data as HomeReport | null;
  return h && h.cash && h.sold && h.owed && h.month ? h : null;
}

// ───────── Formatting ─────────

/** Whole pesos, in centavos (half a peso goes up, as every ₱ figure rounds). */
function whole(cents: number): number {
  return Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;
}

/** Whole pesos: ₱5,767, −₱200 (never −₱0). */
export function peso0(cents: number): string {
  return pesos(whole(cents), 0);
}

/** "Thu 31 Dec". Home's days are always near, so they never carry their year. */
export function homeDay(ts: string): string {
  return formatManilaDate(ts, { year: false });
}

/** "8:06 pm" */
function clock(ts: string): string {
  return formatManilaTime(ts).toLowerCase();
}

/** "Fri 25 Dec, 8:38 am": when the numbers are from. */
export function asOfText(runAt: string): string {
  return `${homeDay(runAt)}, ${clock(runAt)}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

const batchName = (no: number | null | undefined) => (no ? `Batch ${no}` : "the next batch");
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * "Order Batch 6 by Mon 28 Dec"; on the day itself "Order Batch 6 today, by 8:06 pm". A deadline before 06:00 belongs to
 * the evening before (lib/time.ts), so on that day it is "tonight, by 1:12 am" and, after midnight, "now, by 1:12 am".
 */
function orderWords(batch: string, orderBy: string, today: string): string {
  const day = deadlineDay(orderBy);
  if (day > today) return `Order ${batch} by ${homeDay(day)}`;
  const when = day < today ? "now" : manilaParts(orderBy).hour < 6 ? "tonight" : "today";
  return `Order ${batch} ${when}, by ${clock(orderBy)}`;
}

// ───────── 1. To do ─────────

export type ToDoRow = { key: string; rag: Rag; text: string; href: string };

/** Lines shown on Home; the rest are one tap away, under them ("1 more"). */
export const TO_DO_SHOWN = 3;
export const WEEKLY_REVIEW_HREF = "/sales/scorecard";

/** One line in words and the page where it is done; null for a line this person can't act on, or one the app doesn't know. */
function toDoRow(t: ToDo, r: HomeToday, isOwner: boolean): ToDoRow | null {
  const b = batchName(t.batch_no);
  const row = (text: string, href: string): ToDoRow => ({ key: `${t.id}-${t.batch_no ?? ""}`, rag: t.status, text, href });
  switch (t.id) {
    case "order_now":
      // With a batch on the way: its pods and the shelf's may run out before another one comes.
      return row(t.on_the_way ? `Order ${b} today too: Batch ${t.on_the_way} may not be enough` : `Order ${b} today`, "/restock");
    case "batch_late":
      return row(
        `${capital(b)} is ${plural(t.days ?? 1, "day")} late: ask the supplier`,
        t.batch_id ? `/restock/batches/${t.batch_id}` : "/restock?view=batches",
      );
    case "pickup_short":
      return r.credit.owed_cents > 0
        ? row(`${capital(b)}'s pick-up may be short: collect first`, "/collectibles")
        : row(`${capital(b)}'s pick-up may be short: hold payouts`, "/sales/risk#money");
    case "set_aside":
      return row(`Set money aside for ${b}`, "/sales/pnl#next-restock");
    case "collect": {
      const late = t.late === "very_late" ? "very late" : "late";
      return row(`Collect ${peso0(t.cents ?? 0)}: ${plural(t.sales ?? 1, "sale is", "sales are")} ${late}`, "/collectibles");
    }
    case "order_by":
      return row(t.order_by ? orderWords(b, t.order_by, r.today) : `Order ${b}`, "/restock");
    case "pay_owner":
      return isOwner ? row(`Pay yourself back ${peso0(t.cents ?? 0)}`, "/sales/pnl#owed") : null;
    case "tax_rate":
      return row(isOwner ? "Confirm the tax rate" : "Ask the owner to confirm the tax rate", "/sales/pnl#settings");
    default:
      return null;
  }
}

/** Up to three lines, in the database's order (Act now first), and the rest. */
export function toDo(r: HomeToday, isOwner: boolean): { rows: ToDoRow[]; more: ToDoRow[] } {
  const all = (r.to_do ?? []).map((t) => toDoRow(t, r, isOwner)).filter((x): x is ToDoRow => x !== null);
  return { rows: all.slice(0, TO_DO_SHOWN), more: all.slice(TO_DO_SHOWN) };
}

// ───────── 2. The four tiles ─────────

/** cents: whole pesos; null when its report couldn't be loaded. alert: the figure is red (the words say why too). */
export type HomeTile = { key: string; label: string; cents: number | null; hint: string; href: string; alert?: boolean };

const NOT_LOADED = "couldn't load this";

/** Where the cash is: "all in the register", or each place with money: "register ₱5,000 · GCash ₱767". */
export function cashHint(c: HomeReport["cash"]): string {
  const places = [
    { place: "register", name: "register", cents: c.register_cents },
    { place: "gcash", name: "GCash", cents: c.gcash_cents },
    { place: "maya", name: "Maya", cents: c.maya_cents },
    { place: "bank", name: "bank", cents: c.bank_cents },
  ].filter((x) => whole(x.cents) !== 0);
  if (places.length === 0) return "the register is empty";
  if (places.length === 1) return places[0].cents < 0 ? `${placeName(places[0].place)} is below ₱0` : `all in ${placeName(places[0].place)}`;
  return places.map((x) => `${x.name} ${peso0(x.cents)}`).join(" · ");
}

/** What is likely in from buyers: "about ₱4,900 by Thu 31 Dec". */
export function owedHint(o: HomeReport["owed"]): string {
  if (o.cents <= 0) return "nobody owes anything";
  return `${o.soon_cents > 0 ? `about ${peso0(o.soon_cents)}` : "little likely"} by ${homeDay(o.soon_by)}`;
}

/** Can pay out (in the words Money and Risks use too) · Cash on hand · Sold today · Owed by buyers. */
export function tiles(r: HomeToday | null, h: HomeReport | null, isOwner: boolean): HomeTile[] {
  return [
    {
      key: "payout",
      label: "Can pay out",
      cents: r ? whole(canPayOut(r.payout)) : null,
      hint: r ? payOutHint(r.payout, isOwner, batchesToPay(r)) : NOT_LOADED,
      href: "/sales/pnl#distributions",
    },
    {
      key: "cash",
      label: "Cash on hand",
      cents: h ? whole(h.cash.cents) : null,
      hint: h ? cashHint(h.cash) : NOT_LOADED,
      href: "/sales/pnl#register",
      alert: h ? whole(h.cash.register_cents) < 0 : false,
    },
    {
      key: "sold",
      label: "Sold today",
      cents: h ? whole(h.sold.today_cents) : null,
      hint: h ? `yesterday ${peso0(h.sold.yesterday_cents)}` : NOT_LOADED,
      href: "/sales",
    },
    {
      key: "owed",
      label: "Owed by buyers",
      cents: h ? whole(h.owed.cents) : null,
      hint: h ? owedHint(h.owed) : NOT_LOADED,
      href: "/collectibles",
    },
  ];
}

// ───────── 3. Next batch ─────────

/** One line of the card: what, a grey note after it, the amount, and a chip only when it isn't On track. */
export type NextLine = { key: string; label: string; note?: string; value: string; rag: Rag };
export type NextView = { rag: Rag; title: string; hint: string | null; lines: NextLine[] };

export const NO_PLAN = "No plan yet: the app needs a few days of sales.";

/** "₱11,900 or more": rounded down (to ₱100, or ₱10 under ₱1,000), so the words stay true. */
export function orMore(cents: number): string {
  const step = cents >= 100000 ? 10000 : 1000;
  const down = Math.floor(Math.max(0, cents) / step) * step;
  return down > 0 ? `${peso0(down)} or more` : "₱0";
}

/** The money line's chip: only when it isn't On track. */
const offTrack = (rag: Rag): Rag => (rag === "amber" || rag === "red" ? rag : null);

type NextBatch = NonNullable<HomeToday["next_batch"]>;

/**
 * The Next batch card: by when to order it, what, and the money by then; or the batch on the way (the oldest one still
 * to pay). Null: nothing to plan from yet (no batch, or a plan with no order-by day).
 */
export function nextBatch(r: HomeToday): NextView | null {
  const nb = r.next_batch;
  if (!nb || (nb.source === "plan" && !nb.order_by)) return null;
  const b = batchName(nb.batch_no);
  const pieces = podsDevices({ pods: nb.pods ?? 0, devices: nb.devices ?? 0 }, " + ");
  const money = offTrack(nb.status.pickup);

  if (nb.source === "on_the_way")
    return {
      // Risk lists the batches past their due day with their status; one it doesn't list isn't late.
      rag: r.stock.late_batches.find((x) => x.batch_no === nb.batch_no)?.status ?? "green",
      title: `${b} is on the way`,
      hint: dueHint(nb, r.today),
      lines: [
        { key: "coming", label: "Coming", value: pieces, rag: null },
        { key: "to-pay", label: "Still to pay", value: peso0(nb.cost_cents), rag: money },
      ],
    };

  const orderBy = nb.order_by ?? "";
  return {
    rag: nb.order_by_status ?? null,
    title: nb.order_by_status === "red" ? `Order ${b} today` : orderWords(b, orderBy, r.today),
    hint: orderHint(nb, orderBy, r.today),
    lines: [
      { key: "order", label: pieces, value: peso0(nb.cost_cents), rag: null },
      { key: "money", label: "Money by pick-up", note: "(4 times in 5)", value: orMore(nb.pickup.p20_cents), rag: money },
    ],
  };
}

/** "Due about Mon 4 Jan."; under a day past it "It was due Mon 4 Jan."; then "3 days late: it was due Fri 1 Jan." */
function dueHint(nb: NextBatch, today: string): string | null {
  if (!nb.expected_on) return null;
  const was = `it was due ${homeDay(nb.expected_on)}.`;
  if (nb.days_late) return `${plural(nb.days_late, "day")} late: ${was}`;
  if (nb.expected_on < today) return capital(was);
  return nb.expected_on === today ? "Due today." : `Due about ${homeDay(nb.expected_on)}.`;
}

const OUTLAST = "the pods outlast the delivery 9 times in 10";

/** Why that day: it can come sooner when the pods sell faster, and what it is for. */
function orderHint(nb: NextBatch, orderBy: string, today: string): string {
  const left = nb.pods_left ?? null;
  const at = nb.order_at_pods ?? null;
  if (left !== null && left <= 0) return "No pods are left on the shelf.";
  if (nb.order_by_status === "red") {
    const day = deadlineDay(orderBy);
    const was = day === today ? `The time to order it by was ${clock(orderBy)}.` : `Its order-by day was ${homeDay(day)}.`;
    return `${was} Each day later, the pods are more likely to run out before it comes.`;
  }
  if (at === null || at <= 0) return `That way ${OUTLAST}.`;
  const pods = `${at} ${at === 1 ? "pod is" : "pods are"} left`;
  if (left !== null && left <= at) return `Order it now: ${pods}. That way ${OUTLAST}.`;
  return `Or sooner, when ${pods}${left !== null ? ` (${left} now)` : ""}. That way ${OUTLAST}.`;
}

// ───────── 4. This batch ─────────

/** range: the bar's marks in % of its width, and the words that say the same. */
export type BatchView = {
  id: string; title: string; lead: string; chip: { rag: Rag; word: string } | null;
  range: { text: string; from: number; to: number; at: number } | null;
};

/** "1.7 days", "1 day", "12 days"; under a day "5 hours". */
export function ageText(days: number): string {
  const tenths = Math.round(days * 10) / 10;
  if (tenths >= 1) return `${tenths} ${tenths === 1 ? "day" : "days"}`;
  return plural(Math.min(23, Math.max(1, Math.round(days * 24))), "hour");
}

/** Slower is a Watch, never Act now: what to do about it is on Next batch. */
const PACE = {
  usual: { rag: "green", word: "Usual" },
  faster: { rag: "green", word: "Faster" },
  slower: { rag: "amber", word: "Slower" },
} as const;

/** Batch 5 so far against the batches before it at the same age. Null while no batch has arrived. */
export function thisBatch(h: HomeReport): BatchView | null {
  const b = h.batch;
  if (!b) return null;
  const pods = b.sold > 0 ? plural(b.sold, "pod") : "No pods";
  const known = b.status !== null && b.low !== null && b.high !== null;
  const [low, high] = [b.low ?? 0, b.high ?? 0];
  // The bar runs from 0 to a little past the highest figure on it.
  const end = Math.max(1, high, b.sold) / 0.85;
  const at = (n: number) => Math.round((n / end) * 1000) / 10;
  return {
    id: b.batch_id,
    title: `Batch ${b.batch_no} so far`,
    lead: `${pods} sold in ${ageText(b.days)}`,
    chip: b.status ? PACE[b.status] : null,
    range: known
      ? { text: `Earlier batches had sold ${low < high ? `${low} to ${high}` : high || "none"} by this time.`, from: at(low), to: at(high), at: at(b.sold) }
      : null,
  };
}

// ───────── 5. The month ─────────

export type MonthRow = { key: string; label: string; hint: string | null; value: string; prev: string | null; rag: Rag };
export type MonthView = { title: string; before: string | null; rows: MonthRow[] };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
  "December"];
const monthName = (day: string) => MONTHS[manilaParts(day).month];

/** "December so far" (or "December", in the first week of the next month) with the month before under each figure. */
export function month(h: HomeReport): MonthView {
  const m = h.month;
  const pairs = [m.net_profit, m.sold_a_day, m.margin_pct, m.lost, m.made, m.owed_days];
  // In the shop's first month there is no month before.
  const before = m.prev_from && pairs.some((p) => p.prev !== null) ? monthName(m.prev_from) : null;
  const row = (key: string, label: string, p: Pair, text: (v: number) => string, rag: Rag = null, hint: string | null = null): MonthRow => ({
    key, label, hint, rag,
    value: p.cur === null ? "–" : text(p.cur),
    prev: before === null ? null : p.prev === null ? "–" : text(p.prev),
  });
  const about = (c: number) => (whole(c) > 0 ? `about ${peso0(c)}` : "₱0");
  return {
    title: m.back > 0 ? monthName(m.from) : `${monthName(m.from)} so far`,
    before,
    rows: [
      row("profit", "Net profit", m.net_profit, peso0),
      row("sold", "Sold a day", m.sold_a_day, peso0),
      row("margin", "Gross margin", m.margin_pct, (v) => `${v.toFixed(1)}%`),
      row("lost", "Lost to empty shelves", m.lost, about, m.lost.status),
      row("made", "Cash from running the shop", m.made, peso0, m.made.status, "Money in from sales, minus stock and running costs paid"),
      row("owed", "Owed, in days of sales", m.owed_days, (v) => `${v.toFixed(1)} days`, m.owed_days.status,
        "What buyers owe, counted in days of sales"),
    ],
  };
}
