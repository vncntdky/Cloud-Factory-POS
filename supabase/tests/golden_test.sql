-- Golden shop: Cloud Factory's records as they stood on Mon 30 Nov 2026 18:45 (Manila), checked against the strategy
-- consultant's numbers (analysis/risk-and-opportunity.md, its oracle risk-and-opportunity.py and _metrics.json).
-- Owner: package P4 (now the DB integration). Included last from pos_test.sql (it empties the test shop, so nothing runs
-- after it).
--
-- Fixture: fixtures/shop_20261130.sql, written by fixtures/make_shop_20261130.py from the consultant's anonymised
-- record blocks (buyers are the made-up "Buyer 01".."Buyer 40"). Rebuild it with
--   python3 supabase/tests/fixtures/make_shop_20261130.py
--
-- Part 1: Finance on 30 Nov, the balance identity and the shelf.
-- Part 2 reads the shop at p_at = 30 Nov 18:45 through the report functions (M1 collection_stats_at / fund_on_pickup_at,
-- M2 batch_plan_at, M3 opportunity_at, M4 risk_at, home_at), then records Batch 4 as advised (state B) and reads it at 18:47.
-- Every check runs in every build (no guards): a report function that is missing or raises an error records a FAIL row
-- instead of stopping the suite (pg_temp.golden_run), and the last check counts that all 63 report checks ran.
-- The figures are the consultant's at 30 Nov 18:45 (state A: Batch 4 not recorded) and after recording it (state B).
-- Where the app's figure differs by design (whole pick-up days, the rule's Very late balances left out) the check says
-- why and the oracle figure it uses. A rule change in M1-M4 that moves them (for example a minimum or maximum per batch)
-- must update these figures too.
-- 25 Dec: the order-by day keeps a spare, the money odds are the average of a slow, a usual and a fast week, and one payout
-- figure (20261225030000, 20261225040000). The figures they move are worked out again apart from the database, from the
-- same records: fixtures/spare_20261225.py prints every one of them. Its one-week figures are the ones this file had.
reset role;
select pg_temp.clean_shop();
\ir fixtures/shop_20261130.sql

-- ───────── Part 1: Finance, the balance identity, the shelf ─────────
select public.finance_now() as g_now \gset
select pg_temp.check('golden 30 Nov: Finance cash is ₱1,750 (finance_now)', (:'g_now'::jsonb ->> 'cash')::numeric = 175000);
select pg_temp.check('golden 30 Nov: profit kept is ₱8,891.80', (:'g_now'::jsonb ->> 'retained')::numeric = 889180);
select pg_temp.check('golden 30 Nov: inventory reserve ₱8,000 (decided 29 Nov 09:06:30), nothing owed to suppliers or for tax',
  (:'g_now'::jsonb ->> 'inventory_reserve')::numeric = 800000 and (:'g_now'::jsonb ->> 'supplier_reserve')::numeric = 0
  and (:'g_now'::jsonb ->> 'tax_reserve')::numeric = 0 and (:'g_now'::jsonb ->> 'spare_cash')::numeric = -625000);
select pg_temp.check('golden 30 Nov: safe to distribute is ₱0', (:'g_now'::jsonb ->> 'safe_to_distribute')::numeric = 0);

:as_owner
select public.finance_report('2026-10-01', '2026-11-30') as g_fin \gset
reset role;
select pg_temp.check('golden 30 Nov: Finance matches the consultant (net ₱29,080, cost of goods ₱15,216.20, collected ₱19,130, owed by buyers ₱9,950, 66 sales)',
  (:'g_fin'::jsonb -> 'end' ->> 'net')::numeric = 2908000 and (:'g_fin'::jsonb -> 'end' ->> 'cogs')::numeric = 1521620
  and (:'g_fin'::jsonb -> 'end' ->> 'collected')::numeric = 1913000 and (:'g_fin'::jsonb -> 'end' ->> 'receivables')::numeric = 995000
  and (:'g_fin'::jsonb -> 'end' ->> 'sales')::numeric = 66 and jsonb_array_length(:'g_fin'::jsonb -> 'receivables') = 17);
select pg_temp.check('golden 30 Nov: running costs ₱740, payout ₱4,232, company paid suppliers ₱12,408, owners ₱5,039 (Batch 1, kept in) = owner capital, nothing owed to the owner, no tax',
  (:'g_fin'::jsonb -> 'end' ->> 'opex')::numeric = 74000 and (:'g_fin'::jsonb -> 'end' ->> 'distributions')::numeric = 423200
  and (:'g_fin'::jsonb -> 'end' ->> 'paid_company')::numeric = 1240800 and (:'g_fin'::jsonb -> 'end' ->> 'paid_owner')::numeric = 503900
  and (:'g_fin'::jsonb -> 'end' ->> 'capital')::numeric = 503900 and (:'g_fin'::jsonb -> 'end' ->> 'capital_cash')::numeric = 0
  and (:'g_fin'::jsonb -> 'end' ->> 'tax_payable')::numeric = 0 and (:'g_fin'::jsonb -> 'end' ->> 'tax_rate_bp')::numeric = 0
  and (:'g_fin'::jsonb -> 'end' ->> 'owed_owner')::numeric = 0 and (:'g_fin'::jsonb -> 'end' ->> 'owner_lent')::numeric = 0);
select pg_temp.check('golden 30 Nov: inventory ₱2,230.80 at landed cost, nothing on the way, nothing owed to suppliers',
  (:'g_fin'::jsonb -> 'end' ->> 'inventory')::numeric = 223080 and (:'g_fin'::jsonb -> 'end' ->> 'on_the_way')::numeric = 0
  and (:'g_fin'::jsonb -> 'end' ->> 'owed_suppliers')::numeric = 0 and (:'g_fin'::jsonb -> 'end' ->> 'cash')::numeric = 175000);
:as_owner
select pg_temp.check('golden 30 Nov: the balance adds up (cash + owed by buyers + inventory + on the way = tax + owed to suppliers + owed to the owner + owner capital + profit kept) and batch statements tie to the shelf',
  ((:'g_fin'::jsonb -> 'end' ->> 'cash')::numeric + (:'g_fin'::jsonb -> 'end' ->> 'receivables')::numeric
   + (:'g_fin'::jsonb -> 'end' ->> 'inventory')::numeric + (:'g_fin'::jsonb -> 'end' ->> 'on_the_way')::numeric)
  = ((:'g_fin'::jsonb -> 'end' ->> 'tax_payable')::numeric + (:'g_fin'::jsonb -> 'end' ->> 'owed_suppliers')::numeric
     + (:'g_fin'::jsonb -> 'end' ->> 'owed_owner')::numeric
     + (:'g_fin'::jsonb -> 'end' ->> 'capital')::numeric + (:'g_fin'::jsonb -> 'end' ->> 'retained')::numeric)
  and (select abs(sum(stock_cents) - (:'g_fin'::jsonb -> 'end' ->> 'inventory')::numeric) <= count(*) from public.batch_statements()));
reset role;
select pg_temp.check('golden 30 Nov: what each buyer owes, largest first, is the consultant''s list (17 buyers, amounts only)',
  (select array_agg(c order by c desc) from (select sum(balance_cents) as c from public.sales
     where status = 'completed' and balance_cents > 0 group by lower(btrim(customer_name))) x)
  = array[138000, 69000, 69000, 69000, 69000, 69000, 69000, 69000, 68000, 68000, 34000, 34000, 34000, 34000, 34000, 34000, 34000]::bigint[]);
select pg_temp.check('golden 30 Nov: on the shelf at 18:45 is the consultant''s count: 13 BLXCK pods, no devices, every other flavour sold out',
  not exists (
    select 1
      from public.products p
      left join (values ('a98e9345', 1), ('f79721dd', 1), ('038946f7', 1), ('c77fdb3e', 1), ('1c8ad5e7', 2),
                        ('04adcf96', 2), ('bffb3bca', 3), ('e8fc0ba3', 1), ('c1650427', 1)) w(p8, n) on w.p8 = left(p.id::text, 8)
     where p.on_hand <> coalesce(w.n, 0)
        or p.on_hand <> (select coalesce(sum(m.delta), 0) from public.stock_movements m where m.product_id = p.id))
  and (select count(*) = 31 and sum(on_hand) = 13 from public.products));
select pg_temp.check('golden 30 Nov: 34 credit sales paid in full, 17 still open, one sale voided and re-rung',
  (select count(*) from public.sales where status = 'completed' and payment_method = 'unpaid' and balance_cents = 0
      and exists (select 1 from public.sale_payments y where y.sale_id = sales.id)) = 34
  and (select count(*) from public.sales where status = 'completed' and balance_cents > 0) = 17
  and (select count(*) from public.sales where status = 'voided') = 1);

-- ───────── Part 2: the reports at 30 Nov 18:45 ─────────
create temporary table golden_out (k text primary key, r jsonb);
-- Run one report call; an error records a FAIL row (and an empty result) instead of stopping the whole suite.
create function pg_temp.golden_run(p_k text, p_sql text) returns void language plpgsql as $$
declare v jsonb;
begin
  execute p_sql into v;
  insert into golden_out values (p_k, v) on conflict (k) do update set r = excluded.r;
exception when others then
  insert into results values ('golden: ' || p_k || ' runs (got: ' || sqlerrm || ')', false);
