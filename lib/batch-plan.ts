// Owner: package P8 (types from the build design, section 2, and RANGE.md section 2; the database's batch_plan()
// returns this). Keep the types exactly as the contract; the card's figures and sentences go below them as pure functions.
import { pesos } from "./format";
import { ragLabel, type Rag } from "./report-status";
import { deadlineDay, deadlineText, deadlineWhen, formatManilaDate, manilaParts, manilaToday } from "./time";
export type { Rag } from "./report-status";
// The deadline rule lives in lib/time.ts (Home, Risks and the Weekly review print order-by days with it too).
export { deadlineDay, deadlineText } from "./time";

/** One box of the range: whole pieces, whole centavos, and when the batch after it is due (RANGE.md section 2). */
export type RangeBox = { pods: number; devices: number; pieces: number;          // whole pieces
  goods_cents: number; fees_cents: number; cost_cents: number;                     // whole centavos (bigint)
  pods_last_days: number | null; next_order_by: string | null };                   // 1 decimal; timestamptz
export type RangeReason = "fund_below_min" | "two_on_the_way" | "next_before_arrival" | "max_30_days"
  | "floor_over_need" | "devices_out";
/** The minimum (the bridge), the maximum (one batch's need) and the suggestion (what the fund pays, = order). */
export type BatchRange = {
  status: "short" | "at_min" | "between" | "at_max"; rag: Rag; reasons: RangeReason[];
  order_at: string; arrives_about: string; gap_days: number;                        // t_o, a, greatest(7, L)
  min: RangeBox; max: RangeBox; suggested: RangeBox;                               // suggested = order
  top_up: { p_needed: number; cover_80_cents: number; cover_95_cents: number; mean_if_needed_cents: number | null };
  exact: { waiting_pods: number; left_pods: number; left_devices: number; bridge_pods: number; bridge_devices: number;
    need_pods: number; need_devices: number };                                     // 2 decimals, for the details
  fee_floor_pieces: number | null; devices_out_since: string | null };

export type BatchPlan = {
  run_at: string; today: string;
  rule: { kind: "per_batch" | "pace"; reason: string | null;
    switch: { sold_out_batches: number; need_sold_out: 7; measured_deliveries: number; need_deliveries: 5;
      order_gaps: number; need_gaps: 4; spread_pct: number | null; need_spread_pct: 25; met: boolean; about: string | null } };
  current_batch: { batch_id: string; batch_no: number; arrived_at: string; days_on_shelf: number } | null;
  // swing: how much more the pods sold a day vary than pure luck gives (variance ÷ average), over days_seen full days that
  // began with pods on the shelf (25 Dec, 20261225030000; absent in older plans).
  pace: { pods: number; devices: number; pods_history: number | null; waiting_buyers: number; new_buyers_a_day: number | null; guess: boolean;
    swing?: number | null; days_seen?: number | null };
  delivery: { lead_days: number; lead_sd: number; lo_days: number; hi_days: number; measured: number; guess: boolean; rhythm_days: number };
  on_hand: { pods: number; devices: number };
  on_the_way: { batch_id: string; batch_no: number; pods: number; devices: number; cost_cents: number; owed_cents: number;
    ordered_on: string | null; due_at: string | null; days_past_due: number }[];
  empty_at: string | null;                       // pods run out at the steady pace (on-the-way pieces counted from their arrival)
  // order_by keeps a spare since 25 Dec: the last moment the pods on the shelf and on the way outlast the delivery 9 times
  // in 10. order_at_pods: order sooner, when this many are left; out_first_now: the chance they run out first, ordered
  // now; average_by: ordered then, the batch lands as they run out on average (the order-by before 25 Dec).
  target: { batch_no: number; order_by: string | null; order_by_status: Rag; arrives_about: string | null;
    order_at_pods?: number | null; out_first_now?: number | null; average_by?: string | null };
  // One batch's need (D2): the box rounded up per kind, so pods, devices and pieces are whole numbers; cost_cents is
  // that box's cost. It is the range's maximum unless the 30-day guard cut it.
  need: { pods: number; devices: number; pieces: number; cost_cents: number };
  money: { cap_cents: number | null; mean_cents: number | null; p5_cents: number | null; p20_cents: number | null;
    p_short: number | null; due_first_cents: number; pickup_from: string | null; pickup_to: string | null };
  order: { pods: number; devices: number; pieces: number; goods_cents: number; fees_cents: number; cost_cents: number;
    capped: boolean; fee_fixed_cents: number; fee_per_piece_cents: number };
  items: { product_id: string; product: string; line: string; kind: "pod" | "device"; qty: number; on_hand: number; unit_cost_cents: number | null }[];
  next: { order_by: string | null; both_paid_by: string | null; both_paid_p: number | null };
  // null with order.pieces 0 and rule.reason: no batch on the shelf, a first batch under a day old, no sales pace,
  // or no money cap. The card then works as before the range.
  range: BatchRange | null;
};

// ───────── Figures and sentences for the Next batch card (Stock → Next batch) and Order stock ?plan=1 ─────────
// Pure functions: everything relative ("today", "2 days ago") is counted from the plan's own run_at / today, so
// the card reads the same however late it is opened.

export type PlanItem = BatchPlan["items"][number];

