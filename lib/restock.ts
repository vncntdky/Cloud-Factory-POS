// The pace-based plan for the Restock tab: each product's stock status (Order now / Within a week / Enough stock)
// and reorder point, and the pace-based order folded under "Pace-based plan (used after Batch 7 has sold out)".
// Until then the Next batch card (lib/batch-plan.ts, batch_plan() in the database) sizes each order.
// A product's pace is the pieces it sold in the last PACE_DAYS days (or since it was first stocked, if that's
// sooner) divided by those days. What counts as in stock is the shelf (less what's reserved) plus pieces already
// ordered and on the way.
//   Reorder point   = pace × (lead days + buffer days): order when stock is down to this.
//   Pace-based order = pace × (lead + buffer + cover days) − in stock, rounded up.
export const PACE_DAYS = 28;

export type RestockPlan = { lead: number; buffer: number; cover: number };

export const DEFAULT_PLAN: RestockPlan = { lead: 7, buffer: 3, cover: 14 };

export type Pace = { sold: number; days: number; lastSoldAt: string | null };

export type PlanStatus = "order" | "soon" | "ok" | "idle";

export type ProductPlan = {
  /** Pieces per day. 0 when nothing sold in the window. */
  perDay: number;
  /** Days until the shelf is empty at this pace; null with no sales. */
  daysLeft: number | null;
  /** Suggested low-stock alert level; null with no sales (keep the current one). */
  reorderPoint: number | null;
  /** Pieces already ordered, on the way: they count toward what's in stock. */
  onOrder: number;
  /** Pieces to order now; 0 when the shelf is above the reorder point. */
  suggest: number;
  status: PlanStatus;
  /** Days of sales behind the pace (under 7 = rough estimate). */
  basedOnDays: number;
};

export function planProduct(onHand: number, pace: Pace | undefined, plan: RestockPlan, onOrder = 0): ProductPlan {
  const days = pace?.days ?? 0;
  const sold = pace?.sold ?? 0;
  const coming = Math.max(0, onOrder);
  if (!pace || sold <= 0 || days <= 0) {
    return { perDay: 0, daysLeft: null, reorderPoint: null, onOrder: coming, suggest: 0, status: "idle", basedOnDays: days };
  }
  const perDay = sold / days;
  const reorderPoint = Math.ceil(perDay * (plan.lead + plan.buffer));
  const target = Math.ceil(perDay * (plan.lead + plan.buffer + plan.cover));
  const stock = Math.max(0, onHand);
  // Days until the shelf is empty: only what's on it.
  const daysLeft = stock / perDay;
  // Whether to order counts what's already on the way, so the same pieces aren't ordered twice.
  const position = stock + coming;
  // "Soon": stock reaches the reorder point within a week.
  const status: PlanStatus = position <= reorderPoint ? "order" : position - 7 * perDay <= reorderPoint ? "soon" : "ok";
  const suggest = status === "ok" ? 0 : Math.max(0, target - position);
  return { perDay, daysLeft, reorderPoint, onOrder: coming, suggest, status, basedOnDays: days };
}

/** Days each recent order took to arrive (ordered → arrived), newest first, and their average (rounded up). */
export function leadTimes(batches: { batch_no: number; ordered_on: string | null; received_on: string | null }[], last = 5) {
  const gaps = batches
    .filter((b) => b.ordered_on && b.received_on)
    .sort((a, b) => b.batch_no - a.batch_no)
    .slice(0, last)
    .map((b) => ({
      batchNo: b.batch_no,
      days: Math.round((Date.parse(`${b.received_on}T00:00:00Z`) - Date.parse(`${b.ordered_on}T00:00:00Z`)) / 86_400_000),
    }));
  const average = gaps.length ? Math.ceil(gaps.reduce((n, g) => n + g.days, 0) / gaps.length) : null;
  return { gaps, average };
}

/** "1.4 / day", "3 / week" for slow sellers. */
export function paceLabel(perDay: number) {
  if (perDay <= 0) return "No sales";
  if (perDay < 1) return `${Math.round(perDay * 7 * 10) / 10} / week`;
  return `${Math.round(perDay * 10) / 10} / day`;
}

/** "Out now", "Under a day", "6 days", "5 weeks". */
export function daysLeftLabel(days: number | null) {
  if (days === null) return "—";
  if (days <= 0) return "Out now";
  if (days < 1) return "Under a day";
  if (days < 21) return `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"}`;
  return `${Math.floor(days / 7)} weeks`;
}

/** A batch's restock costs, on top of what the goods cost. "other" has its own label. */
export const COST_FIELDS = [
  { name: "shipping", label: "Shipping" },
  { name: "tax", label: "Tax" },
  { name: "mooe", label: "MOOE" },
  { name: "other", label: "Other" },
] as const;
