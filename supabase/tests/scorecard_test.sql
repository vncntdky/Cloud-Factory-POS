-- Scorecard checks (M5: period_report_at / period_report, shelf_report_at / shelf_report). Owner: package P2.
-- Included from pos_test.sql right after opportunity_test.sql, whose helpers it uses (pg_temp.opp_load, opp_at,
-- opp_day, opp_keys). Runs in autocommit. Buyers are made up ("Zed Buyer").
reset role;

-- ───────── Who can see them ─────────
:as_cashier
select pg_temp.expect_error('scorecard: staff can''t see the money report', $$select public.period_report('month', 0)$$, 'Only owners and managers');
select pg_temp.expect_error('scorecard: staff can''t see the shelf report', $$select public.shelf_report('month', 0)$$, 'Only owners and managers');
:as_manager
select pg_temp.check('scorecard: a manager sees both reports',
  public.period_report() ? 'cash' and public.shelf_report('week', 1) ? 'daily');
select pg_temp.expect_error('scorecard: a period other than Week, Month or Quarter is refused',
  $$select public.shelf_report('day', 0)$$, 'Pick Week, Month or Quarter');
reset role;
select pg_temp.check('scorecard: anon can''t run the reports; signed-in users can''t run their internal parts',
  not has_function_privilege('anon', 'public.period_report(text, int)', 'execute')
  and not has_function_privilege('anon', 'public.shelf_report(text, int)', 'execute')
  and has_function_privilege('authenticated', 'public.period_report(text, int)', 'execute')
  and has_function_privilege('authenticated', 'public.shelf_report(text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.period_report_at(timestamptz, text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.shelf_report_at(timestamptz, text, int)', 'execute'));

-- ───────── A shop over two months: day 0 = the first of last month (the period), read on day 20 at noon ─────────
-- Batch 1 (day -20, company-paid ₱2,300): Pods P1 and P2 (5 each at ₱100), Kits P3 (1 at ₱100), Devices D1 (2 at ₱500),
-- and P4 (Pods, made inactive; 2 at ₱100). ₱10,000 capital on day -25. The month before: P1 ₱300 cash, P2 ₱300 on credit
-- (paid on day 3), D1 ₱900 cash, ₱100 utilities. The period: P1 ₱300 cash twice, P2 ₱300 on credit, P3 ₱300 cash on day
-- 2.5 (its last piece: 2.5 days on the shelf), P4 ₱300 cash, ₱500 rent, a ₱200 payout on day 10.
select (date_trunc('month', public.manila_today()::timestamp) - interval '1 month') at time zone 'Asia/Manila' as d0 \gset
select pg_temp.opp_load(:'d0', '{"products": [["P1", true, "Pods"], ["P2", true, "Pods"], ["P3", true, "Kits"], ["D1", true, "Devices"],
                                               ["P4", false, "Pods"]],
  "capital": [[1000000, -25]], "batches": [[1, null, -20, -20]],
  "moves": [["P1", "opening", 5, 1, -20, 10000, null], ["P2", "opening", 5, 1, -20, 10000, null], ["P3", "opening", 1, 1, -20, 10000, null],
            ["D1", "opening", 2, 1, -20, 50000, null], ["P4", "opening", 2, 1, -20, 10000, null],
            ["P1", "sale", -1, null, -15, null, "s1"], ["P2", "sale", -1, null, -10, null, "s2"], ["D1", "sale", -1, null, -5, null, "s3"],
            ["P1", "sale", -1, null, 2, null, "s4"], ["P3", "sale", -1, null, 2.5, null, "s7"], ["P1", "sale", -1, null, 4, null, "s5"],
            ["P2", "sale", -1, null, 6, null, "s6"], ["P4", "sale", -1, null, 8, null, "s8"]],
  "sales": [["s1", -15, "cash", 30000, "P1", "completed"], ["s2", -10, "unpaid", 30000, "P2", "completed"],
            ["s3", -5, "cash", 90000, "D1", "completed"], ["s4", 2, "cash", 30000, "P1", "completed"],
            ["s7", 2.5, "cash", 30000, "P3", "completed"], ["s5", 4, "cash", 30000, "P1", "completed"],
            ["s6", 6, "unpaid", 30000, "P2", "completed"], ["s8", 8, "cash", 30000, "P4", "completed"]],
  "payments": [["s2", 30000, 3]], "bpay": [[1, 230000, -20, "company", -20]],
  "expenses": [["utilities", 10000, -8], ["rent", 50000, 1]], "releases": [[20000, 10]]}');
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) as p \gset
select public.shelf_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) as s \gset
:as_owner
select public.finance_report(pg_temp.opp_day(:'d0', '0'), pg_temp.opp_day(:'d0', '20')) as fr \gset
select public.finance_report((pg_temp.opp_day(:'d0', '0') - interval '1 month')::date, pg_temp.opp_day(:'d0', '-1')) as fv \gset
reset role;