const DAY_MS = 86_400_000;

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "3.0": paces and days to one decimal. */
export function oneDecimal(x: number) {
  return (Math.round(x * 10) / 10).toFixed(1);
}

/** Days (or pieces) to one decimal, without a trailing ".0": "7", "12.5". */
export function daysText(x: number) {
  return String(Math.round(x * 10) / 10);
}

/** "about ₱5,472": whole pesos. A cost to pay goes up to the peso instead (rangePesos). */
export function aboutPesos(cents: number) {
  return pesos(cents, 0);
}

/** Up to the whole peso: an amount to keep that is never below the figure it stands for (₱6,809.50 → 6,810 pesos). */
export function wholePesosUp(cents: number) {
  return Math.ceil(cents / 100) * 100;
}

/** The plan's amounts, as Home, Money and Risks show them too: "₱6,810". */
export function rangePesos(cents: number) {
  return aboutPesos(wholePesosUp(cents));
}

/** "38 pcs" (one: "1 pc"). */
export function pcs(n: number) {
  return `${n} ${n === 1 ? "pc" : "pcs"}`;
}

/** "Batches 4 and 5", "Batches 4, 5 and 6". */
function batchList(nos: number[]) {
  if (nos.length === 1) return `Batch ${nos[0]}`;
  return `Batches ${nos.slice(0, -1).join(", ")} and ${nos[nos.length - 1]}`;
}

/** "Mon 30 Nov 08:14" (Manila, 24-hour). */
export function moment(iso: string) {
  return `${formatManilaDate(iso)} ${manilaParts(iso).time}`;
}

/** Whole Manila days from the plan's day to the day of `iso` (negative = before). */
export function daysFromPlanDay(p: Pick<BatchPlan, "today">, iso: string) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : manilaToday(iso);
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${p.today}T00:00:00Z`)) / DAY_MS);
}

/** "22 pods, 8 devices" (a kind with nothing is left out). */
export function podsDevices(o: { pods: number; devices: number }, sep = ", ") {
  const parts = [o.pods > 0 && plural(o.pods, "pod"), o.devices > 0 && plural(o.devices, "device")].filter(Boolean);
  return parts.length ? parts.join(sep) : "nothing";
}

/** "30 pcs: 24 pods, 6 devices": a box of the range in the card's words. */
export function boxKit(b: Pick<RangeBox, "pods" | "devices" | "pieces">) {
  return `${pcs(b.pieces)}: ${podsDevices(b)}`;
}

/** The order-by day is still ahead: not red, and not before the plan's moment. */
function orderByAhead(p: BatchPlan) {
  return p.target.order_by !== null && p.target.order_by_status !== "red" && Date.parse(p.target.order_by) >= Date.parse(p.run_at);
}

/** "Batch 4 is on the way, due Mon 7 Dec." (or "… 2 days late (due …)"). Empty when nothing is on the way. */
export function onTheWayLine(p: BatchPlan) {
  const otw = p.on_the_way;
  if (otw.length === 0) return "";
  if (otw.length > 1) return `${batchList(otw.map((b) => b.batch_no))} are on the way.`;
  const b = otw[0];
  if (!b.due_at) return `Batch ${b.batch_no} is on the way.`;
  const late = Math.floor(b.days_past_due);
  return late > 0
    ? `Batch ${b.batch_no} is on the way, ${plural(late, "day")} late (it was due ${formatManilaDate(b.due_at)}).`
    : `Batch ${b.batch_no} is on the way, due ${formatManilaDate(b.due_at)}.`;
}

/**
 * How far the order-by day is, from the plan's day: "in 4 days", "tomorrow, by 18:53", "today, by 18:53",
 * "tonight, by 01:12" (a deadline before 06:00 belongs to the evening before), "passed 3 days ago" (lib/time.ts
 * deadlineWhen, the same words as Order by on Risks).
 */
export function orderByWhen(p: BatchPlan): string {
  const ob = p.target.order_by;
  if (!ob) return "";
  return deadlineWhen(ob, p.today, !orderByAhead(p));
}

/** The answer line at the top of the card when the plan has no range (works as before the range). */
export function planAnswer(p: BatchPlan): string {
  if (!p.current_batch) return "No batch on the shelf yet: the plan starts once a batch has arrived and sold.";
  const t = p.target.batch_no;
  const lead = onTheWayLine(p);
  const ahead = orderByAhead(p);
  const day = p.target.order_by ? deadlineText(p.target.order_by) : null;
  const was = !ahead && day ? ` Its order-by day was ${day}.` : "";
  if (p.order.pieces === 0) {
    const when = ahead && day ? ` Its order-by day is ${day}.` : was;
    // range null: the database left the range out for a reason it gives in rule.reason (too early, no pace, no
    // money cap), not for want of money. A plan from before the range (no key at all) meant the fund.
    const what = p.range === null ? `No order for Batch ${t} yet.` : `The fund can't pay for Batch ${t} yet.`;
    return [lead, `${what}${when}`].filter(Boolean).join(" ");
  }
  const when = ahead && day ? `by ${day}` : "today";
  const o = p.order;
  if (p.on_the_way.length > 0)
    return `${lead} Order Batch ${t} ${when}: about ${plural(o.pieces, "piece")}, ${rangePesos(o.cost_cents)}.${was}`;
  return `Order Batch ${t} ${when}: ${plural(o.pieces, "piece")}, about ${rangePesos(o.cost_cents)} (${podsDevices(o)}).${was}`;
}

