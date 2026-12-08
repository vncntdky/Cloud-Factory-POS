// Owner: package P6 (types from the build design, section 2; risk_report() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Rag } from "./report-status";
import type { PartsRow } from "@/components/report/PartsBars";
import { pesos } from "./format";
import { deadlineText, deadlineWhen, formatManilaDate, manilaParts } from "./time";
export type { Rag } from "./report-status";

export type RiskId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7";
export type RiskRow = { id: RiskId; rank: number; likelihood: number; likelihood_from: "records" | "assumed" | "owner";
  impact_cents: number; expected_cents: number; status: Rag;
  facts: Record<string, number | string | boolean | null>;   // the numbers each sentence uses, e.g. R1 {empty_at, arrival_at, days, empty_day_cents, delay_day_cents}
  reviewed: { at: string; likelihood_pct: number; note: string | null } | null };
export type RiskReport = {
  run_at: string; today: string; empty_day_cents: number | null;
  register: RiskRow[]; total_expected_cents: number; review: { last_at: string | null; due: boolean };
  next_batch: null | { source: "on_the_way" | "plan"; batch_no: number; cost_cents: number; fund_now_cents: number;
    short_at_order_cents: number; wait_days_at_order: number | null; wait_cost_at_order_cents: number | null; terms: "unknown";
    pickup: { from: string; to: string; mean_cents: number; p5_cents: number; p20_cents: number; p50_cents: number;
      p_short: number; e_short_cents: number; wait_days: number; wait_cost_cents: number };
    what_if: { fast_delivery_p_short: number; slow_collections_p_short: number };
    status: { at_order: Rag; pickup: Rag; wait: Rag } };
  credit: { paid_count: number; guess: boolean; usual_days: number; late_after: number; very_late_after: number;
    owed_cents: number; owed_sales: number; owed_buyers: number; usual_cents: number; late_cents: number; very_late_cents: number;
    late_sales: number; very_late_sales: number; oldest_days: number; days_of_sales: number | null;
    credit_share_7d: number | null; credit_share_30d: number | null; credit_share_to_date: number | null;
    top_buyer_share: number | null; top3_share: number | null; buyers_equivalent: number | null;
    pd: { usual: number; late: number; very_late: number }; expected_bad_debt_cents: number;
    status: { buckets: Rag; days_of_sales: Rag; credit_share: Rag; concentration: Rag; bad_debt: Rag } };
  stock: { pods_on_hand: number; pace: number | null; days_left: number | null; empty_at: string | null;
    order_by: string | null; order_by_status: Rag;
    if_ordered_now: null | { empty_days: number; cents: number; spread_empty_days: number; spread_cents: number };
    delay_day_cents: number | null;
    late_batches: { batch_no: number; due_at: string; days_past_due: number; status: Rag }[] };
  payout: { safe_cents: number; hold_cents: number; suggested_cents: number; running_costs_month_cents: number;
    running_costs_guess: boolean; reserve_cents: number; next_batch_cents: number | null;
    // The batch Restock → Next batch plans (with a batch on the way, the one after it): its Suggested and Minimum.
    // Null when the plan has no range. status.reserve: red below the Minimum, amber below the Suggested, else green.
    reserve_for: { batch_no: number; suggested_cents: number; min_cents: number } | null;
    last_release: { cents: number; on: string } | null; status: { suggested: Rag; reserve: Rag };
    // Owed to the owner (20261208000000; absent in older reports): payouts wait until it is ₱0.
    owed_owner_cents?: number; can_pay_back_cents?: number; reserve_due?: boolean };
  concentration: { suppliers: number; top_supplier_share: number | null; lines_on_shelf: number; lines: string[];
    week_without_delivery_cents: number | null; status: { supplier: Rag; lines: Rag } };
  tax: { rate_bp: number; confirmed: boolean; at_3pct_to_date_cents: number; at_3pct_month_cents: number; status: Rag };
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The Risk page's figures and sentences (Sales → Finance → Risk). Pure: everything comes from the report, and
// "now" is the report's run_at, so the page reads the same however long it stays open. Statuses come from SQL.
//
// `facts` is free-form per risk. The page reads only these keys, each optional (it falls back to the typed blocks):
//   R1 arrival_at (ISO moment the next batch comes if ordered now / is due), days (empty days)
//   R4 usual_days, fastest_days, slowest_days (the delivery triangle)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The likelihoods the owner can pick at the Monday review. */
export const LIKELIHOOD_CHOICES = [0, 5, 10, 20, 25, 50, 75, 100];

/** The risks whose likelihood the owner sets (the database refuses the others). */
export const OWNER_SET: RiskId[] = ["R3", "R5", "R6"];

// ───────── Formatting ─────────

/** 0.6 → "60%", 0.2362 → "23.6%", 0.0223 → "2.2%". "–" when unknown. */
export function pct(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return "–";
  const v = Math.round(Number(x) * 1000) / 10;
  return `${Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)}%`;
}

/** Whole pesos: ₱1,305. */
export function peso0(cents: number | null | undefined): string {
  return pesos(cents ?? null, 0);
}

/** "4.3 days", "1.0 day". */
export function days(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(Number(x))) return "–";
  const s = Math.max(0, Number(x)).toFixed(1);
  return `${s} ${s === "1.0" ? "day" : "days"}`;
}