select pg_temp.check('scorecard money: net, cost of goods, gross and net profit, cash at both ends = Finance''s for the same days',
  (:'p'::jsonb -> 'cur' ->> 'net_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'net')::numeric - (:'fr'::jsonb -> 'start' ->> 'net')::numeric
  and (:'p'::jsonb -> 'cur' ->> 'cogs_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'cogs')::numeric - (:'fr'::jsonb -> 'start' ->> 'cogs')::numeric
  and (:'p'::jsonb -> 'cur' ->> 'gross_profit_cents')::numeric = (:'p'::jsonb -> 'cur' ->> 'net_cents')::numeric - (:'p'::jsonb -> 'cur' ->> 'cogs_cents')::numeric
  and (:'p'::jsonb -> 'cur' ->> 'net_profit_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'net_profit')::numeric - (:'fr'::jsonb -> 'start' ->> 'net_profit')::numeric
  and (:'p'::jsonb -> 'cur' ->> 'expenses_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'opex')::numeric - (:'fr'::jsonb -> 'start' ->> 'opex')::numeric
  and (:'p'::jsonb -> 'cash' ->> 'start_cents')::numeric = (:'fr'::jsonb -> 'start' ->> 'cash')::numeric
  and (:'p'::jsonb -> 'cash' ->> 'end_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'cash')::numeric
  and (:'p'::jsonb -> 'prev' ->> 'net_cents')::numeric = (:'fv'::jsonb -> 'end' ->> 'net')::numeric - (:'fv'::jsonb -> 'start' ->> 'net')::numeric
  and (:'p'::jsonb -> 'prev' ->> 'net_profit_cents')::numeric = (:'fv'::jsonb -> 'end' ->> 'net_profit')::numeric - (:'fv'::jsonb -> 'start' ->> 'net_profit')::numeric
  and (:'p'::jsonb -> 'now' ->> 'receivables_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'receivables')::numeric
  and (:'p'::jsonb -> 'now' ->> 'profit_kept_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'retained')::numeric
  and (:'p'::jsonb -> 'now' ->> 'owner_capital_cents')::numeric = (:'fr'::jsonb -> 'end' ->> 'capital')::numeric);
select pg_temp.check('scorecard money: by hand, 5 pieces for ₱1,500 (the month before 3 for ₱1,500); ₱300 a piece; ₱500 rent',
  (:'p'::jsonb -> 'cur' ->> 'pcs')::int = 5 and (:'p'::jsonb -> 'cur' ->> 'net_cents')::int = 150000
  and (:'p'::jsonb -> 'prev' ->> 'pcs')::int = 3 and (:'p'::jsonb -> 'prev' ->> 'net_cents')::int = 150000
  and (:'p'::jsonb -> 'cur' ->> 'expenses_cents')::int = 50000 and (:'p'::jsonb -> 'ratios' ->> 'price_per_pc_cents')::int = 30000
  and (:'p'::jsonb -> 'period' ->> 'days')::int = 21 and (:'p'::jsonb -> 'period' ->> 'prev_days')::int = 20
  -- per day open: ₱1,500 / 21 against ₱1,500 / 20 -> 5% less
  and (:'p'::jsonb -> 'change' ->> 'net_pct')::int = -5 and (:'p'::jsonb -> 'per_day' ->> 'net_cents')::int = 7143);
select pg_temp.check('scorecard cash: start + in + capital - stock - costs - payouts + other = end (₱8,800 + ₱1,500 - ₱500 - ₱200 = ₱9,600)',
  (:'p'::jsonb -> 'cash' ->> 'start_cents')::numeric + (:'p'::jsonb -> 'cash' ->> 'in_cents')::numeric
  + (:'p'::jsonb -> 'cash' ->> 'capital_cents')::numeric - (:'p'::jsonb -> 'cash' ->> 'stock_cents')::numeric
  - (:'p'::jsonb -> 'cash' ->> 'costs_cents')::numeric - (:'p'::jsonb -> 'cash' ->> 'payouts_cents')::numeric
  + (:'p'::jsonb -> 'cash' ->> 'other_cents')::numeric = (:'p'::jsonb -> 'cash' ->> 'end_cents')::numeric
  and (:'p'::jsonb -> 'cash' ->> 'start_cents')::int = 880000 and (:'p'::jsonb -> 'cash' ->> 'in_cents')::int = 150000
  and (:'p'::jsonb -> 'cash' ->> 'costs_cents')::int = 50000 and (:'p'::jsonb -> 'cash' ->> 'payouts_cents')::int = 20000
  and (:'p'::jsonb -> 'cash' ->> 'other_cents')::int = 0 and (:'p'::jsonb -> 'cash' ->> 'end_cents')::int = 960000);
select pg_temp.check('scorecard now: cash, payout limit and spare cash follow Finance''s rule (lower of profit kept and spare cash)',
  (:'p'::jsonb -> 'now' ->> 'cash_cents')::int = 960000 and (:'p'::jsonb -> 'now' ->> 'reserve_cents')::int = 0
  and (:'p'::jsonb -> 'now' ->> 'spare_cents')::int = 960000 and (:'p'::jsonb -> 'now' ->> 'on_the_way_cents')::int = 0
  and (:'p'::jsonb -> 'now' ->> 'safe_cents')::numeric = greatest(0, least((:'fr'::jsonb -> 'end' ->> 'retained')::numeric, 960000)));
-- As of p_at: a reserve decided and a count entered after the moment leave its report as it was; now they show
begin;
set local session_replication_role = replica;
insert into public.fund_set_asides (amount_cents, created_at) values (40000, now());
insert into public.stock_movements (product_id, kind, delta, on_hand_after, created_at)
select p.id, 'count', 3, p.on_hand + 3, now() from public.products p where p.name = 'P1';
update public.products set on_hand = on_hand + 3 where name = 'P1';
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) -> 'now' as p_then,
       public.period_report_at(now(), 'month', 0) -> 'now' as p_today, public.finance_now() as f_today,
       (select e from jsonb_array_elements(public.shelf_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) -> 'flavours') e
         where e ->> 'product' = 'P1') as s_then,
       (select e from jsonb_array_elements(public.shelf_report_at(now(), 'month', 1) -> 'flavours') e
         where e ->> 'product' = 'P1') as s_today \gset
rollback;
select pg_temp.check('scorecard as of p_at: a reserve set and a count entered later leave that report as it was (reserve ₱0, P1 2 on hand); now they show (₱400 = Finance''s reserve, 5 on hand)',
  (:'p_then'::jsonb ->> 'reserve_cents')::int = 0 and (:'s_then'::jsonb ->> 'on_hand')::int = 2
  and (:'p_today'::jsonb ->> 'reserve_cents')::int = 40000
  and (:'p_today'::jsonb ->> 'reserve_cents')::numeric = (:'f_today'::jsonb ->> 'inventory_reserve')::numeric
  and (:'s_today'::jsonb ->> 'on_hand')::int = 5);
select pg_temp.check('scorecard bridge: from the month before at this length to this month''s net profit',
  (:'p'::jsonb -> 'bridge' ->> 'end_cents') = (:'p'::jsonb -> 'cur' ->> 'net_profit_cents')
  and (:'p'::jsonb -> 'bridge' ->> 'start_cents')::numeric = round((:'p'::jsonb -> 'prev' ->> 'net_profit_cents')::numeric * 21 / 20)
  and public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 1) -> 'bridge' = 'null'
  and public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 1) -> 'prev' = 'null');
select pg_temp.check('scorecard money: the report''s keys are the contract''s',
  pg_temp.opp_keys(:'p'::jsonb, 'run_at,period,cur,prev,per_day,ratios,change,bridge,cash,now')
  and pg_temp.opp_keys(:'p'::jsonb -> 'period', 'kind,back,today,first_day,from,last,to,days,prev_from,prev_to,prev_days,window_from')
  and pg_temp.opp_keys(:'p'::jsonb -> 'cur', 'pcs,net_cents,gross_cents,discounts_cents,cogs_cents,gross_profit_cents,expenses_cents,tax_cents,net_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'prev', 'pcs,net_cents,cogs_cents,gross_profit_cents,expenses_cents,tax_cents,net_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'per_day', 'net_cents,prev_net_cents,pcs,prev_pcs,profit_cents,prev_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'ratios', 'margin_pct,prev_margin_pct,price_per_pc_cents,prev_price_per_pc_cents,cost_per_pc_cents,prev_cost_per_pc_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'change', 'net_pct,pcs_pct,profit_pct,margin_pts')
  and pg_temp.opp_keys(:'p'::jsonb -> 'bridge', 'start_cents,volume_cents,price_cents,cost_cents,expenses_cents,end_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'cash', 'start_cents,in_cents,capital_cents,stock_cents,costs_cents,payouts_cents,other_cents,end_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'now', 'cash_cents,safe_cents,reserve_cents,spare_cents,on_the_way_cents,receivables_cents,profit_kept_cents,owner_capital_cents'));

-- ───────── The shelf ─────────
select pg_temp.check('scorecard daily: one row a day from the period''s first day open to its last day so far; a full shelf of 5 (an inactive flavour counts)',
  jsonb_array_length(:'s'::jsonb -> 'daily') = 21
  and (:'s'::jsonb -> 'daily' -> 0 ->> 'day')::date = pg_temp.opp_day(:'d0', '0')
  and (:'s'::jsonb -> 'daily' -> 20 ->> 'day')::date = pg_temp.opp_day(:'d0', '20')
  and (select bool_and((e ->> 'day')::date = pg_temp.opp_day(:'d0', '0') + (i - 1)::int and (e ->> 'full_shelf')::int = 5)
         from jsonb_array_elements(:'s'::jsonb -> 'daily') with ordinality x(e, i))
  and (select sum((e ->> 'pcs')::int) from jsonb_array_elements(:'s'::jsonb -> 'daily') e) = 5
  and (:'s'::jsonb -> 'daily' -> 2 ->> 'pcs')::int = 2 and (:'s'::jsonb -> 'daily' -> 2 ->> 'net_cents')::int = 60000);
select pg_temp.check('scorecard flavours: 2.5 days on the shelf -> no rank but a rate; 3 or more -> a rank; an inactive one left out',
  (select (e -> 'rank') = 'null' and (e ->> 'pcs_per_shelf_day')::numeric = 0.4 and (e ->> 'shelf_days')::numeric = 2.5
     from jsonb_array_elements(:'s'::jsonb -> 'flavours') e where e ->> 'product' = 'P3')
  and (select (e ->> 'rank')::int between 1 and 3 and (e ->> 'pcs')::int = 2 and (e ->> 'on_hand')::int = 2
     from jsonb_array_elements(:'s'::jsonb -> 'flavours') e where e ->> 'product' = 'P1')
  and not exists (select 1 from jsonb_array_elements(:'s'::jsonb -> 'flavours') e where e ->> 'product' = 'P4')
  and (select array_agg((e ->> 'rank')::int order by (e ->> 'rank')::int) from jsonb_array_elements(:'s'::jsonb -> 'flavours') e
        where e -> 'rank' <> 'null') = '{1,2,3}'
  and (:'s'::jsonb ->> 'min_rank_days')::int = 3);
select pg_temp.check('scorecard lines: Kits (2.5 flavour-days) unranked with ₱120 a flavour-day; Pods and Devices ranked',
  (select (e -> 'rank') = 'null' and (e ->> 'net_per_flavour_day_cents')::int = 12000 and (e ->> 'flavours')::int = 1
     from jsonb_array_elements(:'s'::jsonb -> 'lines') e where e ->> 'line' = 'Kits')
  and (select count(*) = 2 from jsonb_array_elements(:'s'::jsonb -> 'lines') e where e -> 'rank' <> 'null')
  and (select (e ->> 'flavours')::int = 2 and (e ->> 'pcs')::int = 3 from jsonb_array_elements(:'s'::jsonb -> 'lines') e where e ->> 'line' = 'Pods'));
select pg_temp.check('scorecard shelf: the report''s keys are the contract''s',
  pg_temp.opp_keys(:'s'::jsonb, 'run_at,period,min_rank_days,daily,flavours,lines')
  and pg_temp.opp_keys(:'s'::jsonb -> 'daily' -> 0, 'day,on_shelf,full_shelf,pcs,net_cents')
  and pg_temp.opp_keys(:'s'::jsonb -> 'flavours' -> 0, 'product_id,product,line,pcs,net_cents,shelf_days,pcs_per_shelf_day,on_hand,share,rank')
  and pg_temp.opp_keys(:'s'::jsonb -> 'lines' -> 0, 'line,flavours,shelf_days,pcs,net_cents,net_per_flavour_day_cents,pcs_per_flavour_day,rank'));

-- ───────── Finance still adds up; no names ─────────
select public.finance_derive(public.finance_totals(public.manila_today())) as fin \gset
select pg_temp.check('scorecard: the balance identity holds on this shop (cash + owed + stock + on the way = tax + suppliers + capital + kept)',
  (:'fin'::jsonb ->> 'cash')::numeric + (:'fin'::jsonb ->> 'receivables')::numeric + (:'fin'::jsonb ->> 'inventory')::numeric
  + (:'fin'::jsonb ->> 'on_the_way')::numeric
  = (:'fin'::jsonb ->> 'tax_payable')::numeric + (:'fin'::jsonb ->> 'owed_suppliers')::numeric
    + (:'fin'::jsonb ->> 'capital')::numeric + (:'fin'::jsonb ->> 'retained')::numeric);
:as_owner
select public.period_report('quarter', 0)::text || public.shelf_report('quarter', 0)::text as r_now \gset
reset role;
select pg_temp.check('scorecard: no buyer''s name in either report, as typed or as the buyer key (the shop''s buyer is "Zed Buyer")',
  exists (select 1 from public.sales where customer_name = 'Zed Buyer')
  and not pg_temp.has_buyer(:'r_now') and position('customer_name' in :'r_now') = 0
  and not pg_temp.has_buyer(:'p') and not pg_temp.has_buyer(:'s'));
