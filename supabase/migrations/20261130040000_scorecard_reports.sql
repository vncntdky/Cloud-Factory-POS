-- Scorecard: period_report(), shelf_report() (M5). Owner: package P2 (see the build design).
--
-- The owner-approved scorecard's other datasets (analysis/scorecard/queries.json), ported mechanically as M3 is:
--   money                   -> period_report_at / period_report: sales, profit and cash for the period and the one before
--   daily, flavours, lines  -> shelf_report_at / shelf_report: the shelf day by day, each flavour and each product line
-- '{{period}}' -> p_period, {{back}} -> p_back, now() -> p_at, manila_today() -> the Manila day of p_at; the period from
-- report_window (M3). finance_report(f, e) and finance_report(pf, pe) become finance_derive(finance_totals(day)) at
-- pf - 1, f - 1 (= pe) and e, so no buyer's name is read. Money in centavos. The owed dataset is replaced by the Risk
-- report's credit block (collection_stats_at, M1).
--
--   period_report_at(p_at, p_period, p_back) / period_report(p_period, p_back)   owner and manager
--   shelf_report_at(p_at, p_period, p_back)  / shelf_report(p_period, p_back)    owner and manager

-- ───────── Money: the period against the one before ─────────
create function public.period_report_at(p_at timestamptz, p_period text, p_back int)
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
begin
  select * into w from public.report_window(p_period, p_back, p_at);
  c0 := public.finance_derive(public.finance_totals(w.f - 1));
  c1 := public.finance_derive(public.finance_totals(w.e));
  v0 := public.finance_derive(public.finance_totals(w.pf - 1));
  nw := case when w.e = w.today then c1 else public.finance_derive(public.finance_totals(w.today)) end;
  -- the inventory reserve as of p_at (funds_summary's rule by entry time; = finance_now()'s at p_at = now())
  v_kept := public.inventory_reserve_at(p_at);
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
           (c1 ->> 'retained')::numeric as profit_kept, (c1 ->> 'capital')::numeric as owner_capital),
  y as (select x.*, x.net - x.cogs as gp, x.prev_net - x.prev_cogs as prev_gp,
               case when x.prev_days > 0 then x.days::numeric / x.prev_days end as k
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
    'cash', jsonb_build_object(
      'start_cents', y.cash_start::bigint, 'in_cents', y.cash_in::bigint, 'capital_cents', y.capital_in::bigint,
      'stock_cents', y.stock_out::bigint, 'costs_cents', y.costs_out::bigint, 'payouts_cents', y.payouts_out::bigint,
      'other_cents', (y.cash_end - y.cash_start - y.cash_in - y.capital_in + y.stock_out + y.costs_out + y.payouts_out)::bigint,
      'end_cents', y.cash_end::bigint),
    'now', jsonb_build_object(
      'cash_cents', y.cash_now::bigint, 'safe_cents', y.safe_now::bigint, 'reserve_cents', y.reserve_now::bigint,
      'spare_cents', y.spare_now::bigint, 'on_the_way_cents', y.on_the_way::bigint,
      'receivables_cents', y.receivables::bigint, 'profit_kept_cents', y.profit_kept::bigint,
      'owner_capital_cents', y.owner_capital::bigint))
  from y);
end;
$$;

-- ───────── The shelf: day by day, each flavour, each product line ─────────
-- Flavours and lines are ranked only with 3 or more flavour-days on the shelf in the period (fewer is too little to
-- compare); below that the rank is empty and the rate still shows once out for about an hour (0.04 day).
create function public.shelf_report_at(p_at timestamptz, p_period text, p_back int)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  w      record;
  c_min  constant numeric := 3;   -- flavour-days needed for a rank (D8)
