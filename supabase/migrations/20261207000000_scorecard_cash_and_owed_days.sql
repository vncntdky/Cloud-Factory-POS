-- Scorecard: Cash from running the shop, and Owed in days of sales (7 Dec 2026).
--
-- period_report_at keeps its signature and every key it had; the wrapper period_report is unchanged. Added:
--   cash.owner_stock_cents  stock the owners paid the supplier for in the period (their own money or an investment)
--   cash.made_cents         Cash from running the shop = collected − stock paid (whoever paid it: the fund, loose goods,
--                           the owners) − running costs − tax paid
--                           = Δcash − Δowner capital + payouts (owner capital = capital put in + the owners' stock payments)
--                           = the sum of cash.why
--   cash.made_status        green when it is ₱0 or more and at least the period's payouts, else amber; never red (a planned
--                           pick-up makes a month negative, and Risk already warns about pick-ups); none for a week
--   cash.why                why profit and this figure differ, each part signed by its effect on cash:
--                           profit = Δnet profit, buyers = −Δowed by buyers, stock = −Δ(inventory + on the way),
--                           supplier = +Δowed to suppliers (ordered − all payments), tax = +Δtax still to pay
--   owed_days               what buyers owed at the end of the period's last day (by payment date, Finance's receivables)
--                           ÷ sales a day over the 30 days to that day; the period before's the same way; the usual days
--                           to collect at that moment; the status by Risk's rule (green up to the usual days, amber to 14,
--                           red over 14), so the Scorecard and Risk agree
-- New internal helpers: cash_made_rag, owed_days_rag, sales_a_day_on. Nothing here reads or returns a buyer's name: only
-- Finance totals, sales totals and collection_basis_at's numbers.
--
-- The body of period_report_at below is 20261130040000_scorecard_reports.sql's, with the additions marked "(7 Dec)".

-- ───────── Status rules and sales a day ─────────
-- Cash from running the shop: green at ₱0 or more and at least the payouts; amber otherwise; never red; none for a week.
create or replace function public.cash_made_rag(p_period text, p_made numeric, p_payouts numeric)
returns text
language sql immutable set search_path = ''
as $$
  select case when p_period = 'week' or p_made is null then null
              when p_made >= greatest(0, p_payouts) then 'green'
              else 'amber' end
$$;

-- Owed in days of sales: collection_stats_at's status.days_of_sales rule (green up to the usual days, amber to 14, red
-- over 14; none without a figure).
create or replace function public.owed_days_rag(p_days numeric, p_usual int)
returns text
language sql immutable set search_path = ''
as $$
  select case when p_days is null then null
              when p_days <= p_usual then 'green'
              when p_days <= 14 then 'amber'
              else 'red' end
$$;

-- Sales a day on a day: completed sales by business day over the 30 days to p_day ÷ the days open in that window (30, or
-- fewer from the first sale's day). Null without sales in the window. Completed sales only, by business day (Finance's
-- reading): it equals collection_stats_at's figure at now, and differs at a past moment only when a sale was voided or
-- back-dated later (collection_stats_at counts sales entered by then and not voided by then).
create or replace function public.sales_a_day_on(p_day date)
returns numeric
language sql stable set search_path = ''
as $$
  select sum(s.total_cents) filter (where s.business_date between p_day - 29 and p_day)::numeric
         / nullif(least(30, p_day - min(s.business_date) + 1), 0)
    from public.sales s
   where s.status = 'completed' and s.business_date <= p_day
$$;

-- ───────── Money: the period against the one before ─────────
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
begin
  select * into w from public.report_window(p_period, p_back, p_at);
  c0 := public.finance_derive(public.finance_totals(w.f - 1));
  c1 := public.finance_derive(public.finance_totals(w.e));
  v0 := public.finance_derive(public.finance_totals(w.pf - 1));
  nw := case when w.e = w.today then c1 else public.finance_derive(public.finance_totals(w.today)) end;
  -- the inventory reserve as of p_at (funds_summary's rule by entry time; = finance_now()'s at p_at = now())
  v_kept := public.inventory_reserve_at(p_at);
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
           greatest(0, least((nw ->> 'retained')::numeric,
                             (nw ->> 'cash')::numeric - greatest(0, (nw ->> 'tax_payable')::numeric) - (nw ->> 'suppliers_owed')::numeric - v_kept)) as safe_now,
           v_kept as reserve_now,
           (nw ->> 'cash')::numeric - greatest(0, (nw ->> 'tax_payable')::numeric) - (nw ->> 'suppliers_owed')::numeric - v_kept as spare_now,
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
    -- cash: start + in + owners' capital - stock - costs - payouts + other = end
    -- (7 Dec) made = in - stock - owner_stock - costs = (end - start) - capital - owner_stock + payouts = the sum of why
    'cash', jsonb_build_object(
      'start_cents', y.cash_start::bigint, 'in_cents', y.cash_in::bigint, 'capital_cents', y.capital_in::bigint,
      'stock_cents', y.stock_out::bigint, 'costs_cents', y.costs_out::bigint, 'payouts_cents', y.payouts_out::bigint,
      'other_cents', (y.cash_end - y.cash_start - y.cash_in - y.capital_in + y.stock_out + y.costs_out + y.payouts_out)::bigint,
      'end_cents', y.cash_end::bigint,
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
      'owner_capital_cents', y.owner_capital::bigint))
  from y);
end;
$$;

revoke all on function public.period_report_at(timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.cash_made_rag(text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.owed_days_rag(numeric, int) from public, anon, authenticated;
revoke all on function public.sales_a_day_on(date) from public, anon, authenticated;
