-- Owed to the owner, part 3: the reports follow the order of money (8 Dec 2026). Builds on
-- 20261208000000_owner_pay_back_and_gcash.sql (payout_limits_at, owed to the owner). period_report_at and opportunity_at
-- are copies of their latest versions with the changes marked "(8 Dec)"; risk_at becomes a thin wrapper over the 30 Nov
-- one (renamed risk_at_base).

-- ───────── Reports ─────────
create or replace function public.period_report_at(p_at timestamptz, p_period text, p_back int)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  w     record;
  c0    jsonb;   -- Finance at the day before the period (= the end of the period before)
  c1    jsonb;   -- Finance at the period's last day so far
  v0    jsonb;   -- Finance at the day before the period before
  nw    jsonb;   -- Finance today (finance_now's arithmetic)
  v_kept numeric;
  v_end   timestamptz;   -- (7 Dec) the end of the period's last day so far (p_at at most)
  v_usual int;           -- (7 Dec) the usual days to collect at that moment
  v_lim   jsonb;         -- (8 Dec) the order of money as of p_at (payout_limits)
begin
  select * into w from public.report_window(p_period, p_back, p_at);
  c0 := public.finance_derive(public.finance_totals(w.f - 1));
  c1 := public.finance_derive(public.finance_totals(w.e));
  v0 := public.finance_derive(public.finance_totals(w.pf - 1));
  nw := case when w.e = w.today then c1 else public.finance_derive(public.finance_totals(w.today)) end;
  -- the inventory reserve as of p_at (funds_summary's rule by entry time; = finance_now()'s at p_at = now())
  v_kept := public.inventory_reserve_at(p_at);
  -- (8 Dec) Safe to distribute, spare cash and what can be paid back: the one helper finance_now and risk_at use
  v_lim := public.payout_limits(nw, v_kept, public.reserve_decision_due_at(p_at));
  -- (7 Dec) 1 µs before midnight, so the moment stays on the period's last Manila day
  v_end := least(p_at, ((w.e + 1)::timestamp at time zone 'Asia/Manila') - interval '1 microsecond');
  v_usual := (public.collection_basis_at(v_end)).usual_days;
  return (
  with
  x as (
    select w.days as days, w.prev_days as prev_days,
           -- pieces sold in each period (completed sales, by business day)
           (select coalesce(sum(i.quantity), 0) from public.sales s join public.sale_items i on i.sale_id = s.id
             where s.status = 'completed' and s.business_date between w.f and w.e)::numeric as pcs,
           (select coalesce(sum(i.quantity), 0) from public.sales s join public.sale_items i on i.sale_id = s.id
             where s.status = 'completed' and s.business_date between w.pf and w.pe)::numeric as prev_pcs,
           (c1 ->> 'net')::numeric - (c0 ->> 'net')::numeric as net,
           (c0 ->> 'net')::numeric - (v0 ->> 'net')::numeric as prev_net,
           (c1 ->> 'gross')::numeric - (c0 ->> 'gross')::numeric as gross,
           (c1 ->> 'discounts')::numeric - (c0 ->> 'discounts')::numeric as discounts,
           (c1 ->> 'cogs')::numeric - (c0 ->> 'cogs')::numeric as cogs,
           (c0 ->> 'cogs')::numeric - (v0 ->> 'cogs')::numeric as prev_cogs,
           (c1 ->> 'opex')::numeric - (c0 ->> 'opex')::numeric as opex,
           (c0 ->> 'opex')::numeric - (v0 ->> 'opex')::numeric as prev_opex,
           (c1 ->> 'tax')::numeric - (c0 ->> 'tax')::numeric as tax,
           (c0 ->> 'tax')::numeric - (v0 ->> 'tax')::numeric as prev_tax,
           (c1 ->> 'net_profit')::numeric - (c0 ->> 'net_profit')::numeric as net_profit,
           (c0 ->> 'net_profit')::numeric - (v0 ->> 'net_profit')::numeric as prev_net_profit,
           (c0 ->> 'cash')::numeric as cash_start, (c1 ->> 'cash')::numeric as cash_end,
           (c1 ->> 'collected')::numeric - (c0 ->> 'collected')::numeric as cash_in,
           (c1 ->> 'capital_cash')::numeric - (c0 ->> 'capital_cash')::numeric as capital_in,
           ((c1 ->> 'paid_company')::numeric + (c1 ->> 'loose_goods')::numeric
             - (c0 ->> 'paid_company')::numeric - (c0 ->> 'loose_goods')::numeric) as stock_out,
           ((c1 ->> 'opex')::numeric - (c0 ->> 'opex')::numeric
             + (c1 ->> 'tax_paid')::numeric - (c0 ->> 'tax_paid')::numeric) as costs_out,
           (c1 ->> 'distributions')::numeric - (c0 ->> 'distributions')::numeric as payouts_out,
           -- now (finance_now's arithmetic, as of p_at's day): cash, payout limit, the reserve for the next order
           (nw ->> 'cash')::numeric as cash_now,
           -- (8 Dec) from payout_limits (0 while the owner is owed)
           (v_lim ->> 'safe')::numeric as safe_now,
           v_kept as reserve_now,
           (v_lim ->> 'spare_cash')::numeric as spare_now,
           (v_lim ->> 'owed_owner')::numeric as owed_owner_now,
           (v_lim ->> 'can_pay_back')::numeric as can_pay_back_now,
           -- (8 Dec) paid back to the owner in the period
           (c1 ->> 'owner_repaid')::numeric - (c0 ->> 'owner_repaid')::numeric as repaid_out,
           -- at the period's last day so far, as the published scorecard shows them
           (c1 ->> 'on_the_way')::numeric as on_the_way, (c1 ->> 'receivables')::numeric as receivables,
           (c1 ->> 'retained')::numeric as profit_kept, (c1 ->> 'capital')::numeric as owner_capital,
           -- (7 Dec) stock the owners paid the supplier for (their own money or an investment)
           ((c1 ->> 'paid_owner')::numeric + (c1 ->> 'paid_investment')::numeric
             - (c0 ->> 'paid_owner')::numeric - (c0 ->> 'paid_investment')::numeric) as owner_stock_out,
           -- (7 Dec) why profit and cash from running the shop differ, each signed by its effect on cash
           -((c1 ->> 'receivables')::numeric - (c0 ->> 'receivables')::numeric) as why_buyers,
           -(((c1 ->> 'inventory')::numeric + (c1 ->> 'on_the_way')::numeric)
             - ((c0 ->> 'inventory')::numeric + (c0 ->> 'on_the_way')::numeric)) as why_stock,
           -- owed_suppliers (ordered − every payment), not suppliers_owed: a batch paid ahead must count here too
           (c1 ->> 'owed_suppliers')::numeric - (c0 ->> 'owed_suppliers')::numeric as why_supplier,
           (c1 ->> 'tax_payable')::numeric - (c0 ->> 'tax_payable')::numeric as why_tax,
           -- (7 Dec) owed in days of sales: what buyers owed at the end of the period's last day (and of the period before)
           (c0 ->> 'receivables')::numeric as receivables_start,
           public.sales_a_day_on(w.e) as sales_a_day,
           case when w.prev_days > 0 then public.sales_a_day_on(w.pe) end as prev_sales_a_day),
  y as (select x.*, x.net - x.cogs as gp, x.prev_net - x.prev_cogs as prev_gp,
               case when x.prev_days > 0 then x.days::numeric / x.prev_days end as k,
               -- (7 Dec)
               x.cash_in - x.stock_out - x.owner_stock_out - x.costs_out as made,
               x.receivables / nullif(x.sales_a_day, 0) as owed_days,
               x.receivables_start / nullif(x.prev_sales_a_day, 0) as prev_owed_days
          from x)
  select jsonb_build_object(
    'run_at', p_at,
    'period', jsonb_build_object('kind', p_period, 'back', p_back, 'today', w.today, 'first_day', w.first_day,
                                 'from', w.f, 'last', w.l, 'to', w.e, 'days', w.days,
                                 'prev_from', w.pf, 'prev_to', w.pe, 'prev_days', w.prev_days,
                                 'window_from', greatest(w.e - 89, w.first_day)),
    'cur', jsonb_build_object('pcs', y.pcs::int, 'net_cents', y.net::bigint, 'gross_cents', y.gross::bigint,
                              'discounts_cents', y.discounts::bigint, 'cogs_cents', y.cogs::bigint,
                              'gross_profit_cents', y.gp::bigint, 'expenses_cents', y.opex::bigint, 'tax_cents', y.tax::bigint,
                              'net_profit_cents', y.net_profit::bigint),
    'prev', case when y.prev_days > 0 then jsonb_build_object(
                              'pcs', y.prev_pcs::int, 'net_cents', y.prev_net::bigint, 'cogs_cents', y.prev_cogs::bigint,
                              'gross_profit_cents', y.prev_gp::bigint, 'expenses_cents', y.prev_opex::bigint,
                              'tax_cents', y.prev_tax::bigint, 'net_profit_cents', y.prev_net_profit::bigint) end,
    'per_day', jsonb_build_object(
      'net_cents', round(y.net / nullif(y.days, 0))::bigint, 'prev_net_cents', round(y.prev_net / nullif(y.prev_days, 0))::bigint,
      'pcs', round(y.pcs / nullif(y.days, 0), 2), 'prev_pcs', round(y.prev_pcs / nullif(y.prev_days, 0), 2),
      'profit_cents', round(y.net_profit / nullif(y.days, 0))::bigint,
      'prev_profit_cents', round(y.prev_net_profit / nullif(y.prev_days, 0))::bigint),
    'ratios', jsonb_build_object(
      'margin_pct', round(100 * y.gp / nullif(y.net, 0), 1), 'prev_margin_pct', round(100 * y.prev_gp / nullif(y.prev_net, 0), 1),
      'price_per_pc_cents', round(y.net / nullif(y.pcs, 0))::bigint, 'prev_price_per_pc_cents', round(y.prev_net / nullif(y.prev_pcs, 0))::bigint,
      'cost_per_pc_cents', round(y.cogs / nullif(y.pcs, 0))::bigint, 'prev_cost_per_pc_cents', round(y.prev_cogs / nullif(y.prev_pcs, 0))::bigint),
    -- changes against the period before, per day open (null when there is nothing to compare)
    'change', jsonb_build_object(
      'net_pct', case when y.prev_days > 0 and y.prev_net > 0 and y.days > 0
                      then round(100 * ((y.net / y.days) / (y.prev_net / y.prev_days) - 1)) end,
      'pcs_pct', case when y.prev_days > 0 and y.prev_pcs > 0 and y.days > 0
                      then round(100 * ((y.pcs / y.days) / (y.prev_pcs / y.prev_days) - 1)) end,
      'profit_pct', case when y.prev_days > 0 and y.prev_net_profit > 0 and y.days > 0
                         then round(100 * ((y.net_profit / y.days) / (y.prev_net_profit / y.prev_days) - 1)) end,
      'margin_pts', case when y.prev_net > 0 and y.net > 0 then round(100 * y.gp / y.net - 100 * y.prev_gp / y.prev_net, 1) end),
    -- profit bridge: the period before at this period's length, then what moved it (volume at the old profit a piece,
    -- price, cost a piece, expenses and tax); none without a period before with sales
    'bridge', case when y.k is not null and y.prev_pcs > 0 then jsonb_build_object(
      'start_cents', round(y.prev_net_profit * y.k)::bigint,
      'volume_cents', round((y.pcs - y.prev_pcs * y.k) * (y.prev_gp / y.prev_pcs))::bigint,
      'price_cents', case when y.pcs > 0 then round(y.pcs * (y.net / y.pcs - y.prev_net / y.prev_pcs)) else 0 end::bigint,
      'cost_cents', case when y.pcs > 0 then round(-y.pcs * (y.cogs / y.pcs - y.prev_cogs / y.prev_pcs)) else 0 end::bigint,
      'expenses_cents', round(-((y.opex + y.tax) - (y.prev_opex + y.prev_tax) * y.k))::bigint,
      'end_cents', y.net_profit::bigint) end,
    -- cash: start + in + owners' capital - stock - costs - payouts - paid back (8 Dec) + other = end
    -- (7 Dec) made = in - stock - owner_stock - costs = (end - start) - capital - owner_stock + payouts = the sum of why
    -- (8 Dec) + paid back: made = (end - start) - capital - owner_stock + payouts + paid back (unchanged SQL)
    'cash', jsonb_build_object(
      'start_cents', y.cash_start::bigint, 'in_cents', y.cash_in::bigint, 'capital_cents', y.capital_in::bigint,
      'stock_cents', y.stock_out::bigint, 'costs_cents', y.costs_out::bigint, 'payouts_cents', y.payouts_out::bigint,
      'other_cents', (y.cash_end - y.cash_start - y.cash_in - y.capital_in + y.stock_out + y.costs_out + y.payouts_out
                      + y.repaid_out)::bigint,
      'end_cents', y.cash_end::bigint,
      'repaid_cents', y.repaid_out::bigint,   -- (8 Dec)
      'owner_stock_cents', y.owner_stock_out::bigint,
      'made_cents', y.made::bigint,
      'made_status', public.cash_made_rag(p_period, y.made, y.payouts_out),
      'why', jsonb_build_object('profit_cents', y.net_profit::bigint, 'buyers_cents', y.why_buyers::bigint,
                                'stock_cents', y.why_stock::bigint, 'supplier_cents', y.why_supplier::bigint,
                                'tax_cents', y.why_tax::bigint)),
    -- (7 Dec) the status uses the unrounded days, as collection_stats_at does, so it always agrees with Risk
    'owed_days', jsonb_build_object(
      'at_end', round(y.owed_days, 2), 'at_prev_end', round(y.prev_owed_days, 2),
      'sales_a_day_cents', round(y.sales_a_day)::bigint, 'usual_days', v_usual,
      'status', public.owed_days_rag(y.owed_days, v_usual)),
    'now', jsonb_build_object(
      'cash_cents', y.cash_now::bigint, 'safe_cents', y.safe_now::bigint, 'reserve_cents', y.reserve_now::bigint,
      'spare_cents', y.spare_now::bigint, 'on_the_way_cents', y.on_the_way::bigint,
      'receivables_cents', y.receivables::bigint, 'profit_kept_cents', y.profit_kept::bigint,
      'owner_capital_cents', y.owner_capital::bigint,
      -- (8 Dec)
      'owed_owner_cents', y.owed_owner_now::bigint, 'can_pay_back_cents', y.can_pay_back_now::bigint))
  from y);
