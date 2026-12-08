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
select pg_temp.check('scorecard: the cash and owed-in-days helpers are internal (no execute for anon or authenticated)',
  not exists (select 1
                from (values ('public.cash_made_rag(text, numeric, numeric)'), ('public.owed_days_rag(numeric, int)'),
                             ('public.sales_a_day_on(date)'), ('public.period_report_at(timestamptz, text, int)')) f(sig)
               cross join (values ('anon'), ('authenticated')) r(role)
               where has_function_privilege(r.role, f.sig, 'execute')));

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
select pg_temp.check('scorecard cash: start + in + capital - stock - costs - payouts - paid back + other = end (₱8,800 + ₱1,500 - ₱500 - ₱200 = ₱9,600)',
  (:'p'::jsonb -> 'cash' ->> 'start_cents')::numeric + (:'p'::jsonb -> 'cash' ->> 'in_cents')::numeric
  + (:'p'::jsonb -> 'cash' ->> 'capital_cents')::numeric - (:'p'::jsonb -> 'cash' ->> 'stock_cents')::numeric
  - (:'p'::jsonb -> 'cash' ->> 'costs_cents')::numeric - (:'p'::jsonb -> 'cash' ->> 'payouts_cents')::numeric
  - (:'p'::jsonb -> 'cash' ->> 'repaid_cents')::numeric
  + (:'p'::jsonb -> 'cash' ->> 'other_cents')::numeric = (:'p'::jsonb -> 'cash' ->> 'end_cents')::numeric
  and (:'p'::jsonb -> 'cash' ->> 'repaid_cents')::int = 0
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
  pg_temp.opp_keys(:'p'::jsonb, 'run_at,period,cur,prev,per_day,ratios,change,bridge,cash,owed_days,now')
  and pg_temp.opp_keys(:'p'::jsonb -> 'period', 'kind,back,today,first_day,from,last,to,days,prev_from,prev_to,prev_days,window_from')
  and pg_temp.opp_keys(:'p'::jsonb -> 'cur', 'pcs,net_cents,gross_cents,discounts_cents,cogs_cents,gross_profit_cents,expenses_cents,tax_cents,net_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'prev', 'pcs,net_cents,cogs_cents,gross_profit_cents,expenses_cents,tax_cents,net_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'per_day', 'net_cents,prev_net_cents,pcs,prev_pcs,profit_cents,prev_profit_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'ratios', 'margin_pct,prev_margin_pct,price_per_pc_cents,prev_price_per_pc_cents,cost_per_pc_cents,prev_cost_per_pc_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'change', 'net_pct,pcs_pct,profit_pct,margin_pts')
  and pg_temp.opp_keys(:'p'::jsonb -> 'bridge', 'start_cents,volume_cents,price_cents,cost_cents,expenses_cents,end_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'cash', 'start_cents,in_cents,capital_cents,stock_cents,costs_cents,payouts_cents,other_cents,end_cents,repaid_cents,owner_stock_cents,made_cents,made_status,why')
  and pg_temp.opp_keys(:'p'::jsonb -> 'cash' -> 'why', 'profit_cents,buyers_cents,stock_cents,supplier_cents,tax_cents')
  and pg_temp.opp_keys(:'p'::jsonb -> 'owed_days', 'at_end,at_prev_end,sales_a_day_cents,usual_days,status')
  and pg_temp.opp_keys(:'p'::jsonb -> 'now', 'cash_cents,safe_cents,reserve_cents,spare_cents,on_the_way_cents,receivables_cents,profit_kept_cents,owner_capital_cents,owed_owner_cents,can_pay_back_cents'));

-- ───────── Cash from running the shop, and Owed in days of sales (7 Dec) ─────────
-- True when a period report's cash adds up (also used by golden_test.sql): Cash from running the shop = in − stock −
-- owner stock − costs = the change in cash − the owners' money in (capital + owner stock) + payouts + paid back to the
-- owner (8 Dec) = the sum of why,
-- with why's profit = the period's net profit, nothing left over in the walk, and the status by the rule
create function pg_temp.sc_made_adds_up(p jsonb) returns boolean language sql immutable as $$
  select (c ->> 'made_cents')::numeric = (c ->> 'in_cents')::numeric - (c ->> 'stock_cents')::numeric
                                         - (c ->> 'owner_stock_cents')::numeric - (c ->> 'costs_cents')::numeric
     and (c ->> 'made_cents')::numeric = (c ->> 'end_cents')::numeric - (c ->> 'start_cents')::numeric
                                         - ((c ->> 'capital_cents')::numeric + (c ->> 'owner_stock_cents')::numeric)
                                         + (c ->> 'payouts_cents')::numeric + (c ->> 'repaid_cents')::numeric
     and (c ->> 'made_cents')::numeric = (c -> 'why' ->> 'profit_cents')::numeric + (c -> 'why' ->> 'buyers_cents')::numeric
                                         + (c -> 'why' ->> 'stock_cents')::numeric + (c -> 'why' ->> 'supplier_cents')::numeric
                                         + (c -> 'why' ->> 'tax_cents')::numeric
     and (c -> 'why' ->> 'profit_cents') = (p -> 'cur' ->> 'net_profit_cents')
     and (c ->> 'other_cents')::numeric = 0
     and c -> 'made_status' = coalesce(to_jsonb(public.cash_made_rag(p -> 'period' ->> 'kind', (c ->> 'made_cents')::numeric,
                                                                     (c ->> 'payouts_cents')::numeric)), 'null'::jsonb)
    from (select p -> 'cash' as c) x
$$;
select pg_temp.check('scorecard cash from running the shop: ₱1,000 = in ₱1,500 − costs ₱500 = Δcash ₱800 + payouts ₱200 = profit ₱500 + buyers ₱0 + stock sold down ₱500; On track (at least the ₱200 payout)',
  pg_temp.sc_made_adds_up(:'p'::jsonb)
  and (:'p'::jsonb -> 'cash' ->> 'made_cents')::int = 100000 and (:'p'::jsonb -> 'cash' ->> 'owner_stock_cents')::int = 0
  and :'p'::jsonb -> 'cash' -> 'why' = '{"profit_cents": 50000, "buyers_cents": 0, "stock_cents": 50000, "supplier_cents": 0, "tax_cents": 0}'::jsonb
  and :'p'::jsonb -> 'cash' ->> 'made_status' = 'green');
select pg_temp.check('scorecard cash from running the shop = Finance''s own figures for the same days: Δcash − Δ(owner capital + owed to the owner) + payouts; why = the changes in what buyers owe, stock (shelf and on the way), owed to suppliers, tax to pay',
  (:'p'::jsonb -> 'cash' ->> 'made_cents')::numeric
    = ((:'fr'::jsonb -> 'end' ->> 'cash')::numeric - (:'fr'::jsonb -> 'start' ->> 'cash')::numeric)
      - ((:'fr'::jsonb -> 'end' ->> 'capital')::numeric + (:'fr'::jsonb -> 'end' ->> 'owed_owner')::numeric
         - (:'fr'::jsonb -> 'start' ->> 'capital')::numeric - (:'fr'::jsonb -> 'start' ->> 'owed_owner')::numeric)
      + ((:'fr'::jsonb -> 'end' ->> 'distributions')::numeric - (:'fr'::jsonb -> 'start' ->> 'distributions')::numeric)
  and (:'p'::jsonb -> 'cash' -> 'why' ->> 'buyers_cents')::numeric
    = -((:'fr'::jsonb -> 'end' ->> 'receivables')::numeric - (:'fr'::jsonb -> 'start' ->> 'receivables')::numeric)
  and (:'p'::jsonb -> 'cash' -> 'why' ->> 'stock_cents')::numeric
    = -((:'fr'::jsonb -> 'end' ->> 'inventory')::numeric + (:'fr'::jsonb -> 'end' ->> 'on_the_way')::numeric
        - (:'fr'::jsonb -> 'start' ->> 'inventory')::numeric - (:'fr'::jsonb -> 'start' ->> 'on_the_way')::numeric)
  and (:'p'::jsonb -> 'cash' -> 'why' ->> 'supplier_cents')::numeric
    = (:'fr'::jsonb -> 'end' ->> 'owed_suppliers')::numeric - (:'fr'::jsonb -> 'start' ->> 'owed_suppliers')::numeric
  and (:'p'::jsonb -> 'cash' -> 'why' ->> 'tax_cents')::numeric
    = (:'fr'::jsonb -> 'end' ->> 'tax_payable')::numeric - (:'fr'::jsonb -> 'start' ->> 'tax_payable')::numeric);
-- The month before: ₱1,200 in, ₱2,300 of Batch 1 paid from the fund, ₱100 utilities = −₱1,200: below ₱0 is Watch, never
-- Act now. A week has no status.
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 1) as p_m1,
       public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'week', 0) as p_w0 \gset
