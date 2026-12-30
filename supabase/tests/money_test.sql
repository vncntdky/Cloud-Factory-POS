-- money checks (M1: collections v3, the exact money odds, the fund on pick-up; 25 Dec: the odds over a slow, a usual and
-- a fast week). Owner: package P1.
-- Included from pos_test.sql after report_helpers.sql. Runs as postgres on the emptied test shop; each statement is its
-- own transaction. Days are relative to today (Manila); buyers are made up.
reset role;
select pg_temp.clean_shop();

-- A Not-paid-yet sale p_days_ago days ago (10:00), paid in full p_paid_after days later (11:00), or still owed.
create function pg_temp.p1_credit(p_days_ago int, p_total int, p_buyer text, p_paid_after int default null)
returns uuid language plpgsql as $$
declare
  v_day date := public.manila_today() - p_days_ago;
  v_id  uuid;
begin
  insert into public.sales (client_ref, business_date, subtotal_cents, total_cents, payment_method, age_verified,
                            customer_name, balance_cents, created_at)
  values (gen_random_uuid(), v_day, p_total, p_total, 'unpaid', true, p_buyer,
          case when p_paid_after is null then p_total else 0 end,
          case when p_days_ago > 0 then (v_day + time '10:00') at time zone 'Asia/Manila' else now() - interval '1 second' end)
  returning id into v_id;
  if p_paid_after is not null then
    insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
    values (v_id, p_total, 'cash', v_day + p_paid_after,
            case when v_day + p_paid_after < public.manila_today()
                 then (v_day + p_paid_after + time '11:00') at time zone 'Asia/Manila' else now() - interval '1 second' end);
  end if;
  return v_id;
end $$;

-- ───────── Pods and devices ─────────
insert into public.categories (id, name) values ('b1000000-0000-4000-8000-000000000001', 'XBLACK Device'),
                                                ('b1000000-0000-4000-8000-000000000002', 'Pods');
select pg_temp.check('money: a category named like "device" holds devices; any other category, or none, holds pods',
  public.product_kind('b1000000-0000-4000-8000-000000000001') = 'device'
  and public.product_kind('b1000000-0000-4000-8000-000000000002') = 'pod' and public.product_kind(null) = 'pod');

-- ───────── Nothing owed yet, and owed with nothing paid in full yet ─────────
-- (the outer joins in collection_stats_at keep one empty row: count the balances and the paid sales, not the rows)
select public.collection_stats_at(now()) as m_s \gset
select pg_temp.check('money: an empty shop owes ₱0 on 0 sales by 0 buyers, with no bad debt',
  (:'m_s'::jsonb ->> 'owed_cents')::int = 0 and (:'m_s'::jsonb ->> 'owed_sales')::int = 0
  and (:'m_s'::jsonb ->> 'owed_buyers')::int = 0 and (:'m_s'::jsonb ->> 'expected_bad_debt_cents')::int = 0);
begin;
select pg_temp.p1_credit(2, 10000, 'Buyer 09');
select public.collection_stats_at(now()) as m_s \gset
rollback;
select pg_temp.check('money: ₱100 owed and no credit sale paid in full yet: PD ½ in every age group (Jeffreys with nothing to learn from), bad debt ₱50',
  (:'m_s'::jsonb ->> 'owed_sales')::int = 1 and (:'m_s'::jsonb ->> 'paid_count')::int = 0
  and :'m_s'::jsonb -> 'pd' = '{"usual": 0.5, "late": 0.5, "very_late": 0.5}'::jsonb
  and (:'m_s'::jsonb ->> 'expected_bad_debt_cents')::int = 5000);

-- ───────── Collections v3: thresholds from sales paid in full only ─────────
select pg_temp.p1_credit(40, 10000, 'Buyer 01', d) from unnest(array[1, 1, 2, 2, 3, 3, 4, 5, 8]) d;
select public.collection_stats_at(now()) as m_s \gset
select pg_temp.check('money: under 10 sales paid in full the thresholds are the starting guess 7 / 7 / 30',
  (:'m_s'::jsonb ->> 'guess')::boolean and (:'m_s'::jsonb ->> 'paid_count')::int = 9
  and (:'m_s'::jsonb ->> 'usual_days')::int = 7 and (:'m_s'::jsonb ->> 'late_after')::int = 7
  and (:'m_s'::jsonb ->> 'very_late_after')::int = 30);