end $$;
create function pg_temp.g(p_k text) returns jsonb language sql stable as $$ select r from golden_out where k = p_k $$;
-- a number / a text / a moment in Manila ('YYYY-MM-DD HH24:MI') at a path of a result; null when missing or not that type
create function pg_temp.gn(p_k text, p_path text[]) returns numeric language plpgsql stable as $$
begin return (pg_temp.g(p_k) #>> p_path)::numeric; exception when others then return null; end $$;
create function pg_temp.gt(p_k text, p_path text[]) returns text language sql stable as $$ select pg_temp.g(p_k) #>> p_path $$;
create function pg_temp.gm(p_k text, p_path text[]) returns text language plpgsql stable as $$
begin return to_char((pg_temp.g(p_k) #>> p_path)::timestamptz at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI');
exception when others then return null; end $$;
create function pg_temp.near(p_x numeric, p_want numeric, p_tol numeric) returns boolean language sql immutable as $$
  select abs(p_x - p_want) <= p_tol $$;
-- no buyer's name (as typed or as the buyer key, any case: pg_temp.has_buyer) and no customer_name key anywhere in a result
create function pg_temp.no_names(p_k text) returns boolean language sql stable as $$
  select pg_temp.g(p_k) is not null and not pg_temp.has_buyer(pg_temp.g(p_k)::text)
     and position('customer_name' in pg_temp.g(p_k)::text) = 0 $$;
\set g_at '2026-11-30 18:45:00+08'

select (select count(*) from results) as g_before_reports \gset

-- ── Opportunity cost (M3): the consultant's Quarter, Month, and two weeks ──
select pg_temp.golden_run('opp_q', format('select public.opportunity_at(%L::timestamptz, %L, %s)', :'g_at', 'quarter', 0));
select pg_temp.golden_run('opp_m', format('select public.opportunity_at(%L::timestamptz, %L, %s)', :'g_at', 'month', 0));
select pg_temp.golden_run('opp_w1', format('select public.opportunity_at(%L::timestamptz, %L, %s)', :'g_at', 'week', 1));
select pg_temp.golden_run('opp_w4', format('select public.opportunity_at(%L::timestamptz, %L, %s)', :'g_at', 'week', 4));
select pg_temp.check('golden opportunity, Quarter: 5.37 empty days: ordered late 2.03, supplier 0.28, No order day 3.06, money 0',
  pg_temp.near(pg_temp.gn('opp_q', '{shelf,empty_days}'), 5.37, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{causes,late,days}'), 2.03, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{causes,supplier,days}'), 0.28, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{causes,unknown,days}'), 3.06, 0.006)
  and pg_temp.gn('opp_q', '{causes,money,days}') = 0);
select pg_temp.check('golden opportunity, Quarter: about ₱2,565 lost, up to ₱14,608; ordering on time would have saved ₱970 to ₱2,430; ordering at sell-out costs ₱3,343',
  pg_temp.near(pg_temp.gn('opp_q', '{lost,low_cents}') / 100, 2565, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{lost,high_cents}') / 100, 14608, 15)
  and pg_temp.near(pg_temp.gn('opp_q', '{lost,saved_low_cents}') / 100, 970, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{lost,saved_high_cents}') / 100, 2430, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{lost,sellout_cents}') / 100, 3343, 3));
select pg_temp.check('golden opportunity, Quarter: ₱478 an empty day = 3.00 pieces a day x ₱159.35 profit a piece',
  pg_temp.near(pg_temp.gn('opp_q', '{shelf,empty_day_cents}') / 100, 478, 1)
  and pg_temp.near(pg_temp.gn('opp_q', '{shelf,gp_per_pc_cents}'), 15935, 1)
  and pg_temp.near(pg_temp.gn('opp_q', '{shelf,pace_open}'), 3.00, 0.01));
select pg_temp.check('golden opportunity, Quarter: two stretches; 6-9 Nov ended by Batch 2, 3.06 days, No order day, ₱1,461',
  jsonb_array_length(pg_temp.g('opp_q') -> 'stretches') = 2
  and pg_temp.gm('opp_q', '{stretches,0,started_at}') = '2026-11-06 18:31' and pg_temp.gm('opp_q', '{stretches,0,ended_at}') = '2026-11-09 19:55'
  and pg_temp.gt('opp_q', '{stretches,0,ended_by}') = 'batch' and pg_temp.gn('opp_q', '{stretches,0,batch_no}') = 2
  and pg_temp.gt('opp_q', '{stretches,0,ordered_on}') is null
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,0,days}'), 3.06, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,0,causes,unknown,days}'), 3.06, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,0,cents}') / 100, 1461, 3));
select pg_temp.check('golden opportunity, Quarter: 26-28 Nov ended by Batch 3, 2.31 days, ₱1,104 = ₱970 late + ₱135 supplier; 2.0 days late (1 decimal), due Sat 28 Nov 12:00, order time not known',
  pg_temp.gm('opp_q', '{stretches,1,started_at}') = '2026-11-26 11:16' and pg_temp.gm('opp_q', '{stretches,1,ended_at}') = '2026-11-28 18:45'
  and pg_temp.gt('opp_q', '{stretches,1,ended_by}') = 'batch' and pg_temp.gn('opp_q', '{stretches,1,batch_no}') = 3
  and pg_temp.gt('opp_q', '{stretches,1,ordered_on}') = '2026-11-21'
  and pg_temp.gt('opp_q', '{stretches,1,order_time_known}') = 'false'
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,1,days}'), 2.31, 0.006)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,1,cents}') / 100, 1104, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,1,causes,late,cents}') / 100, 970, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,1,causes,supplier,cents}') / 100, 135, 3)
  and pg_temp.near(pg_temp.gn('opp_q', '{stretches,1,days_late}'), 2.0, 0.05)
  and pg_temp.gm('opp_q', '{stretches,1,due_at}') = '2026-11-28 12:00');
select pg_temp.check('golden opportunity, Month (November, This): the same 5.37 days and about ₱2,565 as the Quarter',
  pg_temp.near(pg_temp.gn('opp_m', '{shelf,empty_days}'), 5.37, 0.006)
  and pg_temp.near(pg_temp.gn('opp_m', '{causes,late,days}'), 2.03, 0.006)
  and pg_temp.near(pg_temp.gn('opp_m', '{causes,unknown,days}'), 3.06, 0.006)
  and pg_temp.near(pg_temp.gn('opp_m', '{lost,low_cents}') / 100, 2565, 3)
  and jsonb_array_length(pg_temp.g('opp_m') -> 'stretches') = 2);
select pg_temp.check('golden opportunity, Week Last (23-29 Nov) at that moment: about ₱1,058 = ₱929 ordered late + ₱129 supplier',
  pg_temp.gt('opp_w1', '{period,from}') = '2026-11-23'
  and pg_temp.near(pg_temp.gn('opp_w1', '{lost,low_cents}') / 100, 1058, 3)
  and pg_temp.near(pg_temp.gn('opp_w1', '{causes,late,cents}') / 100, 929, 3)
  and pg_temp.near(pg_temp.gn('opp_w1', '{causes,supplier,cents}') / 100, 129, 3));
select pg_temp.check('golden opportunity, Week of Mon 2 Nov: about ₱978 (2.23 days, No order day)',
  pg_temp.gt('opp_w4', '{period,from}') = '2026-11-02'
  and pg_temp.near(pg_temp.gn('opp_w4', '{lost,low_cents}') / 100, 978, 3)
  and pg_temp.near(pg_temp.gn('opp_w4', '{shelf,empty_days}'), 2.23, 0.006));
-- was ₱3,721.50 of ₱5,471.50, then ₱3,651.50 of ₱5,401.50 (24 + 6: RANGE.md D3): over the three weeks the fund pays for
-- 17 + 5 = ₱4,028.50 4 times in 5 (25 Dec)
select pg_temp.check('golden opportunity: the 25 Nov payout leaves ₱2,278.50 of the plan''s ₱4,028.50 uncovered (fund now ₱1,750)',
  pg_temp.gn('opp_m', '{other,payout,uncovered_cents}') = 227850
  and pg_temp.gn('opp_m', '{other,payout,next_batch_cents}') = 402850
  and pg_temp.gn('opp_m', '{other,payout,fund_cents}') = 175000
  and pg_temp.gn('opp_m', '{other,payout,released_cents}') = 423200);
select pg_temp.check('golden opportunity: no buyer names in any result',
  pg_temp.no_names('opp_q') and pg_temp.no_names('opp_m') and pg_temp.no_names('opp_w1') and pg_temp.no_names('opp_w4'));

-- ── Scorecard (M5, and the shelf block of M3): the approved preview's Quarter and November ──
select pg_temp.golden_run('period_m', format('select public.period_report_at(%L::timestamptz, %L, %s)', :'g_at', 'month', 0));
select pg_temp.golden_run('shelf_m', format('select public.shelf_report_at(%L::timestamptz, %L, %s)', :'g_at', 'month', 0));
select pg_temp.golden_run('shelf_q', format('select public.shelf_report_at(%L::timestamptz, %L, %s)', :'g_at', 'quarter', 0));
select public.finance_derive(public.finance_totals('2026-11-30')) as g_f1, public.finance_derive(public.finance_totals('2026-10-31')) as g_f0 \gset
select pg_temp.check('golden scorecard, November: net sales, cost of goods and net profit are Finance''s for 1-30 Nov; cash ends at ₱1,750; 30 days on the shelf chart',
  pg_temp.gn('period_m', '{cur,net_cents}') = (:'g_f1'::jsonb ->> 'net')::numeric - (:'g_f0'::jsonb ->> 'net')::numeric
  and pg_temp.gn('period_m', '{cur,cogs_cents}') = (:'g_f1'::jsonb ->> 'cogs')::numeric - (:'g_f0'::jsonb ->> 'cogs')::numeric
  and pg_temp.gn('period_m', '{cur,net_profit_cents}') = (:'g_f1'::jsonb ->> 'net_profit')::numeric - (:'g_f0'::jsonb ->> 'net_profit')::numeric
  and pg_temp.gn('period_m', '{cash,end_cents}') = 175000 and pg_temp.gn('period_m', '{now,reserve_cents}') = 800000
  and jsonb_array_length(pg_temp.g('shelf_m') -> 'daily') = 30
  and (select sum((d ->> 'pcs')::int) from jsonb_array_elements(pg_temp.g('shelf_m') -> 'daily') d) = pg_temp.gn('period_m', '{cur,pcs}'));
