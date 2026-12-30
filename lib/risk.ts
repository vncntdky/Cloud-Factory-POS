// Owner: package P6 (types from the build design, section 2; risk_report() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Rag } from "./report-status";
import type { PartsRow } from "@/components/report/PartsBars";
import { pesos } from "./format";
import { deadlineText, deadlineWhen, formatManilaDate, manilaParts, manilaToday } from "./time";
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
    status: { at_order: Rag; pickup: Rag; wait: Rag };
    // Home's Next batch card (20261225040000; absent in older reports): the plan's order, or what is on the way. The
    // order-by day and the pods to order at are null with a batch on the way; expected_on and days_late only then.
    pods?: number; devices?: number; order_by?: string | null; order_by_status?: Rag; order_at_pods?: number | null;
    pods_left?: number | null; expected_on?: string | null; days_late?: number | null;
    to_pay?: number[] | null };   // every batch on the way still to pay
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
  // suggested_cents = can_pay_out_cents and hold_cents = kept_for_batch_cents since 25 Dec (one payout figure).
  payout: { safe_cents: number; hold_cents: number; suggested_cents: number; running_costs_month_cents: number;
    running_costs_guess: boolean; reserve_cents: number; next_batch_cents: number | null;
    // The batch Stock → Next batch plans (with a batch on the way, the one after it): its Suggested and Minimum.
    // Null when the plan has no range. status.reserve: red below the Minimum, amber below the Suggested, else green.
    reserve_for: { batch_no: number; suggested_cents: number; min_cents: number } | null;
    last_release: { cents: number; on: string } | null; status: { suggested: Rag; reserve: Rag };
    // Owed to the owner (20261208000000; absent in older reports): payouts wait until it is ₱0.
    owed_owner_cents?: number; can_pay_back_cents?: number; reserve_due?: boolean;
    // The one payout figure (20261225040000; absent in older reports). kept_for_batch_cents: the largest of the reserve
    // still kept and the next batch's Suggested and Minimum (reserve_for). can_pay_out_cents = 0 while the owner is owed,
    // else max(0, the lower of the profit kept and cash − tax_cents − suppliers_cents − kept_for_batch_cents). Both are
    // whole pesos (the batch rounded up, the payout down). owner_cents + manager_cents = it. why: what makes it ₱0, else
    // null. safe_cents stays what the app allows.
    can_pay_out_cents?: number; kept_for_batch_cents?: number; owner_cents?: number; manager_cents?: number;
    tax_cents?: number; suppliers_cents?: number; why?: PayoutWhy | null };
  concentration: { suppliers: number; top_supplier_share: number | null; lines_on_shelf: number; lines: string[];
    week_without_delivery_cents: number | null; status: { supplier: Rag; lines: Rag } };
  tax: { rate_bp: number; confirmed: boolean; at_3pct_to_date_cents: number; at_3pct_month_cents: number; status: Rag };
  // Home's lines, already in order: Act now first (20261225040000; absent in older reports).
  to_do?: ToDo[];
};

/** Why nothing can be paid out: the owner is owed, no profit is kept, there is no cash, tax and suppliers take all of it
 *  (bills), or the next batch needs it. */
export type PayoutWhy = "owner_owed" | "no_profit" | "no_cash" | "bills" | "next_batch";

/** One line of Home's To do: what to do and the figures its words need (each only on the lines that use it). */
export type ToDo = {
  id: "order_now" | "batch_late" | "pickup_short" | "set_aside" | "collect" | "order_by" | "pay_owner" | "tax_rate";
  status: Rag;
  batch_no?: number; batch_id?: string; order_by?: string; days?: number; p_short?: number;
  suggested_cents?: number; min_cents?: number; kept_cents?: number;
  cents?: number; sales?: number; late?: "late" | "very_late";
  on_the_way?: number | null;   // order_now: the batch already on the way, which may not last until this one comes
};

type NextBatchReport = NonNullable<RiskReport["next_batch"]>;

/**
 * home_today(): what Home and Money read. The same keys and values as risk_report(), less what only Risks shows (the
 * register, the supplier and the money questions about waiting), so it comes back in about half the time.
 */