select pg_temp.p1_credit(40, 10000, 'Buyer 02', 10);
select public.collection_stats_at(now()) as m_s \gset
select pg_temp.check('money: 10 paid in {1,1,2,2,3,3,4,5,8,10} days: usual 3, Late after 5, Very late after 12 (max(p95, p80 + 7))',
  not (:'m_s'::jsonb ->> 'guess')::boolean and (:'m_s'::jsonb ->> 'paid_count')::int = 10
  and (:'m_s'::jsonb ->> 'usual_days')::int = 3 and (:'m_s'::jsonb ->> 'late_after')::int = 5
  and (:'m_s'::jsonb ->> 'very_late_after')::int = 12);
select pg_temp.p1_credit(40, 20000, 'Buyer 03') as m_old \gset
select public.collection_stats_at(now()) as m_s \gset
select pg_temp.check('money: a balance still open after 40 days does not move the thresholds (v3: paid in full only)',
  (:'m_s'::jsonb ->> 'paid_count')::int = 10 and (:'m_s'::jsonb ->> 'usual_days')::int = 3
  and (:'m_s'::jsonb ->> 'late_after')::int = 5 and (:'m_s'::jsonb ->> 'very_late_after')::int = 12
  and (:'m_s'::jsonb ->> 'very_late_cents')::int = 20000 and (:'m_s'::jsonb ->> 'oldest_days')::int = 40);
delete from public.sales where id = :'m_old';

-- ───────── What is owed: ages, buyers, bad debt ─────────
-- ₱300 aged 5 (Usual: Late after 5 is inclusive below), ₱100 aged 12 (Late), ₱100 aged 13 (Very late), three buyers.
select pg_temp.p1_credit(5, 30000, 'Zed Buyer');
select pg_temp.p1_credit(12, 10000, 'Buyer 04');
select pg_temp.p1_credit(13, 10000, 'Buyer 05');
select public.collection_stats_at(now()) as m_s \gset
select pg_temp.check('money: owed by age: ₱300 Usual (age 5 = Late after), ₱100 Late (age 12 = Very late after), ₱100 Very late',
  (:'m_s'::jsonb ->> 'usual_cents')::int = 30000 and (:'m_s'::jsonb ->> 'late_cents')::int = 10000
  and (:'m_s'::jsonb ->> 'very_late_cents')::int = 10000 and (:'m_s'::jsonb ->> 'late_sales')::int = 1
  and (:'m_s'::jsonb ->> 'very_late_sales')::int = 1 and (:'m_s'::jsonb ->> 'oldest_days')::int = 13);
select pg_temp.check('money: the age groups add up to what is owed, on 3 sales by 3 buyers',
  (:'m_s'::jsonb ->> 'usual_cents')::int + (:'m_s'::jsonb ->> 'late_cents')::int + (:'m_s'::jsonb ->> 'very_late_cents')::int
    = (:'m_s'::jsonb ->> 'owed_cents')::int
  and (:'m_s'::jsonb ->> 'owed_cents')::int = 50000 and (:'m_s'::jsonb ->> 'owed_sales')::int = 3
  and (:'m_s'::jsonb ->> 'owed_buyers')::int = 3);
select pg_temp.check('money: largest buyer 60%, top 3 100%, about 2.27 equal buyers (1 / (0.36 + 0.04 + 0.04))',
  (:'m_s'::jsonb ->> 'top_buyer_share')::numeric = 0.6 and (:'m_s'::jsonb ->> 'top3_share')::numeric = 1
  and (:'m_s'::jsonb ->> 'buyers_equivalent')::numeric = 2.27);
select pg_temp.check('money: Jeffreys PD 0.5/11, 0.5/3 (2 paid sales took 6 days or more), 0.5/1; expected bad debt ₱80.30',
  (:'m_s'::jsonb -> 'pd' ->> 'usual')::numeric = 0.0455 and (:'m_s'::jsonb -> 'pd' ->> 'late')::numeric = 0.1667
  and (:'m_s'::jsonb -> 'pd' ->> 'very_late')::numeric = 0.5
  and (:'m_s'::jsonb ->> 'expected_bad_debt_cents')::int = round(30000 * 0.5 / 11 + 10000 * 0.5 / 3 + 10000 * 0.5));
select pg_temp.check('money: owed in days of sales = owed ÷ (last 30 days'' net sales ÷ 30) = 30 days; all of it on credit',
  (:'m_s'::jsonb ->> 'days_of_sales')::numeric = 30 and (:'m_s'::jsonb ->> 'credit_share_30d')::numeric = 1
  and (:'m_s'::jsonb ->> 'credit_share_7d')::numeric = 1 and (:'m_s'::jsonb ->> 'credit_share_to_date')::numeric = 1);
select pg_temp.check('money: statuses: Very late red, 30 days of sales red, credit share amber, one buyer 60% red, bad debt 16% red',
  :'m_s'::jsonb -> 'status' = '{"buckets": "red", "days_of_sales": "red", "credit_share": "amber", "concentration": "red", "bad_debt": "red"}'::jsonb);