/** "Sat 5 Dec 01:12" in Manila. */
export function moment(iso: string | null | undefined): string {
  if (!iso) return "";
  return `${formatManilaDate(iso)} ${manilaParts(iso).time}`;
}

/** "Sat 28 Nov" from a moment or a "YYYY-MM-DD" day. */
export function dayOf(iso: string | null | undefined): string {
  return iso ? formatManilaDate(iso) : "";
}

/** Days from a to b (b later = positive). */
export function daysBetween(a: string, b: string): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000;
}

/** "R3", "R3 and R5", "R3, R5 and R6". */
export function listing(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function num(f: RiskRow["facts"] | undefined, key: string): number | null {
  const v = f?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function str(f: RiskRow["facts"] | undefined, key: string): string | null {
  const v = f?.[key];
  return typeof v === "string" && v !== "" ? v : null;
}
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// ───────── The next batch ─────────

/** "Batch 4", or "the next batch" when there is none to plan or pay for. */
export function batchName(r: RiskReport, capital = false): string {
  if (r.next_batch) return `Batch ${r.next_batch.batch_no}`;
  return capital ? "The next batch" : "the next batch";
}

/** ₱ an empty day: the delay cost the report gives, else the empty-day figure. */
function emptyDay(r: RiskReport): number | null {
  return r.stock.delay_day_cents ?? r.empty_day_cents;
}

/** Days an impact in pesos stands for, at ₱ an empty day. */
function asDays(r: RiskReport, cents: number): number | null {
  const d = r.empty_day_cents;
  return d && d > 0 ? cents / d : null;
}

/** The order-by moment has passed (or there is none) and nothing is on the way: order today. */
function orderOverdue(r: RiskReport): boolean {
  if (r.next_batch?.source === "on_the_way") return false;
  return !r.stock.order_by || daysBetween(r.stock.order_by, r.run_at) >= 0;
}

// ───────── The register ─────────

export function riskTitle(id: RiskId, r: RiskReport): string {
  const b = batchName(r);
  switch (id) {
    case "R1":
      return `Shelf empties before ${b} arrives`;
    case "R2":
      return r.next_batch ? `Fund short on ${b}'s pick-up` : "Fund short on the next pick-up";
    case "R3":
      return "Percentage tax due at 3%";
    case "R4":
      return "Supplier slower than the usual delivery";
    case "R5":
      return "Supplier can't supply for a week";
    case "R6":
      return "A payout leaves the next order short";
    case "R7":
      return "Bad debt on what buyers owe";
  }
}

/** "60% × ₱478 = about ₱287". */
export function riskMath(row: RiskRow): string {
  // One more decimal on the likelihood when the rounded one wouldn't multiply out to the pesos shown (2.23% × ₱9,950 =
  // about ₱222, where 2.2% would give ₱219).
  const shown = (x: number) => Math.round(x * 1000) / 1000;
  const off = Math.abs(Math.round((shown(row.likelihood) * row.impact_cents) / 100) - Math.round(row.expected_cents / 100)) >= 1;
  const like = off && row.likelihood < 1 ? `${(Math.round(row.likelihood * 10000) / 100).toFixed(2)}%` : pct(row.likelihood);
  return `${like} × ${peso0(row.impact_cents)} = about ${peso0(row.expected_cents)}`;
}

/** The plain sentence behind a row's likelihood and pesos. */
export function riskBasis(row: RiskRow, r: RiskReport): string {
  const b = batchName(r);
  const B = batchName(r, true);
  const perDay = r.empty_day_cents;
  const perDayText = perDay !== null ? `${peso0(perDay)} an empty day` : "";
  switch (row.id) {
    case "R1": {
      const s = r.stock;
      const out: string[] = [];
      if (s.pods_on_hand <= 0) out.push("No pods on the shelf now.");
      else if (s.pace !== null && s.days_left !== null && s.empty_at)
        out.push(
          `${s.pods_on_hand} pods at about ${s.pace.toFixed(1)} a day last about ${days(s.days_left)}, to about ${moment(s.empty_at)}.`,
        );
      const arrival = str(row.facts, "arrival_at");
      const gap = num(row.facts, "days") ?? asDays(r, row.impact_cents);
      const lead =
        r.next_batch?.source === "on_the_way"
          ? `${B} is on the way${arrival ? `, due about ${moment(arrival)}` : ""}.`
          : `Ordered now, ${b} comes ${arrival ? `about ${moment(arrival)}` : "after the usual delivery"}.`;
      if (gap === null) out.push(lead);
      else if (gap > 0) out.push(`${lead} The shelf is empty about ${days(gap)} before it comes${perDay !== null ? `, at ${perDayText}` : ""}.`);
      else out.push(`${lead} It should come before the shelf empties.`);
      if (row.likelihood > 0 && row.likelihood < 1) out.push(`It comes too late ${pct(row.likelihood)} of the time, given how long deliveries take.`);
      return out.join(" ");
    }
    case "R2": {
      const nb = r.next_batch;
      if (!nb) return "No batch to pay for yet.";
      const k = nb.pickup;
      const wait = asDays(r, row.impact_cents);
      return (
        `Paid on pick-up (between ${dayOf(k.from)} and ${dayOf(k.to)}), the fund holds about ${peso0(k.mean_cents)} on average, ` +
        `but ${pct(k.p_short)} of the time less than ${b}'s ${peso0(nb.cost_cents)}.` +
        (wait !== null && wait > 0 ? ` Then the order waits about ${days(wait)} for the money, at ${perDayText}.` : "")
      );
    }
    case "R3": {
      const t = r.tax;
      if (t.rate_bp > 0) return `The tax rate is set at ${t.rate_bp / 100}%, so the tax is already counted and set aside.`;
      return (
        `The tax rate is set to 0% until the accountant confirms it. At 3%: ${peso0(t.at_3pct_to_date_cents)} on net sales so far, ` +
        `then about ${peso0(t.at_3pct_month_cents)} a month.`
      );
    }
    case "R4": {
      const usual = num(row.facts, "usual_days");
      const lo = num(row.facts, "fastest_days");
      const hi = num(row.facts, "slowest_days");
      const late = asDays(r, row.impact_cents);
      const range = usual !== null && lo !== null && hi !== null ? `Deliveries take ${lo} to ${hi} days, usually ${usual}. ` : "";
      return (
        `${range}Later than the usual delivery ${pct(row.likelihood)} of the time` +
        (late !== null && late > 0 ? `, by about ${days(late)} when it is, at ${perDayText}.` : ".")
      );
    }
    case "R5": {
      const c = r.concentration;
      const who = c.suppliers <= 0 ? "No supplier on record" : c.suppliers === 1 ? "One supplier" : `${c.suppliers} suppliers`;
      const lines = c.lines_on_shelf === 1 ? "one product line" : `${c.lines_on_shelf} product lines`;
      return `${who} and ${lines} on the shelf. A week with no delivery: 7 empty days${perDay !== null ? ` at about ${peso0(perDay)}` : ""} = about ${peso0(row.impact_cents)}.`;
    }
    case "R6": {
      const lr = r.payout.last_release;
      return (
        `If a payout takes money the next order needs, the order is short. ${peso0(row.impact_cents)} is what ${b} is short if paid at order` +
        (lr ? `; the last payout was ${peso0(lr.cents)} on ${dayOf(lr.on)}.` : ".")
      );
    }
    case "R7": {
      const c = r.credit;
      if (c.owed_cents <= 0) return "Nobody owes anything now.";
      return (
        `Of ${peso0(c.owed_cents)} owed, about ${peso0(c.expected_bad_debt_cents)} may never come in: ${pct(c.pd.usual)} of Usual ` +
        `balances, ${pct(c.pd.late)} of Late and ${pct(c.pd.very_late)} of Very late ones, from how past sales were paid.`
      );
    }
  }
}

/** What to do about a row this week (none while it is on track). A manager is told to ask the owner where only the
 *  owner can act (the tax rate). */
export function riskAction(row: RiskRow, r: RiskReport, isOwner = true): string | null {
  if (row.status !== "amber" && row.status !== "red") return null;
  const b = batchName(r);
  switch (row.id) {
    case "R1":
      if (r.next_batch?.source === "on_the_way") return `Ask the supplier for ${b}'s pick-up day.`;
      if (orderOverdue(r))
        return `Record the ${b} order today.${emptyDay(r) !== null ? ` Each day's delay adds about ${peso0(emptyDay(r))}.` : ""}`;
      return `Order ${b} by ${r.stock.order_by ? deadlineText(r.stock.order_by) : "its order-by day"}.`;
    case "R2":
      return `Ask to pay on pick-up, chase what buyers owe, and hold payouts until ${b} is paid.`;
    case "R3":
      return isOwner ? "Ask the accountant, then set the tax rate in Finance settings." : "Ask the accountant, then ask the owner to set the tax rate.";
    case "R4":
      return "Ask for the pick-up day when you order, and record the order's day and time.";
    case "R5":
      return "Ask the supplier about stock for the next batch, and find a backup supplier.";
    case "R6":
      return "Pay out no more than the suggested payout below. Right after each order is recorded, set the reserve for the next batch: its Suggested on Restock → Next batch, at least its Minimum.";
    case "R7": {
      const c = r.credit;
      if (c.very_late_cents > 0) return `Chase the Very late ${peso0(c.very_late_cents)} first.`;
      if (c.late_cents > 0) return `Chase the Late ${peso0(c.late_cents)} first.`;
      return `Chase each balance once it passes ${c.late_after} days.`;
    }
  }
}

/** Where a row's likelihood comes from: the records, the owner, or a stated guess until the owner sets it. */
export function riskSource(row: RiskRow, isOwner: boolean): string {
  if (row.likelihood_from === "records") return "Worked out from the records.";
  if (row.likelihood_from === "owner")
    return `${isOwner ? "Set by you" : "Set by the owner"}${row.reviewed ? ` on ${dayOf(row.reviewed.at)}` : ""}.`;
  const last = row.reviewed ? ` Last set: ${dayOf(row.reviewed.at)}, ${row.reviewed.likelihood_pct}%.` : "";
  return `Assumed until ${isOwner ? "you set" : "the owner sets"} it.${last}`;
}

/** The owner can set this row's likelihood (R3, R5, R6). */
export function ownerSets(row: RiskRow): boolean {
  return row.likelihood_from !== "records" && OWNER_SET.includes(row.id);
}

/** The likelihood now, in whole percent, for the review form. */
export function likelihoodPct(row: RiskRow): number {
  return Math.round(row.likelihood * 100);
}

/** The review form's choices, with the current figure kept when it isn't one of them. */
export function likelihoodOptions(current: number): number[] {
  const all = LIKELIHOOD_CHOICES.includes(current) ? LIKELIHOOD_CHOICES : [...LIKELIHOOD_CHOICES, current];
  return [...all].sort((a, b) => a - b);
}

/** The rows the owner hasn't set in the last 7 days (the Monday review). */
export function reviewDueIds(r: RiskReport): RiskId[] {
  const due = r.register
    .filter((x) => ownerSets(x) && (!x.reviewed || daysBetween(x.reviewed.at, r.run_at) > 7))
    .map((x) => x.id)
    .sort();
  return due.length > 0 || !r.review.due ? due : [...OWNER_SET];
}

/** The amber notice while the weekly review is due. */
export function reviewDueText(r: RiskReport): string | null {
  if (!r.review.due) return null;
  return `Not reviewed this week. Owner: set ${listing(reviewDueIds(r))} at the Monday review.`;
}

/** After saving a likelihood (?reviewed=R5). */
export function reviewedText(r: RiskReport, id: RiskId): { title: string; text: string } {
  const row = r.register.find((x) => x.id === id);
  const name = `${id}, ${riskTitle(id, r)}`;
  if (row?.likelihood_from === "owner" && row.reviewed)
    return { title: `Saved: ${name}.`, text: `It now counts as ${row.reviewed.likelihood_pct}% likely; its expected loss and rank use your figure.` };
  return { title: `Saved: ${name}.`, text: "Its expected loss and rank use your figure from now on." };
}

// ───────── The answer line ─────────

/** The first sentence on the page, from the top row of the register. */
export function answer(r: RiskReport, isOwner = true): { rag: Rag; text: string } {
  const top = r.register[0];
  if (!top) return { rag: null, text: "Nothing to weigh up yet: risks are worked out once the shop has sold from a batch." };
  if (top.status === "green" || top.status === null || top.expected_cents <= 0)
    return { rag: "green", text: `No risk needs action now. Expected loss, all risks: about ${peso0(r.total_expected_cents)}.` };
  const b = batchName(r);
  const delay = emptyDay(r);
  if (top.id === "R1") {
    if (r.next_batch?.source === "on_the_way") {
      const gap = num(top.facts, "days") ?? asDays(r, top.impact_cents);
      return {
        rag: top.status,
        text: `Top risk: the shelf may empty before ${b} arrives${gap !== null && gap > 0 ? `, about ${days(gap)} (about ${peso0(top.impact_cents)})` : ""}. Ask the supplier for the pick-up day.`,
      };
    }
    if (orderOverdue(r))
      return {
        rag: top.status,
        text:
          `Top risk: ${b} isn't ordered${r.stock.order_by ? `, and its order-by day was ${deadlineText(r.stock.order_by)}` : ""}.` +
          ` Order today${delay !== null ? `: each day's delay costs about ${peso0(delay)}` : ""}.`,
      };
    return {
      rag: top.status,
      text: `Top risk: the shelf may empty before ${b} arrives. Order it by ${r.stock.order_by ? deadlineText(r.stock.order_by) : "its order-by day"}.`,
    };
  }
  const action = riskAction(top, r, isOwner);
  return {
    rag: top.status,
    text: `Top risk: ${lowerFirst(riskTitle(top.id, r))}, about ${peso0(top.expected_cents)} expected.${action ? ` ${action}` : ""}`,
  };
}

/** "As of Mon 30 Nov 18:45". */
export function asOf(r: RiskReport): string {
  return `As of ${moment(r.run_at)}`;
}

// ───────── Tiles ─────────

export function totalMeta(r: RiskReport): string {
  const top = r.register[0];
  if (!top) return "No risks to weigh yet";
  return `${r.register.length} risks; the top one, ${top.id}, is about ${peso0(top.expected_cents)}`;
}

export function owedMeta(r: RiskReport): string {
  const c = r.credit;
  if (c.owed_cents <= 0) return "Nobody owes anything";
  if (c.very_late_cents > 0) return `${peso0(c.very_late_cents)} Very late`;
  if (c.late_cents > 0) return `${peso0(c.late_cents)} Late`;
  return `All within ${c.late_after} days`;
}

export function pickupMeta(r: RiskReport): string {
  return r.next_batch ? `${batchName(r)}, paid on pick-up` : "No batch to pay for yet";
}

// ───────── Money for the next batch ─────────

export type FundBar = { key: string; label: string; cents: number; short: boolean };

/** Where the fund stands now and on pick-up (19 times in 20 at least, 4 times in 5 at least, on average), against the cost. */
export function fundBars(r: RiskReport): { bars: FundBar[]; costCents: number; costLabel: string; scale: number } | null {
  const nb = r.next_batch;
  if (!nb) return null;
  const k = nb.pickup;
  const bars: FundBar[] = [
    { key: "now", label: "Fund now", cents: nb.fund_now_cents },
    { key: "p5", label: "On pick-up, 19 times in 20 at least", cents: k.p5_cents },
    { key: "p20", label: "On pick-up, 4 times in 5 at least", cents: k.p20_cents },
    { key: "mean", label: "On pick-up, on average", cents: k.mean_cents },
  ].map((x) => ({ ...x, short: x.cents < nb.cost_cents }));
  const scale = Math.max(1, nb.cost_cents, ...bars.map((x) => x.cents)) * 1.04;
  return { bars, costCents: nb.cost_cents, costLabel: `${batchName(r, true)} costs ${peso0(nb.cost_cents)}`, scale };
}

export function moneyLead(r: RiskReport): string {
  const nb = r.next_batch;
  if (!nb) return "No batch to plan or pay for yet.";
  const b = batchName(r);
  const what =
    nb.source === "on_the_way"
      ? `${b} is on the way: ${peso0(nb.cost_cents)} still to pay.`
      : `${b} costs about ${peso0(nb.cost_cents)} (the plan on Restock).`;
  const k = nb.pickup;
  const gap = k.p20_cents - nb.cost_cents;
  const p20 =
    gap >= 0
      ? `4 times in 5 it has at least ${peso0(k.p20_cents)} by pick-up, enough to pay.`
      : `4 times in 5 it has at least ${peso0(k.p20_cents)} by pick-up, ${peso0(-gap)} short of the cost.`;
  return `${what} The fund has ${peso0(nb.fund_now_cents)} now; buyers paying, till sales and running costs move it until pick-up. ${p20}`;
}

/** B1's hint: the terms, and how long the money takes without a top-up. */
export function atOrderHint(r: RiskReport): string {
  const nb = r.next_batch;
  if (!nb) return "";
  if (nb.short_at_order_cents <= 0) return `The fund (${peso0(nb.fund_now_cents)}) can pay it now.`;
  const wait =
    nb.wait_days_at_order !== null
      ? ` Without a top-up the money is there in about ${days(nb.wait_days_at_order)}${nb.wait_cost_at_order_cents !== null ? `, costing about ${peso0(nb.wait_cost_at_order_cents)} of profit` : ""}.`
      : "";
  return `The supplier's terms aren't recorded: ask to pay on pick-up.${wait}`;
}

export function pickupHint(r: RiskReport): string {
  const nb = r.next_batch;
  if (!nb) return "";
  return `pick-up between ${dayOf(nb.pickup.from)} and ${dayOf(nb.pickup.to)}`;
}

export function waitHint(r: RiskReport): string {
  const k = r.next_batch?.pickup;
  if (!k) return "";
  return `if nobody tops up: about ${days(k.wait_days)} of an empty shelf`;
}

export function whatIfLines(r: RiskReport): string[] {
  const nb = r.next_batch;
  if (!nb) return [];
  return [
    `With a 5-day delivery the fund is short ${pct(nb.what_if.fast_delivery_p_short)} of the time: the bill comes before buyers pay.`,
    `With collections 1.5 times slower it is short ${pct(nb.what_if.slow_collections_p_short)} of the time.`,
  ];
}

// ───────── Credit ─────────

export function creditRule(r: RiskReport): string {
  const c = r.credit;
  if (c.guess)
    return `Only ${c.paid_count} sales paid in full so far, so these are starting guesses: Late after ${c.late_after} days, Very late after ${c.very_late_after}.`;
  return `From ${c.paid_count} sales paid in full: half within ${c.usual_days} days. Late after ${c.late_after} days, Very late after ${c.very_late_after}.`;
}

export function owedLine(r: RiskReport): string {
  const c = r.credit;
  if (c.owed_cents <= 0) return "Nobody owes anything now.";
  const sales = `${c.owed_sales} ${c.owed_sales === 1 ? "sale" : "sales"}`;
  const buyers = `${c.owed_buyers} ${c.owed_buyers === 1 ? "buyer" : "buyers"}`;
  return `${peso0(c.owed_cents)} owed on ${sales} by ${buyers}. The oldest is ${c.oldest_days} ${c.oldest_days === 1 ? "day" : "days"} old.`;
}

/** Usual / Late / Very late as one bar to scale, with its legend and table. */
export function creditBars(r: RiskReport): {
  rows: PartsRow[];
  legend: { key: string; name: string; alert?: boolean }[];
  table: { head: string[]; rows: string[][] };
} {
  const c = r.credit;
  const usualSales = Math.max(0, c.owed_sales - c.late_sales - c.very_late_sales);
  const groups = [
    { key: "risk-usual", name: "Usual", span: `up to ${c.late_after} days`, cents: c.usual_cents, sales: usualSales },
    { key: "risk-late", name: "Late", span: `${c.late_after + 1} to ${c.very_late_after} days`, cents: c.late_cents, sales: c.late_sales },
    { key: "risk-very-late", name: "Very late", span: `over ${c.very_late_after} days`, cents: c.very_late_cents, sales: c.very_late_sales },
  ];
  const total = Math.max(1, c.owed_cents);
  const salesText = (n: number) => `${n} ${n === 1 ? "sale" : "sales"}`;
  return {
    rows: [
      {
        label: "Owed",
        parts: groups.map((g) => ({
          key: g.key,
          name: `${g.name} (${g.span})`,
          cents: g.cents,
          share: `${Math.round((g.cents / total) * 100)}%`,
          text: `${peso0(g.cents)} on ${salesText(g.sales)}`,
        })),
      },
    ],
    legend: groups.map((g) => ({ key: g.key, name: g.name, alert: g.key !== "risk-usual" && g.cents > 0 })),
    table: {
      head: ["Group", "Owed", "Sales"],
      rows: groups.map((g) => [`${g.name} (${g.span})`, peso0(g.cents), String(g.sales)]),
    },
  };
}

export function creditAction(r: RiskReport): string | null {
  const c = r.credit;
  if (c.very_late_cents > 0) return `Chase the Very late ${peso0(c.very_late_cents)} first. No new credit for that buyer until it's paid.`;
  if (c.late_cents > 0) return `Chase the Late ${peso0(c.late_cents)}. No new credit for those buyers until it's paid.`;
  return null;
}

export function daysOfSalesHint(r: RiskReport): string {
  return `what buyers owe, in days of sales. On track up to ${r.credit.usual_days} days, the usual time to collect`;
}

export function creditShareHint(r: RiskReport): string {
  const c = r.credit;
  return `share of net sales Not paid yet. Last 7 days ${pct(c.credit_share_7d)}; since opening ${pct(c.credit_share_to_date)}`;
}

export function concentrationHint(r: RiskReport): string {
  const c = r.credit;
  const eq = c.buyers_equivalent !== null ? ` Like ${Math.round(c.buyers_equivalent)} buyers each owing the same.` : "";
  return `of what is owed (no names here). Top 3: ${pct(c.top3_share)}.${eq}`;
}

export function badDebtHint(r: RiskReport): string {
  const c = r.credit;
  const share = c.owed_cents > 0 ? pct(c.expected_bad_debt_cents / c.owed_cents) : "0%";
  return `${share} of what is owed may never come in, by each balance's age`;
}

/** C2 as a line: what is past Late, and the status of the Usual / Late / Very late split. */
export function overdueCents(r: RiskReport): number {
  return r.credit.late_cents + r.credit.very_late_cents;
}

export function overdueHint(r: RiskReport): string {
  const c = r.credit;
  const n = (x: number) => `${x} ${x === 1 ? "sale" : "sales"}`;
  return `Late ${peso0(c.late_cents)} on ${n(c.late_sales)}; Very late ${peso0(c.very_late_cents)} on ${n(c.very_late_sales)}`;
}

// ───────── Stock ─────────

export function daysLeftHint(r: RiskReport): string {
  const s = r.stock;
  if (s.pods_on_hand <= 0) return "no pods on the shelf";
  if (s.pace === null || !s.empty_at) return `${s.pods_on_hand} pods; not enough sales yet to tell the pace`;
  return `${s.pods_on_hand} pods at about ${s.pace.toFixed(1)} a day: empty about ${moment(s.empty_at)}`;
}

/** The Order by line's value: the order-by day, by the deadline rule (before 06:00 it is the evening before), as on
 *  Restock → Next batch. */
export function orderByDay(r: RiskReport): string {
  return r.stock.order_by ? deadlineText(r.stock.order_by) : "–";
}

/** The pods the order-by day protects: with a batch on the way, the ones it brings ("Batch 4's pods"). */
function podsAhead(r: RiskReport): string | null {
  return r.next_batch?.source === "on_the_way" ? `Batch ${r.next_batch.batch_no}'s pods` : null;
}

/** Under it, how far that day is, in Restock's words: "passed 3 days ago", "in 5 days", "today, by 18:53". */
export function orderByHint(r: RiskReport): string {
  const s = r.stock;
  if (!s.order_by) return "";
  const passed = s.order_by_status === "red" || daysBetween(s.order_by, r.run_at) >= 0;
  const when = deadlineWhen(s.order_by, r.today, passed);
  if (passed) return `${when}${r.next_batch?.source === "on_the_way" ? "" : ", with nothing on the way"}`;
  const ahead = podsAhead(r);
  return ahead
    ? `${when}: a usual delivery before ${ahead} are expected to run out`
    : `${when}: a usual delivery before the shelf is expected to empty`;
}

/** Under Each day's delay: once the order-by day has passed, a day's delay costs an empty day's profit; before it, a day
 *  costs nothing yet (₱0), so say until when and what it costs after, by the card's deadline rule: "₱0 until the
 *  order-by day, Sun 6 Dec; then about ₱490 a day". */
export function delayHint(r: RiskReport): string {
  const s = r.stock;
  // ₱0 because the order-by day is still ahead (not because an empty day earns ₱0 after it has passed).
  if (s.delay_day_cents === 0 && s.order_by && daysBetween(r.run_at, s.order_by) > 0) {
    const after = r.empty_day_cents !== null && r.empty_day_cents > 0 ? `; then about ${peso0(r.empty_day_cents)} a day` : "";
    return `₱0 until the order-by day, ${deadlineText(s.order_by)}${after}`;
  }
  return "profit an empty day costs";
}

export function orderedNowHint(r: RiskReport): string {
  const x = r.stock.if_ordered_now;
  if (!x) return "";
  if (x.empty_days <= 0 && x.spread_empty_days <= 0) {
    const ahead = podsAhead(r);
    return ahead ? `it should come before ${ahead} run out` : "it should come before the shelf empties";
  }
  return `empty about ${days(x.empty_days)} at the usual delivery, about ${days(x.spread_empty_days)} (${peso0(x.spread_cents)}) counting slower ones`;
}

export function lateBatchLine(b: RiskReport["stock"]["late_batches"][number]): string {
  return `Batch ${b.batch_no} was due ${moment(b.due_at)}: ${days(b.days_past_due)} past due.`;
}

// ───────── Payout ─────────

export function holdHint(r: RiskReport): string {
  const p = r.payout;
  const guess = p.running_costs_guess ? ", a starting guess" : "";
  return `what ${batchName(r)} may still need on pick-up, 4 times in 5, plus a month of running costs (${peso0(p.running_costs_month_cents)}${guess})`;
}

/**
 * The hint under "Pay the owner back first" (the owner is paid back before any payout): "Owed ₱1,244; can pay back now
 * ₱0 (set the next reserve first). Payouts wait until it is ₱0." null when nothing is owed (or from an older report).
 */
export function owedOwnerLine(r: RiskReport): string | null {
  const p = r.payout;
  const owed = p.owed_owner_cents ?? 0;
  if (owed <= 0) return null;
  const why = p.reserve_due ? " (set the next reserve first)" : "";
  return `Owed ${peso0(owed)}; can pay back now ${peso0(p.can_pay_back_cents ?? 0)}${why}. Payouts wait until it is ₱0.`;
}

export function suggestedHint(r: RiskReport): string {
  const p = r.payout;
  if (p.safe_cents > p.suggested_cents)
    return `Safe to distribute (${peso0(p.safe_cents)}) is higher: the app allows more than the next order can spare. Pay out no more than this.`;
  return "the most to pay out now without leaving the next order short";
}

/**
 * The reserve against the batch Restock → Next batch plans (reserve_for; with a batch on the way, the one after it), by
 * its status: On track "Batch 5's Suggested is ₱5,701"; Watch "below Batch 5's Suggested ₱5,701 (at least ₱4,795)";
 * Act now "below Batch 5's Minimum ₱4,795: set it to ₱5,701". When the fund pays less than the Minimum (short), the
 * Minimum is what to keep. Without a range: "kept for the next restock".
 */
export function reserveHint(r: RiskReport): string {
  const p = r.payout;
  const f = p.reserve_for;
  if (!f) return "kept for the next restock";
  const b = `Batch ${f.batch_no}`;
  // Up to the whole peso, as Finance → Inventory reserve shows them: keeping the figure shown is never below it.
  const S = peso0(Math.ceil(f.suggested_cents / 100) * 100);
  const M = peso0(Math.ceil(f.min_cents / 100) * 100);
  const short = f.suggested_cents < f.min_cents;
  // The chip rates the amount kept, not the cash: say how much of it the fund holds now when that is less.
  const nb = r.next_batch;
  const held = nb && nb.fund_now_cents < p.reserve_cents ? `; the fund holds ${peso0(Math.max(0, nb.fund_now_cents))} of it now` : "";
  if (p.status.reserve === "red") return short ? `below ${b}'s Minimum: set it to ${M}${held}` : `below ${b}'s Minimum ${M}: set it to ${S}${held}`;
  if (p.status.reserve === "amber") return `below ${b}'s Suggested ${S} (at least ${M})${held}`;
  return short ? `${b}'s Minimum is ${M}${held}` : `${b}'s Suggested is ${S}${held}`;
}

/** Finance → Overview → Inventory reserve, where the owner or manager sets it. */
export const RESERVE_HREF = "/sales/pnl#next-restock";

export function lastReleaseLine(r: RiskReport): string | null {
  const lr = r.payout.last_release;
  return lr ? `Last payout: ${peso0(lr.cents)} on ${dayOf(lr.on)}.` : null;
}

// ───────── Supplier, lines and tax ─────────

export function supplierHint(r: RiskReport): string {
  const c = r.concentration;
  if (c.suppliers <= 0) return "no supplier on record for the last 90 days";
  return `${c.suppliers === 1 ? "1 supplier" : `${c.suppliers} suppliers`} on record for the last 90 days${c.status.supplier === "amber" || c.status.supplier === "red" ? ": find a backup supplier" : ""}`;
}

export function linesHint(r: RiskReport): string {
  const c = r.concentration;
  const names = c.lines.length > 0 ? c.lines.join(", ") : "none";
  return `${names}${c.status.lines === "amber" || c.status.lines === "red" ? ": try a second line in the next batch" : ""}`;
}

export function taxHint(r: RiskReport, isOwner: boolean): string {
  const t = r.tax;
  const who = isOwner ? "set it in Finance settings" : "the owner sets it in Finance settings";
  if (t.rate_bp > 0) return `${t.confirmed ? "confirmed" : "not confirmed by the accountant yet"}; ${who}`;
  return `not confirmed by the accountant. At 3%: ${peso0(t.at_3pct_to_date_cents)} on sales so far, about ${peso0(t.at_3pct_month_cents)} a month; ${who}`;
}

// ───────── How it's worked out ─────────

export function howLines(r: RiskReport): string[] {
  const day = r.empty_day_cents !== null ? ` (${peso0(r.empty_day_cents)} now)` : "";
  const f = r.register.find((x) => x.id === "R4")?.facts;
  const lo = num(f, "fastest_days");
  const hi = num(f, "slowest_days");
  const usual = num(f, "usual_days");
  const delivery =
    lo !== null && hi !== null
      ? `Pick-up falls ${lo} to ${hi} days after ordering${usual !== null ? `, most likely ${usual}` : ""}.`
      : "Pick-up falls between the fastest and slowest delivery on record, most likely the usual one.";
  return [
    "Expected loss = how likely × what it costs in pesos. The register is ranked by it, biggest first.",
    `${listing(["R1", "R2", "R4", "R7"])} are worked out from the records. ${listing(OWNER_SET)} can't be: the owner sets how likely they are each Monday, and until then the page uses a stated guess.`,
    `An empty day costs the profit the shelf earns in a day with stock: pieces sold a day × profit a piece${day}.`,
    `The money odds: each buyer's balance comes in by pick-up or not, by how fast past buyers paid; balances past Very late are left out. Till sales and running costs until pick-up count at their average. ${delivery}`,
    "Late and Very late come from the shop's own credit sales paid in full: Late once 4 in 5 of them had been paid; Very late once 19 in 20 had been paid, and at least a week after Late (7 and 30 days until 10 are paid).",
    `Colours: Act now when a risk's expected loss is one empty day or more${day}; Watch from ₱100; On track below.`,
    "The suggested payout is advice. Finance still allows up to Safe to distribute.",
  ];
}