export type HomeToday = Pick<RiskReport, "run_at" | "today" | "credit" | "stock" | "payout" | "tax" | "to_do"> & {
  next_batch: null | (Omit<NextBatchReport, "wait_days_at_order" | "wait_cost_at_order_cents" | "what_if" | "pickup" | "status"> & {
    pickup: Omit<NextBatchReport["pickup"], "wait_days" | "wait_cost_cents">; status: Omit<NextBatchReport["status"], "wait"> });
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// The Risks page's figures and sentences (Sales → Reports → Risks). Pure: everything comes from the report, and
// "now" is the report's run_at, so the page reads the same however long it stays open. Statuses come from SQL.
//
// `facts` is free-form per risk. The page reads only these keys, each optional (it falls back to the typed blocks):
//   R1 arrival_at (ISO moment the next batch comes if ordered now / is due), days (the empty days when it happens),
//      batch_no and on_the_way (the batch the shelf waits for)
//   R4 usual_days, fastest_days, slowest_days (the delivery triangle)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The likelihoods the owner can pick at the Monday review. */
export const LIKELIHOOD_CHOICES = [0, 5, 10, 20, 25, 50, 75, 100];

/** The risks whose likelihood the owner sets (the database refuses the others). */
export const OWNER_SET: RiskId[] = ["R3", "R5", "R6"];

/** What each risk is about, in a word or two: the page never shows the codes (R1 to R7). */
const RISK_SHORT: Record<RiskId, string> = {
  R1: "empty shelf",
  R2: "fund",
  R3: "tax",
  R4: "delivery",
  R5: "supplier",
  R6: "payout",
  R7: "bad debt",
};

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

/** "tax", "tax and supplier", "tax, supplier and payout". */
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

/**
 * The batch the shelf waits for (R1): the first one on the way, paid for or not, else the one Next batch plans. It isn't
 * always next_batch, which is the batch still to pay for.
 */
function shelfBatch(r: RiskReport): { no: number | null; onTheWay: boolean } {
  const f = r.register.find((x) => x.id === "R1")?.facts;
  return {
    no: num(f, "batch_no") ?? r.next_batch?.batch_no ?? null,
    onTheWay: typeof f?.on_the_way === "boolean" ? f.on_the_way : r.next_batch?.source === "on_the_way",
  };
}

/** Its name, for R1's sentences here and on the Weekly review: "Batch 6". */
export function shelfBatchName(r: RiskReport): string {
  const { no } = shelfBatch(r);
  return no !== null ? `Batch ${no}` : "the next batch";
}

/** The empty shelf in the top line, here and on the Weekly review. With no pods left it is empty already. */
export function shelfRisk(r: RiskReport): string {
  const b = shelfBatchName(r);
  return r.stock.pods_on_hand <= 0 ? `the shelf is empty until ${b} arrives` : `the shelf may empty before ${b} arrives`;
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

/** When the pods on the shelf run out at their pace. stock.empty_at also counts the pods on the way, once they come. */
function shelfEmptyAt(r: RiskReport): string | null {
  return str(r.register.find((x) => x.id === "R1")?.facts, "empty_at") ?? r.stock.empty_at;
}

/** The order-by moment has passed (or there is none) and nothing is on the way: order today. */
function orderOverdue(r: RiskReport): boolean {
  if (shelfBatch(r).onTheWay) return false;
  return !r.stock.order_by || daysBetween(r.stock.order_by, r.run_at) >= 0;
}

// ───────── The register ─────────

export function riskTitle(id: RiskId, r: RiskReport): string {
  const b = batchName(r);
  switch (id) {
    case "R1":
      return `Shelf empties before ${shelfBatchName(r)} arrives`;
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
  const perDay = r.empty_day_cents;
  const perDayText = perDay !== null ? `${peso0(perDay)} an empty day` : "";
  switch (row.id) {
    case "R1": {
      const s = r.stock;
      const out: string[] = [];
      if (s.pods_on_hand <= 0) out.push("No pods on the shelf now.");
      else if (s.pace !== null && s.days_left !== null && shelfEmptyAt(r))
        out.push(
          `${podsText(s.pods_on_hand)} at about ${s.pace.toFixed(1)} a day ${s.pods_on_hand === 1 ? "lasts" : "last"} about ${days(s.days_left)}, ` +
            `to about ${moment(shelfEmptyAt(r))}.`,
        );
      const arrival = str(row.facts, "arrival_at");
      const gap = num(row.facts, "days") ?? asDays(r, row.impact_cents);
      const shelf = shelfBatch(r);
      const late = shelf.onTheWay ? s.late_batches.find((x) => x.batch_no === shelf.no) : undefined;
      const lead = !shelf.onTheWay
        ? `Ordered now, ${shelfBatchName(r)} comes ${arrival ? `about ${moment(arrival)}` : "after the usual delivery"}.`
        : `${capFirst(shelfBatchName(r))} is on the way${late ? lateWords(late, r.today) : arrival ? `, due about ${moment(arrival)}` : ""}.`;
      if (gap === null) out.push(lead);
      else {
        const at = `about ${days(gap)}${perDay !== null ? `, at ${perDayText}` : ""}`;
        if (row.likelihood >= 0.9995) out.push(`${lead} The shelf is empty first, for ${at}.`);
        else if (row.likelihood < 0.0005) out.push(`${lead} It should come before the shelf empties.`);
        else out.push(`${lead} Pods sell in bursts and deliveries vary: the shelf empties first ${pct(row.likelihood)} of the time, for ${at}.`);
      }
      return out.join(" ");
    }
    case "R2": {
      const nb = r.next_batch;
      if (!nb) return "No batch to pay for yet.";
      const k = nb.pickup;
      const wait = asDays(r, row.impact_cents);
      const held = `Paid on pick-up (${pickupDays(k)}), the fund holds about ${peso0(k.mean_cents)} on average, `;
      if (pct(k.p_short) === "0%") return `${held}and almost never less than ${b}'s ${peso0(nb.cost_cents)}.`;
      return (
        `${held}but ${pct(k.p_short)} of the time less than ${b}'s ${peso0(nb.cost_cents)}.` +
        (wait !== null && wait > 0 ? ` Then the order waits about ${days(wait)} for the money, at ${perDayText}.` : "")
      );
    }
    case "R3": {
      const t = r.tax;
      if (t.rate_bp > 0) return `The tax rate is set at ${t.rate_bp / 100}%, so the tax is already counted and set aside.`;
      if (row.likelihood === 0) return "The tax rate is confirmed at 0%: no percentage tax is due.";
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
      // What the payout costs (impact_cents) is never more than the payout itself: the shortage is its own figure.
      const short = num(row.facts, "short_at_order_cents") ?? row.impact_cents;
      return (
        `If a payout takes money the next order needs, the order is short. ${peso0(short)} is what ${b} is short if paid at order` +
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
    case "R1": {
      const shelf = shelfBatchName(r);
      if (shelfBatch(r).onTheWay) return `Ask the supplier for ${shelf}'s pick-up day.`;
      if (orderOverdue(r))
        return `Record the ${shelf} order today.${emptyDay(r) !== null ? ` Each day's delay can cost up to ${peso0(emptyDay(r))}.` : ""}`;
      return `Order ${shelf} by ${r.stock.order_by ? deadlineText(r.stock.order_by) : "its order-by day"}.`;
    }
    case "R2": {
      // The payout advice follows the one figure: nothing yet, or no more than Can pay out.
      const can = canPayOut(r.payout);
      const hold = can > 0 ? `pay out no more than ${peso0(can)} (Can pay out)` : `hold payouts until ${b} is paid`;
      return r.credit.owed_cents > 0 ? `Ask to pay on pick-up, chase what buyers owe, and ${hold}.` : `Ask to pay on pick-up and ${hold}.`;
    }
    case "R3":
      return isOwner
        ? "Ask the accountant, then save the tax rate on Money → Settings (0% too, if none is due)."
        : "Ask the accountant, then ask the owner to save the tax rate.";
    case "R4":
      return "Ask for the pick-up day when you order, and record the order's day and time.";
    case "R5":
      return "Ask the supplier about stock for the next batch, and find a backup supplier.";
    case "R6":
      return "Keep payouts within Can pay out (below). Right after each order is recorded, set money aside for the next batch: its Suggested on Stock → Next batch, at least its Minimum.";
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

/** The amber notice while the weekly review is due: "… set how likely the tax, supplier and payout risks are." */
export function reviewDueText(r: RiskReport): string | null {
  if (!r.review.due) return null;
  const ids = reviewDueIds(r);
  const names = listing(ids.map((id) => RISK_SHORT[id]));
  return `Not reviewed this week. Owner: at the Monday review, set how likely the ${names} ${ids.length === 1 ? "risk is" : "risks are"}.`;
}

/** After saving a likelihood (?reviewed=R5). */
export function reviewedText(r: RiskReport, id: RiskId): { title: string; text: string } {
  const row = r.register.find((x) => x.id === id);
  const name = riskTitle(id, r);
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
  const b = shelfBatchName(r);
  const delay = emptyDay(r);
  if (top.id === "R1") {
    if (shelfBatch(r).onTheWay) {
      const gap = num(top.facts, "days") ?? asDays(r, top.impact_cents);
      return {
        rag: top.status,
        text: `Top risk: ${shelfRisk(r)}${gap !== null && gap > 0 ? `, about ${days(gap)} (about ${peso0(top.impact_cents)})` : ""}. Ask the supplier for the pick-up day.`,
      };
    }
    if (orderOverdue(r))
      return {
        rag: top.status,
        text:
          `Top risk: ${b} isn't ordered${r.stock.order_by ? `, and its order-by day was ${deadlineText(r.stock.order_by)}` : ""}.` +
          ` Order today${delay !== null ? `: each day's delay can cost up to ${peso0(delay)}` : ""}.`,
      };
    return {
      rag: top.status,
      text: `Top risk: ${shelfRisk(r)}. Order it by ${r.stock.order_by ? deadlineText(r.stock.order_by) : "its order-by day"}.`,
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
  return `${r.register.length} risks; the top one is about ${peso0(top.expected_cents)}`;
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
      : `${b} costs about ${peso0(nb.cost_cents)} (the plan on Stock → Next batch).`;
  const k = nb.pickup;
  const gap = k.p20_cents - nb.cost_cents;
  const p20 =
    gap >= 0
      ? `4 times in 5 it has at least ${peso0(k.p20_cents)} by pick-up, enough to pay.`
      : `4 times in 5 it has at least ${peso0(k.p20_cents)} by pick-up, ${peso0(-gap)} short of the cost.`;
  return `${what} The fund has ${peso0(nb.fund_now_cents)} now; buyers paying, till sales and running costs move it until pick-up. ${p20}`;
}

/** B1's hint: the terms, how long the money takes without a top-up, and what that wait costs. */
export function atOrderHint(r: RiskReport): string {
  const nb = r.next_batch;
  if (!nb) return "";
  if (nb.short_at_order_cents <= 0) return `The fund (${peso0(nb.fund_now_cents)}) can pay it now.`;
  const cost = waitCost(r);
  // The days count what buyers owe now, not new sales, and stop at 61: over 30 on average means it mostly never covers it.
  const wait =
    nb.wait_days_at_order !== null && nb.wait_days_at_order > 30
      ? " What buyers owe now doesn't cover it: without a top-up it waits for new sales."
      : nb.wait_days_at_order !== null
      ? ` Without a top-up the money is there in about ${days(nb.wait_days_at_order)}${cost >= 50 ? `, costing up to ${peso0(cost)} of profit` : ""}.`
      : "";
  return `The supplier's terms aren't recorded: ask to pay on pick-up.${wait}`;
}

/**
 * What waiting for the money costs before the order can go in. The report counts every day of it as an empty day
 * (wait_cost_at_order_cents), but a day before the order-by day costs nothing yet, as Each day's delay says: only the days
 * after it count. A batch on the way is ordered already: what its pick-up may wait is Profit lost waiting for the money.
 */
function waitCost(r: RiskReport): number {
  const nb = r.next_batch;
  const w = nb?.wait_days_at_order ?? 0;
  if (!nb || nb.source === "on_the_way" || w <= 0) return 0;
  const ahead = r.stock.order_by ? Math.max(0, daysBetween(r.run_at, r.stock.order_by)) : 0;
  return ((nb.wait_cost_at_order_cents ?? 0) * Math.max(0, w - ahead)) / w;
}

/** "between Sun 6 Dec and Thu 10 Dec", or "on Fri 25 Dec" when it is one day. */
function pickupDays(k: { from: string; to: string }): string {
  const [from, to] = [dayOf(k.from), dayOf(k.to)];
  return from === to ? `on ${from}` : `between ${from} and ${to}`;
}

export function pickupHint(r: RiskReport): string {
  const nb = r.next_batch;
  if (!nb) return "";
  return `pick-up ${pickupDays(nb.pickup)}`;
}

export function waitHint(r: RiskReport): string {
  const k = r.next_batch?.pickup;
  if (!k) return "";
  return `if nobody tops up: about ${days(k.wait_days)} of waiting on average, each counted as an empty day`;
}

export function whatIfLines(r: RiskReport): string[] {
  const nb = r.next_batch;
  if (!nb) return [];
  // The fast delivery is the quickest of the range Supplier slower than the usual delivery shows.
  const fast = num(r.register.find((x) => x.id === "R4")?.facts, "fastest_days") ?? 5;
  const p = pct(nb.what_if.fast_delivery_p_short);
  return [
    `With a ${fast}-day delivery the fund is short ${p} of the time${p === "0%" ? "" : ": the bill comes before buyers pay"}.`,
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

/** "43 pods", "1 pod". */
function podsText(n: number): string {
  return `${n} ${n === 1 ? "pod" : "pods"}`;
}

export function daysLeftHint(r: RiskReport): string {
  const s = r.stock;
  if (s.pods_on_hand <= 0) return "no pods on the shelf";
  const empty = shelfEmptyAt(r);
  if (s.pace === null || !empty) return `${podsText(s.pods_on_hand)}; not enough sales yet to tell the pace`;
  return `${podsText(s.pods_on_hand)} at about ${s.pace.toFixed(1)} a day: empty about ${moment(empty)}`;
}

/** The Order by line's value: the order-by day, by the deadline rule (before 06:00 it is the evening before), as on
 *  Stock → Next batch. */
export function orderByDay(r: RiskReport): string {
  return r.stock.order_by ? deadlineText(r.stock.order_by) : "–";
}

/** The pods the order-by day protects: with a batch on the way, the ones it brings ("Batch 4's pods"; with more than one,
 *  "the pods on the way"). */
function podsAhead(r: RiskReport): string | null {
  const { no, onTheWay } = shelfBatch(r);
  if (!onTheWay) return null;
  const planned = r.payout.reserve_for?.batch_no;   // the batch after every one on the way
  return no === null || (planned !== undefined && planned > no + 1) ? "the pods on the way" : `Batch ${no}'s pods`;
}

/** Under it, how far that day is, in Next batch's words: "passed 3 days ago", "in 5 days", "today, by 18:53"; and what
 *  the day is: the last one when the pods outlast the delivery 9 times in 10. */
export function orderByHint(r: RiskReport): string {
  const s = r.stock;
  if (!s.order_by) return "";
  const passed = s.order_by_status === "red" || daysBetween(s.order_by, r.run_at) >= 0;
  const when = deadlineWhen(s.order_by, r.today, passed);
  if (passed) return `${when}${shelfBatch(r).onTheWay ? "" : ", with no pods on the way"}`;
  return `${when}: ordered by then, ${podsAhead(r) ?? "the pods"} outlast the delivery 9 times in 10`;
}

/** Under Each day's delay: once the order-by day has passed, a day's delay can cost up to an empty day's profit; before it,
 *  a day costs nothing yet (₱0), so say until when and what it can cost after, by the card's deadline rule: "₱0 until the
 *  order-by day, Sun 6 Dec; then up to ₱490 a day". */
export function delayHint(r: RiskReport): string {
  const s = r.stock;
  // ₱0 because the order-by day is still ahead (not because an empty day earns ₱0 after it has passed).
  if (s.delay_day_cents === 0 && s.order_by && daysBetween(r.run_at, s.order_by) > 0) {
    const after = r.empty_day_cents !== null && r.empty_day_cents > 0 ? `; then up to ${peso0(r.empty_day_cents)} a day` : "";
    return `₱0 until the order-by day, ${deadlineText(s.order_by)}${after}`;
  }
  return "at most: the profit an empty day costs";
}

export function orderedNowHint(r: RiskReport): string {
  const x = r.stock.if_ordered_now;
  if (!x) return "";
  if (x.spread_empty_days < 0.05) {
    const ahead = podsAhead(r);
    return `it should come before ${ahead ? `${ahead} run out` : "the shelf empties"}${x.spread_cents >= 50 ? ", with a small chance it doesn't" : ""}`;
  }
  return `empty about ${days(x.spread_empty_days)} on average, counting busy days and slow deliveries`;
}

type LateBatch = RiskReport["stock"]["late_batches"][number];

/** A batch past its due moment, in whole days as Home and Next batch count them: "Batch 6 is 2 days late: it was due Wed
 *  23 Dec."; under a day, "Batch 6 is due today." or "Batch 6 was due Thu 24 Dec." */
export function lateBatchLine(b: LateBatch, today: string): string {
  const n = Math.floor(b.days_past_due);
  if (n >= 1) return `Batch ${b.batch_no} is ${n} ${n === 1 ? "day" : "days"} late: it was due ${dayOf(b.due_at)}.`;
  return manilaToday(b.due_at) === today ? `Batch ${b.batch_no} is due today.` : `Batch ${b.batch_no} was due ${dayOf(b.due_at)}.`;
}

/** The same after "Batch 6 is on the way": ", 2 days late (it was due Wed 23 Dec)", ", due today" or " (it was due Thu 24 Dec)". */
function lateWords(b: LateBatch, today: string): string {
  const n = Math.floor(b.days_past_due);
  if (n < 1 && manilaToday(b.due_at) === today) return ", due today";
  return `${n >= 1 ? `, ${n} ${n === 1 ? "day" : "days"} late` : ""} (it was due ${dayOf(b.due_at)})`;
}

// ───────── Can pay out (the one payout figure: Home, Money, Risks and the Weekly review say it the same way) ─────────

type Payout = RiskReport["payout"];

/** What can be paid out now, in centavos. (A report from before 25 Dec has only its suggested payout.) */
export function canPayOut(p: Payout): number {
  return Math.max(0, p.can_pay_out_cents ?? p.suggested_cents);
}

/**
 * What the next batch takes before any payout: the money set aside, its Suggested or its Minimum, whichever is most. The
 * plan's own figure goes up to the whole peso, as Home, Next batch and the card for setting money aside show it.
 */
export function keptForBatch(p: Payout): number {
  const cents = p.kept_for_batch_cents ?? Math.max(p.reserve_cents, p.reserve_for?.suggested_cents ?? 0, p.reserve_for?.min_cents ?? 0);
  return cents > p.reserve_cents ? Math.ceil(cents / 100) * 100 : cents;
}

/** The batch money is kept for before a payout: "Batch 6" (with a batch on the way, the one after it), or "the next batch". */
export function payoutBatch(p: Payout): string {
  return p.reserve_for ? `Batch ${p.reserve_for.batch_no}` : "the next batch";
}

/** The batches on the way that are still to pay, by number: a payout waits for them too. */
export function batchesToPay(r: HomeToday): number[] {
  const nb = r.next_batch;
  if (nb?.source !== "on_the_way") return [];
  return nb.to_pay ?? (nb.cost_cents > 0 ? [nb.batch_no] : []);
}

/** What is still to pay before anything else, of tax and suppliers: only what there is. */
function billNames(tax: number, suppliers: number): string[] {
  return [...(tax > 0 ? ["tax"] : []), ...(suppliers > 0 ? ["suppliers"] : [])];
}

/** Everything a payout waits for: "Batch 6", or "Batches 6 and 7" while the one on the way is still to pay. */
function payoutBatches(p: Payout, toPay: number[]): { names: string; many: boolean } {
  const all = [...new Set([...toPay, ...(p.reserve_for ? [p.reserve_for.batch_no] : [])])].sort((a, b) => a - b);
  if (all.length <= 1) return { names: all.length === 0 ? "the next batch" : `Batch ${all[0]}`, many: false };
  // The space before the last number doesn't break: "Batches 6 and 7" stays on one line of a tile.
  return { names: `Batches ${all.slice(0, -1).join(", ")} and\u00a0${all[all.length - 1]}`, many: true };
}

/**
 * Under Can pay out: how it is shared, or why it is ₱0: "Batch 6 comes first", "you are paid back first". `toPay`: the
 * batches on the way still to pay (batchesToPay), which come first as well. The two shares add up to the whole-peso figure
 * above them: the owner's is the rest after the manager's, as a payout splits it.
 */
export function payOutHint(p: Payout, isOwner: boolean, toPay: number[] = []): string {
  const can = canPayOut(p);
  if (can > 0) {
    if (p.manager_cents === undefined) return "today";
    const manager = Math.round(p.manager_cents / 100) * 100;
    return `owner ${peso0(Math.round(can / 100) * 100 - manager)} · manager ${peso0(manager)}`;
  }
  if (p.why === "owner_owed") return isOwner ? "you are paid back first" : "the owner is paid back first";
  if (p.why === "no_profit") return "no profit kept yet";
  if (p.why === "no_cash") return "no cash on hand";
  // Tax, or the bill of a batch that has arrived, takes all of it before any money for the next one.
  if (p.why === "bills" && toPay.length === 0) {
    const b = billNames(p.tax_cents ?? 0, p.suppliers_cents ?? 0);
    return `${listing(b)} ${b.length === 1 && b[0] === "tax" ? "comes" : "come"} first`;
  }
  const b = payoutBatches(p, toPay);
  return capFirst(`${b.names} ${b.many ? "come" : "comes"} first`);
}

/** On the payout form, above Can pay out: "That takes money Batch 6 needs." */
export function payoutWarning(r: HomeToday): string {
  const b = payoutBatches(r.payout, batchesToPay(r));
  return `That takes money ${b.names} ${b.many ? "need" : "needs"}.`;
}

/**
 * The next batch's line in the sum behind Can pay out: "Batch 6 (next)" at its Suggested cost (its Minimum when the fund
 * can't pay that much), or "Set aside for Batch 6" when more than that is set aside already.
 */
export function keptLine(p: Payout): { label: string; hint: string } {
  const f = p.reserve_for;
  if (!f) return { label: "Set aside for the next batch", hint: p.reserve_cents > 0 ? "no plan for it yet" : "nothing yet: there is no plan for it" };
  const need = Math.max(f.suggested_cents, f.min_cents);
  const name = f.suggested_cents >= f.min_cents ? "Suggested" : "Minimum";
  // Up to the whole peso, as the card for setting money aside shows it.
  if (p.reserve_cents > need) return { label: `Set aside for Batch ${f.batch_no}`, hint: `its ${name} is ${peso0(Math.ceil(need / 100) * 100)}` };
  return { label: `Batch ${f.batch_no} (next)`, hint: `its ${name} cost` };
}

/**
 * When the app's own limit (Safe to distribute) is above Can pay out: "The app allows up to ₱5,767 until you set money
 * aside for Batch 6." Null once the money is set aside (the two are then the same).
 */
export function payoutLimitText(p: Payout): string | null {
  // Less than a peso apart: Can pay out is in whole pesos.
  if (p.safe_cents - canPayOut(p) < 100) return null;
  return `The app allows up to ${peso0(p.safe_cents)} until you set ${p.reserve_cents > 0 ? "more" : "money"} aside for ${payoutBatch(p)}.`;
}

export type PayoutLine = { key: string; label: string; hint?: string; cents: number; out?: boolean; total?: boolean };

/**
 * The sum behind Can pay out, line by line, for Money → Payouts: cash, less tax not paid yet, what is owed to suppliers
 * and the next batch (or what is set aside for it), and while the owner is owed, that too. The last line is the figure,
 * and says why when it isn't the plain sum: ₱0 instead of a minus, or no more than the profit kept.
 */
export function payoutLines(m: { cash: number; tax: number; suppliers: number }, r: HomeToday): PayoutLine[] {
  const p = r.payout;
  const kept = keptForBatch(p);
  const left = m.cash - m.tax - m.suppliers - kept;
  const can = canPayOut(p);
  const owed = p.owed_owner_cents ?? 0;
  const toPay = batchesToPay(r);
  // What the missing money is for: the batches, and a bill that alone takes all the cash (tax, a batch that arrived unpaid).
  const first = listing([...(toPay.length === 0 && left + kept < 0 ? billNames(m.tax, m.suppliers) : []), payoutBatches(p, toPay).names]);
  const why =
    can > 0
      ? left - can >= 100 // less is the centavos: Can pay out is in whole pesos
        ? "no more than the profit kept in the shop"
        : payOutHint(p, false)
      : p.why === "owner_owed"
        ? "₱0 until the owner is paid back"
        : p.why === "no_profit"
          ? "no profit is kept in the shop yet"
          : left < 0
            ? `${peso0(-left)} more is needed for ${first} first`
            : payOutHint(p, false, toPay);
  return [
    { key: "cash", label: "Cash on hand", hint: "the register, GCash, Maya and the bank", cents: m.cash },
    { key: "tax", label: "Tax not paid yet", hint: "estimated", cents: m.tax, out: true },
    { key: "suppliers", label: "Owed to suppliers", hint: "orders and deliveries not paid yet", cents: m.suppliers, out: true },
    { key: "batch", ...keptLine(p), cents: kept, out: true },
    ...(owed > 0 ? [{ key: "owner", label: "Owed to the owner", hint: "paid back first", cents: owed, out: true }] : []),
    { key: "can", label: "Can pay out", hint: why, cents: can, total: true },
  ];
}

/** Under Can pay out on Risks: the sum in words. */
export function payOutSum(p: Payout): string {
  if (p.why === "owner_owed") return "₱0 until the owner is paid back";
  if (p.why === "no_profit") return "₱0: no profit is kept in the shop yet";
  const kept = keptForBatch(p);
  const less = kept > 0 ? `cash less tax, suppliers and ${payoutBatch(p)} (${peso0(kept)})` : "cash less tax and what is owed to suppliers";
  return canPayOut(p) > 0 ? `${less}, never above the profit kept` : `${less}: nothing is left yet`;
}

function capFirst(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The hint under "Pay the owner back first" (the owner is paid back before any payout): "Owed ₱1,244; can pay back now
 * ₱0 (set money aside for the next batch first). Payouts wait until it is ₱0." null when nothing is owed (or from an older report).
 */
export function owedOwnerLine(r: RiskReport): string | null {
  const p = r.payout;
  const owed = p.owed_owner_cents ?? 0;
  if (owed <= 0) return null;
  const why = p.reserve_due ? " (set money aside for the next batch first)" : "";
  return `Owed ${peso0(owed)}; can pay back now ${peso0(p.can_pay_back_cents ?? 0)}${why}. Payouts wait until it is ₱0.`;
}

/**
 * The money set aside against the batch Stock → Next batch plans (reserve_for; with a batch on the way, the one after it), by
 * its status: On track "Batch 5's Suggested is ₱5,701"; Watch "below Batch 5's Suggested ₱5,701 (at least ₱4,795)";
 * Act now "below Batch 5's Minimum ₱4,795: set it to ₱5,701". When the fund pays less than the Minimum (short), the
 * Minimum is what to keep. Without a range: "there is no plan for it yet".
 */
export function reserveHint(r: RiskReport): string {
  const p = r.payout;
  const f = p.reserve_for;
  if (!f) return "there is no plan for it yet";
  const b = `Batch ${f.batch_no}`;
  // Up to the whole peso, as Money shows them (Money set aside for the next batch): the figure shown is never below it.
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

/** Money → Money set aside for the next batch, where the owner or manager sets it. */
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
  const who = isOwner ? "set it on Money → Settings" : "the owner sets it on Money → Settings";
  if (t.rate_bp > 0) return `${t.confirmed ? "confirmed" : "not confirmed by the accountant yet"}; ${who}`;
  if (r.register.some((x) => x.id === "R3" && x.likelihood === 0)) return `confirmed: no percentage tax is due; ${who}`;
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
    "Expected loss = how likely × what it costs in pesos. The list is ranked by it, biggest first.",
    `The ${listing((["R1", "R2", "R4", "R7"] as RiskId[]).map((id) => RISK_SHORT[id]))} risks are worked out from the records. The ${listing(OWNER_SET.map((id) => RISK_SHORT[id]))} ones can't be: the owner sets how likely they are each Monday, and until then the page uses a stated guess.`,
    `An empty day costs the profit the shelf earns in a day with stock: pieces sold a day × profit a piece${day}.`,
    "The empty shelf has the same odds as the order-by day: how much the pods sold swings from day to day, and how long deliveries take.",
    `The money odds: each buyer's balance comes in by pick-up or not, by how fast past buyers paid; balances past Very late are left out. Till sales and running costs until pick-up count at their average. The odds are the average of a slow, a usual and a fast week. ${delivery}`,
    "Late and Very late come from the shop's own credit sales paid in full: Late once 4 in 5 of them had been paid; Very late once 19 in 20 had been paid, and at least a week after Late (7 and 30 days until 10 are paid).",
    `Colours: Act now when a risk's expected loss is one empty day or more${day}; Watch from ₱100; On track below.`,
    `Can pay out = cash − tax not paid yet − what is owed to suppliers − ${payoutBatch(r.payout)} (the most of its Suggested cost, its Minimum and what is set aside), never above the profit kept, and ₱0 while the owner is owed. The app's own limit leaves out only the money already set aside.`,
  ];
}