select pg_temp.check('money: collection_stats_at returns exactly the credit object of the Risk report (lib/risk.ts)',
  (select string_agg(k, ',' order by k) from jsonb_object_keys(:'m_s'::jsonb) k)
    = 'buyers_equivalent,credit_share_30d,credit_share_7d,credit_share_to_date,days_of_sales,expected_bad_debt_cents,guess,'
      'late_after,late_cents,late_sales,oldest_days,owed_buyers,owed_cents,owed_sales,paid_count,pd,status,top3_share,'
      'top_buyer_share,usual_cents,usual_days,very_late_after,very_late_cents,very_late_sales'
  and (select string_agg(k, ',' order by k) from jsonb_object_keys(:'m_s'::jsonb -> 'pd') k) = 'late,usual,very_late'
  and (select string_agg(k, ',' order by k) from jsonb_object_keys(:'m_s'::jsonb -> 'status') k)
    = 'bad_debt,buckets,concentration,credit_share,days_of_sales');
select pg_temp.check('money: what is owed names no buyer (as typed or as the buyer key, any case)',
  exists (select 1 from public.sales where nullif(btrim(customer_name), '') is not null)
  and not pg_temp.has_buyer(:'m_s') and position('customer_name' in :'m_s') = 0);
begin;
select pg_temp.p1_credit(1, 10000, '  zed   BUYER ') as m_x \gset
select (public.collection_stats_at(now()) ->> 'owed_buyers')::int = 3
       and (public.collection_stats_at(now()) ->> 'top_buyer_share')::numeric = round(40000 / 60000.0, 4) as m_ok \gset
rollback;
select pg_temp.check('money: a buyer typed with other spaces and capitals is the same buyer', :'m_ok'::boolean);

-- ───────── The exact odds of what buyers pay ─────────
delete from public.sales where balance_cents > 0;
select pg_temp.p1_credit(0, 10000, 'Buyer 06');
select pg_temp.p1_credit(2, 20000, 'Buyer 07');
select pg_temp.check('money: by the end of day 2, ₱100 aged 0 (p 4/10) and ₱200 aged 2 (p 5/8): 0 22.5%, ₱100 15%, ₱200 37.5%, ₱300 25%',
  (select count(*) = 4 and bool_and(abs(o.p - e.p) < 1e-9)
     from public.collection_odds_at(now(), 2) o
     join (values (0, 0.225), (10000, 0.15), (20000, 0.375), (30000, 0.25)) e(cents, p) on e.cents = o.cents));
select pg_temp.check('money: the chances add up to 1 on every day from 0 to 20',
  (select bool_and(abs(t.s - 1) < 1e-9) from (select d, sum(o.p) as s from generate_series(0, 20) d
                                               cross join lateral public.collection_odds_at(now(), d) o group by d) t));
select pg_temp.check('money: the chance of collecting at least ₱100, ₱200 or ₱300 never falls as the days go by',
  (select bool_and(t.p >= t.prev - 1e-12) from (
     select x.cents, d, sum(o.p) filter (where o.cents >= x.cents) as p,
            lag(sum(o.p) filter (where o.cents >= x.cents), 1, 0::float8) over (partition by x.cents order by d) as prev
       from generate_series(0, 20) d cross join lateral public.collection_odds_at(now(), d) o
       cross join (values (10000), (20000), (30000)) x(cents)
      group by x.cents, d) t));
select pg_temp.check('money: collections twice as slow: ₱200 aged 2 is no longer sure by day 10 (each day ⌈d × 2⌉)',
  (select sum(o.p) filter (where o.cents >= 20000) from public.collection_odds_at(now(), 10, 2) o) < 1
  and abs((select sum(o.p) filter (where o.cents >= 20000) from public.collection_odds_at(now(), 10) o) - 1) < 1e-9);

-- The step that adds one balance at a time (collection_mix) against every one of the 2^10 ways ten balances can come in
-- or not: the same chance for each total, chances 0 and 1 among them
with b(i, st, p) as (values (1, 34, 0.25::float8), (2, 69, 0.5), (3, 34, 1.0), (4, 3, 0.0), (5, 104, 0.125), (6, 69, 0.75),
                            (7, 1, 0.9), (8, 34, 0.33), (9, 200, 0.05), (10, 17, 0.6)),
     sub as (select m, (select coalesce(sum(b.st), 0) from b where (m >> (b.i - 1)) & 1 = 1) as s,
                    (select case when bool_or(f.f = 0) then 0 else exp(sum(ln(nullif(f.f, 0)))) end
                       from (select case when (m >> (b.i - 1)) & 1 = 1 then b.p else 1 - b.p end as f from b) f) as pr
               from generate_series(0, 1023) m),
     brute as (select sub.s, sum(sub.pr) as p from sub where sub.pr > 0 group by sub.s),
     mix as (select u.s, u.c from public.collection_mix((select array_agg(b.st order by b.i) from b),
                                                        (select array_agg(b.p order by b.i) from b)) x,
                                 unnest(x.steps, x.chances) u(s, c))