select pg_temp.check('scorecard cash from running the shop, the month before: −₱1,200 (₱1,200 in, ₱2,300 stock, ₱100 costs) is Watch, not Act now; a week has no status',
  pg_temp.sc_made_adds_up(:'p_m1'::jsonb) and pg_temp.sc_made_adds_up(:'p_w0'::jsonb)
  and (:'p_m1'::jsonb -> 'cash' ->> 'made_cents')::int = -120000 and :'p_m1'::jsonb -> 'cash' ->> 'made_status' = 'amber'
  and :'p_w0'::jsonb -> 'cash' ? 'made_status' and :'p_w0'::jsonb -> 'cash' -> 'made_status' = 'null'::jsonb);
-- A ₱1,000 company payment on day 15 for Batch 1, already paid in full (so paid ahead); and, apart, Batch 2 ordered on
-- day 12 (7 x ₱100, on the way) and paid by the owners with their own money. Each read in a transaction, then undone.
begin;
set local session_replication_role = replica;
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (md5('b1')::uuid, 100000, pg_temp.opp_day(:'d0', '15'), 'company', pg_temp.opp_at(:'d0', 15));
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) as p_ahead \gset
rollback;
begin;
set local session_replication_role = replica;
insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at)
values (md5('b2')::uuid, 2, pg_temp.opp_day(:'d0', '12'), null, pg_temp.opp_at(:'d0', 12));
insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents) values (md5('b2')::uuid, md5('pP1')::uuid, 7, 10000);
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (md5('b2')::uuid, 70000, pg_temp.opp_day(:'d0', '12'), 'owner', pg_temp.opp_at(:'d0', 12));
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) as p_owner \gset
rollback;
-- Percentage tax at 3% with ₱20 of it paid on day 14, and Batch 2 (7 x ₱100, ordered on day 12, on the way) with ₱500
-- of it paid from an investment: tax accrued ₱45 (3% of ₱1,500), still to pay ₱25; ₱200 still owed to the supplier
begin;
set local session_replication_role = replica;
update public.settings set tax_rate_bp = 300 where id = 1;
insert into public.expenses (category, amount_cents, spent_on, created_at)
values ('tax', 2000, pg_temp.opp_day(:'d0', '14'), pg_temp.opp_at(:'d0', 14));
insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at)
values (md5('b2')::uuid, 2, pg_temp.opp_day(:'d0', '12'), null, pg_temp.opp_at(:'d0', 12));
insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents) values (md5('b2')::uuid, md5('pP1')::uuid, 7, 10000);
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (md5('b2')::uuid, 50000, pg_temp.opp_day(:'d0', '12'), 'investment', pg_temp.opp_at(:'d0', 12));
select public.period_report_at(pg_temp.opp_at(:'d0', 20.5), 'month', 0) as p_inv \gset
rollback;
select pg_temp.check('scorecard cash from running the shop, a batch paid ahead from the fund (₱1,000 more on day 15): ₱0, Watch (below the ₱200 payout); why: ₱1,000 paid to the supplier ahead; still adds up',
  pg_temp.sc_made_adds_up(:'p_ahead'::jsonb)
  and (:'p_ahead'::jsonb -> 'cash' ->> 'made_cents')::int = 0 and :'p_ahead'::jsonb -> 'cash' ->> 'made_status' = 'amber'
  and (:'p_ahead'::jsonb -> 'cash' ->> 'stock_cents')::int = 100000 and (:'p_ahead'::jsonb -> 'cash' ->> 'end_cents')::int = 860000
  and :'p_ahead'::jsonb -> 'cash' -> 'why' = '{"profit_cents": 50000, "buyers_cents": 0, "stock_cents": 50000, "supplier_cents": -100000, "tax_cents": 0}'::jsonb);