begin
  select * into w from public.report_window(p_period, p_back, p_at);
  return (
  with
  -- the shelf by the clock, as in ops: each flavour's stock after each movement (every product, active or not), +1 when a
  -- flavour comes onto the shelf and -1 when its last piece goes, and how many flavours were out from each change to the next
  lv as (select m.product_id, m.id, m.created_at as at,
                sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as level
           from public.stock_movements m where m.created_at <= p_at),
  ch as (select lv.at, (lv.level > 0)::int - coalesce(lag((lv.level > 0)::int) over (partition by lv.product_id order by lv.at, lv.id), 0) as d from lv),
  st as (select x.at as s, coalesce(lead(x.at) over (order by x.at), p_at) as e_, sum(x.d) over (order by x.at) as n
           from (select ch.at, sum(ch.d) as d from ch group by ch.at having sum(ch.d) <> 0) x),
  -- (daily) every day of the period from the shop's first day, timed as ops times the shelf: from the first stock
  -- movement at the earliest and up to p_at at most
  dd as (select g::date as day,
                greatest((g::date)::timestamp at time zone 'Asia/Manila', (select min(m.created_at) from public.stock_movements m where m.created_at <= p_at)) as ds,
                least(((g::date) + 1)::timestamp at time zone 'Asia/Manila', p_at) as de
           from generate_series(greatest(w.f, w.first_day), w.e, interval '1 day') g),
  -- each day's average number of flavours on the shelf, by the clock to the minute (today so far)
  sh as (select d.day, coalesce((select sum(st.n * extract(epoch from least(st.e_, d.de) - greatest(st.s, d.ds)))
                                   from st where st.s < d.de and st.e_ > d.ds), 0)
                       / nullif(greatest(0, extract(epoch from d.de - d.ds)), 0) as on_shelf
           from dd d),
  so as (select s.business_date as day, sum(i.quantity) as pcs, sum(i.line_total_cents) as net
           from public.sales s join public.sale_items i on i.sale_id = s.id
          where s.status = 'completed' group by 1),
  dy as (select sh.day, coalesce(sh.on_shelf, 0) as on_shelf, coalesce(so.pcs, 0) as pcs, coalesce(so.net, 0) as net
           from sh left join so using (day)),
  -- a full shelf: the most flavours the shop has had out at once in the 90 days to the period's last day (as in ops)
  rg as (select greatest(1, coalesce(max(st.n), 0)) as range_ from st where st.s < w.re and st.e_ > w.rs),
  -- (flavours, lines) each flavour's time on the shelf in the period, by the clock
  t as (select (w.f::timestamp at time zone 'Asia/Manila') as t0,
               least(p_at, ((w.e + 1)::timestamp at time zone 'Asia/Manila')) as t1),
  lvp as (select m.product_id, m.created_at as s,
                 coalesce(lead(m.created_at) over (partition by m.product_id order by m.created_at, m.id), p_at) as e_,
                 sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as level
            from public.stock_movements m where m.created_at <= p_at),
  shelf as (select l.product_id, sum(extract(epoch from (least(l.e_, t.t1) - greatest(l.s, t.t0)))) / 86400.0 as shelf_days
              from lvp l, t where l.level > 0 and l.e_ > t.t0 and l.s < t.t1 group by l.product_id),
  sold as (select i.product_id, sum(i.quantity) as pcs, sum(i.line_total_cents) as net
             from public.sales s join public.sale_items i on i.sale_id = s.id
            where s.status = 'completed' and s.business_date between w.f and w.e group by i.product_id),
  r as (select pr.id, concat_ws(' ', nullif(btrim(pr.brand), ''), pr.name, nullif(btrim(pr.variant), '')) as product,
               coalesce(c.name, 'Other') as line, coalesce(so.pcs, 0) as pcs, coalesce(so.net, 0) as net,
               coalesce(sh.shelf_days, 0) as shelf_days,
               -- on the shelf as of p_at (its movements entered by then; = products.on_hand now)
               coalesce((select sum(m.delta) from public.stock_movements m
                          where m.product_id = pr.id and m.created_at <= p_at), 0)::int as on_hand
          from public.products pr left join shelf sh on sh.product_id = pr.id left join sold so on so.product_id = pr.id
          left join public.categories c on c.id = pr.category_id
         where pr.active and (coalesce(sh.shelf_days, 0) > 0.04 or coalesce(so.pcs, 0) > 0)),
  k as (select r.*, case when r.shelf_days > 0.04 then r.pcs / r.shelf_days end as speed,
               sum(r.net) over () as total from r),
  -- D8: only flavours with 3 or more days on the shelf are ranked
  fk as (select k.*, case when k.shelf_days >= c_min
                          then row_number() over (partition by k.shelf_days >= c_min order by k.speed desc nulls last, k.net desc, k.product) end as rank
           from k),
  ln as (select r.line,
                count(*) filter (where r.shelf_days > 0.04) as flavours,
                sum(r.shelf_days) as shelf_days, sum(r.pcs) as pcs, sum(r.net) as net
           from r group by r.line),
  -- each product line: sales a day for each flavour-day it had on the shelf, so lines compare on equal shelf space; no rate
  -- for a line on the shelf for under about an hour (0.04 day) in the period, as for a flavour (too short to give one)
  lk as (select ln.*, case when ln.shelf_days > 0.04 then ln.net / ln.shelf_days end as npd,
                case when ln.shelf_days > 0.04 then ln.pcs / ln.shelf_days end as ppd
           from ln),
  lr as (select lk.*, case when lk.shelf_days >= c_min
                           then row_number() over (partition by lk.shelf_days >= c_min order by lk.npd desc nulls last, lk.line) end as rank
           from lk)
  select jsonb_build_object(
    'run_at', p_at,
    'period', jsonb_build_object('kind', p_period, 'back', p_back, 'today', w.today, 'first_day', w.first_day,
                                 'from', w.f, 'last', w.l, 'to', w.e, 'days', w.days,
                                 'prev_from', w.pf, 'prev_to', w.pe, 'prev_days', w.prev_days,
                                 'window_from', greatest(w.e - 89, w.first_day)),
    'min_rank_days', c_min::int,
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', dy.day, 'on_shelf', round(dy.on_shelf::numeric, 2),
                                                           'full_shelf', rg.range_, 'pcs', dy.pcs::int, 'net_cents', dy.net::bigint)
                                        order by dy.day) from dy, rg), '[]'::jsonb),
    'flavours', coalesce((select jsonb_agg(jsonb_build_object(
        'product_id', fk.id, 'product', fk.product, 'line', fk.line, 'pcs', fk.pcs::int, 'net_cents', fk.net::bigint,
        'shelf_days', round(fk.shelf_days::numeric, 2), 'pcs_per_shelf_day', round(fk.speed::numeric, 2),
        'on_hand', fk.on_hand, 'share', round(fk.net / nullif(fk.total, 0), 4), 'rank', fk.rank)
      order by fk.rank nulls last, fk.speed desc nulls last, fk.net desc, fk.product) from fk), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'line', lr.line, 'flavours', lr.flavours::int, 'shelf_days', round(lr.shelf_days::numeric, 2), 'pcs', lr.pcs::int,
        'net_cents', lr.net::bigint, 'net_per_flavour_day_cents', round(lr.npd::numeric)::bigint,
        'pcs_per_flavour_day', round(lr.ppd::numeric, 2), 'rank', lr.rank)
      order by lr.rank nulls last, lr.npd desc nulls last, lr.line) from lr), '[]'::jsonb))
  );
end;
$$;

-- ───────── The reports (owner and manager) ─────────
create function public.period_report(p_period text default 'month', p_back int default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.period_report_at(now(), p_period, p_back);
end;
$$;

create function public.shelf_report(p_period text default 'month', p_back int default 0)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.shelf_report_at(now(), p_period, p_back);
end;
$$;

revoke all on function public.period_report_at(timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.shelf_report_at(timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.period_report(text, int) from public, anon;
grant execute on function public.period_report(text, int) to authenticated;
revoke all on function public.shelf_report(text, int) from public, anon;
grant execute on function public.shelf_report(text, int) to authenticated;
