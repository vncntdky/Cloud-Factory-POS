// Owner: package P7 (types from the build design, section 2; period_report() and shelf_report() return these)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Period } from "./report-period";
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
  cash: { start_cents: number; in_cents: number; capital_cents: number; stock_cents: number; costs_cents: number; payouts_cents: number; other_cents: number; end_cents: number };
  now: { cash_cents: number; safe_cents: number; reserve_cents: number; spare_cents: number; on_the_way_cents: number;
    receivables_cents: number; profit_kept_cents: number; owner_capital_cents: number } };
export type ShelfReport = { run_at: string; period: Period; min_rank_days: 3;
  daily: { day: string; on_shelf: number; full_shelf: number; pcs: number; net_cents: number }[];
  flavours: { product_id: string; product: string; line: string; pcs: number; net_cents: number; shelf_days: number;
    pcs_per_shelf_day: number | null; on_hand: number; share: number | null; rank: number | null }[];
  lines: { line: string; flavours: number; shelf_days: number; pcs: number; net_cents: number;
    net_per_flavour_day_cents: number | null; pcs_per_flavour_day: number | null; rank: number | null }[] };