select count(*) = (select count(*) from brute) and count(*) = (select count(*) from mix)
       and coalesce(max(abs(brute.p - mix.c)), 0) < 1e-12 as m_mix_ok
  from brute join mix on mix.s = brute.s \gset
select pg_temp.check('money: adding the balances one at a time gives each total the same chance as counting all 1,024 ways ten balances come in or not',
  :'m_mix_ok'::boolean);

-- ───────── The fund on pick-up ─────────
-- Fixed delivery that picks up on day 3 (sees buyers' money through day 2), no shelf, no expenses: the hand distribution
-- shifted by the fund (₱1,000 collected so far). These two checks are of one usual week, the exact sum itself
-- (fund_odds_week, fund_odds until 25 Dec); the three weeks the reports use come after them.
select 3.5 - extract(epoch from now() - (public.manila_today()::timestamp at time zone 'Asia/Manila')) / 86400 as m_lead \gset
select public.fund_odds_week(public.money_basis_at(now(), 1), q.p) as m_f, public.fund_on_pickup_at(now(), q.p) as m_f3
  from (select jsonb_build_object('cost_cents', 115000, 'lead_lo', :m_lead, 'lead', :m_lead, 'lead_hi', :m_lead) as p) q \gset
select pg_temp.check('money: the fund now is Finance''s cash (₱1,000), and the pick-up is on day 3',
  (public.finance_now() ->> 'cash')::numeric = 100000
  and (:'m_f'::jsonb ->> 'pickup_from')::date = public.manila_today() + 3
  and (:'m_f'::jsonb ->> 'pickup_to')::date = public.manila_today() + 3);
select pg_temp.check('money: on pick-up: mean ₱1,165, P5 ₱1,000, P20 ₱1,000, P50 ₱1,200 (fund + the hand distribution)',
  (:'m_f'::jsonb ->> 'mean_cents')::int = 116500 and (:'m_f'::jsonb ->> 'p5_cents')::int = 100000
  and (:'m_f'::jsonb ->> 'p20_cents')::int = 100000 and (:'m_f'::jsonb ->> 'p50_cents')::int = 120000
  and (:'m_f'::jsonb ->> 'p5_cents')::int <= (:'m_f'::jsonb ->> 'p20_cents')::int
  and (:'m_f'::jsonb ->> 'p20_cents')::int <= (:'m_f'::jsonb ->> 'p50_cents')::int);
select pg_temp.check('money: short of ₱1,150 in 37.5% of cases, by ₱41.25 on average',
  (:'m_f'::jsonb ->> 'p_short')::numeric = 0.375 and (:'m_f'::jsonb ->> 'e_short_cents')::int = 4125);
-- The three weeks by hand (25 Dec). Days to pay {1,1,2,2,3,3,4,5,8,10}: × 1.5 = {2,2,3,3,5,5,6,8,12,15}, × 0.75 =
-- {1,1,2,2,3,3,3,4,6,8}, each up to a whole day. By the end of day 2, ₱100 aged 0 and ₱200 aged 2 come in with chances
-- 2/10 and 4/10 (slow), 4/10 and 5/8 (usual), 4/10 and 6/8 (fast). Together: ₱0 28.5%, ₱100 12.33%, ₱200 38.17%, ₱300 21%.
select pg_temp.check('money: the three weeks: buyers take 1.5, 1 and 0.75 times their days (up to a whole day), the shelf sells at 0.6, 1 and 1.4 times its pace, prices and pieces as they are',
  (select array_agg(array[w.pay_days, w.sales]) from public.money_weeks() w) = array[[1.5, 0.6], [1.0, 1.0], [0.75, 1.4]]
  and (select jsonb_agg(w.basis -> 'pool') from public.fund_weeks(public.money_basis_at(now(), 1), null) w)
      = '[[2, 2, 3, 3, 5, 5, 6, 8, 12, 15], [1, 1, 2, 2, 3, 3, 4, 5, 8, 10], [1, 1, 2, 2, 3, 3, 3, 4, 6, 8]]'::jsonb
  and (select jsonb_agg(w.lines order by (w.lines -> 0 ->> 'pace')::numeric)
         from public.fund_weeks(public.money_basis_at(now(), 1), '[{"pieces": 9, "pace": 2, "price_cents": 30000}]') w)
      = '[[{"pieces": 9, "pace": 1.2, "price_cents": 30000}], [{"pieces": 9, "pace": 2.0, "price_cents": 30000}], [{"pieces": 9, "pace": 2.8, "price_cents": 30000}]]'::jsonb
  and (select bool_and(w.lines = '[]'::jsonb and w.basis - 'pool' = public.money_basis_at(now(), 1) - 'pool')
         from public.fund_weeks(public.money_basis_at(now(), 1), null) w));
select pg_temp.check('money: on pick-up over the three weeks: mean ₱1,151.67, P5 and P20 ₱1,000, P50 ₱1,200; short of ₱1,150 in 40.83% of cases, by ₱48.92 on average',
  (:'m_f3'::jsonb ->> 'mean_cents')::int = 115167 and (:'m_f3'::jsonb ->> 'p5_cents')::int = 100000
  and (:'m_f3'::jsonb ->> 'p20_cents')::int = 100000 and (:'m_f3'::jsonb ->> 'p50_cents')::int = 120000
  and (:'m_f3'::jsonb ->> 'p_short')::numeric = 0.4083 and (:'m_f3'::jsonb ->> 'e_short_cents')::int = 4892
  and :'m_f3'::jsonb -> 'pickup_from' = :'m_f'::jsonb -> 'pickup_from' and :'m_f3'::jsonb -> 'pickup_to' = :'m_f'::jsonb -> 'pickup_to'
  and (select string_agg(k, ',' order by k) from jsonb_object_keys(:'m_f3'::jsonb) k)
      = 'e_short_cents,mean_cents,p20_cents,p50_cents,p5_cents,p_short,pickup_from,pickup_to,wait_days');
-- With the shelf selling and a real delivery triangle: every figure of fund_odds is the plain average of the three weeks',
-- and its P5, P20 and P50 are where the three chances together reach 5%, 20% and 50%
with q as (select public.money_basis_at(now(), 1) as b,
                  '{"cost_cents": 230000, "lead_lo": 4.5, "lead": 6.5, "lead_hi": 9.5, "lines": [{"pieces": 12, "pace": 2.5, "price_cents": 30000}, {"pieces": 3, "pace": 0.4, "price_cents": 35000}]}'::jsonb as p),
     o as (select public.fund_odds(q.b, q.p || '{"mixture": true}') as r from q),
     w as (select public.fund_odds_week(k.basis, q.p || jsonb_build_object('lines', k.lines, 'mixture', true)) as r
             from q, lateral public.fund_weeks(q.b, q.p -> 'lines') k),
     a as (select count(*) as n, avg((w.r ->> 'mean_cents')::numeric) as mean, avg((w.r ->> 'p_short')::numeric) as short,
                  avg((w.r ->> 'e_short_cents')::numeric) as gap, avg((w.r ->> 'wait_exact')::numeric) as wait from w),
     m as (select x.v::numeric as v, x.c::numeric / 3 as c
             from w, lateral rows from (jsonb_array_elements_text(w.r -> 'mix_v'), jsonb_array_elements_text(w.r -> 'mix_w')) x(v, c)),
     z as (select l.k, l.at_least, (o.r ->> l.k)::numeric as cents from o, (values ('p5_cents', 0.05), ('p20_cents', 0.2), ('p50_cents', 0.5)) l(k, at_least))
select a.n = 3 and abs((o.r ->> 'mean_cents')::numeric - a.mean) <= 1 and abs((o.r ->> 'p_short')::numeric - a.short) <= 0.0001
       and abs((o.r ->> 'e_short_cents')::numeric - a.gap) <= 1 and abs((o.r ->> 'wait_exact')::numeric - a.wait) < 1e-9
       and (o.r ->> 'wait_days')::numeric = round(a.wait, 2) and a.wait > 0 and a.short between 0.05 and 0.95
       and jsonb_array_length(o.r -> 'mix_v') = (select count(*) from m) and abs((select sum(m.c) from m) - 1) < 1e-9
       and (select bool_and((select sum(m.c) from m where m.v <= z.cents + 0.5) >= z.at_least - 1e-9
                            and (select coalesce(sum(m.c), 0) from m where m.v < z.cents - 0.5) < z.at_least) from z) as m_weeks_ok
  from a, o \gset
select pg_temp.check('money: the odds over the three weeks are the plain average of three fund_odds_week runs (mean, chance short, gap, wait), and P5, P20 and P50 come from the three together',
  :'m_weeks_ok'::boolean);
-- The first day the fund covers an amount 9 times in 10: ₱1,100 on day 4, ₱1,200 on day 8, ₱1,300 on day 10 (one usual
-- week alone: day 3, 8 and 8), each the first day the average of buyers' chances over the three weeks reaches 90%
select pg_temp.check('money: the first day the fund covers ₱1,100, ₱1,200 and ₱1,300 9 times in 10 over the three weeks: day 4, 8 and 10; ₱1,000 today; ₱1,400 never (nothing more is owed)',
  (select bool_and((c.r ->> 'cover_by')::date = public.manila_today() + e.day and e.day = f.day and abs((c.r ->> 'cover_p')::numeric - f.p) < 0.0002)
     from (values (110000, 4), (120000, 8), (130000, 10)) e(cents, day),
          lateral (select public.fund_cover_day(public.money_basis_at(now(), 1), null, e.cents) as r) c,
          lateral (select g.d as day, g.p from (select d, (select sum(o.p) / 3 from public.money_weeks() w,
                                                                  lateral public.collection_odds_at(now(), d, w.pay_days) o
                                                             where o.cents >= e.cents - 100000)::numeric as p from generate_series(0, 20) d) g
                    where g.p >= 0.9 order by g.d limit 1) f)
  and public.fund_cover_day(public.money_basis_at(now(), 1), null, 100000) = jsonb_build_object('cover_by', public.manila_today(), 'cover_p', 1.0000)
  and public.fund_cover_day(public.money_basis_at(now(), 1), null, 140000) = '{"cover_by": null, "cover_p": null}'::jsonb);
select pg_temp.check('money: no wait when the fund already covers the cost',
  (public.fund_on_pickup_at(now(), '{"cost_cents": 50000, "lead_lo": 5, "lead": 7, "lead_hi": 10}') ->> 'wait_days')::numeric = 0
  and (public.fund_on_pickup_at(now(), '{"cost_cents": 50000, "lead": 0}') ->> 'wait_days')::numeric = 0);
select pg_temp.check('money: paid at order with ₱300 more to find: short now, and the money is there only after more than 2 days',
  (public.fund_on_pickup_at(now(), '{"cost_cents": 130000, "lead": 0}') ->> 'wait_days')::numeric > 2
  and (public.fund_on_pickup_at(now(), '{"cost_cents": 130000, "lead": 0}') ->> 'p_short')::numeric = 1);
select pg_temp.check('money: a delivery triangle picks up on whole days inside it, weights adding up (mean between the fixed ends)',
  (select (t ->> 'pickup_from')::date >= public.manila_today() + 5 and (t ->> 'pickup_to')::date <= public.manila_today() + 11
          and (t ->> 'mean_cents')::int between 100000 and 130000
     from (select public.fund_on_pickup_at(now(), '{"lead_lo": 5, "lead": 7, "lead_hi": 10}') as t) x));
-- The shelf's own sales: 10 pieces at ₱300 a day for a 7-day delivery; every sale so far was on credit and the days to
-- collect are 1-10, so pieces sold in the first days add their price × the share paid by pick-up.
select pg_temp.check('money: the shelf''s sales add to the fund on pick-up; without new sales they don''t',
  (public.fund_on_pickup_at(now(), '{"lead": 7, "lines": [{"pieces": 10, "pace": 1, "price_cents": 30000}]}') ->> 'mean_cents')::int
    > (public.fund_on_pickup_at(now(), '{"lead": 7}') ->> 'mean_cents')::int
  and (public.fund_on_pickup_at(now(), '{"lead": 7, "with_new_sales": false, "lines": [{"pieces": 10, "pace": 1, "price_cents": 30000}]}') ->> 'mean_cents')::int
    = (public.fund_on_pickup_at(now(), '{"lead": 7}') ->> 'mean_cents')::int);
select pg_temp.expect_error('money: delivery days must be in order',
  $$select public.fund_on_pickup_at(now(), '{"lead_lo": 8, "lead": 7, "lead_hi": 10}')$$, 'lead_lo ≤ lead ≤ lead_hi');

-- A balance past Very late alone never counts; nothing owed: ₱0 for sure.
delete from public.sales where balance_cents > 0;
select pg_temp.p1_credit(13, 10000, 'Buyer 08');
select pg_temp.check('money: a balance past Very late (13 days > 12) is left out: ₱0 for sure',
  (select count(*) = 1 and bool_and(o.cents = 0 and abs(o.p - 1) < 1e-12) from public.collection_odds_at(now(), 30) o));
delete from public.sales where balance_cents > 0;
select pg_temp.check('money: nothing owed: ₱0 for sure',
  (select count(*) = 1 and bool_and(o.cents = 0 and o.p = 1) from public.collection_odds_at(now(), 5) o));

-- A large credit book (review R1-2): 167 open balances of ₱320 to ₱1,280, ₱133,840 owed in all (about 14 times today's
-- shop). In ₱10 steps one mix would be 167 × 13,384 cells; the step grows to ₱90 (⌈167 × 13,384 ÷ 250,000⌉ = 9) and the
-- balances, oldest first, carry their remainder to the next one. The odds by the end of day 5 stay within a few steps of
-- the exact ₱10 ones (worked out here with the ₱10 steps), and a pick-up with its wait is worked out in under 1.5 s.
begin;
select pg_temp.p1_credit(g % 6, 32000 + ((g * 37) % 97) * 1000, 'Buyer ' || lpad(g::text, 3, '0')) from generate_series(1, 167) g;
select b.step_cents as m_unit, array_length(b.open_steps, 1) as m_n, (select sum(x) from unnest(b.open_steps) x) as m_tot,
       (select sum(c.balance_cents) from public.credit_sales_at(now()) c where c.balance_cents > 0) as m_owed,
       (select sum(ceil(c.balance_cents / 1000.0)) from public.credit_sales_at(now()) c where c.balance_cents > 0) as m_tot10,
       (select bool_and(abs(s.st * b.step_cents - s.bal) <= b.step_cents)
          from unnest(b.open_steps, array(select c.balance_cents from public.credit_sales_at(now()) c
                                           where c.balance_cents > 0 order by c.sold_on, c.sale_id)) s(st, bal)) as m_each_ok
  from public.collection_basis_at(now()) b \gset
with b as (select * from public.collection_basis_at(now())),
     ex as (select u.s * 1000.0 as v, u.c as w
              from b, public.collection_mix(array(select ceil(c.balance_cents / 1000.0)::int from public.credit_sales_at(now()) c
                                                   where c.balance_cents > 0 order by c.sold_on, c.sale_id),
                                             public.collection_chances(b.open_ages, b.paid_days, b.very_late_after, 5)) m,
                   unnest(m.steps, m.chances) u(s, c)),
     bd as (select o.cents::numeric as v, o.p as w from public.collection_odds_at(now(), 5) o),
     q as (select 'ex' as k, v, w, sum(w) over (order by v) as cw from ex union all select 'bd', v, w, sum(w) over (order by v) from bd)
select (select abs(sum(v * w) filter (where k = 'ex') - sum(v * w) filter (where k = 'bd')) from q) as m_dmean,
       (select abs(min(v) filter (where k = 'ex' and cw >= 0.2 - 1e-12) - min(v) filter (where k = 'bd' and cw >= 0.2 - 1e-12)) from q) as m_dp20,
       (select abs(min(v) filter (where k = 'ex' and cw >= 0.5 - 1e-12) - min(v) filter (where k = 'bd' and cw >= 0.5 - 1e-12)) from q) as m_dp50
  \gset
select clock_timestamp() as m_t0 \gset
select public.fund_on_pickup_at(now(), '{"cost_cents": 5000000, "lead_lo": 5, "lead": 7, "lead_hi": 10}') as m_big \gset
select extract(epoch from clock_timestamp() - :'m_t0'::timestamptz) as m_secs \gset
rollback;
select pg_temp.check('money: a large credit book (167 balances, ₱133,840): the step grows to ₱90, one mix stays under about 250,000 cells, each balance within a step and the total within half a step',
  :m_n = 167 and :m_owed = 13384000 and :m_tot10 = 13384 and :m_unit = 9000
  and :m_n * :m_tot <= 250000 + :m_n and abs(:m_tot * :m_unit - :m_owed) <= :m_unit / 2 and :'m_each_ok'::boolean);
select pg_temp.check('money: a large credit book: by the end of day 5 the mean, P20 and P50 are within 2 steps (₱180) of the exact ₱10 odds',
  :m_dmean <= 2 * :m_unit and :m_dp20 <= 2 * :m_unit and :m_dp50 <= 2 * :m_unit);
select pg_temp.check('money: a large credit book: the fund on pick-up with its wait is worked out in under 1.5 s',
  :m_secs < 1.5 and (:'m_big'::jsonb ->> 'p20_cents') is not null and (:'m_big'::jsonb ->> 'wait_days')::numeric >= 0);

-- Centavos are rounded half away from zero, as everywhere else (review R1-7): a fund of ₱1,000.005 on a day-0 pick-up has
-- mean, P5, P20 and P50 ₱1,000.01 (round(float8) would give ₱1,000.00), and is short of ₱1,000.01 by ₱0.01 on average
select public.fund_odds(jsonb_build_object('at', now(), 'today', public.manila_today(), 'frac', 0, 'fund0', 100000.5,
                                           'run_day', 0, 'credit_share', 0, 'pool', '[]'::jsonb, 'very_late_after', 30,
                                           'ages', '[]'::jsonb, 'steps', '[]'::jsonb),
                        '{"cost_cents": 100001, "lead": 0, "wait": false}') as m_half \gset
select pg_temp.check('money: the odds'' centavos round half away from zero (₱1,000.005 → ₱1,000.01; short ₱0.005 → ₱0.01)',
  (:'m_half'::jsonb ->> 'mean_cents')::bigint = 100001 and (:'m_half'::jsonb ->> 'p5_cents')::bigint = 100001
  and (:'m_half'::jsonb ->> 'p20_cents')::bigint = 100001 and (:'m_half'::jsonb ->> 'p50_cents')::bigint = 100001
  and (:'m_half'::jsonb ->> 'e_short_cents')::bigint = 1 and (:'m_half'::jsonb ->> 'p_short')::numeric = 1);

-- ───────── The fund now = cash − tax still owed − what arrived batches still owe ─────────
update public.settings set tax_rate_bp = 300;
insert into public.products (id, category_id, name, price_cents) values ('b2000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000002', 'Test Pod', 30000);
insert into public.stock_batches (id, batch_no, received_on, shipping_cents, created_at)
values ('b3000000-0000-4000-8000-000000000001', 1, public.manila_today() - 1, 2000, now() - interval '1 day');
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
values ('b2000000-0000-4000-8000-000000000001', 'restock', 4, 4, 12000, 'b3000000-0000-4000-8000-000000000001', now() - interval '1 day');
insert into public.batch_payments (batch_id, amount_cents, paid_on, source) values ('b3000000-0000-4000-8000-000000000001', 20000, public.manila_today() - 1, 'company');
select public.finance_now() as m_now \gset
select pg_temp.check('money: the fund now = Finance''s cash − tax still owed − owed to suppliers (₱300 owed on an arrived batch, 3% tax)',
  (public.fund_on_pickup_at(now(), '{"lead": 0, "with_new_sales": false}') ->> 'mean_cents')::numeric
    = round((:'m_now'::jsonb ->> 'cash')::numeric - (:'m_now'::jsonb ->> 'tax_reserve')::numeric
            - (:'m_now'::jsonb ->> 'supplier_reserve')::numeric)
  and (:'m_now'::jsonb ->> 'supplier_reserve')::numeric = 30000 and (:'m_now'::jsonb ->> 'tax_reserve')::numeric > 0);
insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at)
values ('b3000000-0000-4000-8000-000000000002', 2, public.manila_today() - 1, null, now() - interval '1 day');
insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents) values ('b3000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001', 3, 12000);
select pg_temp.check('money: what a batch on the way still owes is not taken off the fund now (it is the cost tested, or paid first)',
  (public.fund_on_pickup_at(now(), '{"lead": 0, "with_new_sales": false}') ->> 'mean_cents')::numeric
    = round((:'m_now'::jsonb ->> 'cash')::numeric - (:'m_now'::jsonb ->> 'tax_reserve')::numeric
            - (:'m_now'::jsonb ->> 'supplier_reserve')::numeric)
  and (public.finance_now() ->> 'supplier_reserve')::numeric = 30000 + 36000);