/** The Order by tile when the plan has no range: the day, how far it is, and its status (worked out in the database). */
export function orderByTile(p: BatchPlan): { value: string; meta: string } {
  const ob = p.target.order_by;
  if (!ob) return { value: "–", meta: "no order-by day yet" };
  return { value: deadlineText(ob), meta: orderByWhen(p) };
}

/** Under the cost: "goods ₱5,230 + fees ₱241.50". */
export function costMeta(p: BatchPlan) {
  return `goods ${pesos(p.order.goods_cents)} + fees ${pesos(p.order.fees_cents)}`;
}

/** The fund on pick-up, 4 times in 5 (P20); after what a batch on the way still owes. */
export function moneyTile(p: BatchPlan): { cents: number | null; meta: string } {
  const cents = p.money.p20_cents ?? p.money.cap_cents;
  if (cents === null) return { cents: null, meta: "not worked out yet" };
  const first = p.money.due_first_cents > 0 && p.on_the_way.length > 0 ? `, after paying ${batchList(p.on_the_way.map((b) => b.batch_no))}` : "";
  return { cents, meta: `the fund has this 4 times in 5${first}` };
}

/** The Pieces tile's line under 0 pieces: the fund, unless the database left the range out for a reason of its own. */
export function noPiecesText(p: BatchPlan) {
  return p.range === null ? "nothing to order yet" : "nothing the fund can pay for yet";
}

/** When the money cap cut the order (no range): how much of one batch it pays for, and what to do. */
export function cappedText(p: BatchPlan): string | null {
  if (!p.order.capped || !p.current_batch) return null;
  // range null with nothing to order: the reason is rule.reason (too early, no pace, no money cap), not the fund.
  if (p.range === null && p.order.pieces === 0) return null;
  const need = Math.round(p.need.pieces);
  if (need <= p.order.pieces) return null;
  return `The fund can pay for ${p.order.pieces} of the ${need} pieces one batch needs. Collect what's owed or ask to pay on pick-up to order more.`;
}

// ───────── The range: Minimum · Suggested · Maximum (RANGE.md section 3) ─────────

/**
 * The order-by line when the plan has a range: the batch on the way, then by when (the amount is the status line's);
 * under it how far the day is ("in 4 days", "passed 3 days ago") and when the batch arrives if ordered by then.
 */
export function planWhen(p: BatchPlan): { text: string; when: string; arrives: string | null } {
  const t = p.target.batch_no;
  const ob = p.target.order_by;
  const day = ob ? deadlineText(ob) : null;
  const ahead = orderByAhead(p);
  const pays = (p.range ? p.range.suggested.pieces : p.order.pieces) > 0;
  // The deadline is today (or tonight, when it falls before 06:00): say so, with its time, rather than a day name.
  const close = ob !== null && ahead && daysFromPlanDay(p, deadlineDay(ob)) <= 0;
  const at = ob ? manilaParts(ob) : null;
  const main = !day
    ? `Batch ${t} has no order-by day yet.`
    : !pays
      ? `Batch ${t}'s order-by day ${ahead ? "is" : "was"} ${day}.`
      : close && at
        ? `Order Batch ${t} ${at.hour < 6 ? "tonight" : "today"}, by ${at.time}.`
        : ahead
          ? `Order Batch ${t} by ${day}.`
          : `Order Batch ${t} today. Its order-by day was ${day}.`;
  const arrives = p.range?.arrives_about ?? p.target.arrives_about;
  return {
    text: [onTheWayLine(p), main].filter(Boolean).join(" "),
    when: close && pays ? "" : orderByWhen(p),
    arrives: pays && arrives ? `Arrives about ${formatManilaDate(arrives)}` : null,
  };
}

/**
 * "about 4 times in 10": k = round(p × 10); under 0.15 "about 1 time in 10", under 0.075 "about 1 time in 20", from
 * 0.45 to under 0.55 "about 1 time in 2" (the Minimum's hint says it so), and at the top end the mirror of the bottom,
 * 0.95 or more "about 19 times in 20" (never "10 times in 10").
 */
export function timesIn10(p: number) {
  if (p < 0.075) return "about 1 time in 20";
  if (p < 0.15) return "about 1 time in 10";
  if (p >= 0.95) return "about 19 times in 20";
  if (p >= 0.45 && p < 0.55) return "about 1 time in 2";
  return `about ${Math.round(p * 10)} times in 10`;
}

/**
 * Owner money ready on pick-up for the Minimum, as odds (never "up to"): "₱1,235 covers it 4 times in 5 and ₱2,335
 * covers it 19 times in 20".
 */
export function ownerMoneyOdds(r: BatchRange) {
  return `${aboutPesos(r.top_up.cover_80_cents)} covers it 4 times in 5 and ${aboutPesos(r.top_up.cover_95_cents)} covers it 19 times in 20`;
}

