// Owner: package P8 (types from the build design, section 2; the database's batch_plan() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import { pesos } from "./format";
import type { Rag } from "./report-status";
import { formatManilaDate, formatManilaTime, manilaToday } from "./time";
export type { Rag } from "./report-status";

export type BatchPlan = {
  run_at: string; today: string;
  rule: { kind: "per_batch" | "pace"; reason: string | null;
    switch: { sold_out_batches: number; need_sold_out: 7; measured_deliveries: number; need_deliveries: 5;
      order_gaps: number; need_gaps: 4; spread_pct: number | null; need_spread_pct: 25; met: boolean; about: string | null } };
  current_batch: { batch_id: string; batch_no: number; arrived_at: string; days_on_shelf: number } | null;
  pace: { pods: number; devices: number; pods_history: number | null; waiting_buyers: number; new_buyers_a_day: number | null; guess: boolean };
  delivery: { lead_days: number; lead_sd: number; lo_days: number; hi_days: number; measured: number; guess: boolean; rhythm_days: number };
  on_hand: { pods: number; devices: number };
  on_the_way: { batch_id: string; batch_no: number; pods: number; devices: number; cost_cents: number; owed_cents: number;
    ordered_on: string | null; due_at: string | null; days_past_due: number }[];
  empty_at: string | null;                       // pods run out at the steady pace (on-the-way pieces counted from their arrival)
  target: { batch_no: number; order_by: string | null; order_by_status: Rag; arrives_about: string | null };
  need: { pods: number; devices: number; pieces: number; cost_cents: number };
  money: { cap_cents: number | null; mean_cents: number | null; p5_cents: number | null; p20_cents: number | null;
    p_short: number | null; due_first_cents: number; pickup_from: string | null; pickup_to: string | null };
  order: { pods: number; devices: number; pieces: number; goods_cents: number; fees_cents: number; cost_cents: number;
    capped: boolean; fee_fixed_cents: number; fee_per_piece_cents: number };
  items: { product_id: string; product: string; line: string; kind: "pod" | "device"; qty: number; on_hand: number; unit_cost_cents: number | null }[];
  next: { order_by: string | null; both_paid_by: string | null; both_paid_p: number | null };
};

// ───────── Figures and sentences for the Next batch card (Restock → Reorder) and Order stock ?plan=1 ─────────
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

/** Days to one decimal, without a trailing ".0": "7", "12.5". */
export function daysText(x: number) {
  return String(Math.round(x * 10) / 10);
}

/** "about ₱5,472": whole pesos. */
export function aboutPesos(cents: number) {
  return pesos(cents, 0);
}

