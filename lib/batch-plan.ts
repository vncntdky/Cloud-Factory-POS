// Owner: package P8 (types from the build design, section 2; the database's batch_plan() returns this)
// Keep the types exactly as the contract; the page's figures and sentences go below them as pure functions.
import type { Rag } from "./report-status";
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
