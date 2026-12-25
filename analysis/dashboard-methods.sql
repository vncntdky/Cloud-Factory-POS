-- The three methods worth keeping, as plain SQL (read only). Tested on vape_live as of the snapshot:
--   PGHOST=/tmp/pgcf/sock PGPORT=54329 PGUSER=postgres psql -d vape_live -f methods.sql
-- In the app each becomes a STABLE function *_at(p_at) (SET search_path TO ''), called from one is_manager() wrapper.
\set at '''2026-12-25 00:38:01.753853+00'''
\timing on

\echo === A. Order day: chance the pods run out before the batch comes, and chance the fund is short on pick-up
with plan as materialized (select public.batch_plan_at(:at) j),
x as (select (j->'on_hand'->>'pods')::int n, (j->'pace'->>'pods')::float8 v, (j->'delivery'->>'lo_days')::float8 lo, (j->'delivery'->>'lead_days')::float8 mid,
             (j->'delivery'->>'hi_days')::float8 hi, (j->'order'->>'cost_cents')::float8 cost, (j->'on_hand'->>'devices')::int nd, (j->'pace'->>'devices')::float8 vd from plan),
-- lumpiness: variance / mean of the pods sold a day, over the days that start with pods on the shelf (1 = pure luck)
mv as (select m.created_at at, sum(m.delta) over (order by m.created_at, m.id) lvl from public.stock_movements m join public.products p on p.id = m.product_id
        where public.product_kind(p.category_id) = 'pod' and m.created_at <= :at),
dy as (select g at time zone 'Asia/Manila' s, (g + interval '1 day') at time zone 'Asia/Manila' e
         from generate_series((select min(at) from mv) at time zone 'Asia/Manila', (:at::timestamptz at time zone 'Asia/Manila') - interval '1 day', interval '1 day') h, lateral (select date_trunc('day', h) g) z),
sl as (select l.at, l.qty from public.plan_sale_lines_at(:at) l where l.kind = 'pod'),
q as (select coalesce((select mv.lvl from mv where mv.at <= dy.s order by mv.at desc limit 1), 0) lvl, coalesce((select sum(sl.qty) from sl where sl.at >= dy.s and sl.at < dy.e), 0) q from dy),
f as (select greatest(1.2, coalesce(var_samp(q) / nullif(avg(q), 0), 3))::float8 phi, greatest(count(*), 7)::float8 days from q where lvl > 0),
-- the delivery days: 20 slices of the app's triangle (fastest, usual, slowest)
u as (select lo + (hi - lo) * (g + .5) / 20 l, x.* from x, generate_series(0, 19) g),
w as (select l, case when l < mid then (l - lo) / (mid - lo) else (hi - l) / (hi - mid) end w from u),
t as (select d, l, w / sum(w) over (partition by d) w, x.v * (d + l) mean, f.phi * (1 + (d + l) / f.days) f from generate_series(0, 14) d, w, x, f),
r as (select d, l, w, mean / (f - 1) r, 1 / f p from t),
-- negative binomial: chance that fewer than n pods are wanted by then
k as (select r.d, r.l, r.w, r.r * ln(r.p) + j * ln(1 - r.p) + coalesce(sum(case when j > 0 then ln((r.r + j - 1) / j) end) over (partition by r.d, r.l order by j), 0) lp from r, x, generate_series(0, x.n - 1) j),
empty as (select d, sum(w * (1 - c)) p_empty from (select d, l, w, sum(exp(lp)) c from k group by 1, 2, 3) z group by d),
-- the fund: the app's own odds for a slow, a usual and a fast week (buyers pay in 1.5 / 1 / 0.75 of the usual days; sales at 0.6 / 1 / 1.4 of the pace)
s(sc, m) as (values (1.5, 0.6), (1.0, 1.0), (0.75, 1.4)),
b as materialized (select s.*, public.money_basis_at(:at, s.sc) b from s),
o as (select d, public.fund_odds(b.b, jsonb_build_object('cost_cents', 0, 'lead_lo', x.lo, 'lead', x.mid, 'lead_hi', x.hi, 'start', :at::timestamptz + make_interval(days => d), 'wait', false, 'mixture', true,
        'lines', jsonb_build_array(jsonb_build_object('pieces', x.n, 'pace', x.v * b.m, 'price_cents', 32000), jsonb_build_object('pieces', x.nd, 'pace', x.vd * b.m, 'price_cents', 35000)))) f from b, x, generate_series(2, 6) d),
fund as (select o.d, sum(z.zw) filter (where z.zv < x.cost) / sum(z.zw) p_short from o, x, lateral (select a.av::float8 zv, c.cw::float8 zw from jsonb_array_elements_text(o.f->'mix_v') with ordinality a(av, i) join jsonb_array_elements_text(o.f->'mix_w') with ordinality c(cw, i) using (i)) z group by o.d)
select to_char((:at::timestamptz at time zone 'Asia/Manila') + make_interval(days => d), 'Dy DD Mon') order_day, round(p_empty::numeric, 3) pods_run_out_first, round(p_short::numeric, 3) fund_short, round((p_empty + p_short)::numeric, 3) together
  from empty left join fund using (d) where d in (0, 2, 3, 4, 5, 6, 9) order by d;