/** "Some owner money is needed about 1 time in 2." (how often the fund falls short of the Minimum on pick-up). */
export function ownerMoneyNeeded(r: BatchRange) {
  return `Some owner money is needed ${timesIn10(r.top_up.p_needed)}.`;
}

/** Pods on the shelf and on the way: what the order-by day counts on. */
function podsCounted(p: BatchPlan) {
  return p.on_hand.pods + p.on_the_way.reduce((n, b) => n + b.pods, 0);
}

/**
 * Under the order-by day, the spare it keeps (the same words on Home): "Or sooner, when 32 pods are left (44 now). That
 * way the pods outlast the delivery 9 times in 10." Once the day has passed: how often they run out first, ordered now.
 * Null with no order-by day, no pods to count, or a plan from before the spare.
 */
export function spareText(p: BatchPlan): string | null {
  const t = p.target;
  const now = podsCounted(p);
  if (!t.order_by || now <= 0) return null;
  if (!orderByAhead(p))
    return t.out_first_now === undefined || t.out_first_now === null
      ? null
      : `Ordered now, the pods run out before it comes ${timesIn10(t.out_first_now)}. Each day later makes that more likely.`;
  if (t.order_at_pods === undefined || t.order_at_pods === null) return null;
  const counting = p.on_the_way.length > 0 ? ", counting the ones on the way" : "";
  const way = "That way the pods outlast the delivery 9 times in 10.";
  // Already down to that many (the day is an average): the count decides, not the day.
  if (now <= t.order_at_pods) return `Order it now: ${plural(now, "pod")} ${now === 1 ? "is" : "are"} left${counting}. ${way}`;
  return `Or sooner, when ${plural(t.order_at_pods, "pod")} ${t.order_at_pods === 1 ? "is" : "are"} left${counting} (${now} now). ${way}`;
}

export type RangeWords = {
  status: BatchRange["status"];
  rag: Rag;
  /** The status line, shown after its chip. */
  head: string;
  /** Short: the two choices, a sentence each, listed under "Choose one:". Null otherwise. */
  choices: [string, string] | null;
  /** The whole paragraph in one piece (RANGE.md section 3's words). */
  text: string;
};

/** What to order, by status: at_max and between (On track), at_min (Watch), short (Act now) with its two choices. */
export function rangeWords(p: BatchPlan, r: BatchRange): RangeWords {
  const n = p.target.batch_no;
  const { min: mn, max: mx, suggested: sg } = r;
  const X = rangePesos(mn.cost_cents);
  const Y = rangePesos(mx.cost_cents);
  const S = rangePesos(sg.cost_cents);
  const one = (head: string): RangeWords => ({ status: r.status, rag: r.rag, head, choices: null, text: head });
  if (r.status === "at_max")
    return one(`Order ${Y} (${boxKit(mx)}) for Batch ${n}: a whole batch. The fund pays it on pick-up 4 times in 5.`);
  if (r.status === "between")
    return one(
      `Order ${S} (${boxKit(sg)}) for Batch ${n}: the most the fund pays on pick-up 4 times in 5. The range is ${X} (${pcs(mn.pieces)}) to ${Y} (${pcs(mx.pieces)}).`,
    );
  if (r.status === "at_min")
    return one(
      `Order ${X} (${boxKit(mn)}) for Batch ${n}: the Minimum, and all the fund pays on pick-up 4 times in 5. Collect what's owed before the next order.`,
    );
  const odds = ownerMoneyOdds(r);
  const needed = ownerMoneyNeeded(r);
  // Owner money is a loan by default: paid back to the owner before any payout, unless the owner marks it kept in.
  const loan = "owner money ready on pick-up, paid back to the owner before any payout";
  const capital = "The owner can mark it kept in the shop instead.";
  if (sg.pieces > 0) {
    const head = `The fund pays ${S} (${boxKit(sg)}) on pick-up 4 times in 5. That is below the Minimum, ${X} (${pcs(mn.pieces)}).`;
    const by = sg.next_order_by ? `by ${deadlineText(sg.next_order_by)}` : "soon after";
    const a = `order ${S} and order Batch ${n + 1} ${by}`;
    const b = `order the Minimum with ${loan}: ${odds}`;
    return {
      status: r.status,
      rag: r.rag,
      head,
      choices: [`${a.charAt(0).toUpperCase()}${a.slice(1)}.`, `Or ${b}. ${needed} ${capital}`],
      text: `${head} Choose one: ${a}; or ${b}. ${needed} ${capital}`,
    };
  }
  return {
    status: r.status,
    rag: r.rag,
    head: `The fund can't pay for Batch ${n} on pick-up 4 times in 5. The Minimum is ${X} (${boxKit(mn)}).`,
    choices: [`Order it only with ${loan}: ${odds}. ${capital}`, "Or collect what's owed first."],
    text: `The fund can't pay for Batch ${n} on pick-up 4 times in 5. The Minimum is ${X} (${boxKit(mn)}): order it only with ${loan} (${odds}), or collect what's owed first.`,
  };
}

/**
 * The status box's chip: the status and what it rates, the Suggested against the range ("Act now: below the
 * Minimum", "Watch: the Minimum", "On track: in the range", "On track: a whole batch"). The chip by the order-by day
 * rates the timing, so the two can differ.
 */