/** "Batches 4 and 5", "Batches 4, 5 and 6". */
function batchList(nos: number[]) {
  if (nos.length === 1) return `Batch ${nos[0]}`;
  return `Batches ${nos.slice(0, -1).join(", ")} and ${nos[nos.length - 1]}`;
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

/** The answer line at the top of the card. */
export function planAnswer(p: BatchPlan): string {
  if (!p.current_batch) return "No batch on the shelf yet: the plan starts once a batch has arrived and sold.";
  const t = p.target.batch_no;
  const lead = onTheWayLine(p);
  const ahead = orderByAhead(p);
  const day = p.target.order_by ? formatManilaDate(p.target.order_by) : null;
  const was = !ahead && day ? ` Its order-by day was ${day}.` : "";
  if (p.order.pieces === 0) {
    const when = ahead && day ? ` Its order-by day is ${day}.` : was;
    return [lead, `The fund can't pay for Batch ${t} yet.${when}`].filter(Boolean).join(" ");
  }
  const when = ahead && day ? `by ${day}` : "today";
  const o = p.order;
  if (p.on_the_way.length > 0)
    return `${lead} Order Batch ${t} ${when}: about ${plural(o.pieces, "piece")}, ${aboutPesos(o.cost_cents)}.${was}`;
  return `Order Batch ${t} ${when}: ${plural(o.pieces, "piece")}, about ${aboutPesos(o.cost_cents)} (${podsDevices(o)}).${was}`;
}

/** The Order by tile: the day, how far it is, and its status (worked out in the database). */
export function orderByTile(p: BatchPlan): { value: string; meta: string } {
  const ob = p.target.order_by;
  if (!ob) return { value: "–", meta: "no order-by day yet" };
  const n = daysFromPlanDay(p, ob);
  const value = formatManilaDate(ob);
  if (!orderByAhead(p)) return { value, meta: n === 0 ? `passed at ${formatManilaTime(ob)}` : `passed ${plural(-n, "day")} ago` };
  if (n === 0) return { value, meta: `today, ${formatManilaTime(ob)}` };
  if (n === 1) return { value, meta: `tomorrow, ${formatManilaTime(ob)}` };
  return { value, meta: `in ${plural(n, "day")}` };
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

/** When the money cap cut the order: how much of one batch it pays for, and what to do. */
export function cappedText(p: BatchPlan): string | null {
  if (!p.order.capped || !p.current_batch) return null;
  const need = Math.round(p.need.pieces);
  if (need <= p.order.pieces) return null;
  return `The fund can pay for ${p.order.pieces} of the ${need} pieces one batch needs. Collect what's owed or ask to pay on pick-up to order more.`;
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

/** "Enough on the shelf for now: BLXCK Signature Strawberry (3 left)." for the plan's rows with nothing to order. */
export function enoughText(p: BatchPlan): string | null {
  const rest = sortedItems(p).filter((i) => i.qty <= 0);
  if (rest.length === 0) return null;
  const names = rest.map((i) => `${i.product} (${i.on_hand} left)`);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `Nothing to order for ${list}: ${rest.length === 1 ? "it has" : "they have"} enough on the shelf for now.`;
}

/** One row's meta line: "1 on the shelf" (devices say so). */
export function itemMeta(i: PlanItem) {
  return `${i.kind === "device" ? "Device · " : ""}${i.on_hand} on the shelf`;
}

/** The order as plain text for a message to the supplier. */
export function planOrderText(p: BatchPlan, shopName: string) {
  const rows = itemsToOrder(p);
  return [
    `Order${shopName ? ` for ${shopName}` : ""}: Batch ${p.target.batch_no} (${formatManilaDate(p.run_at)})`,
    ...rows.map((i) => `• ${i.product} × ${i.qty}`),
    `Total: ${p.order.pieces} pcs`,
  ].join("\n");
}

/** product id → pieces, to start Order stock (?plan=1) at the plan's quantities. */
export function planPrefill(p: BatchPlan): Map<string, number> {
  return new Map(p.items.filter((i) => i.qty > 0).map((i) => [i.product_id, i.qty]));
}

/** Order stock ?plan=1: the line above the form. */
export function prefillNote(p: BatchPlan, matched: number) {
  const missing = itemsToOrder(p).length - matched;
  const base = `Started from the Next batch plan for Batch ${p.target.batch_no}: ${plural(p.order.pieces, "piece")}, about ${aboutPesos(p.order.cost_cents)} with fees. Change any number before you save.`;
  return missing > 0 ? `${base} ${plural(missing, "product")} of the plan ${missing === 1 ? "isn't" : "aren't"} in the list: add ${missing === 1 ? "it" : "them"} by hand.` : base;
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

/** "How it's worked out": one plain line each for pace, delivery, one batch's need, the money cap, what comes next and the switch. */
export function howItsWorkedOut(p: BatchPlan): string[] {
  const lines: string[] = [];
  const cb = p.current_batch;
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
  lines.push(
    `One batch needs ${Math.round(p.need.pieces)} pieces (${podsDevices({ pods: Math.round(p.need.pods), devices: Math.round(p.need.devices) })}), about ${aboutPesos(p.need.cost_cents)}: enough to last until the batch after it arrives, with some spare.`,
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
    const short = m.p_short !== null ? ` At ${pesos(p.order.cost_cents)} the fund is short on pick-up ${Math.round(m.p_short * 100)}% of the time.` : "";
    lines.push(
      `Money: 4 times in 5 the fund has at least ${pesos(m.p20_cents ?? m.cap_cents, 0)} on pick-up day${window}${after}. The order is the most that fits, fees included (${pesos(p.order.fee_fixed_cents)} a batch + ${pesos(p.order.fee_per_piece_cents)} a piece).${short}`,
    );
  }
  if (p.target.arrives_about && p.order.pieces > 0)
    lines.push(`Ordered ${orderByAhead(p) && p.target.order_by ? `by ${formatManilaDate(p.target.order_by)}` : "today"}, Batch ${p.target.batch_no} arrives about ${formatManilaDate(p.target.arrives_about)}.`);
  const nx = p.next;
  const both = p.on_the_way.length > 0 ? [p.on_the_way[p.on_the_way.length - 1].batch_no, p.target.batch_no] : [p.target.batch_no, p.target.batch_no + 1];
  const nextParts: string[] = [];
  if (nx.order_by) nextParts.push(`Order Batch ${p.target.batch_no + 1} by about ${formatManilaDate(nx.order_by)}.`);
  if (nx.both_paid_by && nx.both_paid_p !== null)
    nextParts.push(`The fund should have the money for ${batchList(both)} by about ${formatManilaDate(nx.both_paid_by)}, ${Math.round(nx.both_paid_p * 10)} times in 10.`);
  if (nextParts.length) lines.push(`Next: ${nextParts.join(" ")}`);
  lines.push(switchText(p));
  const s = p.rule.switch;
  if (!s.met && s.spread_pct !== null)
    lines.push(`Sales speed still varies a lot from batch to batch (±${Math.round(s.spread_pct)}%); planning by pace needs it within ±${s.need_spread_pct}%.`);
  return lines;
}