\echo === B. This batch against the earlier ones at the same moment
with a as (select b.batch_no, min(m.created_at) at, lead(min(m.created_at)) over (order by min(m.created_at)) nxt from public.stock_movements m join public.stock_batches b on b.id = m.batch_id
            where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= :at group by 1),
g as (select :at::timestamptz - max(at) gone, max(batch_no) cur from a),
c as (select a.batch_no, coalesce(sum(l.qty) filter (where l.at >= a.at and l.at < a.at + g.gone + interval '1 second' and l.at < coalesce(a.nxt, 'infinity')), 0) pods from a cross join g left join public.plan_sale_lines_at(:at) l on l.kind = 'pod' group by 1)
select g.cur batch, round((extract(epoch from g.gone) / 86400)::numeric, 1) days, max(pods) filter (where batch_no = g.cur) pods, min(pods) filter (where batch_no < g.cur) lowest_before, max(pods) filter (where batch_no < g.cur) highest_before,
       case when max(pods) filter (where batch_no = g.cur) > max(pods) filter (where batch_no < g.cur) then 'Faster' when max(pods) filter (where batch_no = g.cur) < min(pods) filter (where batch_no < g.cur) then 'Slower' else 'Usual' end verdict from c, g group by g.cur, g.gone;

\echo === C. Money likely in from buyers by the end of 7 days, today counted
with z as (select o.cents / 100.0 v, o.p / 3 p from unnest(array[1.5, 1, 0.75]) sc, lateral public.collection_odds_at(:at, 6, sc) o), c as (select v, p, sum(p) over (order by v rows unbounded preceding) c from z)
select round(sum(v * p)::numeric) about, round(min(v) filter (where c >= .2)) four_in_five, round(min(v) filter (where c >= .1)) low, round(min(v) filter (where c >= .9)) high from c;

\echo === D. What it does to the payout suggestion: the same rule as the app (hold = what the next batch still needs + a month of running costs) with the slow/usual/fast odds
with r as materialized (select public.risk_at(:at) j),
x as (select (j->'next_batch'->>'fund_now_cents')::float8 now_, (j->'next_batch'->>'cost_cents')::float8 cost, (j->'payout'->>'running_costs_month_cents')::float8 run, (j->'payout'->>'safe_cents')::float8 safe, (j->'payout'->>'suggested_cents')::float8 app from r),
p as materialized (select public.batch_plan_at(:at) j),
s(sc, m) as (values (1.5, 0.6), (1.0, 1.0), (0.75, 1.4)), b as materialized (select s.*, public.money_basis_at(:at, s.sc) b from s),
o as (select d, public.fund_odds(b.b, jsonb_build_object('cost_cents', 0, 'lead_lo', (p.j->'delivery'->>'lo_days')::float8, 'lead', (p.j->'delivery'->>'lead_days')::float8, 'lead_hi', (p.j->'delivery'->>'hi_days')::float8, 'start', :at::timestamptz + make_interval(days => d), 'wait', false, 'mixture', true,
        'lines', jsonb_build_array(jsonb_build_object('pieces', (p.j->'on_hand'->>'pods')::int, 'pace', (p.j->'pace'->>'pods')::float8 * b.m, 'price_cents', 32000), jsonb_build_object('pieces', (p.j->'on_hand'->>'devices')::int, 'pace', (p.j->'pace'->>'devices')::float8 * b.m, 'price_cents', 35000)))) f from b, p, unnest(array[4, 9]) d),
z as (select o.d, a.av::float8 v, c.cw::float8 / 3 w from o, lateral jsonb_array_elements_text(o.f->'mix_v') with ordinality a(av, i) join lateral jsonb_array_elements_text(o.f->'mix_w') with ordinality c(cw, i) using (i)),
c as (select d, v, w, sum(w) over (partition by d order by v rows unbounded preceding) / sum(w) over (partition by d) c, sum(w) over (partition by d) t from z)
select to_char((:at::timestamptz at time zone 'Asia/Manila') + make_interval(days => d), 'Dy DD Mon') order_day, round(((min(v) filter (where c >= .2)) / 100)::numeric) fund_4_in_5, round((x.app / 100)::numeric, 2) app_suggests_now,
       round((greatest(0, x.safe - x.run - greatest(0, x.cost - ((min(v) filter (where c >= .2)) - x.now_))) / 100)::numeric) corrected_suggestion, round((sum(w) filter (where v < x.cost) / min(t))::numeric, 3) short, round((sum(w) filter (where v - x.app < x.cost) / min(t))::numeric, 3) short_if_paid_out_today
  from c, x group by d, x.app, x.safe, x.run, x.cost, x.now_ order by d;