select pg_temp.check('money: due_first_cents comes off the fund on pick-up',
  (public.fund_on_pickup_at(now(), '{"lead": 0, "with_new_sales": false, "due_first_cents": 36000}') ->> 'mean_cents')::numeric
    = (public.fund_on_pickup_at(now(), '{"lead": 0, "with_new_sales": false}') ->> 'mean_cents')::numeric - 36000);
update public.settings set tax_rate_bp = 0;

-- ───────── Internal only ─────────
select pg_temp.check('money: the money functions are internal (no execute for anon or authenticated)',
  not exists (select 1
                from (values ('public.product_kind(uuid)'), ('public.credit_sales_at(timestamptz)'),
                             ('public.collection_basis_at(timestamptz)'), ('public.collection_stats_at(timestamptz)'),
                             ('public.collection_chances(int[], int[], int, int)'), ('public.collection_mix(int[], float8[])'),
                             ('public.collection_odds_at(timestamptz, int, numeric)'), ('public.money_basis_at(timestamptz, numeric)'),
                             ('public.fund_shelf_cash(int[], float8[], float8[], float8, int, float8, float8, float8[], boolean)'),
                             ('public.fund_odds(jsonb, jsonb)'), ('public.fund_on_pickup_at(timestamptz, jsonb)'),
                             ('public.money_weeks()'), ('public.fund_weeks(jsonb, jsonb)'), ('public.fund_odds_week(jsonb, jsonb)'),
                             ('public.fund_cover_day(jsonb, jsonb, numeric)')) f(sig)
               cross join (values ('anon'), ('authenticated')) r(role)
               where has_function_privilege(r.role, f.sig, 'execute')));