select pg_temp.check('scorecard cash from running the shop, a batch the owners paid ₱700 for: owner stock ₱700, the figure falls by it (₱300), cash in the fund doesn''t change (₱9,600), owner capital up ₱700; why: ₱700 more stock on the way; still adds up',
  pg_temp.sc_made_adds_up(:'p_owner'::jsonb)
  and (:'p_owner'::jsonb -> 'cash' ->> 'owner_stock_cents')::int = 70000
  and (:'p_owner'::jsonb -> 'cash' ->> 'made_cents')::int = (:'p'::jsonb -> 'cash' ->> 'made_cents')::int - 70000
  and (:'p_owner'::jsonb -> 'cash' ->> 'made_cents')::int = 30000 and :'p_owner'::jsonb -> 'cash' ->> 'made_status' = 'green'
  and (:'p_owner'::jsonb -> 'cash' ->> 'start_cents') = (:'p'::jsonb -> 'cash' ->> 'start_cents')
  and (:'p_owner'::jsonb -> 'cash' ->> 'end_cents') = (:'p'::jsonb -> 'cash' ->> 'end_cents')
  and (:'p_owner'::jsonb -> 'cash' ->> 'stock_cents')::int = 0 and (:'p_owner'::jsonb -> 'cash' ->> 'capital_cents')::int = 0
  and (:'p_owner'::jsonb -> 'now' ->> 'owner_capital_cents')::int = (:'p'::jsonb -> 'now' ->> 'owner_capital_cents')::int + 70000
  and :'p_owner'::jsonb -> 'cash' -> 'why' = '{"profit_cents": 50000, "buyers_cents": 0, "stock_cents": -20000, "supplier_cents": 0, "tax_cents": 0}'::jsonb);