end;
$$;

-- ───────── Opportunity cost as of p_at ─────────
create or replace function public.opportunity_at(p_at timestamptz, p_period text, p_back int)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  w          record;
  r          record;
  v_main     jsonb;
  v_sup_max  numeric;
  v_past_due numeric;
  v_other    jsonb;
  v_payout   jsonb;
  v_status   jsonb;
  v_tot      jsonb;
  v_rel      record;
  v_fund     numeric;
  v_next     numeric;
  v_plan     jsonb;
  v_avg      numeric;
  v_owed     numeric;
  v_stock    numeric;
  c_rate     constant numeric := 3;     -- the owners' cost of money, % a month (MEMORY.md)
  v_days     numeric;
begin
  select * into w from public.report_window(p_period, p_back, p_at);
  select * into r from public.shelf_rates_core(p_at, w.e);

  with
  q as (select w.today as today, w.first_day as first_day, w.f as f, w.l as l, w.e as e, w.pf as pf, w.pe as pe,
               w.days as days, w.prev_days as prev_days),
  -- the clock times this report looks at, in Manila days and never past p_at
  ww as (select w.rs as rs, w.re as re, w.cs as cs, w.ps as ps),
  -- each flavour's stock after each of its movements (sales, restocks, counts, losses); every product counts,
  -- active or not, so making a sold-out flavour inactive can't change the shelf's history
  lv as (select m.product_id, m.id, m.created_at as at,
                sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as level
           from public.stock_movements m where m.created_at <= p_at),
  -- +1 when a flavour comes onto the shelf, -1 when its last piece goes
  ch as (select lv.at, (lv.level > 0)::int - coalesce(lag((lv.level > 0)::int) over (partition by lv.product_id order by lv.at, lv.id), 0) as d from lv),
  -- the shelf by the clock: how many flavours were on it from each change to the next (the last stretch runs to p_at)
  st as (select x.at as s, coalesce(lead(x.at) over (order by x.at), p_at) as e_, sum(x.d) over (order by x.at) as n
           from (select ch.at, sum(ch.d) as d from ch group by ch.at having sum(ch.d) <> 0) x),
  -- a full shelf: the most flavours the shop has had out at once in the 90 days to the period's last day
  rg as (select r.full_shelf as range_),
  -- the days of each stretch in this period and in the period before
  tm as (select st.n, st.n * 10 >= rg.range_ * 7 as full_, st.n > 0 and st.n * 10 <= rg.range_ * 3 as thin,
                greatest(0, extract(epoch from least(st.e_, ww.re) - greatest(st.s, ww.cs))) / 86400 as cur_d,
                greatest(0, extract(epoch from least(st.e_, ww.cs) - greatest(st.s, ww.ps))) / 86400 as prev_d
           from st, ww, rg),
  -- each completed sale at the minute it was rung up, with the flavours on the shelf just before it
  sn as (select x.pcs, x.net, st.n * 10 >= rg.range_ * 7 as full_, st.n > 0 and st.n * 10 <= rg.range_ * 3 as thin,
                x.at >= ww.cs and x.at < ww.re as cur
           from (select s.created_at as at, sum(i.quantity) as pcs, sum(i.line_total_cents)::numeric as net
                   from public.sales s join public.sale_items i on i.sale_id = s.id
                  where (s.status = 'completed' or s.voided_at > p_at) and s.created_at <= p_at group by s.id) x
           join st on x.at > st.s and x.at <= st.e_, ww, rg),
  -- the shop's usual pace over the 90 days (shelf_rates_core): pieces a day with anything on the shelf, with it full
  rate as (select r.open_rate as open_rate, r.full_rate as full_rate, r.price_cents as price),
  -- this period and the one before, by the clock
  sh as (select sum(tm.cur_d) as cur_t, sum(tm.cur_d * tm.n) as cur_nt, sum(tm.prev_d) as prev_t, sum(tm.prev_d * tm.n) as prev_nt,
                coalesce(sum(tm.cur_d) filter (where tm.n = 0), 0) as empty_t, coalesce(sum(tm.cur_d) filter (where tm.thin), 0) as thin_t,
                coalesce(sum(tm.cur_d) filter (where tm.full_), 0) as full_t, coalesce(sum(tm.cur_d) filter (where not tm.full_), 0) as short_t
           from tm),
  cp as (select coalesce(sum(sn.pcs) filter (where sn.full_), 0) as full_pcs, coalesce(sum(sn.pcs) filter (where sn.thin), 0) as thin_pcs,
                coalesce(sum(sn.pcs) filter (where not sn.full_), 0) as short_pcs
           from sn where sn.cur),
  -- landed gross profit a piece over the same 90 days, in centavos (shelf_rates_core: Finance by business day)
  gpp as (select r.gp_per_pc_cents as gp_per_pc),
  -- pieces sold in the period (completed sales, by business day, as on the money side)
  pd as (select coalesce(sum(i.quantity), 0) as pcs from public.sales s join public.sale_items i on i.sale_id = s.id, q
          where (s.status = 'completed' or s.voided_at > p_at) and s.created_at <= p_at and s.business_date between q.f and q.e),
  -- the shelf right now, and since when it has had nothing on it
  nowshelf as (select (select st.n from st order by st.s desc limit 1) as n_now, (select max(st.e_) from st where st.n > 0 and st.e_ < p_at) as empty_since),
  -- how long an order takes to arrive (shelf_rates_core)
  lt as (select r.lead_days as days, r.lead_guess as guess),
  cr as (select coalesce(sum(s.total_cents) filter (where s.payment_method = 'unpaid'), 0)::numeric as credit,
                coalesce(sum(s.total_cents), 0)::numeric as total
           from public.sales s, q where (s.status = 'completed' or s.voided_at > p_at) and s.created_at <= p_at and s.business_date between q.f and q.e),
  -- pieces not sold for want of stock: at least the time with nothing on the shelf at the usual pace when it has stock;
  -- at most what a full shelf usually sells in the time the shelf wasn't full, less what sold in that time
  lo as (select sh.empty_t * rate.open_rate as low_pcs,
                greatest(sh.short_t * rate.full_rate - cp.short_pcs, sh.empty_t * rate.open_rate) as high_pcs
           from sh, rate, cp),
  -- ═══ Why the shelf was empty ═══ Each minute with nothing on the shelf gets the first reason that fits:
  -- supplier slower than usual, waiting for money, no order day, ordered late.
  -- when each batch first came onto the shelf
  -- (Fix 2: with that first restock's id, for br below)
  arrival as (select distinct on (m.batch_id) m.batch_id, m.created_at as at, m.id from public.stock_movements m
               where m.batch_id is not null and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
               order by m.batch_id, m.created_at, m.id),
  -- each supplier payment entered by p_at, and the moment it leaves the fund, the first step that fits:
  -- 0. dated the batch's order day and entered with the order (the order form saves both at once, so the same entry
  --    time): at the order moment, even if the batch came that same day;
  -- 1. dated the batch's arrival day (its received day or the day of its first restock) once it has come: at the arrival
  --    (paid on pick-up, never ahead; the Arrived form enters its payment a few ms before the restocks);
  -- 2. dated its order day and entered on another day: at the order moment;
  -- 3. entered on the day it is dated: when entered;
  -- 4. else at the end of that day.
  -- The order moment is bo's o_at: the order's entry time if entered on its order day, else noon of the order day.
  -- known: whether that moment's time is recorded (false at the end of a day, and at noon of an order day)
  pm as (select z.batch_id, z.cents, z.source,
                case z.step when 1 then z.arrived_at when 3 then z.created_at
                            when 4 then ((z.paid_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'
                            else z.o_at end as at,
                case when z.step in (0, 2) then z.o_known else z.step <> 4 end as known
           from (select y.batch_id, y.amount_cents::numeric as cents, y.source, y.paid_on, y.created_at, a.at as arrived_at,
                        case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                             else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end as o_at,
                        (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on as o_known,
                        -- Fix 1 (carried rule): step 0 only for a batch entered before it came (the order form), so a
                        -- Receive-form or back-filled payment can't read as paid ahead
                        case when y.paid_on = b.ordered_on and y.created_at = b.created_at and (a.at is null or a.at > b.created_at) then 0
                             when a.at is not null and y.paid_on in ((a.at at time zone 'Asia/Manila')::date, b.received_on) then 1
                             when y.paid_on = b.ordered_on and (y.created_at at time zone 'Asia/Manila')::date <> y.paid_on then 2
                             when (y.created_at at time zone 'Asia/Manila')::date = y.paid_on then 3
                             else 4 end as step
                   from public.batch_payments y join public.stock_batches b on b.id = y.batch_id
                        left join arrival a on a.batch_id = y.batch_id
                  where y.created_at <= p_at) z),
  -- the payments made by p_at: a payment whose moment is after p_at isn't paid yet
  pe as (select pm.* from pm where pm.at <= p_at),
  -- each batch: when it was ordered (its entry time if entered on its order day, else noon of the order day), when it came,
  -- its full cost (restocking fees + the pieces at cost: those received once it came, else the order lines it has now, for
  -- a batch entered by p_at; not by the lines' entry time, as "Put back on the way" enters them again with the restock time)
  bo as (select b.id as batch_id, b.batch_no, b.ordered_on, case when a.at is not null then b.received_on end as received_on, a.at as arrived_at,
                case when b.ordered_on is null then null
                     when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                     else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end as o_at,
                -- whether the order's time is recorded (entered on its order day); null with no order day
                (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on as o_known,
                (b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents)::numeric
                  + coalesce(case when a.at is not null
                       then (select sum(m.delta::bigint * coalesce(m.unit_cost_cents, 0)) from public.stock_movements m
                              where m.batch_id = b.id and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at)
                       else (select sum(l.qty::bigint * coalesce(l.unit_cost_cents, 0)) from public.batch_order_lines l
                              where l.batch_id = b.id and b.created_at <= p_at) end, 0) as cost
           from public.stock_batches b left join arrival a on a.batch_id = b.id
          where b.created_at <= p_at or a.at is not null),
  -- the part the company fund pays: the full cost less every owners' and investors' payment entered by p_at, whatever its
  -- moment (their money is never tested against the fund); when Finance books it (ordered, else arrived); and what the
  -- fund paid before it came (ahead, first paid at ahead_at, ahead_known = whether that moment's time is recorded; before
  -- p_at while on the way)
  bt as (select bo.*, bo.cost - coalesce((select sum(p.cents) from pm p where p.batch_id = bo.batch_id and p.source <> 'company'), 0) as company_due,
                coalesce(bo.o_at, bo.arrived_at) as booked_at, coalesce(ah.cents, 0) as ahead, ah.at as ahead_at, ah.known as ahead_known
           from bo left join lateral (select sum(pe.cents) as cents, min(pe.at) as at, (array_agg(pe.known order by pe.at, pe.known desc))[1] as known
                                        from pe
                                       where pe.batch_id = bo.batch_id and pe.source = 'company'
                                         and pe.at < coalesce(bo.arrived_at, p_at)) ah on true),
  -- the rest, due on pick-up, and when the delivery clock starts: the order moment, or the first payment if later (paid at
  -- order); with no order day, a payment before it came shows it was ordered by then
  bx as (select bt.*, greatest(0, bt.company_due - bt.ahead) as pickup,
                case when bt.ahead > 0 then greatest(bt.o_at, bt.ahead_at) else bt.o_at end as oe_at
           from bt),
  -- the company fund moment by moment (Finance's cash): cash sales and buyers' payments in, owners' capital in, company
  -- payments to suppliers, expenses, payouts and stock from before batches out; each when entered, no later than its own day
  fe as (select least(s.created_at, ((s.business_date + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second') as at, s.total_cents::numeric as cents
           from public.sales s where (s.status = 'completed' or s.voided_at > p_at) and s.payment_method::text <> 'unpaid' and s.created_at <= p_at
         union all
         select least(p.created_at, ((p.business_date + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), p.amount_cents
           from public.sale_payments p join public.sales s on s.id = p.sale_id where (s.status = 'completed' or s.voided_at > p_at) and p.created_at <= p_at
         union all
         select least(c.created_at, ((c.put_in_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), c.amount_cents
           from public.capital_contributions c where c.created_at <= p_at
         union all
         select pe.at, -pe.cents from pe where pe.source = 'company'
         union all
         select least(x.created_at, ((x.spent_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), -x.amount_cents
           from public.expenses x where x.created_at <= p_at
         union all
         select least(rl.created_at, ((rl.released_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), -rl.amount_cents
           from public.fund_releases rl where rl.created_at <= p_at
         union all
         -- (8 Dec) pay-backs to the owner leave the fund like payouts
         select least(ob.created_at, ((ob.paid_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), -ob.amount_cents
           from public.owner_repayments ob where ob.created_at <= p_at
         union all
         select m.created_at, -(m.delta::bigint * coalesce(m.unit_cost_cents, 0)) from public.stock_movements m
          where m.batch_id is null and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at),
  -- what each batch owed its supplier at each moment that can change (booked, or a payment): its full cost once booked
  -- (ordered, else arrived), less what had been paid by then
  ow as (select bx.batch_id, c.at,
                case when bx.booked_at <= c.at
                     then greatest(0, bx.cost - coalesce((select sum(p.cents) from pe p where p.batch_id = bx.batch_id and p.at <= c.at), 0))
                     else 0 end as owed
           from bx cross join lateral (select bx.booked_at as at union select p.at from pe p where p.batch_id = bx.batch_id) c
          where c.at is not null),
  -- what the fund could put toward an order, worked out once at every moment it can change (fund entries, completed sales,
  -- tax paid, batches booked, supplier payments): cash, less tax still owed, less what is owed to suppliers on every batch
  -- (each stretch adds its own batch back below); the money kept for the next order counts as available
  avb as (select z.at, (sum(z.fund_d) over wn) - (sum(z.owed_d) over wn)
                     - greatest(0, round((sum(z.sold_d) over wn) * (select st0.tax_rate_bp from public.settings st0 where st0.id = 1) / 10000.0)
                                   - (sum(z.taxp_d) over wn)) as v
            from (select e.at, sum(e.fund_d) as fund_d, sum(e.sold_d) as sold_d, sum(e.taxp_d) as taxp_d, sum(e.owed_d) as owed_d
                    from (select fe.at, fe.cents as fund_d, 0::numeric as sold_d, 0::numeric as taxp_d, 0::numeric as owed_d from fe
                          union all select s.created_at, 0, s.total_cents, 0, 0 from public.sales s where (s.status = 'completed' or s.voided_at > p_at) and s.created_at <= p_at
                          union all select x.created_at, 0, 0, x.amount_cents, 0 from public.expenses x where x.category = 'tax' and x.created_at <= p_at
                          union all select o.at, 0, 0, 0, o.owed - coalesce(lag(o.owed) over (partition by o.batch_id order by o.at), 0) from ow o) e
                   group by e.at) z
          window wn as (order by z.at)),
  avm as (select avb.at from avb),
  -- the stretches with nothing on the shelf; one that follows another with no batch restock in between (a void or a count
  -- put a piece back, and the shelf emptied again before the next batch restock) belongs to the same group. A group ends
  -- where its last stretch ends (at a batch restock, or at stock not from a batch when the next batch restock comes before
  -- the shelf empties again), or is still open (empty now)
  -- Fix 2 (carried rule): only a batch's arrival (its first restock) ends a stretch with that batch, not a top-up
  -- restock of a batch that came earlier (that one ends it as 'other'). Used by the grouping (eg), the group's batch
  -- (gr1) and ended_by.
  br as (select a.id, a.at, a.batch_id from arrival a),
  es as (select st.s, st.e_ as e, lag(st.e_) over (order by st.s) as prev_e from st where st.n = 0 and st.e_ > st.s),
  eg as (select es.s, es.e,
                sum(case when es.prev_e is null or exists (select 1 from br where br.at >= es.prev_e and br.at <= es.s) then 1 else 0 end)
                  over (order by es.s) as g_no
           from es),
  -- each group's batch: the one whose restock ended it; else (the group is open, or stock not from a batch ended it: a void
  -- or a count) the earliest by order moment of the batches on the way when it ended (ordered by then, not come by then;
  -- an open group ends at p_at); else none. A batch ordered after the group ended is never its batch
  gr0 as (select eg.g_no, min(eg.s) as g_s, max(eg.e) as g_e, max(eg.e) >= p_at as g_open from eg group by eg.g_no),
  gr1 as (select g.*, coalesce((select br.batch_id from br where br.at = g.g_e order by br.id limit 1),
                               (select x.batch_id from bx x where x.o_at <= g.g_e and (x.arrived_at is null or x.arrived_at > g.g_e)
                                 order by x.o_at, x.batch_no limit 1)) as batch_id
            from gr0 g),
  -- the usual delivery for each group: the order-to-arrival days of the last 10 orders that came by the day it began
  -- (not its own batch), with the 7-day starting guess counted as one more order, at least 1 day (as the plan's L)
  gr as (select g.*, ld.lead_d, ld.lead_guess, make_interval(secs => ld.lead_d * 86400) as lead_iv
           from gr1 g cross join lateral (
             select greatest(1, (coalesce(sum(z.d), 0) + 7)::float8 / (count(z.d) + 1)) as lead_d, count(z.d) = 0 as lead_guess
               from (select b.received_on - b.ordered_on as d from public.stock_batches b
                      where b.ordered_on is not null and b.received_on is not null and b.received_on >= b.ordered_on
                        and b.id is distinct from g.batch_id and b.received_on <= (g.g_s at time zone 'Asia/Manila')::date and exists (select 1 from arrival a where a.batch_id = b.id)
                      order by b.received_on desc, b.batch_no desc limit 10) z) ld),
  -- the group with its batch's terms; latest on time = when the shelf emptied, less the usual delivery; last_cost = the full
  -- cost of the latest batch the company fund paid for (the yardstick when nothing is on order)
  gx as (select gr.*, x.batch_no, x.ordered_on, x.o_at, x.o_known, x.oe_at, x.arrived_at, x.company_due, x.ahead, x.ahead_at, x.ahead_known, x.pickup,
                gr.g_s - gr.lead_iv as t_on_time,
                -- Fix 5 (carried rule): the yardstick is the latest company-paid batch booked by the stretch's end, so a
                -- batch ordered later can't make an earlier stretch read as waiting for money
                (select l.cost from bx l where l.company_due > 0 and l.booked_at <= gr.g_e
                  order by l.booked_at desc nulls last, l.batch_no desc limit 1) as last_cost
           from gr left join bx x on x.batch_id = gr.batch_id),
  -- that money for each group's own order (its batch not counted as owed), at every moment from the last change at or
  -- before its latest on-time moment to the end of the stretch (or its order, if later): all the moments its tests look at
  gw as materialized (select gx.g_no, gx.batch_id, coalesce((select max(b.at) from avb b where b.at <= gx.t_on_time), '-infinity'::timestamptz) as w0,
                greatest(gx.g_e, coalesce(gx.oe_at, gx.g_e)) as w1
           from gx),
  av as (select gw.g_no, b.at,
                b.v + coalesce((select o.owed from ow o where o.batch_id = gw.batch_id and o.at <= b.at order by o.at desc limit 1), 0) as v
           from gw join avb b on b.at >= gw.w0 and b.at <= gw.w1),
  -- money enough: after the last moment from the latest on-time moment to the order with too little to pay what was paid
  -- ahead, the next moment the money changed (no later than the order); days late = the order, less the later of the two;
  -- due_at = when its batch was due: the start of the delivery clock + the usual delivery (not capped at p_at)
  me as (select gx.g_no,
                case when ls.at is not null
                     then greatest(gx.t_on_time, least(gx.oe_at, (select min(a.at) from avm a where a.at > ls.at))) end as money_enough_at
           from gx cross join lateral (
             select max(p.at) as at
               from (select gx.t_on_time as at union all select a.at from avm a where a.at > gx.t_on_time and a.at < gx.oe_at) p
              where gx.ahead > 0 and gx.oe_at > gx.t_on_time
                and coalesce((select v.v from av v where v.g_no = gx.g_no and v.at <= p.at order by v.at desc limit 1), 0) < gx.ahead) ls),
  mx as (select gx.*, me.money_enough_at,
                case when gx.oe_at is not null
                     then greatest(0, extract(epoch from gx.oe_at - greatest(gx.t_on_time, coalesce(me.money_enough_at, gx.t_on_time))) / 86400) end as days_late,
                case when gx.g_open and gx.oe_at is not null then greatest(p_at, gx.oe_at + gx.lead_iv) end as expected_at,
                -- Fix 4 (carried rule): due_at is empty only without a batch or a delivery-clock start. The clock starts
                -- at the order moment, or at the first company payment ahead when later; so a batch with no order day
                -- that was paid ahead is due that payment's moment + the usual delivery (the published SQL already gives
                -- this through oe_at; written out so the rule reads as the README states it)
                case when gx.batch_id is null or gx.oe_at is null then null else gx.oe_at + gx.lead_iv end as due_at
           from gx join me using (g_no)),
  -- the time to split: each empty stretch, and for the open group the time from p_at to when its batch is expected
  gs as (select eg.g_no, eg.s, eg.e, false as proj from eg
         union all
         select mx.g_no, p_at, mx.expected_at, true from mx where mx.expected_at > p_at),
  -- the reason can change only at these moments, so each piece between two of them takes the reason at its middle
  bp as (select distinct gs.g_no, gs.proj, gs.s, c.t
           from gs join mx using (g_no)
           cross join lateral (
             select gs.s as t union all select gs.e union all select p_at
             union all select a.at from avm a union all select a.at + mx.lead_iv from avm a
             union all select x.oe_at + mx.lead_iv from bx x where x.oe_at is not null
             union all select x.arrived_at from bx x where x.arrived_at is not null
             union all select mx.ahead_at union all select mx.ahead_at + mx.lead_iv) c
          where c.t >= gs.s and c.t <= gs.e),
  pc as (select bp.g_no, bp.proj, bp.t as a, lead(bp.t) over (partition by bp.g_no, bp.proj, bp.s order by bp.t) as b from bp),
  cz as (select pc.g_no, pc.proj, pc.a, pc.b, pc.a + (pc.b - pc.a) / 2 as m, pc.a + (pc.b - pc.a) / 2 - mx.lead_iv as tau,
                mx.batch_id, mx.o_at, mx.company_due, mx.ahead, mx.ahead_at, mx.pickup, mx.last_cost
           from pc join mx using (g_no) where pc.b > pc.a),
  -- tau = the latest moment an order could go in and still arrive by this minute on a usual delivery; after p_at the
  -- money stays as it is at p_at
  cause as (
    select cz.g_no, cz.proj, cz.a, cz.b,
           case when exists (select 1 from bx x where x.oe_at <= cz.tau and (x.arrived_at is null or x.arrived_at > cz.m)) then 'supplier'
                when (cz.batch_id is not null and cz.company_due > 0
                       and ((cz.ahead > 0 and cz.tau < cz.ahead_at and av1.v < cz.ahead)
                         or (cz.pickup > 0 and av2.v - case when cz.ahead_at > cz.m then cz.ahead else 0 end < cz.pickup)))
                  or (cz.batch_id is null and av1.v < cz.last_cost) then 'money'
                when cz.batch_id is not null and cz.o_at is null then 'unknown'
                else 'late' end as cause
      from cz
      cross join lateral (select coalesce((select v.v from av v where v.g_no = cz.g_no and v.at <= least(cz.tau, p_at) order by v.at desc limit 1), 0) as v) av1
      cross join lateral (select coalesce((select v.v from av v where v.g_no = cz.g_no and v.at <= least(cz.m, p_at) order by v.at desc limit 1), 0) as v) av2),
  -- the period's empty time by reason
  cd as (select c.cause, sum(greatest(0, extract(epoch from least(c.b, ww.re) - greatest(c.a, ww.cs)))) / 86400 as d
           from cause c, ww where not c.proj group by c.cause),
  cp2 as (select sum(cd.d) filter (where cd.cause = 'late') as late, sum(cd.d) filter (where cd.cause = 'money') as money,
                 sum(cd.d) filter (where cd.cause = 'unknown') as unknown, sum(cd.d) filter (where cd.cause = 'supplier') as supplier from cd),
  -- the open group (empty now): so far, and to when its batch is expected
  nw as (select o.g_no, o.g_s, o.batch_no, o.expected_at, o.due_at,
                (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj) as so_far,
                (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no) as e_all
           from (select 1) one left join mx o on o.g_open, nowshelf
          where nowshelf.n_now = 0 and nowshelf.empty_since is not null),
  -- (gaps) each group's empty time in the period by reason, and the open group's to when its batch is expected
  gd as (select c.g_no, c.cause, sum(greatest(0, extract(epoch from least(c.b, ww.re) - greatest(c.a, ww.cs)))) / 86400 as d
           from cause c, ww where not c.proj group by c.g_no, c.cause),
  gp as (select gd.g_no, sum(gd.d) as total, sum(gd.d) filter (where gd.cause = 'late') as late, sum(gd.d) filter (where gd.cause = 'money') as money,
                sum(gd.d) filter (where gd.cause = 'unknown') as unknown, sum(gd.d) filter (where gd.cause = 'supplier') as supplier
           from gd group by gd.g_no),
  ge as (select c.g_no, sum(extract(epoch from c.b - c.a)) / 86400 as total,
                sum(extract(epoch from c.b - c.a)) filter (where c.cause = 'late') / 86400 as late,
                sum(extract(epoch from c.b - c.a)) filter (where c.cause = 'money') / 86400 as money,
                sum(extract(epoch from c.b - c.a)) filter (where c.cause = 'supplier') / 86400 as supplier
           from cause c group by c.g_no),
  -- the stretches in the period (gaps)
  gx2 as (select mx.*, gp.total, gp.late, gp.money, gp.unknown, gp.supplier,
                 ge.total as e_total, ge.late as e_late, ge.money as e_money, ge.supplier as e_supplier
            from mx left join gp on gp.g_no = mx.g_no left join ge on ge.g_no = mx.g_no, ww
           where mx.g_s < ww.re and mx.g_e > ww.cs),
  -- a batch on the way now (ordered, not come by p_at): how many days past its due day (the clock's start + the usual delivery)
  pdue as (select max(extract(epoch from p_at - (x.oe_at + make_interval(secs => lt.days::float8 * 86400)))) / 86400 as d
             from bx x, lt where x.arrived_at is null and x.oe_at is not null)
  select jsonb_build_object(
    'run_at', p_at,
    'period', jsonb_build_object('kind', p_period, 'back', p_back, 'today', q.today, 'first_day', q.first_day,
                                 'from', q.f, 'last', q.l, 'to', q.e, 'days', q.days,
                                 'prev_from', q.pf, 'prev_to', q.pe, 'prev_days', q.prev_days,
                                 'window_from', greatest(q.e - 89, q.first_day)),
    'shelf', jsonb_build_object(
      'full_shelf', rg.range_,
      'on_shelf_avg', round((sh.cur_nt / nullif(sh.cur_t, 0))::numeric, 2),
      'shelf_pct', round((100 * sh.cur_nt / nullif(sh.cur_t * rg.range_, 0))::numeric),
      'prev_shelf_pct', round((100 * sh.prev_nt / nullif(sh.prev_t * rg.range_, 0))::numeric),
      'empty_days', round(sh.empty_t::numeric, 2), 'thin_days', round(sh.thin_t::numeric, 2),
      'full_days', round(sh.full_t::numeric, 2),
      'pace_open', round(rate.open_rate, 2), 'pace_full', round(rate.full_rate, 2),
      'full_pcs_per_day', round((cp.full_pcs / nullif(sh.full_t, 0))::numeric, 2),
      'thin_pcs_per_day', round((cp.thin_pcs / nullif(sh.thin_t, 0))::numeric, 2),
      'pcs', pd.pcs::int,
      'credit_share', round(cr.credit / nullif(cr.total, 0), 4),
      -- opportunity cost of an empty shelf: the gross profit the shop would have made with stock, at its usual pace
      'gp_per_pc_cents', round(gpp.gp_per_pc)::bigint,
      'empty_day_cents', round(rate.open_rate * gpp.gp_per_pc)::bigint,
      'full_day_cents', round(rate.full_rate * gpp.gp_per_pc)::bigint,
      'lead_days', round(lt.days, 2), 'lead_guess', lt.guess, 'measured_deliveries', r.measured_deliveries),
    'lost', jsonb_build_object(
      'low_pcs', round(lo.low_pcs), 'high_pcs', round(lo.high_pcs),
      'low_sales_cents', round(lo.low_pcs * rate.price)::bigint, 'high_sales_cents', round(lo.high_pcs * rate.price)::bigint,
      'low_cents', round(lo.low_pcs * gpp.gp_per_pc)::bigint,
      'high_cents', round(lo.high_pcs * gpp.gp_per_pc)::bigint,
      -- ordering on time would have saved: the ordered-late part, and at most that plus the part with no order day
      'saved_low_cents', (case when coalesce(cp2.late, 0) = 0 then 0 else round(cp2.late * rate.open_rate * gpp.gp_per_pc) end)::bigint,
      'saved_high_cents', (case when coalesce(cp2.late, 0) + coalesce(cp2.unknown, 0) = 0 then 0
                                else round((coalesce(cp2.late, 0) + coalesce(cp2.unknown, 0)) * rate.open_rate * gpp.gp_per_pc) end)::bigint,
      'sellout_cents', round(lt.days * rate.open_rate * gpp.gp_per_pc)::bigint),
    -- why the shelf was empty in the period: days (2 decimals) and lost profit (centavos), each rounded on its own
    'causes', jsonb_build_object(
      'late', jsonb_build_object('days', round(coalesce(cp2.late, 0)::numeric, 2),
                                 'cents', (case when coalesce(cp2.late, 0) = 0 then 0 else round(cp2.late * rate.open_rate * gpp.gp_per_pc) end)::bigint),
      'supplier', jsonb_build_object('days', round(coalesce(cp2.supplier, 0)::numeric, 2),
                                     'cents', (case when coalesce(cp2.supplier, 0) = 0 then 0 else round(cp2.supplier * rate.open_rate * gpp.gp_per_pc) end)::bigint),
      'money', jsonb_build_object('days', round(coalesce(cp2.money, 0)::numeric, 2),
                                  'cents', (case when coalesce(cp2.money, 0) = 0 then 0 else round(cp2.money * rate.open_rate * gpp.gp_per_pc) end)::bigint),
      'unknown', jsonb_build_object('days', round(coalesce(cp2.unknown, 0)::numeric, 2),
                                    'cents', (case when coalesce(cp2.unknown, 0) = 0 then 0 else round(cp2.unknown * rate.open_rate * gpp.gp_per_pc) end)::bigint)),
    -- the shelf right now follows the open group: its start, its empty time so far, and to when its batch is expected
    'empty_now', case when nowshelf.n_now = 0 and nowshelf.empty_since is not null then jsonb_build_object(
      'since', nw.g_s, 'days', round(nw.so_far::numeric, 2), 'cents', round(nw.so_far * rate.open_rate * gpp.gp_per_pc)::bigint,
      'batch_no', nw.batch_no, 'due_at', nw.due_at, 'expected_arrival', nw.expected_at,
      'to_arrival_cents', case when nw.expected_at is not null
                               then (case when coalesce(nw.e_all, 0) = 0 then 0 else round(nw.e_all * rate.open_rate * gpp.gp_per_pc) end)::bigint end) end,
    'stretches', coalesce((select jsonb_agg(jsonb_build_object(
      'started_at', g.g_s, 'ended_at', case when not g.g_open then g.g_e end, 'is_open', g.g_open,
      -- what ended a closed stretch: a restock of its batch ('batch'), else the first movement that put a piece back then:
      -- a count, a void, or other stock not from a batch; null while it is still open
      'ended_by', case when g.g_open then null
                       when exists (select 1 from br where br.at = g.g_e) then 'batch'
                       else coalesce((select case m.kind when 'count' then 'count' when 'void' then 'void' else 'other' end
                                        from public.stock_movements m where m.created_at = g.g_e and m.delta > 0 order by m.id limit 1), 'other') end,
      'batch_no', g.batch_no, 'ordered_on', g.ordered_on, 'order_time_known', g.o_known,
      -- paid ahead after the order: the delivery clock counts from that payment (null when it counts from the order)
      'counted_from', case when g.ahead > 0 and (g.o_at is null or g.ahead_at > g.o_at) then g.oe_at end,
      -- whether that payment's time is recorded (false at the end of its day, or at noon of an order day); null without it
      'counted_from_time_known', case when g.ahead > 0 and (g.o_at is null or g.ahead_at > g.o_at) then g.ahead_known end,
      'latest_on_time', g.t_on_time, 'money_enough_at', g.money_enough_at,
      'days_late', round(g.days_late::numeric, 2),
      'lead_days', round(g.lead_d::numeric, 2), 'lead_guess', g.lead_guess,
      -- empty days in the period (2 decimals) and the profit they cost (centavos), each rounded on its own
      'days', round(coalesce(g.total, 0)::numeric, 2),
      'cents', (case when coalesce(g.total, 0) = 0 then 0 else round(g.total * rate.open_rate * gpp.gp_per_pc) end)::bigint,
      'causes', jsonb_build_object(
        'late', jsonb_build_object('days', round(coalesce(g.late, 0)::numeric, 2),
                                   'cents', (case when coalesce(g.late, 0) = 0 then 0 else round(g.late * rate.open_rate * gpp.gp_per_pc) end)::bigint),
        'supplier', jsonb_build_object('days', round(coalesce(g.supplier, 0)::numeric, 2),
                                       'cents', (case when coalesce(g.supplier, 0) = 0 then 0 else round(g.supplier * rate.open_rate * gpp.gp_per_pc) end)::bigint),
        'money', jsonb_build_object('days', round(coalesce(g.money, 0)::numeric, 2),
                                    'cents', (case when coalesce(g.money, 0) = 0 then 0 else round(g.money * rate.open_rate * gpp.gp_per_pc) end)::bigint),
        'unknown', jsonb_build_object('days', round(coalesce(g.unknown, 0)::numeric, 2),
                                      'cents', (case when coalesce(g.unknown, 0) = 0 then 0 else round(g.unknown * rate.open_rate * gpp.gp_per_pc) end)::bigint)),
      -- when the batch was due (the delivery clock's start + the usual delivery, not capped at p_at), and, for the open
      -- group only, when it is expected and what the gap will have cost by then, from its start
      'due_at', g.due_at, 'expected_arrival', g.expected_at,
      'to_arrival', case when g.expected_at is not null then jsonb_build_object(
        'cents', (case when coalesce(g.e_total, 0) = 0 then 0 else round(g.e_total * rate.open_rate * gpp.gp_per_pc) end)::bigint,
        'late_cents', (case when coalesce(g.e_late, 0) = 0 then 0 else round(g.e_late * rate.open_rate * gpp.gp_per_pc) end)::bigint,
        'money_cents', (case when coalesce(g.e_money, 0) = 0 then 0 else round(g.e_money * rate.open_rate * gpp.gp_per_pc) end)::bigint,
        'supplier_cents', (case when coalesce(g.e_supplier, 0) = 0 then 0 else round(g.e_supplier * rate.open_rate * gpp.gp_per_pc) end)::bigint) end)
      order by g.g_s) from gx2 g), '[]'::jsonb)),
    (select max(coalesce(g.supplier, 0)) from gx2 g),
    (select pdue.d from pdue)
  into v_main, v_sup_max, v_past_due
  from q, rg, sh, cp, rate, gpp, pd, nowshelf, lt, cr, lo, cp2 left join nw on true;

  -- ───────── Section D: other opportunity costs (this period only) ─────────
  if p_back = 0 then
    v_tot := public.finance_derive(public.finance_totals(w.today));
    -- D2: what buyers owe at each day's end (Finance's receivables: net sales less money collected, by business day),
    -- today and on average over the last 30 days open
    with dd as (select g::date as d from generate_series(greatest(w.today - 29, w.first_day), w.today, interval '1 day') g),
         rv as (select dd.d,
                       coalesce((select sum(s.total_cents) from public.sales s where s.status = 'completed' and s.business_date <= dd.d), 0)
                       - coalesce((select sum(s.total_cents - s.balance_cents
                                              - coalesce((select sum(p.amount_cents) from public.sale_payments p where p.sale_id = s.id), 0))
                                     from public.sales s where s.status = 'completed' and s.business_date <= dd.d), 0)
                       - coalesce((select sum(p.amount_cents) from public.sale_payments p join public.sales s on s.id = p.sale_id
                                    where s.status = 'completed' and p.business_date <= dd.d), 0) as cents
                  from dd)
    select avg(rv.cents) into v_avg from rv;
    v_owed := (v_tot ->> 'receivables')::numeric;
    -- D3: the stock on the shelf at landed cost (Finance's inventory)
    v_stock := (v_tot ->> 'inventory')::numeric;

    -- D1: the latest payout, while no supplier payment has been made since for a batch ordered since it
    select rl.amount_cents, rl.released_on into v_rel
      from public.fund_releases rl where rl.created_at <= p_at and rl.released_on <= w.today
     order by rl.released_on desc, rl.created_at desc limit 1;
    if found and not exists (
         select 1 from public.batch_payments y join public.stock_batches b on b.id = y.batch_id
          where y.created_at <= p_at and y.paid_on >= v_rel.released_on
            and coalesce(b.ordered_on, b.received_on, (b.created_at at time zone 'Asia/Manila')::date) >= v_rel.released_on) then
      -- the fund now: cash, less tax still owed, less what batches that have arrived still owe their supplier (what a
      -- batch on the way owes is the next batch's cost below, so it isn't taken off twice); the inventory reserve counts
      with bm as (select x.batch_id, x.cost_cents, x.ordered_day,
                         x.cost_cents - coalesce((select sum(y.amount_cents) from public.batch_payments y
                                                   where y.batch_id = x.batch_id and y.paid_on <= w.today and y.created_at <= p_at), 0) as owed,
                         exists (select 1 from public.stock_movements m where m.batch_id = x.batch_id and m.kind in ('opening', 'restock')
                                    and m.delta > 0 and m.created_at <= p_at) as arrived,
                         b.batch_no, b.created_at
                    from public.batch_money() x join public.stock_batches b on b.id = x.batch_id)
      select (v_tot ->> 'cash')::numeric - greatest(0, (v_tot ->> 'tax_payable')::numeric)
             - coalesce((select sum(greatest(0, case when bm.ordered_day <= w.today then bm.owed else 0 end)) from bm where bm.arrived), 0),
             -- the next batch: the oldest on the way that still owes, else the plan's next order
             (select bm.owed from bm where not bm.arrived and bm.created_at <= p_at and bm.owed > 0
               order by bm.ordered_day, bm.batch_no limit 1)
        into v_fund, v_next;
      -- else the plan's order; when the fund can't pay for any piece of it, the batch the shop needs (one batch's
      -- need); no next batch when nothing is needed. The same next batch as the Risk report's (risk_at), so D1 there
      -- (R6) and here are one figure
      if v_next is null then
        v_plan := public.batch_plan_at(p_at);
        v_next := case when (v_plan -> 'order' ->> 'pieces')::int > 0 then (v_plan -> 'order' ->> 'cost_cents')::numeric
                       when (v_plan -> 'need' ->> 'pieces')::numeric > 0 then (v_plan -> 'need' ->> 'cost_cents')::numeric end;
      end if;
      if v_next is not null then
        v_payout := jsonb_build_object('uncovered_cents', least(v_rel.amount_cents, greatest(0, v_next - v_fund))::bigint,
                                       'released_cents', v_rel.amount_cents, 'released_on', v_rel.released_on,
                                       'next_batch_cents', v_next::bigint, 'fund_cents', v_fund::bigint);
      end if;
    end if;
    v_other := jsonb_build_object(
      'owed_now_cents', v_owed::bigint, 'owed_avg_30d_cents', round(coalesce(v_avg, 0))::bigint,
      'owed_avg_cost_month_cents', round(coalesce(v_avg, 0) * c_rate / 100)::bigint,
      'owed_now_cost_month_cents', round(v_owed * c_rate / 100)::bigint,
      'stock_cents', v_stock::bigint, 'stock_cost_month_cents', round(v_stock * c_rate / 100)::bigint,
      'money_rate_pct_month', c_rate, 'payout', v_payout);
  end if;

  -- ───────── Status (consultant Page 1): green "On track", amber "Watch", red "Act now" ─────────
  -- A cause under 0.05 day (about an hour) is left out of the sentences and doesn't turn a status.
  v_days := (v_main -> 'shelf' ->> 'empty_days')::numeric;
  v_status := jsonb_build_object(
    'lost', case when v_days = 0 then 'green' when v_days < w.days / 7.0 then 'amber' else 'red' end,
    'saved', case when (v_main -> 'causes' -> 'late' ->> 'days')::numeric > 0.05 then 'red' else 'green' end,
    'late', case when (v_main -> 'causes' -> 'late' ->> 'days')::numeric > 0.05 then 'red' else 'green' end,
    'money', case when (v_main -> 'causes' -> 'money' ->> 'days')::numeric > 0.05 then 'red' else 'green' end,
    'unknown', case when (v_main -> 'causes' -> 'unknown' ->> 'days')::numeric > 0.05 then 'amber' else 'green' end,
    'supplier', case when coalesce(v_sup_max, 0) >= 2 or (p_back = 0 and coalesce(v_past_due, 0) > 2) then 'red'
                     when coalesce(v_sup_max, 0) >= 0.5 then 'amber' else 'green' end,
    'payout', case when v_payout is null then null when (v_payout ->> 'uncovered_cents')::numeric > 0 then 'red' else 'green' end,
    'empty_now', case when v_main -> 'empty_now' = 'null'::jsonb then 'green' else 'red' end);

  return v_main || jsonb_build_object('other', v_other, 'status', v_status);
end;
$$;

-- Risk: Safe to distribute and Suggested follow the order of money; the payout shows what is owed to the owner. A
-- wrapper over the 30 Nov risk_at (renamed risk_at_base, its revoked access kept). The old Suggested = max(0, min(old
-- safe, fund now − hold)), and the new safe ≤ the old one (it is 0 while the owner is owed, else the same formula), so
-- min(new safe, old Suggested) = max(0, min(new safe, fund now − hold)).
alter function public.risk_at(timestamptz) rename to risk_at_base;
create function public.risk_at(p_at timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  r      jsonb := public.risk_at_base(p_at);
  l      jsonb := public.payout_limits_at(p_at);
  v_safe numeric;
  v_sugg numeric;
begin
  v_safe := (l ->> 'safe')::numeric;
  v_sugg := least(v_safe, (r -> 'payout' ->> 'suggested_cents')::numeric);
  return jsonb_set(r, '{payout}', (r -> 'payout') || jsonb_build_object(
    'safe_cents', v_safe::bigint, 'suggested_cents', v_sugg::bigint,
    'owed_owner_cents', (l ->> 'owed_owner')::numeric::bigint,
    'can_pay_back_cents', (l ->> 'can_pay_back')::numeric::bigint,
    'reserve_due', (l ->> 'reserve_due')::boolean,
    'status', (r -> 'payout' -> 'status')
              || jsonb_build_object('suggested', case when v_safe > v_sugg then 'amber' else 'green' end)));
end;
$$;

-- ───────── Grants ─────────
-- Internal.
revoke all on function public.period_report_at(timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.opportunity_at(timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.risk_at(timestamptz) from public, anon, authenticated;
revoke all on function public.risk_at_base(timestamptz) from public, anon, authenticated;