select pg_temp.check('golden scorecard, Quarter (the approved preview): in stock 46%; empty / thin / full 5.4 / 7.1 / 12.3 days; 3.0 pieces a day with stock, 5.2 with the shelf full',
  pg_temp.gn('opp_q', '{shelf,shelf_pct}') = 46
  and pg_temp.near(pg_temp.gn('opp_q', '{shelf,empty_days}'), 5.4, 0.05) and pg_temp.near(pg_temp.gn('opp_q', '{shelf,thin_days}'), 7.1, 0.05)
  and pg_temp.near(pg_temp.gn('opp_q', '{shelf,full_days}'), 12.3, 0.05)
  and pg_temp.near(pg_temp.gn('opp_q', '{shelf,pace_open}'), 3.0, 0.05) and pg_temp.near(pg_temp.gn('opp_q', '{shelf,pace_full}'), 5.2, 0.05));
select pg_temp.check('golden scorecard: no buyer names in the money and shelf reports',
  pg_temp.no_names('period_m') and pg_temp.no_names('shelf_m') and pg_temp.no_names('shelf_q'));

-- ── Scorecard (7 Dec): Cash from running the shop and Owed in days of sales, the build spec's golden table ──
-- Cash from running the shop counts every supplier payment, whoever paid it: Batch 1 (October, ₱5,039) was paid by the
-- owners, so October is ₱2,240 collected − ₱5,039 owner stock = −₱2,799. Every period here adds up three ways
-- (pg_temp.sc_made_adds_up: in − stock − owner stock − costs = Δcash − Δowner capital + payouts = the sum of why).
-- Owed in days is Finance's owed by buyers at the end of the period's last day (by payment date) ÷ sales a day over the
-- 30 days to it.
select pg_temp.golden_run('period_m1', format('select public.period_report_at(%L::timestamptz, %L, %s)', :'g_at', 'month', 1));
select pg_temp.golden_run('period_w1', format('select public.period_report_at(%L::timestamptz, %L, %s)', :'g_at', 'week', 1));
select pg_temp.golden_run('period_w2', format('select public.period_report_at(%L::timestamptz, %L, %s)', :'g_at', 'week', 2));
select pg_temp.golden_run('period_q', format('select public.period_report_at(%L::timestamptz, %L, %s)', :'g_at', 'quarter', 0));
select pg_temp.check('golden scorecard, November: Cash from running the shop ₱3,742, Watch (below the ₱4,232 payout); why: profit ₱9,475, ₱4,510 more owed by buyers, ₱1,223 more stock; = Finance''s Δcash − Δ(owner capital + owed to the owner) + payouts for 1-30 Nov',
  pg_temp.sc_made_adds_up(pg_temp.g('period_m'))
  and pg_temp.gn('period_m', '{cash,made_cents}') = 374200 and pg_temp.gt('period_m', '{cash,made_status}') = 'amber'
  and pg_temp.gn('period_m', '{cash,payouts_cents}') = 423200 and pg_temp.gn('period_m', '{cash,owner_stock_cents}') = 0
  and pg_temp.g('period_m') -> 'cash' -> 'why'
      = '{"profit_cents": 947500, "buyers_cents": -451000, "stock_cents": -122300, "supplier_cents": 0, "tax_cents": 0}'::jsonb
  and pg_temp.gn('period_m', '{cash,made_cents}')
      = ((:'g_f1'::jsonb ->> 'cash')::numeric - (:'g_f0'::jsonb ->> 'cash')::numeric)
        - ((:'g_f1'::jsonb ->> 'capital')::numeric + (:'g_f1'::jsonb ->> 'owed_owner')::numeric
           - (:'g_f0'::jsonb ->> 'capital')::numeric - (:'g_f0'::jsonb ->> 'owed_owner')::numeric)
        + ((:'g_f1'::jsonb ->> 'distributions')::numeric - (:'g_f0'::jsonb ->> 'distributions')::numeric));
select pg_temp.check('golden scorecard, November: owed in days of sales 13.95 (₱9,950 ÷ ₱713.33 a day), Watch (usual 9); 3.54 at the end of October',
  pg_temp.gn('period_m', '{owed_days,at_end}') = 13.95 and pg_temp.gn('period_m', '{owed_days,at_prev_end}') = 3.54
  and pg_temp.gn('period_m', '{owed_days,usual_days}') = 9 and pg_temp.gt('period_m', '{owed_days,status}') = 'amber'
  and pg_temp.gn('period_m', '{owed_days,sales_a_day_cents}') = 71333
  and round(public.sales_a_day_on('2026-11-30')) = 71333);
select pg_temp.check('golden scorecard, October: Cash from running the shop −₱2,799 = ₱2,240 collected − ₱5,039 of Batch 1 paid by the owners, Watch (not Act now); why: profit ₱3,648.80, ₱5,440 owed by buyers, ₱1,007.80 stock; owed 3.54 days, On track (usual 7), nothing before',
  pg_temp.sc_made_adds_up(pg_temp.g('period_m1'))
  and pg_temp.gn('period_m1', '{cash,made_cents}') = -279900 and pg_temp.gt('period_m1', '{cash,made_status}') = 'amber'
  and pg_temp.gn('period_m1', '{cash,in_cents}') = 224000 and pg_temp.gn('period_m1', '{cash,owner_stock_cents}') = 503900
  and pg_temp.gn('period_m1', '{cash,stock_cents}') = 0 and pg_temp.gn('period_m1', '{cash,payouts_cents}') = 0
  and pg_temp.g('period_m1') -> 'cash' -> 'why'
      = '{"profit_cents": 364880, "buyers_cents": -544000, "stock_cents": -100780, "supplier_cents": 0, "tax_cents": 0}'::jsonb
  and pg_temp.gn('period_m1', '{owed_days,at_end}') = 3.54 and pg_temp.gn('period_m1', '{owed_days,usual_days}') = 7
  and pg_temp.gt('period_m1', '{owed_days,status}') = 'green' and pg_temp.g('period_m1') -> 'owed_days' -> 'at_prev_end' = 'null'::jsonb
  and pg_temp.gn('period_m1', '{owed_days,sales_a_day_cents}') = 153600);
select pg_temp.check('golden scorecard, week 23-29 Nov: −₱4,004, no status (a week); why: ₱7,214 paid to the supplier for Batch 3 ordered earlier, ₱4,194.87 stock sold down, ₱4,580 more owed by buyers, profit ₱3,595.13; owed 12.03 days, Watch; 4.66 at the end of the week before',
  pg_temp.sc_made_adds_up(pg_temp.g('period_w1'))
  and pg_temp.gt('period_w1', '{period,from}') = '2026-11-23'
  and pg_temp.gn('period_w1', '{cash,made_cents}') = -400400
  and pg_temp.g('period_w1') -> 'cash' ? 'made_status' and pg_temp.g('period_w1') -> 'cash' -> 'made_status' = 'null'::jsonb
  and pg_temp.g('period_w1') -> 'cash' -> 'why'
      = '{"profit_cents": 359513, "buyers_cents": -458000, "stock_cents": 419487, "supplier_cents": -721400, "tax_cents": 0}'::jsonb
  and pg_temp.gn('period_w1', '{owed_days,at_end}') = 12.03 and pg_temp.gt('period_w1', '{owed_days,status}') = 'amber'
  and pg_temp.gn('period_w1', '{owed_days,at_prev_end}') = 4.66 and pg_temp.gn('period_w1', '{owed_days,usual_days}') = 9);
