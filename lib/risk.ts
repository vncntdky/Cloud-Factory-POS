// Owner: package P6 (types from the build design, section 2; risk_report() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Rag } from "./report-status";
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
    last_release: { cents: number; on: string } | null; status: { suggested: Rag; reserve: Rag } };
  concentration: { suppliers: number; top_supplier_share: number | null; lines_on_shelf: number; lines: string[];
    week_without_delivery_cents: number | null; status: { supplier: Rag; lines: Rag } };
  tax: { rate_bp: number; confirmed: boolean; at_3pct_to_date_cents: number; at_3pct_month_cents: number; status: Rag };
};
