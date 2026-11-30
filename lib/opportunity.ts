// Owner: package P5 (types from the build design, section 2; opportunity_report() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Rag } from "./report-status";
import type { Period } from "./report-period";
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