select pg_temp.check('scorecard cash from running the shop, tax at 3% (₱20 paid) and ₱500 of a batch paid from an investment: owner stock ₱500, the figure falls by it and the tax paid (₱1,000 − ₱500 − ₱20 = ₱480); why: profit ₱455 (after ₱45 tax), ₱200 more stock, ₱200 not paid to the supplier yet, ₱25 of tax not paid yet; still adds up',
  pg_temp.sc_made_adds_up(:'p_inv'::jsonb)
  and (:'p_inv'::jsonb -> 'cur' ->> 'tax_cents')::int = 4500
  and (:'p_inv'::jsonb -> 'cash' ->> 'owner_stock_cents')::int = 50000
  and (:'p_inv'::jsonb -> 'cash' ->> 'made_cents')::int = (:'p'::jsonb -> 'cash' ->> 'made_cents')::int - 50000 - 2000
  and (:'p_inv'::jsonb -> 'cash' ->> 'made_cents')::int = 48000 and :'p_inv'::jsonb -> 'cash' ->> 'made_status' = 'green'
  and (:'p_inv'::jsonb -> 'cash' ->> 'stock_cents')::int = 0 and (:'p_inv'::jsonb -> 'cash' ->> 'costs_cents')::int = 52000
  and (:'p_inv'::jsonb -> 'cash' ->> 'end_cents')::int = 958000
  and (:'p_inv'::jsonb -> 'now' ->> 'owner_capital_cents')::int = (:'p'::jsonb -> 'now' ->> 'owner_capital_cents')::int + 50000
  and :'p_inv'::jsonb -> 'cash' -> 'why' = '{"profit_cents": 45500, "buyers_cents": 0, "stock_cents": -20000, "supplier_cents": 20000, "tax_cents": 2500}'::jsonb);
-- Owed in days of sales at the end of day 20: ₱300 owed ÷ ₱80 a day (₱2,400 sold over the 30 days to it); at the end
-- of the month before: ₱300 ÷ ₱100 a day (₱1,500 over the 15 days open); usual 7 days (fewer than 10 paid in full)
select pg_temp.check('scorecard owed in days of sales: 3.75 days (₱300 owed ÷ ₱80 a day), 3.00 at the end of the month before (₱100 a day over 15 days open), usual 7, On track; the month before reads its own end the same way',
  (:'p'::jsonb -> 'owed_days' ->> 'at_end')::numeric = 3.75 and (:'p'::jsonb -> 'owed_days' ->> 'at_prev_end')::numeric = 3.00
  and (:'p'::jsonb -> 'owed_days' ->> 'sales_a_day_cents')::int = 8000 and (:'p'::jsonb -> 'owed_days' ->> 'usual_days')::int = 7
  and :'p'::jsonb -> 'owed_days' ->> 'status' = 'green'
  and (:'p_m1'::jsonb -> 'owed_days' ->> 'at_end')::numeric = 3.00 and :'p_m1'::jsonb -> 'owed_days' -> 'at_prev_end' = 'null'::jsonb
  and (:'p_m1'::jsonb -> 'owed_days' ->> 'sales_a_day_cents')::int = 10000 and :'p_m1'::jsonb -> 'owed_days' ->> 'status' = 'green'
  and round(public.sales_a_day_on(pg_temp.opp_day(:'d0', '20'))) = 8000 and public.sales_a_day_on(pg_temp.opp_day(:'d0', '-16')) is null);