-- 16-22 Nov pins the payment-date reading: on this test shop Risk's function at that moment (the end of 22 Nov) reads
-- 5.05, because a ₱340 sale rung on 22 Nov was still standing then (voided and re-rung on 25 Nov); Finance, by payment
-- date, leaves it out. (The live shop's voided sale has a ₱0 total, so live both read 4.66; the fixture keeps ₱340.)
select pg_temp.golden_run('credit_22nov', format('select public.collection_stats_at(%L::timestamptz)', '2026-11-22 23:59:59.999999+08'));
select pg_temp.check('golden scorecard, week 16-22 Nov: ₱5,840, no status; why: ₱7,214 not paid to the supplier yet (Batch 3), ₱5,136.40 more stock (shelf and on the way), buyers paid ₱1,760, profit ₱2,002.40; owed 4.66 days by payment date, On track (Risk''s function at that moment: 5.05, a sale voided later still counted)',
  pg_temp.sc_made_adds_up(pg_temp.g('period_w2'))
  and pg_temp.gt('period_w2', '{period,from}') = '2026-11-16'
  and pg_temp.gn('period_w2', '{cash,made_cents}') = 584000 and pg_temp.g('period_w2') -> 'cash' -> 'made_status' = 'null'::jsonb
  and pg_temp.g('period_w2') -> 'cash' -> 'why'
      = '{"profit_cents": 200240, "buyers_cents": 176000, "stock_cents": -513640, "supplier_cents": 721400, "tax_cents": 0}'::jsonb
  and pg_temp.gn('period_w2', '{owed_days,at_end}') = 4.66 and pg_temp.gt('period_w2', '{owed_days,status}') = 'green'
  and pg_temp.gn('period_w2', '{owed_days,at_prev_end}') = 6.73
  and pg_temp.gn('credit_22nov', '{days_of_sales}') = 5.05);
select pg_temp.check('golden scorecard, Quarter (Oct-Nov): ₱943 = ₱5,982 − ₱5,039 owner stock = October + November, Watch (below the ₱4,232 payout); owed 13.95 days, nothing before',
  pg_temp.sc_made_adds_up(pg_temp.g('period_q'))
  and pg_temp.gn('period_q', '{cash,made_cents}') = 94300 and pg_temp.gt('period_q', '{cash,made_status}') = 'amber'
  and pg_temp.gn('period_q', '{cash,made_cents}') + pg_temp.gn('period_q', '{cash,owner_stock_cents}') = 598200
  and pg_temp.gn('period_q', '{cash,owner_stock_cents}') = 503900
  and pg_temp.gn('period_q', '{cash,made_cents}') = pg_temp.gn('period_m', '{cash,made_cents}') + pg_temp.gn('period_m1', '{cash,made_cents}')
  and pg_temp.g('period_q') -> 'cash' -> 'why'
      = '{"profit_cents": 1312380, "buyers_cents": -995000, "stock_cents": -223080, "supplier_cents": 0, "tax_cents": 0}'::jsonb
  and pg_temp.gn('period_q', '{owed_days,at_end}') = 13.95 and pg_temp.g('period_q') -> 'owed_days' -> 'at_prev_end' = 'null'::jsonb
  and pg_temp.gt('period_q', '{owed_days,status}') = 'amber');
select pg_temp.check('golden scorecard (7 Dec): no buyer names in the other periods',
  pg_temp.no_names('period_m1') and pg_temp.no_names('period_w1') and pg_temp.no_names('period_w2') and pg_temp.no_names('period_q'));

-- ── Per-batch plan (M2): state A, nothing on the way ──
select pg_temp.golden_run('plan', format('select public.batch_plan_at(%L::timestamptz)', :'g_at'));
select pg_temp.check('golden plan: pods sell 3.045 a day, devices 1.088 (steady pace)',
  pg_temp.near(pg_temp.gn('plan', '{pace,pods}'), 3.045, 0.002) and pg_temp.near(pg_temp.gn('plan', '{pace,devices}'), 1.088, 0.002));
-- G-A (RANGE.md section 4). It replaces "one batch needs 84.4 pieces" (61.93 + 22.46: the need is now a box, D2) and
-- "order 22 + 8 = ₱5,471.50" (the order is now the range's suggestion along its path, D3).
select pg_temp.check('golden plan: delivery 7.0 days (spread 1.75), a batch every 12.5 days; one batch needs 61.93 + 22.46 → the box 62 + 23 = 85 pieces, ₱15,195.25 (was 84.4: RANGE.md D2)',
  pg_temp.near(pg_temp.gn('plan', '{delivery,lead_days}'), 7.0, 0.006) and pg_temp.near(pg_temp.gn('plan', '{delivery,lead_sd}'), 1.75, 0.006)
  and pg_temp.near(pg_temp.gn('plan', '{delivery,rhythm_days}'), 12.5, 0.006)
  and pg_temp.g('plan') -> 'need' = '{"pods": 62, "devices": 23, "pieces": 85, "cost_cents": 1519525}'::jsonb
  and pg_temp.near(pg_temp.gn('plan', '{range,exact,need_pods}'), 61.93, 0.006)
  and pg_temp.near(pg_temp.gn('plan', '{range,exact,need_devices}'), 22.46, 0.006));
-- was ₱5,574, one usual week (25 Dec: the three weeks)
select pg_temp.check('golden plan: the money caps the order at ₱4,055 (the fund on pick-up 4 times in 5, over a slow, a usual and a fast week)',
  pg_temp.near(pg_temp.gn('plan', '{money,cap_cents}') / 100, 4054.78, 1)
  and pg_temp.near(pg_temp.gn('plan', '{money,mean_cents}') / 100, 7202.92, 1) and pg_temp.near(pg_temp.gn('plan', '{money,p5_cents}') / 100, 3157.40, 1));
select pg_temp.check('golden plan (G-A): Batch 4''s range: Minimum 30 + 8 = ₱6,809.50, Maximum = the need 62 + 23 = ₱15,195.25; short (red): [fund_below_min, next_before_arrival, devices_out]',
  pg_temp.gn('plan', '{range,min,pods}') = 30 and pg_temp.gn('plan', '{range,min,devices}') = 8
  and pg_temp.gn('plan', '{range,min,cost_cents}') = 680950
  and pg_temp.gn('plan', '{range,max,pods}') = 62 and pg_temp.gn('plan', '{range,max,devices}') = 23
  and pg_temp.gn('plan', '{range,max,cost_cents}') = 1519525
  and pg_temp.gt('plan', '{range,status}') = 'short' and pg_temp.gt('plan', '{range,rag}') = 'red'
  and pg_temp.g('plan') -> 'range' -> 'reasons' = '["fund_below_min", "next_before_arrival", "devices_out"]'::jsonb
  and pg_temp.gm('plan', '{range,devices_out_since}') = '2026-11-30 08:14');
-- was ₱1,235, ₱2,335 and 48% (one usual week)
select pg_temp.check('golden plan (G-A): owner money for the Minimum: ₱2,755 covers it 4 times in 5, ₱3,652 19 times in 20, needed 51% of the time',
  pg_temp.near(pg_temp.gn('plan', '{range,top_up,cover_80_cents}'), 275472, 100)
  and pg_temp.near(pg_temp.gn('plan', '{range,top_up,cover_95_cents}'), 365210, 100)
  and pg_temp.near(pg_temp.gn('plan', '{range,top_up,p_needed}'), 0.5130, 0.001));
-- was 24 + 6 = 30 pieces for ₱5,401.50 (22 + 8 = ₱5,471.50 before that: RANGE.md D3)
select pg_temp.check('golden plan (G-A): the order is the suggestion: 17 pods + 5 devices = 22 pieces for ₱4,028.50, capped by the money',
  pg_temp.gn('plan', '{order,pods}') = 17 and pg_temp.gn('plan', '{order,devices}') = 5 and pg_temp.gn('plan', '{order,pieces}') = 22
  and pg_temp.gn('plan', '{order,cost_cents}') = 402850 and pg_temp.gt('plan', '{order,capped}') = 'true'
  and pg_temp.order_is_suggested(pg_temp.g('plan'))
  and pg_temp.range_problems(pg_temp.g('plan') -> 'range', pg_temp.gn('plan', '{money,cap_cents}'), 16500, 20000, 17400, 225) = '');
-- was Bubblegum 5; Banana, Black, Grapes, Mango, Watermelon 3; Yakult 2; Melon, Mix Berries 1; Strawberry 0; devices 6
-- (24 pods)
select pg_temp.check('golden plan (G-A): by flavour Bubblegum 4; Banana, Black, Grapes, Mango, Watermelon, Yakult 2; Mix Berries 1; Melon, Strawberry 0; devices 5',
  not exists (
    select 1
      from (values ('04a2b3c7', 4), ('a98e9345', 2), ('f79721dd', 2), ('038946f7', 2), ('c77fdb3e', 2), ('e8fc0ba3', 2),
                   ('c1650427', 2), ('1c8ad5e7', 0), ('04adcf96', 1), ('bffb3bca', 0), ('da86a284', 5)) w(p8, n)
     where w.n <> coalesce((select sum((i ->> 'qty')::int) from jsonb_array_elements(pg_temp.g('plan') -> 'items') i
                             where left(i ->> 'product_id', 8) = w.p8), 0))
  and (select sum((i ->> 'qty')::int) from jsonb_array_elements(pg_temp.g('plan') -> 'items') i) = 22);
-- was "order by Sat 28 Nov 01:11": that is the average day now, and the order-by keeps the spare before it
select pg_temp.check('golden plan: target Batch 4, order by Wed 25 Nov 01:03 with the spare, Sat 28 Nov 01:11 on average (passed: red); the switch to the pace rule is not met (2/7, 1/5, 0/4)',
  pg_temp.gn('plan', '{target,batch_no}') = 4
  and abs(extract(epoch from (pg_temp.gt('plan', '{target,average_by}'))::timestamptz - timestamptz '2026-11-28 01:12:00+08')) <= 600
  and abs(extract(epoch from (pg_temp.gt('plan', '{target,order_by}'))::timestamptz - timestamptz '2026-11-25 01:03:30+08')) <= 120
  and pg_temp.gt('plan', '{target,order_by_status}') = 'red'
  and pg_temp.gt('plan', '{rule,switch,met}') = 'false' and pg_temp.gn('plan', '{rule,switch,sold_out_batches}') = 2
  and pg_temp.gn('plan', '{rule,switch,measured_deliveries}') = 1 and pg_temp.gn('plan', '{rule,switch,order_gaps}') = 0
  and pg_temp.gt('plan', '{rule,kind}') = 'per_batch');
select pg_temp.check('golden plan: the pods sold a day swing 4.25 times what pure luck gives, over 28 full days that began with pods; order at 39 pods; ordered now, the 13 pods run out first 80% of the time; Batch 5 then by Tue 1 Dec 05:17',
  pg_temp.gn('plan', '{pace,swing}') = 4.25 and pg_temp.gn('plan', '{pace,days_seen}') = 28
  and pg_temp.gn('plan', '{target,order_at_pods}') = 39 and pg_temp.near(pg_temp.gn('plan', '{target,out_first_now}'), 0.8031, 0.0002)
  and abs(extract(epoch from (pg_temp.gt('plan', '{next,order_by}'))::timestamptz - timestamptz '2026-12-01 05:17:30+08')) <= 120);
select pg_temp.check('golden plan: no buyer names', pg_temp.no_names('plan'));

-- ── The fund on pick-up (M1) for Batch 4 as advised (₱5,639), the shelf's 13 pods at 3.0453 a day ──
-- The consultant's figures are one usual week's: the exact sum itself, fund_odds_week since 25 Dec. The reports ask for the
-- three weeks (fund_on_pickup_at, fund_odds), checked below them.
\set g_fund '{"cost_cents": 563900, "lead_lo": 5, "lead": 7, "lead_hi": 10, "lines": [{"pieces": 13, "pace": 3.0453, "price_cents": 34000}, {"pieces": 0, "pace": 1.0875, "price_cents": 35000}]}'
\set g_fund_d5 '{"cost_cents": 563900, "lead_lo": 5, "lead": 5, "lead_hi": 5, "lines": [{"pieces": 13, "pace": 3.0453, "price_cents": 34000}, {"pieces": 0, "pace": 1.0875, "price_cents": 35000}]}'
select pg_temp.golden_run('fund', format('select public.fund_odds_week(public.money_basis_at(%L::timestamptz, 1), %L::jsonb)', :'g_at', :'g_fund'));
select pg_temp.golden_run('fund_d5', format('select public.fund_odds_week(public.money_basis_at(%L::timestamptz, 1), %L::jsonb)', :'g_at', :'g_fund_d5'));
select pg_temp.golden_run('fund_slow', format('select public.fund_odds_week(public.money_basis_at(%L::timestamptz, 1.5), %L::jsonb)', :'g_at', :'g_fund'));
select pg_temp.golden_run('fund3', format('select public.fund_on_pickup_at(%L::timestamptz, %L::jsonb)', :'g_at', :'g_fund'));
select pg_temp.golden_run('fund3_d5', format('select public.fund_on_pickup_at(%L::timestamptz, %L::jsonb)', :'g_at', :'g_fund_d5'));
select pg_temp.golden_run('fund3_slow', format('select public.fund_on_pickup_at(%L::timestamptz, %L::jsonb || %L)', :'g_at', :'g_fund', '{"scale": 1.5}'));
select pg_temp.check('golden fund on pick-up of ₱5,639 (whole days), one usual week: short 23.6%, mean ₱7,257, P20 ₱5,574, P5 ₱4,474',
  pg_temp.near(pg_temp.gn('fund', '{p_short}'), 0.236, 0.003) and pg_temp.near(pg_temp.gn('fund', '{mean_cents}') / 100, 7257, 5)
  and pg_temp.near(pg_temp.gn('fund', '{p20_cents}') / 100, 5574, 5) and pg_temp.near(pg_temp.gn('fund', '{p5_cents}') / 100, 4474, 5)
  and pg_temp.gn('fund', '{p5_cents}') <= pg_temp.gn('fund', '{p20_cents}') and pg_temp.gn('fund', '{p20_cents}') <= pg_temp.gn('fund', '{p50_cents}'));
select pg_temp.check('golden fund on pick-up, one usual week: a fixed 5-day delivery is short 90.5% of the time; buyers paying 1.5 times slower, 92.0%',
  pg_temp.near(pg_temp.gn('fund_d5', '{p_short}'), 0.905, 0.01) and pg_temp.near(pg_temp.gn('fund_slow', '{p_short}'), 0.920, 0.01));
select pg_temp.check('golden fund on pick-up of ₱5,639 over a slow, a usual and a fast week: short 39.2%, by ₱593 on average, mean ₱7,203, P20 ₱4,055, P5 ₱3,157; 88.3% with a fixed 5-day delivery, 84.4% with every buyer 1.5 times slower',
  pg_temp.near(pg_temp.gn('fund3', '{p_short}'), 0.3923, 0.0003) and pg_temp.near(pg_temp.gn('fund3', '{e_short_cents}') / 100, 593.30, 1)
  and pg_temp.near(pg_temp.gn('fund3', '{mean_cents}') / 100, 7202.92, 1) and pg_temp.near(pg_temp.gn('fund3', '{p20_cents}') / 100, 4054.78, 1)
  and pg_temp.near(pg_temp.gn('fund3', '{p5_cents}') / 100, 3157.40, 1) and pg_temp.near(pg_temp.gn('fund3', '{wait_days}'), 1.23, 0.006)
  and pg_temp.near(pg_temp.gn('fund3_d5', '{p_short}'), 0.8834, 0.0005) and pg_temp.near(pg_temp.gn('fund3_slow', '{p_short}'), 0.8445, 0.0005));

-- ── Credit (M1's collection_stats_at = the credit block of risk_report) ──
select pg_temp.golden_run('credit', format('select public.collection_stats_at(%L::timestamptz)', :'g_at'));
select pg_temp.check('golden credit: 34 paid-in-full credit sales: usual 9 days, Late after 11, Very late after 18',
  pg_temp.gn('credit', '{paid_count}') = 34 and pg_temp.gt('credit', '{guess}') = 'false' and pg_temp.gn('credit', '{usual_days}') = 9
  and pg_temp.gn('credit', '{late_after}') = 11 and pg_temp.gn('credit', '{very_late_after}') = 18);
select pg_temp.check('golden credit: owed ₱9,950 on 17 sales by 17 buyers: Usual ₱9,610, Late ₱0, Very late ₱340',
  pg_temp.gn('credit', '{owed_cents}') = 995000 and pg_temp.gn('credit', '{owed_sales}') = 17 and pg_temp.gn('credit', '{owed_buyers}') = 17
  and pg_temp.gn('credit', '{usual_cents}') = 961000 and pg_temp.gn('credit', '{late_cents}') = 0 and pg_temp.gn('credit', '{very_late_cents}') = 34000);
select pg_temp.check('golden credit: 13.9 days of sales owed; credit share 93.1% (7 days), 82.7% (30 days); largest buyer 13.9%, top 3 27.7%',
  pg_temp.near(pg_temp.gn('credit', '{days_of_sales}'), 13.95, 0.05)
  and pg_temp.near(pg_temp.gn('credit', '{credit_share_7d}'), 0.9307, 0.0006) and pg_temp.near(pg_temp.gn('credit', '{credit_share_30d}'), 0.8266, 0.0006)
  and pg_temp.near(pg_temp.gn('credit', '{top_buyer_share}'), 0.1387, 0.0006) and pg_temp.near(pg_temp.gn('credit', '{top3_share}'), 0.2774, 0.0006));
select pg_temp.check('golden credit: expected bad debt ₱222 (Jeffreys: 1.4% Usual, 25% Very late)',
  pg_temp.near(pg_temp.gn('credit', '{expected_bad_debt_cents}') / 100, 222.29, 0.5));
select pg_temp.check('golden credit: no buyer names', pg_temp.no_names('credit'));
select pg_temp.check('golden credit = the Scorecard''s November (This): owed in days of sales 13.95, Watch, usual 9 on both pages',
  pg_temp.gn('period_m', '{owed_days,at_end}') = pg_temp.gn('credit', '{days_of_sales}')
  and pg_temp.gt('period_m', '{owed_days,status}') = pg_temp.gt('credit', '{status,days_of_sales}')
  and pg_temp.gn('period_m', '{owed_days,usual_days}') = pg_temp.gn('credit', '{usual_days}')
  and pg_temp.gn('period_m', '{now,receivables_cents}') = pg_temp.gn('credit', '{owed_cents}'));

-- ── Risk (M4) in state A ──
select pg_temp.golden_run('risk', format('select public.risk_at(%L::timestamptz)', :'g_at'));
select pg_temp.check('golden risk: its credit block is collection_stats_at''s',
  pg_temp.g('risk') -> 'credit' = pg_temp.g('credit'));
select pg_temp.check('golden risk: the 13 pods last 4.27 days (empty about Sat 5 Dec 01:12)',
  pg_temp.near(pg_temp.gn('risk', '{stock,days_left}'), 4.27, 0.01)
  and abs(extract(epoch from (pg_temp.gt('risk', '{stock,empty_at}'))::timestamptz - timestamptz '2026-12-05 01:12:00+08')) <= 600);
-- was ₱5,401.50, short ₱3,651.50 at order and R6 ₱3,651.50 (24 + 6): the plan's order is now 17 + 5 = ₱4,028.50 (25 Dec),
-- ₱4,029 here: Risks takes it in whole pesos, rounded up, as the plan's card shows it
select pg_temp.check('golden risk: the next batch is the plan''s ₱4,028.50 as its card shows it (₱4,029), 17 pods + 5 devices; R6 (a payout leaves it short) costs the ₱2,279 the payout left uncovered',
  pg_temp.gt('risk', '{next_batch,source}') = 'plan' and pg_temp.gn('risk', '{next_batch,cost_cents}') = 402900
  and pg_temp.gn('risk', '{next_batch,pods}') = 17 and pg_temp.gn('risk', '{next_batch,devices}') = 5
  and pg_temp.gn('risk', '{next_batch,fund_now_cents}') = 175000 and pg_temp.gn('risk', '{next_batch,short_at_order_cents}') = 227900
  and (select (r ->> 'impact_cents')::numeric from jsonb_array_elements(pg_temp.g('risk') -> 'register') r where r ->> 'id' = 'R6') = 227900);
-- R2, B1 (paid at order) and the register read the plan's order and the three weeks (25 Dec). At ₱5,401.50 and one usual week
-- R2 was 18.36% likely, ₱117.74 expected; paid at order 6.92 days; the register ₱2,899.73 (R1, R3, R6, R4, R7, R5, R2). R1
-- goes by the order-by day's odds: 80.3% x ₱1,634 = ₱1,312.60 (it was 100% x ₱1,304.61).
-- The hold (₱2,211.46, what the fund may lack on pick-up + a month of running costs) gave way to what is kept for the next
-- batch: the ₱8,000 set aside, more than Batch 4's Minimum (₱6,809.50). It leaves nothing to pay out, as before.
select pg_temp.check('golden risk (state A, the plan''s order at ₱4,029): R2 17.8% likely, ₱171.69 expected; paid at order the money is there after 6.32 days; the register adds up to ₱2,824.40 (R1, R3, R4, R6, R7, R2, R5); ₱8,000 kept for the next batch, so nothing to pay out',
  (select pg_temp.near((r ->> 'likelihood')::numeric, 0.1784, 0.0005) and pg_temp.near((r ->> 'expected_cents')::numeric / 100, 171.69, 1)
     from jsonb_array_elements(pg_temp.g('risk') -> 'register') r where r ->> 'id' = 'R2')
  and pg_temp.gn('risk', '{payout,hold_cents}') = 800000 and pg_temp.gn('risk', '{payout,kept_for_batch_cents}') = 800000
  and pg_temp.gn('risk', '{payout,can_pay_out_cents}') = 0 and pg_temp.gt('risk', '{payout,why}') = 'next_batch'
  and pg_temp.near(pg_temp.gn('risk', '{next_batch,wait_days_at_order}'), 6.3244, 0.006)
  and (select (r ->> 'expected_cents')::numeric from jsonb_array_elements(pg_temp.g('risk') -> 'register') r where r ->> 'id' = 'R6') = 22790
  and pg_temp.near(pg_temp.gn('risk', '{total_expected_cents}') / 100, 2824.40, 2)
  and (select pg_temp.near((r ->> 'likelihood')::numeric, 0.8031, 0.0005) and pg_temp.near((r ->> 'expected_cents')::numeric / 100, 1312.60, 2)
         from jsonb_array_elements(pg_temp.g('risk') -> 'register') r where r ->> 'id' = 'R1')
  and pg_temp.gn('risk', '{total_expected_cents}')
      = (select sum((r ->> 'expected_cents')::numeric) from jsonb_array_elements(pg_temp.g('risk') -> 'register') r)
  and (select string_agg(r ->> 'id', ',' order by (r ->> 'rank')::int) from jsonb_array_elements(pg_temp.g('risk') -> 'register') r)
      = 'R1,R3,R4,R6,R7,R2,R5');
-- The reserve is checked against the batch the plan sizes (its target, Restock → Next batch). Nothing is on the way in
-- state A, so that is Batch 4, the plan's order (short: its Suggested is below its Minimum, so the Minimum is the mark).
-- Unchanged: ₱8,000 was On track against a Suggested of ₱5,401.50 too.
select pg_temp.check('golden risk (state A): the ₱8,000 reserve is for Batch 4, the plan''s (Suggested ₱4,028.50, Minimum ₱6,809.50): at least the Minimum, On track',
  pg_temp.gn('risk', '{payout,reserve_cents}') = 800000
  and pg_temp.g('risk') -> 'payout' -> 'reserve_for' = '{"batch_no": 4, "suggested_cents": 402850, "min_cents": 680950}'::jsonb
  and pg_temp.gn('risk', '{payout,reserve_for,suggested_cents}') = pg_temp.gn('plan', '{range,suggested,cost_cents}')
  and pg_temp.gn('risk', '{payout,reserve_for,min_cents}') = pg_temp.gn('plan', '{range,min,cost_cents}')
  and pg_temp.gt('risk', '{payout,status,reserve}') = 'green'
  and pg_temp.gn('risk', '{payout,next_batch_cents}') = 402900);
select pg_temp.check('golden risk: no buyer names', pg_temp.no_names('risk'));
-- One delivery's worth of empty days reads the same pesos on Risk and on Opportunity cost (review R2-10): 7 days ×
-- ₱477.6433 = ₱3,343.51, from the unrounded ₱ an empty day (7 × the rounded ₱477.64 would be ₱3,343.48)
select pg_temp.check('golden risk: a week without a delivery (and R5) = Opportunity cost''s 7-day sell-out yardstick, ₱3,343.51',
  pg_temp.gn('opp_m', '{shelf,lead_days}') = 7 and pg_temp.gn('opp_m', '{lost,sellout_cents}') = 334351
  and pg_temp.gn('risk', '{concentration,week_without_delivery_cents}') = 334351
  and (select (r ->> 'impact_cents')::numeric from jsonb_array_elements(pg_temp.g('risk') -> 'register') r where r ->> 'id' = 'R5') = 334351
  and pg_temp.gn('risk', '{empty_day_cents}') = 47764);
-- Risk with the plan's order-by still ahead and nothing on the way (29 Nov 04:00, before Batch 4): the next batch's
-- pick-up counts from the plan's order-by, as Restock → Next batch sizes it (review R1-1). It counted from now before.
-- was from 11 Dec, short 3.7%: with the spare the order-by is Mon 30 Nov 14:33 (Sun 6 Dec 10:08 on average), and the money is
-- over the three weeks (25 Dec).
select pg_temp.golden_run('plan_ahead', format('select public.batch_plan_at(%L::timestamptz)', '2026-11-29 04:00:00+08'));
select pg_temp.golden_run('risk_ahead', format('select public.risk_at(%L::timestamptz)', '2026-11-29 04:00:00+08'));
select pg_temp.check('golden risk, 29 Nov 04:00 (nothing on the way, order by Mon 30 Nov 14:33): the next batch''s pick-up is the plan''s, from 6 to 10 Dec, short 18.6%; 15 pods + 5 devices, ₱3,694; order when 26 pods are left (30 now): Watch',
  pg_temp.g('plan_ahead') -> 'on_the_way' = '[]'::jsonb
  and abs(extract(epoch from (pg_temp.gt('plan_ahead', '{target,order_by}'))::timestamptz - timestamptz '2026-11-30 14:33:20+08')) <= 120
  and pg_temp.gt('risk_ahead', '{next_batch,source}') = 'plan'
  and pg_temp.gt('risk_ahead', '{next_batch,pickup,from}') = pg_temp.gt('plan_ahead', '{money,pickup_from}')
  and pg_temp.gt('risk_ahead', '{next_batch,pickup,to}') = pg_temp.gt('plan_ahead', '{money,pickup_to}')
  and pg_temp.gt('risk_ahead', '{next_batch,pickup,from}') = '2026-12-06' and pg_temp.gt('risk_ahead', '{next_batch,pickup,to}') = '2026-12-10'
  and abs(pg_temp.gn('risk_ahead', '{next_batch,pickup,p_short}') - pg_temp.gn('plan_ahead', '{money,p_short}')) <= 0.005
  and pg_temp.near(pg_temp.gn('risk_ahead', '{next_batch,pickup,p_short}'), 0.1862, 0.001)
  and pg_temp.near(pg_temp.gn('risk_ahead', '{next_batch,pickup,p20_cents}'), pg_temp.gn('plan_ahead', '{money,p20_cents}'), 100)
  and pg_temp.near(pg_temp.gn('plan_ahead', '{money,p20_cents}') / 100, 3839.14, 1)
  and pg_temp.gn('risk_ahead', '{next_batch,pods}') = 15 and pg_temp.gn('risk_ahead', '{next_batch,devices}') = 5
  and pg_temp.gn('risk_ahead', '{next_batch,cost_cents}') = 369400 and pg_temp.gn('risk_ahead', '{next_batch,order_at_pods}') = 26
  and pg_temp.gn('risk_ahead', '{next_batch,pods_left}') = 30 and pg_temp.gt('risk_ahead', '{next_batch,order_by_status}') = 'amber'
  and pg_temp.no_names('risk_ahead') and pg_temp.no_names('plan_ahead'));

-- ── Home (25 Dec) in state A ──
select pg_temp.golden_run('home', format('select public.home_at(%L::timestamptz)', :'g_at'));
-- Batch 3 had sold 17 pods in its 2 days; only Batches 1 and 2 came before it, too few to compare. What buyers should pay
-- by Sun 6 Dec: ₱3,744.85 over the three weeks (fixtures/spare_20261225.py), to the nearest ₱100.
select pg_temp.check('golden Home, 30 Nov: ₱1,750 all in the register; sold today ₱2,070 and yesterday ₱7,210; ₱9,950 owed on 17 sales by 17 buyers, about ₱3,700 of it by Sun 6 Dec; Batch 3: 17 pods in 2.00 days, only 2 earlier batches, so no status',
  pg_temp.g('home') -> 'cash' = '{"cents": 175000, "register_cents": 175000, "gcash_cents": 0, "maya_cents": 0, "bank_cents": 0}'::jsonb
  and pg_temp.g('home') -> 'sold' = '{"today_cents": 207000, "yesterday_cents": 721000}'::jsonb
  and pg_temp.g('home') -> 'owed' = '{"cents": 995000, "sales": 17, "buyers": 17, "soon_cents": 370000, "soon_by": "2026-12-06"}'::jsonb
  and (pg_temp.g('home') -> 'batch') - 'batch_id' = '{"batch_no": 3, "days": 2.00, "sold": 17, "low": null, "high": null, "earlier": 2, "status": null}'::jsonb);
select pg_temp.check('golden Home, 30 Nov: the month is November against October: net profit ₱9,475 and ₱3,648.80, about ₱2,565 lost to empty shelves (none in October), ₱3,742 of cash from running the shop (−₱2,799), 13.95 days of sales owed (3.54); no buyer names',
  pg_temp.g('home') -> 'month' @> '{"back": 0, "from": "2026-11-01", "to": "2026-11-30", "prev_from": "2026-10-01", "prev_to": "2026-10-31",
     "net_profit": {"cur": 947500, "prev": 364880}, "made": {"cur": 374200, "prev": -279900, "status": "amber"},
     "owed_days": {"cur": 13.95, "prev": 3.54, "usual": 9, "status": "amber"}}'
  and pg_temp.near(pg_temp.gn('home', '{month,lost,cur}') / 100, 2565, 3) and pg_temp.gn('home', '{month,lost,prev}') = 0
  and pg_temp.gt('home', '{month,lost,status}') = pg_temp.gt('opp_m', '{status,lost}')
  and pg_temp.gn('home', '{month,sold_a_day,cur}') = pg_temp.gn('period_m', '{per_day,net_cents}')
  and pg_temp.gn('home', '{month,margin_pct,prev}') = pg_temp.gn('period_m', '{ratios,prev_margin_pct}')
  and pg_temp.no_names('home'));
select pg_temp.check('golden Home, 30 Nov: its lines: order Batch 4 today (by Wed 25 Nov), collect the very late ₱340 (Act now); the pick-up may be short 17.8% of the time, the tax rate (Watch); the ₱8,000 set aside is enough',
  (select jsonb_agg(e - 'order_by' order by o) from jsonb_array_elements(pg_temp.g('risk') -> 'to_do') with ordinality t(e, o))
    = '[{"id": "order_now", "status": "red", "batch_no": 4, "on_the_way": null}, {"id": "collect", "status": "red", "cents": 34000, "sales": 1, "late": "very_late"},
        {"id": "pickup_short", "status": "amber", "batch_no": 4, "p_short": 0.1784}, {"id": "tax_rate", "status": "amber"}]'::jsonb
  and pg_temp.gt('risk', '{to_do,0,order_by}') = pg_temp.gt('plan', '{target,order_by}'));

-- ── State B: Batch 4 recorded as advised (31 pieces, fees ₱244, ₱5,639, nothing paid), entered 30 Nov 18:46 ──
select jsonb_build_object('shipping_cents', 24400, 'items', jsonb_agg(jsonb_build_object('product_id', p.id, 'qty', w.qty,
         'unit_cost_cents', w.uc) order by w.n)) as g_b4_order
  from (values (1, '04a2b3c7', 5, 16500), (2, 'a98e9345', 3, 16500), (3, 'f79721dd', 3, 16500), (4, 'c77fdb3e', 3, 16500),
               (5, 'e8fc0ba3', 3, 16500), (6, '038946f7', 2, 16500), (7, 'c1650427', 2, 16500), (8, '1c8ad5e7', 1, 16500),
               (9, '04adcf96', 1, 16500), (10, 'da86a284', 8, 20000)) w(n, p8, qty, uc)
  join public.products p on left(p.id::text, 8) = w.p8 \gset
:as_manager
select public.order_batch(:'g_b4_order'::jsonb) as g_b4 \gset
reset role;
update public.stock_batches set ordered_on = date '2026-11-30', created_at = timestamptz '2026-11-30 18:46:00+08' where id = :'g_b4';
update public.batch_order_lines set created_at = timestamptz '2026-11-30 18:46:00+08' where batch_id = :'g_b4';
select pg_temp.check('golden state B: Batch 4 is on the way: 31 pieces, ₱5,639 (goods ₱5,395 + fees ₱244), nothing paid',
  (select batch_no = 4 and received_on is null and pieces = 31 and cost_cents = 563900 and paid_cents = 0
     from public.batch_money(:'g_b4')));
\set g_at2 '2026-11-30 18:47:00+08'

select pg_temp.golden_run('risk_b', format('select public.risk_at(%L::timestamptz)', :'g_at2'));
-- was short on pick-up 23.6% of the time (one usual week)
select pg_temp.check('golden state B: the next batch is Batch 4 on the way, 23 pods + 8 devices, due Mon 7 Dec: ₱3,889 short at order, short on pick-up 39.2% of the time',
  pg_temp.gt('risk_b', '{next_batch,source}') = 'on_the_way' and pg_temp.gn('risk_b', '{next_batch,batch_no}') = 4
  and pg_temp.gn('risk_b', '{next_batch,cost_cents}') = 563900 and pg_temp.gn('risk_b', '{next_batch,short_at_order_cents}') = 388900
  and pg_temp.near(pg_temp.gn('risk_b', '{next_batch,pickup,p_short}'), 0.3922, 0.0005)
  and pg_temp.gn('risk_b', '{next_batch,pods}') = 23 and pg_temp.gn('risk_b', '{next_batch,devices}') = 8
  and pg_temp.gt('risk_b', '{next_batch,expected_on}') = '2026-12-07' and pg_temp.gn('risk_b', '{next_batch,days_late}') = 0
  and pg_temp.gt('risk_b', '{next_batch,order_by}') is null and pg_temp.gt('risk_b', '{next_batch,pods_left}') is null
  and pg_temp.gt('risk_b', '{next_batch,order_at_pods}') is null and pg_temp.gt('risk_b', '{next_batch,order_by_status}') is null);
-- 25 Dec: by the order-by day's odds (it was 100% x ₱1,305: the usual delivery at the average pace)
select pg_temp.check('golden state B: R1, the shelf empty before Batch 4 arrives: 80.3% x ₱1,634, about ₱1,312',
  (select pg_temp.near((r ->> 'likelihood')::numeric, 0.803, 0.001) and pg_temp.near((r ->> 'impact_cents')::numeric / 100, 1634, 3)
          and pg_temp.near((r ->> 'expected_cents')::numeric / 100, 1312, 2)
     from jsonb_array_elements(pg_temp.g('risk_b') -> 'register') r where r ->> 'id' = 'R1'));
-- R2 and B4 (waiting for the money on pick-up): the app weighs every whole pick-up day of the 5-7-10 delivery (design §9:
-- the page shows the app's whole-day figure). The oracle's own functions on those days (fund_on_pickup with LS_APP,
-- summing P(pick-up day <= d) x P(fund on day d < cost)) give 23.6% short and 0.3149 day of waiting: ₱150.4 at ₱477.64
-- an empty day. The consultant's ₱186 (0.3889 day) used a delivery of exactly 7 days for the wait and 23.8% from the
-- continuous triangle. The pesos use the unrounded days (0.31 x ₱477.64 would be ₱148.1).
-- 25 Dec: over the three weeks, on the same whole days, 39.2% short and 1.2261 days of waiting: ₱585.7. The slow week, when
-- buyers pay late and the shelf sells less, is most of it.
select pg_temp.check('golden state B: R2, the fund short on Batch 4''s pick-up: 39.2% likely, 1.23 days of waiting (whole pick-up days, three weeks), about ₱586',
  (select pg_temp.near((r ->> 'likelihood')::numeric, 0.3922, 0.0005) and pg_temp.near((r ->> 'expected_cents')::numeric / 100, 585.65, 1)
     from jsonb_array_elements(pg_temp.g('risk_b') -> 'register') r where r ->> 'id' = 'R2')
  and pg_temp.near(pg_temp.gn('risk_b', '{next_batch,pickup,wait_days}'), 1.2261, 0.006)
  and pg_temp.near(pg_temp.gn('risk_b', '{next_batch,pickup,wait_cost_cents}') / 100, 585.65, 1));
-- B1 (paid at order): the rule leaves the Very late ₱340 out of the money that can come in (credit v3), so the money
-- is there after 6.97 days on average (the oracle's collections with max_age = Very late after: 6.9728). The
-- consultant's "about 6.7 days" (6.6930) counted that balance. Over the three weeks (25 Dec): 7.9655 days, ₱3,804.68.
select pg_temp.check('golden state B: paid at order, ₱3,889 short: the money is there after 7.97 days on average (Very late left out), about ₱3,805 of profit',
  pg_temp.near(pg_temp.gn('risk_b', '{next_batch,wait_days_at_order}'), 7.9655, 0.006)
  and pg_temp.near(pg_temp.gn('risk_b', '{next_batch,wait_cost_at_order_cents}') / 100, 3804.68, 1));
-- The register: the consultant's ₱2,991.39 with R2 on whole pick-up days (₱185.73 -> ₱150.4) was ₱2,956; the rest
-- (R1 ₱1,304.5, R3 ₱436.2, R6 ₱388.9, R4 ₱286.6, R7 ₱222.3, R5 ₱167.2) moves by under ₱1 between 18:45 and 18:47. With R2
-- over the three weeks (₱585.65, 25 Dec) and R1 by the order-by day's odds (₱1,312.10) it is ₱3,398.91, and R2 comes second.
select pg_temp.check('golden state B: the register adds up to about ₱3,399 a batch (R1 and R2 by the rules of 25 Dec; it was ₱2,956)',
  pg_temp.near(pg_temp.gn('risk_b', '{total_expected_cents}') / 100, 3398.91, 2)
  and pg_temp.gn('risk_b', '{total_expected_cents}')
      = (select sum((r ->> 'expected_cents')::numeric) from jsonb_array_elements(pg_temp.g('risk_b') -> 'register') r)
  and (select string_agg(r ->> 'id', ',' order by (r ->> 'rank')::int) from jsonb_array_elements(pg_temp.g('risk_b') -> 'register') r)
      = 'R1,R2,R3,R6,R4,R7,R5');
select pg_temp.check('golden state B: no buyer names', pg_temp.no_names('risk_b'));

-- Home's to-do lines in state B: Batch 5 first (its order-by passed at 06:44: the 31 pieces of Batch 4 won't last until it)
select pg_temp.check('golden state B: Home''s lines: order Batch 5 today on top of Batch 4, Batch 4''s pick-up may be short (39.2%), collect the very late ₱340 (all Act now), the tax rate (Watch); nothing to pay out until Batch 4 is paid',
  (select jsonb_agg(e - 'order_by' order by o) from jsonb_array_elements(pg_temp.g('risk_b') -> 'to_do') with ordinality t(e, o))
    = '[{"id": "order_now", "status": "red", "batch_no": 5, "on_the_way": 4},
        {"id": "pickup_short", "status": "red", "batch_no": 4, "p_short": 0.3922},
        {"id": "collect", "status": "red", "cents": 34000, "sales": 1, "late": "very_late"}, {"id": "tax_rate", "status": "amber"}]'::jsonb
  and pg_temp.gn('risk_b', '{payout,can_pay_out_cents}') = 0 and pg_temp.gt('risk_b', '{payout,why}') = 'bills');

select pg_temp.golden_run('plan_b', format('select public.batch_plan_at(%L::timestamptz)', :'g_at2'));
select pg_temp.check('golden Home: what Home reads (home_today) is the whole Risk report''s, key for key, in state A and state B; Batch 5''s line has the plan''s day',
  pg_temp.hm_same(:'g_at') and pg_temp.hm_same(:'g_at2') and pg_temp.gt('risk_b', '{to_do,0,order_by}') = pg_temp.gt('plan_b', '{target,order_by}'));
-- was "to order by Sat 5 Dec": the average day now
select pg_temp.check('golden state B: the plan now targets Batch 5, on average to order by Sat 5 Dec 14:31, with the spare by Mon 30 Nov 06:44 (passed), with Batch 4''s ₱5,639 paid first; ordered now, the 36 pods run out first 12.6% of the time',
  pg_temp.gn('plan_b', '{target,batch_no}') = 5
  and abs(extract(epoch from (pg_temp.gt('plan_b', '{target,average_by}'))::timestamptz - timestamptz '2026-12-05 14:31:00+08')) <= 600
  and abs(extract(epoch from (pg_temp.gt('plan_b', '{target,order_by}'))::timestamptz - timestamptz '2026-11-30 06:44:30+08')) <= 120
  and pg_temp.gt('plan_b', '{target,order_by_status}') = 'red' and pg_temp.near(pg_temp.gn('plan_b', '{target,out_first_now}'), 0.1261, 0.0003)
  and pg_temp.gn('plan_b', '{money,due_first_cents}') = 563900
  and pg_temp.gn('plan_b', '{on_the_way,0,batch_no}') = 4);
select pg_temp.check('golden state B: the fund pays Batch 4 and Batch 5 by 12 Dec, 9 times in 10 or more',
  pg_temp.gn('plan_b', '{next,both_paid_p}') >= 0.89 and pg_temp.gt('plan_b', '{next,both_paid_by}') <= '2026-12-12');
-- G-B (RANGE.md section 4): Batch 5 while Batch 4 is still on the way. It was ordered on Sat 5 Dec 14:31 (Minimum 22 + 5 =
-- ₱4,864.75, Maximum = the need 50 + 19 = ₱12,379.25, the order 27 + 8 = ₱6,307.75, ₱6,402 on pick-up after Batch 4's bill).
-- With the spare it is ordered now and arrives with Batch 4's pieces still on the shelf, so it is smaller; and on that
-- pick-up the fund, after Batch 4's ₱5,639, is ₱1,584 short 4 times in 5.
select pg_temp.check('golden state B (G-B): Batch 5 ordered now: Minimum 11 + 1 = ₱2,216; Maximum = the need 36 + 13 = ₱8,824.25; the fund, ₱1,584 short after Batch 4''s ₱5,639, pays for none of it: short, [fund_below_min, two_on_the_way, devices_out]',
  (pg_temp.gt('plan_b', '{range,order_at}'))::timestamptz = :'g_at2'::timestamptz
  and pg_temp.gn('plan_b', '{range,min,pods}') = 11 and pg_temp.gn('plan_b', '{range,min,devices}') = 1
  and pg_temp.gn('plan_b', '{range,min,cost_cents}') = 221600
  and pg_temp.gn('plan_b', '{range,max,pods}') = 36 and pg_temp.gn('plan_b', '{range,max,devices}') = 13
  and pg_temp.gn('plan_b', '{range,max,cost_cents}') = 882425
  and pg_temp.g('plan_b') -> 'need' = '{"pods": 36, "devices": 13, "pieces": 49, "cost_cents": 882425}'::jsonb
  and pg_temp.gn('plan_b', '{order,pieces}') = 0
  and pg_temp.gn('plan_b', '{order,cost_cents}') = 0 and pg_temp.order_is_suggested(pg_temp.g('plan_b'))
  and pg_temp.gt('plan_b', '{range,status}') = 'short' and pg_temp.gt('plan_b', '{range,rag}') = 'red'
  and pg_temp.g('plan_b') -> 'range' -> 'reasons' = '["fund_below_min", "two_on_the_way", "devices_out"]'::jsonb
  and pg_temp.gn('plan_b', '{money,cap_cents}') = 0 and pg_temp.near(pg_temp.gn('plan_b', '{money,p20_cents}') / 100, -1584.19, 1)
  and pg_temp.near(pg_temp.gn('plan_b', '{range,top_up,cover_80_cents}') / 100, 3800.19, 1)
  and pg_temp.near(pg_temp.gn('plan_b', '{range,top_up,p_needed}'), 0.5988, 0.0005)
  and pg_temp.range_problems(pg_temp.g('plan_b') -> 'range', pg_temp.gn('plan_b', '{money,cap_cents}'), 16500, 20000, 17400, 225) = '');
-- D1: Batch 5, ordered now, comes a minute after Batch 4's 8 devices, so all 8 are left. If device buyers waited, the 7.6
-- wanted in the 7 empty days would come off them: 0.4 left, and 21 devices in the need instead of 13. (It was 2.75 left,
-- with Batch 5 on Sat 12 Dec.)
select pg_temp.check('golden state B (D1, D4): device buyers don''t wait: 8 devices left when Batch 5 arrives (the Maximum has 13 devices, not 21); Batch 6 by Wed 2 Dec 11:19, the suggestion''s next order-by',
  pg_temp.near(pg_temp.gn('plan_b', '{range,exact,left_devices}'), 8, 0.006)
  and pg_temp.near(pg_temp.gn('plan_b', '{range,exact,need_devices}'), 12.96, 0.006)
  and pg_temp.gt('plan_b', '{next,order_by}') = pg_temp.gt('plan_b', '{range,suggested,next_order_by}')
  and abs(extract(epoch from (pg_temp.gt('plan_b', '{next,order_by}'))::timestamptz - timestamptz '2026-12-02 11:19:00+08')) <= 120);
-- The reserve in state B: Batch 4, a company batch recorded after the ₱8,000 was set, used ₱5,639 of it; ₱2,361 is left,
-- for Batch 5 (the plan's target). What Batch 4 still owes is held back in Safe to distribute already (owed to
-- suppliers). It was red, under a Minimum of ₱4,864.75; ordered now Batch 5's Minimum is ₱2,216 (and the fund pays for
-- none of it, so the Minimum is the mark): On track.
select pg_temp.check('golden state B: the reserve left, ₱2,361, is for Batch 5, the plan''s after Batch 4 on the way (Minimum ₱2,216, the fund pays for none of it): at least the Minimum, On track',
  pg_temp.gn('risk_b', '{payout,reserve_cents}') = 236100
  and pg_temp.g('risk_b') -> 'payout' -> 'reserve_for' = '{"batch_no": 5, "suggested_cents": 0, "min_cents": 221600}'::jsonb
  and pg_temp.gn('risk_b', '{payout,reserve_for,batch_no}') = pg_temp.gn('plan_b', '{target,batch_no}')
  and pg_temp.gn('risk_b', '{payout,reserve_for,suggested_cents}') = pg_temp.gn('plan_b', '{range,suggested,cost_cents}')
  and pg_temp.gn('risk_b', '{payout,reserve_for,min_cents}') = pg_temp.gn('plan_b', '{range,min,cost_cents}')
  and pg_temp.gt('risk_b', '{payout,status,reserve}') = 'green'
  and pg_temp.gn('risk_b', '{payout,next_batch_cents}') = 563900);

select (select count(*) from results) - :g_before_reports as g_report_checks \gset
select pg_temp.check('golden: all 64 report checks ran (got ' || :g_report_checks || ')', :g_report_checks = 64);