export function rangeChipText(r: BatchRange): string {
  const what = { short: "below the Minimum", at_min: "the Minimum", between: "in the range", at_max: "a whole batch" }[r.status];
  const word = ragLabel(r.rag);
  return word ? `${word}: ${what}` : capFirst(what);
}

function capFirst(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export type RangeTile = { key: "min" | "suggested" | "max"; label: string; cents: number; meta: string[] };

/** The three tiles: Minimum ₱X (N pcs) · Suggested ₱S (p pods, d devices) · Maximum ₱Y (M pcs). */
export function rangeTiles(r: BatchRange): RangeTile[] {
  const sg = r.suggested;
  const kinds = [sg.pods > 0 ? plural(sg.pods, "pod") : "", sg.devices > 0 ? plural(sg.devices, "device") : ""].filter(Boolean);
  return [
    { key: "min", label: "Minimum", cents: wholePesosUp(r.min.cost_cents), meta: [pcs(r.min.pieces)] },
    {
      key: "suggested",
      label: "Suggested",
      cents: wholePesosUp(sg.cost_cents),
      meta: kinds.length ? kinds : ["nothing yet"],
    },
    { key: "max", label: "Maximum", cents: wholePesosUp(r.max.cost_cents), meta: [pcs(r.max.pieces)] },
  ];
}

/**
 * "about 3 of each flavour": the suggestion's pods over the pod flavours in the list to order (those with pieces to
 * order; a flavour with enough on the shelf isn't counted). Null when it says nothing.
 */
export function aboutEachFlavour(p: BatchPlan, r: BatchRange): string | null {
  const flavours = p.items.filter((i) => i.kind === "pod" && i.qty > 0).length;
  if (flavours < 2 || r.suggested.pods <= 0) return null;
  const k = Math.round(r.suggested.pods / flavours);
  return k >= 1 ? `about ${k} of each flavour` : null;
}

/** Under the tiles: "Suggested: about 3 of each flavour, if the supplier sells in sets." */
export function eachFlavourLine(p: BatchPlan, r: BatchRange): string | null {
  const each = aboutEachFlavour(p, r);
  return each ? `Suggested: ${each}, if the supplier sells in sets.` : null;
}

/** The two hint lines, for the Minimum and the Maximum. "N days later" when the gap is longer than a week. */
export function rangeHints(p: BatchPlan, r: BatchRange): { min: string; max: string } {
  const later = r.gap_days > 7 ? `${Math.round(r.gap_days)} days later` : "a week later";
  return {
    min: `Order less and the shelf is expected to run out before a batch ordered ${later} arrives. Even at the Minimum it runs out about 1 time in 2.`,
    max: `One batch plus a spare for a slow delivery or a busy week: it lasts until the next batch, ordered at the usual gap (about every ${daysText(p.delivery.rhythm_days)} days), about 4 times in 5. More is stock for the batch after.`,
  };
}

// ───────── The money to set aside for the batch the plan is for (Money → Money set aside for the next batch) ─────────

/** What to keep for the next batch: the batch the card plans, its Suggested and its Minimum (risk_report's reserve_for). */
export type ReserveFor = { batch_no: number; suggested_cents: number; min_cents: number };

/**
 * The line on Money's reserve card: set aside the Suggested, at least the Minimum. "Batch 5: Suggested ₱5,701, at
 * least ₱4,795"; when the fund pays less than the Minimum (short), the Minimum alone: "Batch 4: at least its Minimum,
 * ₱6,810"; at the Minimum: "Batch 5: ₱4,795, its Minimum and Suggested".
 */
export function reserveForText(f: ReserveFor): string {
  // Up to the whole peso: keeping the figure shown is never below the Minimum (or the Suggested).
  const S = rangePesos(f.suggested_cents);
  const M = rangePesos(f.min_cents);
  if (f.suggested_cents > f.min_cents) return `Batch ${f.batch_no}: Suggested ${S}, at least ${M}`;
  if (f.suggested_cents === f.min_cents) return `Batch ${f.batch_no}: ${M}, its Minimum and Suggested`;
  return `Batch ${f.batch_no}: at least its Minimum, ${M}`;
}

/**
 * What the reserve card's amount starts at, and its first quick amount: the Suggested, or the Minimum when the fund
 * pays less than that, up to the whole peso, as the line above it says ("Batch 4 Minimum", ₱6,810 for ₱6,809.50;
 * "Batch 5 Suggested", ₱6,308 for ₱6,307.75). Up, so the amount kept is never below the figure: Risks would call that
 * below the Minimum.
 */
export function reserveTarget(f: ReserveFor): { label: string; cents: number } {
  return f.suggested_cents >= f.min_cents
    ? { label: `Batch ${f.batch_no} Suggested`, cents: wholePesosUp(f.suggested_cents) }
    : { label: `Batch ${f.batch_no} Minimum`, cents: wholePesosUp(f.min_cents) };
}

/** Stock → Next batch, at its card. */
export const NEXT_BATCH_HREF = "/restock#next-batch";

/** Sales → Reports → Risks, its money section: the fund on pick-up. */
export const RISK_MONEY_HREF = "/sales/risk#money";

export type RangeLine = { key: RangeReason; text: string; link: { text: string; href: string } | null };

/** One line per reason, in the card's order (fund_below_min has none: the status line says it). */
export function rangeReasonLines(p: BatchPlan, r: BatchRange): RangeLine[] {
  const n = p.target.batch_no;
  const has = (k: RangeReason) => r.reasons.includes(k);
  const lines: RangeLine[] = [];
  if (has("two_on_the_way")) {
    // The batches still to pay that are due after this order is placed. One paid in full brings no second bill.
    const at = Date.parse(r.order_at);
    const now = Date.parse(p.run_at);
    const nos = p.on_the_way.filter((b) => b.owed_cents > 0 && (!b.due_at || Math.max(now, Date.parse(b.due_at)) > at)).map((b) => b.batch_no);
    const link = "Risks";
    // "due" on this card is a batch's arrival day, so this says "must be ordered" for the order-by day.
    const by = orderByAhead(p) && p.target.order_by ? ` (by ${deadlineText(p.target.order_by)})` : " (today)";
    if (nos.length > 0) lines.push({
      key: "two_on_the_way",
      text: `${batchList(nos)} ${nos.length === 1 ? "is" : "are"} still on the way when Batch ${n} must be ordered${by}: ${nos.length === 1 ? "two" : nos.length + 1} supplier bills close together (see ${link}).`,
      link: { text: link, href: RISK_MONEY_HREF },
    });
  }
  if (has("next_before_arrival") && r.status !== "short" && r.suggested.next_order_by)
    lines.push({
      key: "next_before_arrival",
      text: `Batch ${n + 1} would then be due by ${deadlineText(r.suggested.next_order_by)}, before Batch ${n} arrives.`,
      link: null,
    });
  if (has("devices_out"))
    lines.push({
      key: "devices_out",
      text: r.devices_out_since ? `No devices on the shelf since ${moment(r.devices_out_since)}.` : "No devices on the shelf.",
      link: null,
    });
  if (has("max_30_days")) lines.push({ key: "max_30_days", text: "The Maximum is cut to 30 days of sales.", link: null });
  if (has("floor_over_need"))
    lines.push({
      key: "floor_over_need",
      text: `Fees make orders under ${r.min.pieces} pieces poor value, more than one batch needs: order less often.`,
      link: null,
    });
  return lines;
}

/**
 * A figure that is then rounded up, to one decimal, or to two when one decimal would show a whole number that
 * isn't ("3.01 devices", rounded up to 4), or "just over 3" when two decimals would too.
 */
function upText(x: number) {
  const one = Math.round(x * 10) / 10;
  if (!Number.isInteger(one) || x <= one) return daysText(x);
  const two = x.toFixed(2);
  return Number(two) > one ? two : `just over ${one}`;
}

/** "How it's worked out" for the range: what is left at arrival, the minimum, the maximum, and the suggestion. */
function rangeHow(p: BatchPlan, r: BatchRange): { arrival: string; min: string; max: string; suggested: string } {
  const e = r.exact;
  const { min: mn, max: mx, suggested: sg } = r;
  const waiting = e.waiting_pods >= 0.05 ? `buyers waiting for about ${daysText(e.waiting_pods)} pods` : "no buyers waiting";
  const gap = r.gap_days > 7 ? `${Math.round(r.gap_days)} days` : "7 days";
  const floor =
    r.fee_floor_pieces !== null
      ? ` Never under ${pcs(r.fee_floor_pieces)}: the fees (${pesos(p.order.fee_fixed_cents)} a batch) make a smaller order poor value.`
      : "";
  const fees = `fees included (${pesos(p.order.fee_fixed_cents)} a batch + ${pesos(p.order.fee_per_piece_cents)} a piece)`;
  return {
    arrival: `When Batch ${p.target.batch_no} arrives (about ${formatManilaDate(r.arrives_about)}): ${daysText(e.left_pods)} pods and ${daysText(e.left_devices)} devices left, and ${waiting}.`,
    min: `Minimum: what sells in the ${gap} after it arrives, plus the buyers waiting, less what's left: ${upText(e.bridge_pods)} pods and ${upText(e.bridge_devices)} devices. Rounded up: ${mn.pods} + ${mn.devices} = ${pcs(mn.pieces)}, ${pesos(mn.cost_cents)}.${floor}`,
    max: `Maximum: what sells until the batch after it arrives, at the usual rhythm of an order every ${daysText(p.delivery.rhythm_days)} days, plus the buyers waiting and spare stock for a slow delivery or a busy week, less what's left: ${upText(e.need_pods)} pods and ${upText(e.need_devices)} devices. Rounded up: ${mx.pods} + ${mx.devices} = ${pcs(mx.pieces)}, ${pesos(mx.cost_cents)}. Never more than 30 days of sales.`,
    suggested: `Suggested: the most that money pays, ${fees}, never above the Maximum: ${sg.pods} + ${sg.devices} = ${pcs(sg.pieces)}, ${pesos(sg.cost_cents)} (goods ${pesos(sg.goods_cents)} + fees ${pesos(sg.fees_cents)}).`,
  };
}

/** "How it's worked out" for the order-by day: the spare, why it is needed, and the day without it. */
function spareHow(p: BatchPlan): string | null {
  const t = p.target;
  if (!t.order_by || t.order_at_pods === undefined || t.order_at_pods === null) return null;
  const { swing, days_seen: seen } = p.pace;
  const bursts =
    swing && seen
      ? ` Pods sell in bursts (their ups and downs from day to day are ${daysText(swing)} times what pure luck gives, over ${plural(seen, "day")} with pods on the shelf), so it keeps a spare.`
      : " Pods sell in bursts, so it keeps a spare.";
  const average = t.average_by
    ? ` On average they would last for a batch ordered by ${deadlineText(t.average_by)}, but then they run out first about 1 time in 2.`
    : "";
  return `Order by: the last day when the pods on the shelf${p.on_the_way.length > 0 ? " and on the way" : ""} outlast the delivery 9 times in 10.${bursts}${average}`;
}

/** Pods first, then devices; most to order first; then by name. */
export function sortedItems(p: BatchPlan): PlanItem[] {
  return [...p.items].sort(
    (a, b) => (a.kind === b.kind ? 0 : a.kind === "pod" ? -1 : 1) || b.qty - a.qty || a.product.localeCompare(b.product),
  );
}

/** The rows to order (qty > 0), in order. */
export function itemsToOrder(p: BatchPlan): PlanItem[] {
  return sortedItems(p).filter((i) => i.qty > 0);
}

/** The plan's rows with nothing to order: "Nothing to order for Strawberry (3 left): it has enough on the shelf for now."
 *  One that is sold out hasn't: "Left out of this order: Watermelon (0 left)." */
export function enoughText(p: BatchPlan): string | null {
  const rest = sortedItems(p).filter((i) => i.qty <= 0);
  const list = (rows: PlanItem[]) => {
    const names = rows.map((i) => `${i.product} (${i.on_hand} left)`);
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  };
  const has = rest.filter((i) => i.on_hand > 0);
  const out = rest.filter((i) => i.on_hand <= 0);
  const lines = [
    ...(out.length ? [`Left out of this order: ${list(out)}.`] : []),
    ...(has.length ? [`Nothing to order for ${list(has)}: ${has.length === 1 ? "it has" : "they have"} enough on the shelf for now.`] : []),
  ];
  return lines.length ? lines.join(" ") : null;
}

/** One row's meta line: "1 on the shelf" (devices say so). */
export function itemMeta(i: PlanItem) {
  return `${i.kind === "device" ? "Device · " : ""}${i.on_hand} on the shelf`;
}

/**
 * The order as plain text for a message to the supplier. batch_plan() names an item by its flavour ("Bubblegum") and
 * keeps its product line apart ("BLXCK Signature 88000"), so the rows go under their line: the supplier needs both.
 */
export function planOrderText(p: BatchPlan, shopName: string) {
  const byLine = new Map<string, PlanItem[]>();
  for (const i of itemsToOrder(p)) byLine.set(i.line, [...(byLine.get(i.line) ?? []), i]);
  return [
    `Order${shopName ? ` for ${shopName}` : ""}: Batch ${p.target.batch_no} (${formatManilaDate(p.run_at)})`,
    ...[...byLine].flatMap(([line, rows]) => [`${line}:`, ...rows.map((i) => `• ${i.product} × ${i.qty}`)]),
    `Total: ${p.order.pieces} pcs`,
  ].join("\n");
}

/** product id → pieces, to start Order stock (?plan=1) at the plan's quantities. */
export function planPrefill(p: BatchPlan): Map<string, number> {
  return new Map(p.items.filter((i) => i.qty > 0).map((i) => [i.product_id, i.qty]));
}

/** Order stock ?plan=1: the line above the form. Below the Minimum it says what to add to order the Minimum instead. */
export function prefillNote(p: BatchPlan, matched: number) {
  const missing = itemsToOrder(p).length - matched;
  const parts = [
    `Started from the Next batch plan for Batch ${p.target.batch_no}: ${plural(p.order.pieces, "piece")}, about ${rangePesos(p.order.cost_cents)} with fees.`,
  ];
  const r = p.range;
  if (r && r.min.pieces > p.order.pieces) {
    const add = { pods: Math.max(0, r.min.pods - p.order.pods), devices: Math.max(0, r.min.devices - p.order.devices) };
    parts.push(
      `The Minimum is ${plural(r.min.pieces, "piece")}, about ${rangePesos(r.min.cost_cents)}: to order it, add ${podsDevices(add, " and ")}.`,
    );
  }
  parts.push("Change any number before you save.");
  if (missing > 0)
    parts.push(
      `${plural(missing, "product")} of the plan ${missing === 1 ? "isn't" : "aren't"} in the list: add ${missing === 1 ? "it" : "them"} by hand.`,
    );
  return parts.join(" ");
}

/** "Plan one batch at a time until Batch 7 has sold out: 2 of 7 sold out, 1 of 5 deliveries measured, 0 of 4 order gaps." */
export function switchText(p: BatchPlan): string {
  const s = p.rule.switch;
  if (s.met || p.rule.kind === "pace")
    return `Enough history to plan by pace: ${s.sold_out_batches} batches sold out, ${s.measured_deliveries} deliveries measured, ${s.order_gaps} order gaps.`;
  return `Plan one batch at a time until Batch ${s.need_sold_out} has sold out: ${s.sold_out_batches} of ${s.need_sold_out} sold out, ${s.measured_deliveries} of ${s.need_deliveries} deliveries measured, ${s.order_gaps} of ${s.need_gaps} order gaps.`;
}

/** The pace-based plan's title: "Pace-based plan (used after Batch 7 has sold out)". */
export function paceRuleTitle(p: BatchPlan | null) {
  return `Pace-based plan (used after Batch ${p?.rule.switch.need_sold_out ?? 7} has sold out)`;
}

/** The pace-based plan's tag: still "not used yet" until the switch is met. */
export function paceRuleTag(p: BatchPlan | null) {
  return p && (p.rule.switch.met || p.rule.kind === "pace") ? "ready to use" : "not used yet";
}

/**
 * "How it's worked out": one plain line each for pace, delivery, the range (what is left at arrival, the minimum, the
 * maximum) or one batch's need, the money cap, the suggestion, what comes next and the switch.
 */
export function howItsWorkedOut(p: BatchPlan): string[] {
  const lines: string[] = [];
  const cb = p.current_batch;
  const r = p.range;
  const pace = `Pace: pods ${oneDecimal(p.pace.pods)} a day, devices ${oneDecimal(p.pace.devices)} a day`;
  lines.push(
    p.pace.guess || !cb
      ? `${pace}, a first guess from the sales so far.`
      : `${pace}, from Batch ${cb.batch_no}'s ${daysText(cb.days_on_shelf)} days on the shelf, leaned on the batches before it.`,
  );
  const d = p.delivery;
  lines.push(
    `Delivery: about ${daysText(d.lead_days)} days from order to shelf (${daysText(d.lo_days)} to ${daysText(d.hi_days)}; ${
      d.measured === 0 ? "a starting guess, none measured yet" : `${d.measured} measured`
    }). You order about every ${daysText(d.rhythm_days)} days.`,
  );
  const spare = spareHow(p);
  if (spare) lines.push(spare);
  const how = r ? rangeHow(p, r) : null;
  if (how) lines.push(how.arrival, how.min, how.max);
  else
    lines.push(
      `One batch needs ${Math.round(p.need.pieces)} pieces (${podsDevices({ pods: Math.round(p.need.pods), devices: Math.round(p.need.devices) })}), about ${rangePesos(p.need.cost_cents)}: enough to last until the batch after it arrives, with some spare.`,
    );
  const m = p.money;
  if (m.p20_cents !== null || m.cap_cents !== null) {
    const window =
      m.pickup_from && m.pickup_to
        ? m.pickup_from === m.pickup_to
          ? ` (${formatManilaDate(m.pickup_from)})`
          : ` (${formatManilaDate(m.pickup_from)} to ${formatManilaDate(m.pickup_to)})`
        : "";
    const after = m.due_first_cents > 0 ? `, after paying ${pesos(m.due_first_cents)} still owed on the batch on the way` : "";
    const money = `Money: 4 times in 5 the fund has at least ${pesos(m.p20_cents ?? m.cap_cents, 0)} on pick-up day${window}${after}. The odds are the average of a slow, a usual and a fast week.`;
    if (how) {
      lines.push(money);
      const short = m.p_short !== null ? ` At that cost the fund is short on pick-up ${Math.round(m.p_short * 100)}% of the time.` : "";
      lines.push(`${how.suggested}${short}`);
    } else {
      const short = m.p_short !== null ? ` At ${pesos(p.order.cost_cents)} the fund is short on pick-up ${Math.round(m.p_short * 100)}% of the time.` : "";
      lines.push(
        `${money} The order is the most that fits, fees included (${pesos(p.order.fee_fixed_cents)} a batch + ${pesos(p.order.fee_per_piece_cents)} a piece).${short}`,
      );
    }
  } else if (how) lines.push(how.suggested);
  if (!r && p.target.arrives_about && p.order.pieces > 0)
    lines.push(
      `Ordered ${orderByAhead(p) && p.target.order_by ? `by ${deadlineText(p.target.order_by)}` : "today"}, Batch ${p.target.batch_no} arrives about ${formatManilaDate(p.target.arrives_about)}.`,
    );
  const nx = p.next;
  const both = p.on_the_way.length > 0 ? [p.on_the_way[p.on_the_way.length - 1].batch_no, p.target.batch_no] : [p.target.batch_no, p.target.batch_no + 1];
  const nextParts: string[] = [];
  if (nx.order_by) nextParts.push(`Order Batch ${p.target.batch_no + 1} by about ${deadlineText(nx.order_by)}.`);
  if (nx.both_paid_by && nx.both_paid_p !== null)
    nextParts.push(`The fund should have the money for ${batchList(both)} by about ${formatManilaDate(nx.both_paid_by)}, ${timesIn10(nx.both_paid_p).replace(/^about /, "")}.`);
  if (nextParts.length) lines.push(`Next: ${nextParts.join(" ")}`);
  lines.push(switchText(p));
  const s = p.rule.switch;
  if (!s.met && s.spread_pct !== null)
    lines.push(`Sales speed still varies a lot from batch to batch (±${Math.round(s.spread_pct)}%); planning by pace needs it within ±${s.need_spread_pct}%.`);
  return lines;
}