-- Now, as the shop stands (late in a month its 30 days may hold no sale: both read nothing), and with a ₱500 credit sale
-- rung a minute ago (in a transaction, then undone), so there is always a figure to compare
select public.period_report_at(now(), 'month', 0) -> 'owed_days' as od_now, public.collection_stats_at(now()) as cs_now \gset
begin;
set local session_replication_role = replica;
insert into public.sales (id, client_ref, sale_number, business_date, status, subtotal_cents, total_cents, payment_method,
                          age_verified, created_at, customer_name, balance_cents)
values (gen_random_uuid(), gen_random_uuid(), 999, public.manila_today(), 'completed', 50000, 50000, 'unpaid', true,
        now() - interval '1 minute', 'Zed Buyer', 50000);
select public.period_report_at(now(), 'month', 0) -> 'owed_days' as od_now2, public.collection_stats_at(now()) as cs_now2 \gset
rollback;
select pg_temp.check('scorecard owed in days of sales now = Risk''s (collection_stats_at): the same days, status and usual days, with and without a credit sale today',
  (:'od_now'::jsonb ->> 'at_end')::numeric is not distinct from (:'cs_now'::jsonb ->> 'days_of_sales')::numeric
  and (:'od_now'::jsonb ->> 'status') is not distinct from (:'cs_now'::jsonb -> 'status' ->> 'days_of_sales')
  and (:'od_now'::jsonb ->> 'usual_days')::int = (:'cs_now'::jsonb ->> 'usual_days')::int
  and (:'od_now2'::jsonb ->> 'at_end')::numeric = (:'cs_now2'::jsonb ->> 'days_of_sales')::numeric
  and :'od_now2'::jsonb ->> 'status' = :'cs_now2'::jsonb -> 'status' ->> 'days_of_sales'
  and (:'od_now2'::jsonb ->> 'usual_days')::int = (:'cs_now2'::jsonb ->> 'usual_days')::int
  and (:'od_now2'::jsonb ->> 'at_end')::numeric > 0);
select pg_temp.check('scorecard status rules: cash from running the shop On track at ₱0 or more and at least the payouts, else Watch, never Act now, none for a week; owed in days On track up to the usual days, Watch to 14, Act now over 14',
  public.cash_made_rag('month', 200, 200) = 'green' and public.cash_made_rag('month', 199, 200) = 'amber'
  and public.cash_made_rag('quarter', -1, 0) = 'amber' and public.cash_made_rag('quarter', 0, 0) = 'green'
  and public.cash_made_rag('week', 500, 0) is null and public.cash_made_rag('week', -500, 0) is null
  and public.cash_made_rag('month', null, 0) is null
  and not exists (select 1 from unnest(array['week', 'month', 'quarter']) k, generate_series(-300, 300, 50) m, generate_series(0, 200, 100) y
                   where public.cash_made_rag(k, m, y) = 'red')
  and public.owed_days_rag(9, 9) = 'green' and public.owed_days_rag(9.01, 9) = 'amber' and public.owed_days_rag(14, 9) = 'amber'
  and public.owed_days_rag(14.01, 9) = 'red' and public.owed_days_rag(null, 9) is null and public.owed_days_rag(0, 7) = 'green');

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
select pg_temp.check('scorecard: the balance identity holds on this shop (cash + owed + stock + on the way = tax + suppliers + owed to the owner + capital + kept)',
  (:'fin'::jsonb ->> 'cash')::numeric + (:'fin'::jsonb ->> 'receivables')::numeric + (:'fin'::jsonb ->> 'inventory')::numeric
  + (:'fin'::jsonb ->> 'on_the_way')::numeric
  = (:'fin'::jsonb ->> 'tax_payable')::numeric + (:'fin'::jsonb ->> 'owed_suppliers')::numeric
    + (:'fin'::jsonb ->> 'owed_owner')::numeric
    + (:'fin'::jsonb ->> 'capital')::numeric + (:'fin'::jsonb ->> 'retained')::numeric);
:as_owner
select public.period_report('quarter', 0)::text || public.shelf_report('quarter', 0)::text as r_now \gset
reset role;
select pg_temp.check('scorecard: no buyer''s name in either report, as typed or as the buyer key (the shop''s buyer is "Zed Buyer")',
  exists (select 1 from public.sales where customer_name = 'Zed Buyer')
  and not pg_temp.has_buyer(:'r_now') and position('customer_name' in :'r_now') = 0
  and not pg_temp.has_buyer(:'p') and not pg_temp.has_buyer(:'s'));
