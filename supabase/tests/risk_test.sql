-- risk checks (M4: risk_report, review_risk, risk_reviews). Owner: package P3.
-- Included from pos_test.sql after scorecard_test.sql. Fixtures are written as postgres with their own moments, relative
-- to today (Manila), so the suite never goes stale; each statement is its own transaction. The report is read at one
-- captured moment (rk_now) so it and the plan, the credit block and ₱ an empty day are compared at the same clock.
-- Buyers are made up ("Zed Buyer", "Buyer 07").
reset role;
select pg_temp.clean_shop();

-- A moment p_days_ago days before today, Manila time.
create function pg_temp.rk_at(p_days_ago int, p_time time) returns timestamptz language sql as $$
  select ((public.manila_today() - p_days_ago) + p_time) at time zone 'Asia/Manila'
$$;
-- Sorted keys of a JSON object, comma-separated.
create function pg_temp.rk_keys(p jsonb) returns text language sql as $$
  select string_agg(k, ',' order by k) from jsonb_object_keys(p) k
$$;
-- One row of the register.
create function pg_temp.rk_row(p jsonb, p_id text) returns jsonb language sql as $$
  select r from jsonb_array_elements(p -> 'register') r where r ->> 'id' = p_id
$$;
-- The payout block as of now with the owners' inventory reserve at p_cents: a decision entered now, after every batch so
-- far, so nothing has used it up. Run inside a transaction (now() stays put, so each call reads the same moment) and
-- roll it back.
create function pg_temp.rk_payout_with_reserve(p_cents bigint) returns jsonb language plpgsql as $$
begin
  delete from public.fund_set_asides where created_at = now();
  insert into public.fund_set_asides (amount_cents, created_at) values (p_cents, now());
  return public.risk_at(now()) -> 'payout';
end $$;
-- A sale at p_at (cash, or Not paid yet for a buyer): lines [{p, qty}] at the product's price, off the shelf.
create function pg_temp.rk_sell(p_at timestamptz, p_method text, p_buyer text, p_lines jsonb)
returns uuid language plpgsql as $$
declare
  v_s     uuid;
  e       jsonb;
  v_total int;
begin
  select sum((x ->> 'qty')::int * p.price_cents) into v_total
    from jsonb_array_elements(p_lines) x join public.products p on p.id = (x ->> 'p')::uuid;
  insert into public.sales (client_ref, business_date, subtotal_cents, total_cents, payment_method, age_verified,
                            customer_name, balance_cents, created_at)
  values (gen_random_uuid(), (p_at at time zone 'Asia/Manila')::date, v_total, v_total, p_method::public.payment_method, true,
          p_buyer, case when p_method = 'unpaid' then v_total else 0 end, p_at)
  returning id into v_s;
  for e in select * from jsonb_array_elements(p_lines) loop
    update public.products set on_hand = on_hand - (e ->> 'qty')::int where id = (e ->> 'p')::uuid;
    insert into public.sale_items (sale_id, product_id, name, unit_price_cents, unit_cost_cents, quantity, line_total_cents)
    select v_s, p.id, p.name, p.price_cents, pc.cost_cents, (e ->> 'qty')::int, p.price_cents * (e ->> 'qty')::int
      from public.products p left join public.product_costs pc on pc.product_id = p.id where p.id = (e ->> 'p')::uuid;
    insert into public.stock_movements (product_id, kind, delta, on_hand_after, sale_id, created_at)
    values ((e ->> 'p')::uuid, 'sale', -(e ->> 'qty')::int, (select on_hand from public.products where id = (e ->> 'p')::uuid), v_s, p_at);
  end loop;
  return v_s;
end $$;

-- ───────── Who can see it, who can set it ─────────
:as_cashier
select pg_temp.expect_error('risk: staff can''t see the risk report', $$select public.risk_report()$$, 'Only owners and managers');
select pg_temp.expect_error('risk: staff can''t set a likelihood', $$select public.review_risk('R5', 20, null)$$, 'Only the owner');
reset role;
:as_manager
select pg_temp.check('risk: a manager sees the risk report', public.risk_report() ? 'register');
select pg_temp.expect_error('risk: a manager can''t set a likelihood', $$select public.review_risk('R5', 20, null)$$, 'Only the owner');
reset role;
:as_owner
select pg_temp.expect_error('risk: R1 is worked out from the records, so it can''t be set by hand',
  $$select public.review_risk('R1', 50, null)$$, 'worked out from the records');
select pg_temp.expect_error('risk: a likelihood over 100% is refused', $$select public.review_risk('R5', 101, null)$$, '0% to 100%');
select pg_temp.expect_error('risk: an unknown risk is refused', $$select public.review_risk('R9', 10, null)$$, 'Pick a risk');
select pg_temp.expect_error('risk: a note over 300 characters is refused',
  $$select public.review_risk('R5', 10, repeat('x', 301))$$, 'Keep the note');
select pg_temp.expect_error('risk: the reviews table is not readable by signed-in users (only through the report)',
  $$select count(*) from public.risk_reviews$$, 'permission denied');
reset role;
select pg_temp.check('risk: anon can''t run risk_report or review_risk; the internal risk functions are not for authenticated',
  not has_function_privilege('anon', 'public.risk_report()', 'execute')
  and not has_function_privilege('anon', 'public.review_risk(text, int, text)', 'execute')
  and has_function_privilege('authenticated', 'public.risk_report()', 'execute')
  and has_function_privilege('authenticated', 'public.review_risk(text, int, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.risk_at(timestamptz, boolean)', 'execute')
  and to_regprocedure('public.risk_at_base(timestamptz)') is null   -- its body is in risk_at since 25 Dec
  and not has_function_privilege('authenticated', 'public.risk_tri_cdf(float8, float8, float8, float8)', 'execute')
  and not has_function_privilege('authenticated', 'public.risk_tri_excess(float8, float8, float8, float8)', 'execute')
  and not has_table_privilege('authenticated', 'public.risk_reviews', 'select')
  and not has_table_privilege('anon', 'public.risk_reviews', 'select'));

-- ───────── An empty shop ─────────
select public.risk_at(now()) as rk \gset
select pg_temp.check('risk: an empty shop has nothing to pay for and seven risks at ₱0; no batch for the reserve (green)',
  :'rk'::jsonb -> 'next_batch' = 'null'::jsonb and jsonb_array_length(:'rk'::jsonb -> 'register') = 7
  and (:'rk'::jsonb ->> 'total_expected_cents')::int = 0
  and (select bool_and((r ->> 'expected_cents')::int = 0) from jsonb_array_elements(:'rk'::jsonb -> 'register') r)
  and :'rk'::jsonb -> 'payout' -> 'reserve_for' = 'null'::jsonb and :'rk'::jsonb -> 'payout' -> 'status' ->> 'reserve' = 'green');

-- A first batch ordered, nothing on the shelf yet: the plan has no range (no batch to plan from), so the reserve has no
-- batch to be checked against. It is never checked against the batch on the way's own bill (₱1,100 here; ₱100 kept).
begin;
insert into public.categories (id, name) values ('d1000000-0000-4000-8000-0000000000f1', 'First Pods');
insert into public.products (id, category_id, brand, name, price_cents)
values ('d2000000-0000-4000-8000-0000000000f1', 'd1000000-0000-4000-8000-0000000000f1', 'First Pods', 'Lime', 30000);
:as_manager
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 2, 'shipping_cents', 10000,
  'items', jsonb_build_array(jsonb_build_object('product_id', 'd2000000-0000-4000-8000-0000000000f1', 'qty', 10,
                                                'unit_cost_cents', 10000)))) as rk_x \gset
reset role;
select public.risk_at(now()) as rk_first, public.batch_plan_at(now()) as rk_plan_first \gset
select pg_temp.rk_payout_with_reserve(10000) as rk_p_first \gset
rollback;
select pg_temp.check('risk: a first batch on the way and nothing on the shelf: no plan range, so no batch for the reserve: reserve_for null and green, though ₱100 is under its ₱1,100 bill',
  :'rk_first'::jsonb -> 'next_batch' ->> 'source' = 'on_the_way' and (:'rk_first'::jsonb -> 'next_batch' ->> 'cost_cents')::int = 110000
  and :'rk_plan_first'::jsonb -> 'current_batch' = 'null'::jsonb and :'rk_plan_first'::jsonb -> 'range' = 'null'::jsonb
  and (:'rk_p_first'::jsonb ->> 'reserve_cents')::int = 10000 and (:'rk_p_first'::jsonb ->> 'next_batch_cents')::int = 110000
  and :'rk_p_first'::jsonb -> 'reserve_for' = 'null'::jsonb and :'rk_p_first'::jsonb -> 'status' ->> 'reserve' = 'green');

-- ───────── The shop: one batch, the pods almost gone, nothing on the way ─────────
-- Mango and Grape are pods (₱300); Puff is a device (₱350). Batch 1 came 20 days ago, paid by the owners.
insert into public.categories (id, name) values ('d1000000-0000-4000-8000-000000000001', 'Risk Pods'),
                                                ('d1000000-0000-4000-8000-000000000002', 'Risk Device');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'Risk Pods', 'Mango', 30000),
  ('d2000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000001', 'Risk Pods', 'Grape', 30000),
  ('d2000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000002', 'Risk Device', 'Puff', 35000);
\set rk_mango '{"p": "d2000000-0000-4000-8000-000000000001"'
\set rk_grape '{"p": "d2000000-0000-4000-8000-000000000002"'
\set rk_puff '{"p": "d2000000-0000-4000-8000-000000000003"'
insert into public.stock_batches (id, batch_no, received_on, shipping_cents, created_at)
values ('d3000000-0000-4000-8000-000000000001', 1, public.manila_today() - 20, 10000, pg_temp.rk_at(20, '10:00'));
update public.products set on_hand = case name when 'Puff' then 2 else 10 end where id::text like 'd2000000-%';
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
select p.id, 'restock', p.on_hand, p.on_hand, case p.name when 'Puff' then 20000 else 15000 end,
       'd3000000-0000-4000-8000-000000000001', pg_temp.rk_at(20, '10:00')
  from public.products p where p.id::text like 'd2000000-%';
insert into public.product_costs (product_id, cost_cents)
select p.id, case p.name when 'Puff' then 20000 else 15000 end from public.products p where p.id::text like 'd2000000-%';
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values ('d3000000-0000-4000-8000-000000000001', 10 * 15000 * 2 + 2 * 20000 + 10000, public.manila_today() - 20, 'owner',
        pg_temp.rk_at(20, '10:00'));
-- 17 pods and both Puffs sold: 11 pods and the Puffs in cash, 6 pods on credit (Zed Buyer paid 2 days later)
select pg_temp.rk_sell(pg_temp.rk_at(19, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_mango')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(17, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_grape')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(15, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_mango')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(12, '12:00'), 'cash', null, format('[%s, "qty": 1}]', :'rk_grape')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(10, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_mango')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(9, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_puff')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(8, '12:00'), 'cash', null, format('[%s, "qty": 2}]', :'rk_grape')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(6, '12:00'), 'unpaid', 'Zed Buyer', format('[%s, "qty": 2}]', :'rk_mango')::jsonb) as rk_zed \gset
update public.sales set balance_cents = 0 where id = :'rk_zed';
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
values (:'rk_zed', 60000, 'cash', public.manila_today() - 4, pg_temp.rk_at(4, '12:00'));
select pg_temp.rk_sell(pg_temp.rk_at(4, '12:00'), 'unpaid', 'Buyer 07', format('[%s, "qty": 2}]', :'rk_grape')::jsonb) as rk_x \gset
select pg_temp.rk_sell(pg_temp.rk_at(2, '12:00'), 'unpaid', 'Buyer 08', format('[%s, "qty": 2}]', :'rk_mango')::jsonb) as rk_x \gset
-- rent ₱500, a ₱100 payout 3 days ago, and ₱500 kept for the next restock
insert into public.expenses (spent_on, category, amount_cents, created_at)
values (public.manila_today() - 14, 'rent', 50000, pg_temp.rk_at(14, '09:00'));
insert into public.fund_releases (amount_cents, owner_cents, manager_cents, released_on, created_at)
values (10000, 6700, 3300, public.manila_today() - 3, pg_temp.rk_at(3, '09:00'));
insert into public.fund_set_asides (amount_cents, created_at) values (50000, pg_temp.rk_at(3, '10:00'));

select now() as rk_now \gset
select public.risk_at(:'rk_now') as rk, public.batch_plan_at(:'rk_now') as rk_plan,
       public.shelf_rates_at(:'rk_now', public.manila_today()) as rk_shelf, public.collection_stats_at(:'rk_now') as rk_credit,
       public.finance_now() as rk_fin \gset

-- ───────── The shape (lib/risk.ts RiskReport) ─────────
select pg_temp.check('risk: the report has exactly the RiskReport keys',
  pg_temp.rk_keys(:'rk'::jsonb) = 'concentration,credit,empty_day_cents,next_batch,payout,register,review,run_at,stock,tax,to_do,today,total_expected_cents'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'review') = 'due,last_at'
  and (select bool_and(pg_temp.rk_keys(r) = 'expected_cents,facts,id,impact_cents,likelihood,likelihood_from,rank,reviewed,status')
         from jsonb_array_elements(:'rk'::jsonb -> 'register') r)
  and (select array_agg(r ->> 'id' order by r ->> 'id') from jsonb_array_elements(:'rk'::jsonb -> 'register') r)
      = array['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7']);
select pg_temp.check('risk: next_batch, pick-up, what-ifs and statuses have the contract''s keys',
  pg_temp.rk_keys(:'rk'::jsonb -> 'next_batch') = 'batch_no,cost_cents,days_late,devices,expected_on,fund_now_cents,order_at_pods,order_by,order_by_status,pickup,pods,pods_left,short_at_order_cents,source,status,terms,to_pay,wait_cost_at_order_cents,wait_days_at_order,what_if'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'next_batch' -> 'pickup') = 'e_short_cents,from,mean_cents,p20_cents,p50_cents,p5_cents,p_short,to,wait_cost_cents,wait_days'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'next_batch' -> 'what_if') = 'fast_delivery_p_short,slow_collections_p_short'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'next_batch' -> 'status') = 'at_order,pickup,wait'
  and :'rk'::jsonb -> 'next_batch' ->> 'terms' = 'unknown');
select pg_temp.check('risk: stock, payout, concentration and tax have the contract''s keys',
  pg_temp.rk_keys(:'rk'::jsonb -> 'stock') = 'days_left,delay_day_cents,empty_at,if_ordered_now,late_batches,order_by,order_by_status,pace,pods_on_hand'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'stock' -> 'if_ordered_now') = 'cents,empty_days,spread_cents,spread_empty_days'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'payout') = 'can_pay_back_cents,can_pay_out_cents,hold_cents,kept_for_batch_cents,last_release,manager_cents,next_batch_cents,owed_owner_cents,owner_cents,reserve_cents,reserve_due,reserve_for,running_costs_guess,running_costs_month_cents,safe_cents,status,suggested_cents,suppliers_cents,tax_cents,why'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'payout' -> 'reserve_for') = 'batch_no,min_cents,suggested_cents'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'payout' -> 'last_release') = 'cents,on'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'payout' -> 'status') = 'reserve,suggested'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'concentration') = 'lines,lines_on_shelf,status,suppliers,top_supplier_share,week_without_delivery_cents'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'concentration' -> 'status') = 'lines,supplier'
  and pg_temp.rk_keys(:'rk'::jsonb -> 'tax') = 'at_3pct_month_cents,at_3pct_to_date_cents,confirmed,rate_bp,status');

-- ───────── The register ─────────
select pg_temp.check('risk: the register is ranked by expected loss and the total is their sum',
  (select bool_and((r ->> 'rank')::int = o::int) from jsonb_array_elements(:'rk'::jsonb -> 'register') with ordinality t(r, o))
  and (select bool_and(coalesce(x.e <= x.before, true))
         from (select (r ->> 'expected_cents')::int as e, lag((r ->> 'expected_cents')::int) over (order by o) as before
                 from jsonb_array_elements(:'rk'::jsonb -> 'register') with ordinality t(r, o)) x)
  and (:'rk'::jsonb ->> 'total_expected_cents')::bigint
      = (select sum((r ->> 'expected_cents')::bigint) from jsonb_array_elements(:'rk'::jsonb -> 'register') r));
select pg_temp.check('risk: red from ₱ an empty day, amber from ₱100, else green (₱ an empty day is the shelf''s figure)',
  (:'rk'::jsonb ->> 'empty_day_cents')::int = (:'rk_shelf'::jsonb ->> 'empty_day_cents')::int
  and (:'rk'::jsonb ->> 'empty_day_cents')::int > 10000
  and (select bool_and(r ->> 'status' = case when (r ->> 'expected_cents')::int >= (:'rk'::jsonb ->> 'empty_day_cents')::int then 'red'
                                             when (r ->> 'expected_cents')::int >= 10000 then 'amber' else 'green' end)
         from jsonb_array_elements(:'rk'::jsonb -> 'register') r));
-- 3 pods left at about 0.85 a day: empty in about 3.5 days on average, ordered now it comes in 5 to 10 days, usually 7.
-- (25 Dec) by the order-by day's odds. For 3 pods they have a short form, worked out here apart from the function: the
-- chance fewer than 3 are wanted by day t is q^r × (1 + r(1 − q) + r(r + 1)/2 × (1 − q)²), q = 1 / f, r = pace × t / (f − 1),
-- f = swing × (1 + t / days seen, at least 7), against the chance the batch isn't here yet, over the 10 days in hundredths
with p as (select (:'rk_plan'::jsonb -> 'pace' ->> 'pods')::float8 as pace, (:'rk_plan'::jsonb -> 'pace' ->> 'swing')::float8 as swing,
                  greatest(7, (:'rk_plan'::jsonb -> 'pace' ->> 'days_seen')::int) as seen),
     x as (select u.t, 1 / (p.swing * (1 + u.t / p.seen)) as q, p.pace * u.t / (p.swing * (1 + u.t / p.seen) - 1) as r
             from p, (select (i - 0.5)::float8 / 100 as t from generate_series(1, 1000) i) u)
select sum((1 - power(x.q, x.r) * (1 + x.r * (1 - x.q) + x.r * (x.r + 1) / 2 * (1 - x.q) ^ 2))
           * case when x.t <= 5 then 1 when x.t <= 7 then 1 - (x.t - 5) ^ 2 / 10 else (10 - x.t) ^ 2 / 15 end) / 100 as rk_empty
  from x \gset
select pg_temp.check('risk: R1 with nothing on the way and the order-by passed: likely as the plan''s out_first_now; likely × cost = the average empty days × ₱ an empty day, as the short form for 3 pods has it; red',
  (:'rk_plan'::jsonb -> 'target' ->> 'order_by_status') = 'red' and :'rk_plan'::jsonb -> 'on_the_way' = '[]'::jsonb
  and (pg_temp.rk_row(:'rk', 'R1') ->> 'likelihood')::numeric = (:'rk_plan'::jsonb -> 'target' ->> 'out_first_now')::numeric
  and (pg_temp.rk_row(:'rk', 'R1') ->> 'likelihood')::numeric between 0.85 and 0.9 and :rk_empty between 3.5 and 3.75
  and abs((pg_temp.rk_row(:'rk', 'R1') ->> 'expected_cents')::numeric - :rk_empty * (:'rk'::jsonb ->> 'empty_day_cents')::numeric)
      <= 0.01 * (:'rk'::jsonb ->> 'empty_day_cents')::numeric
  and abs((pg_temp.rk_row(:'rk', 'R1') ->> 'likelihood')::numeric * (pg_temp.rk_row(:'rk', 'R1') ->> 'impact_cents')::numeric
          - (pg_temp.rk_row(:'rk', 'R1') ->> 'expected_cents')::numeric) <= 1
  and abs((pg_temp.rk_row(:'rk', 'R1') -> 'facts' ->> 'days')::numeric * (:'rk'::jsonb ->> 'empty_day_cents')::numeric
          - (pg_temp.rk_row(:'rk', 'R1') ->> 'impact_cents')::numeric) <= 0.006 * (:'rk'::jsonb ->> 'empty_day_cents')::numeric
  and pg_temp.rk_row(:'rk', 'R1') ->> 'status' = 'red'
  and (pg_temp.rk_row(:'rk', 'R1') -> 'facts' ->> 'arrival_at')::timestamptz = :'rk_now'::timestamptz + interval '7 days');
select pg_temp.check('risk: R4 on a 5-7-10 delivery: 60% likely, a day late when late, expected 0.6 × ₱ an empty day',
  (pg_temp.rk_row(:'rk', 'R4') ->> 'likelihood')::numeric = 0.6
  and (pg_temp.rk_row(:'rk', 'R4') ->> 'impact_cents')::int = (:'rk_shelf'::jsonb ->> 'empty_day_cents')::int
  and abs((pg_temp.rk_row(:'rk', 'R4') ->> 'expected_cents')::numeric - 0.6 * (:'rk_shelf'::jsonb ->> 'empty_day_cents')::numeric) <= 1
  and pg_temp.rk_row(:'rk', 'R4') -> 'facts' @> '{"usual_days": 7, "fastest_days": 5, "slowest_days": 10}');
select pg_temp.check('risk: R3, R5, R6 assumed at 50%, 5%, 10% until the owner sets them; R3 = 3% of net sales to date, R5 = 7 empty days (from the unrounded ₱ an empty day)',
  pg_temp.rk_row(:'rk', 'R3') @> '{"likelihood": 0.5, "likelihood_from": "assumed", "reviewed": null}'
  and (pg_temp.rk_row(:'rk', 'R3') ->> 'impact_cents')::numeric = round(0.03 * (select sum(total_cents) from public.sales where status = 'completed'))
  and pg_temp.rk_row(:'rk', 'R5') @> '{"likelihood": 0.05, "likelihood_from": "assumed"}'
  and (pg_temp.rk_row(:'rk', 'R5') ->> 'impact_cents')::numeric
      = (select round(7 * r.open_rate * r.gp_per_pc_cents) from public.shelf_rates_core(:'rk_now', public.manila_today()) r)
  and abs((pg_temp.rk_row(:'rk', 'R5') ->> 'impact_cents')::numeric - 7 * (:'rk_shelf'::jsonb ->> 'empty_day_cents')::numeric) <= 3.5
  and pg_temp.rk_row(:'rk', 'R6') @> '{"likelihood": 0.10, "likelihood_from": "assumed"}');
select pg_temp.check('risk: R2 expected = what waiting for the money on pick-up costs; R7 = expected bad debt of what is owed',
  (pg_temp.rk_row(:'rk', 'R2') ->> 'likelihood')::numeric = (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p_short')::numeric
  and (pg_temp.rk_row(:'rk', 'R2') ->> 'expected_cents')::int = (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'wait_cost_cents')::int
  and (pg_temp.rk_row(:'rk', 'R7') ->> 'impact_cents')::int = (:'rk_credit'::jsonb ->> 'owed_cents')::int
  and (pg_temp.rk_row(:'rk', 'R7') ->> 'expected_cents')::int = (:'rk_credit'::jsonb ->> 'expected_bad_debt_cents')::int
  and (:'rk_credit'::jsonb ->> 'owed_cents')::int = 120000);

-- ───────── Money for the next batch ─────────
select pg_temp.check('risk: nothing on the way: the next batch is the plan''s order; fund now = Finance''s cash − tax − owed to suppliers',
  :'rk'::jsonb -> 'next_batch' ->> 'source' = 'plan'
  and (:'rk'::jsonb -> 'next_batch' ->> 'batch_no')::int = (:'rk_plan'::jsonb -> 'target' ->> 'batch_no')::int
  and (:'rk'::jsonb -> 'next_batch' ->> 'cost_cents')::int = (:'rk_plan'::jsonb -> 'order' ->> 'cost_cents')::int
  and (:'rk_plan'::jsonb -> 'order' ->> 'pieces')::int > 0
  and (:'rk'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric
      = (:'rk_fin'::jsonb ->> 'cash')::numeric - (:'rk_fin'::jsonb ->> 'tax_reserve')::numeric - (:'rk_fin'::jsonb ->> 'supplier_reserve')::numeric
  and (:'rk'::jsonb -> 'next_batch' ->> 'short_at_order_cents')::numeric
      = greatest(0, (:'rk'::jsonb -> 'next_batch' ->> 'cost_cents')::numeric - (:'rk'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric));
select pg_temp.check('risk: on pick-up the chance short and the fund 4 times in 5 are the plan''s (the same odds); P5 ≤ P20 ≤ P50',
  abs((:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p_short')::numeric - (:'rk_plan'::jsonb -> 'money' ->> 'p_short')::numeric) <= 0.005
  and abs((:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p20_cents')::numeric - (:'rk_plan'::jsonb -> 'money' ->> 'p20_cents')::numeric) <= 500
  and (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p5_cents')::numeric <= (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p20_cents')::numeric
  and (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p20_cents')::numeric <= (:'rk'::jsonb -> 'next_batch' -> 'pickup' ->> 'p50_cents')::numeric
  and (:'rk'::jsonb -> 'next_batch' -> 'what_if' ->> 'fast_delivery_p_short')::numeric between 0 and 1
  and (:'rk'::jsonb -> 'next_batch' -> 'what_if' ->> 'slow_collections_p_short')::numeric between 0 and 1);
-- Running costs: ₱500 over 20 days open = ₱25 a day = ₱750 a month (a starting guess under 30 days)
-- One payout figure since 25 Dec (it was hold = cost − (P20 − fund) + a month of running costs, suggested = the lower of safe
-- and fund − hold). By hand: cash ₱4,000 = 11 pods and 2 Puffs in cash ₱4,000 + Zed's ₱600 − rent ₱500 − payout ₱100. The
-- next batch, 18 pods + 6 devices + ₱100 of fees = ₱4,000 (more than its Minimum ₱1,850 and the ₱500 kept), takes it all.
select pg_temp.check('risk: payout: Safe to distribute is Finance''s; Can pay out ₱0 = cash ₱4,000 − the next batch ₱4,000 (its Suggested, more than the ₱500 kept): "next_batch"; suggested and hold repeat the two figures, with no status; running costs ₱750 a month',
  (:'rk'::jsonb -> 'payout' ->> 'safe_cents')::numeric = (:'rk_fin'::jsonb ->> 'safe_to_distribute')::numeric
  and (:'rk'::jsonb -> 'payout' ->> 'safe_cents')::numeric > 0
  and (:'rk'::jsonb -> 'payout' ->> 'running_costs_month_cents')::int = 75000
  and (:'rk'::jsonb -> 'payout' ->> 'running_costs_guess')::boolean
  and (:'rk_fin'::jsonb ->> 'cash')::int = 400000
  and (:'rk'::jsonb -> 'payout' ->> 'kept_for_batch_cents')::int = 400000
  and (:'rk'::jsonb -> 'payout' ->> 'kept_for_batch_cents')::bigint = (:'rk_plan'::jsonb -> 'range' -> 'suggested' ->> 'cost_cents')::bigint
  and :'rk'::jsonb -> 'payout' @> '{"can_pay_out_cents": 0, "owner_cents": 0, "manager_cents": 0, "why": "next_batch", "suggested_cents": 0, "hold_cents": 400000}'
  and :'rk'::jsonb -> 'payout' -> 'status' -> 'suggested' = 'null'::jsonb);
select pg_temp.check('risk: the reserve is Finance''s kept amount; the last payout ₱100; R6 = the part of it the next order isn''t covered for',
  (:'rk'::jsonb -> 'payout' ->> 'reserve_cents')::numeric = (public.funds_summary() ->> 'kept_cents')::numeric
  and (:'rk'::jsonb -> 'payout' ->> 'reserve_cents')::int = 50000
  and :'rk'::jsonb -> 'payout' -> 'last_release' = jsonb_build_object('cents', 10000, 'on', public.manila_today() - 3)
  and (pg_temp.rk_row(:'rk', 'R6') ->> 'impact_cents')::numeric
      = least(10000, (:'rk'::jsonb -> 'next_batch' ->> 'short_at_order_cents')::numeric));
-- The reserve is for the batch the plan sizes (Restock → Next batch). With nothing on the way that is also the next batch
-- to pay for: its Suggested is the plan's order, the next batch's cost.
select pg_temp.check('risk: nothing on the way: the reserve is for the plan''s next batch, its Suggested (the plan''s order, the next batch''s cost) and Minimum; ₱500 kept is under the Minimum: red',
  (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'batch_no')::int = (:'rk_plan'::jsonb -> 'target' ->> 'batch_no')::int
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'batch_no')::int = (:'rk'::jsonb -> 'next_batch' ->> 'batch_no')::int
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'suggested_cents')::bigint = (:'rk_plan'::jsonb -> 'range' -> 'suggested' ->> 'cost_cents')::bigint
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'suggested_cents')::bigint = (:'rk_plan'::jsonb -> 'order' ->> 'cost_cents')::bigint
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'suggested_cents')::bigint = (:'rk'::jsonb -> 'next_batch' ->> 'cost_cents')::bigint
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'min_cents')::bigint = (:'rk_plan'::jsonb -> 'range' -> 'min' ->> 'cost_cents')::bigint
  and (:'rk'::jsonb -> 'payout' ->> 'next_batch_cents')::bigint = (:'rk'::jsonb -> 'next_batch' ->> 'cost_cents')::bigint
  and (:'rk'::jsonb -> 'payout' -> 'reserve_for' ->> 'min_cents')::bigint > 50000
  and :'rk'::jsonb -> 'payout' -> 'status' ->> 'reserve' = 'red');

-- ───────── Credit, stock, supplier and lines, tax ─────────
select pg_temp.check('risk: the credit block is collection_stats_at''s at the same moment',
  :'rk'::jsonb -> 'credit' = :'rk_credit'::jsonb);
select pg_temp.check('risk: stock is the plan''s: pods on hand, pace, empty moment, order-by (red); ordered now the shelf is empty (order-by passed) days',
  (:'rk'::jsonb -> 'stock' ->> 'pods_on_hand')::int = 3
  and (:'rk'::jsonb -> 'stock' ->> 'pace')::numeric = (:'rk_plan'::jsonb -> 'pace' ->> 'pods')::numeric
  and :'rk'::jsonb -> 'stock' -> 'empty_at' = :'rk_plan'::jsonb -> 'empty_at'
  and :'rk'::jsonb -> 'stock' -> 'order_by' = :'rk_plan'::jsonb -> 'target' -> 'order_by'
  and :'rk'::jsonb -> 'stock' ->> 'order_by_status' = 'red'
  and (:'rk'::jsonb -> 'stock' ->> 'days_left')::numeric = round(3 / (:'rk_plan'::jsonb -> 'pace' ->> 'pods')::numeric, 2)
  -- (25 Dec) counted from the average order-by, 7 days before the shelf empties; the order-by day itself keeps a spare
  -- before that
  and (:'rk'::jsonb -> 'stock' -> 'if_ordered_now' ->> 'empty_days')::numeric
      = round((extract(epoch from :'rk_now'::timestamptz - ((:'rk_plan'::jsonb ->> 'empty_at')::timestamptz - interval '7 days')) / 86400)::numeric, 2)
  and (:'rk_plan'::jsonb -> 'target' ->> 'order_by')::timestamptz < (:'rk_plan'::jsonb ->> 'empty_at')::timestamptz - interval '7 days'
  -- and over the order-by day's odds (busy days, slow deliveries) it is more: R1's average, as nothing is on the way
  and (:'rk'::jsonb -> 'stock' -> 'if_ordered_now' ->> 'spread_empty_days')::numeric
      > (:'rk'::jsonb -> 'stock' -> 'if_ordered_now' ->> 'empty_days')::numeric
  and (:'rk'::jsonb -> 'stock' -> 'if_ordered_now' ->> 'spread_cents') = (pg_temp.rk_row(:'rk', 'R1') ->> 'expected_cents')
  and (:'rk'::jsonb -> 'stock' ->> 'delay_day_cents')::int = (:'rk'::jsonb ->> 'empty_day_cents')::int
  and :'rk'::jsonb -> 'stock' -> 'late_batches' = '[]'::jsonb);
select pg_temp.check('risk: one product line on the shelf and no supplier on record: both amber; a week without delivery = 7 empty days, R5''s pesos',
  :'rk'::jsonb -> 'concentration' @> '{"suppliers": 0, "lines_on_shelf": 1, "lines": ["Risk Pods"], "top_supplier_share": null,
                                        "status": {"supplier": "amber", "lines": "amber"}}'
  and (:'rk'::jsonb -> 'concentration' ->> 'week_without_delivery_cents')::int = (pg_temp.rk_row(:'rk', 'R5') ->> 'impact_cents')::int
  and abs((:'rk'::jsonb -> 'concentration' ->> 'week_without_delivery_cents')::numeric - 7 * (:'rk'::jsonb ->> 'empty_day_cents')::numeric) <= 3.5);
select pg_temp.check('risk: tax at 0% is unconfirmed (amber); at 3% it would be R3''s 3% of net sales to date',
  :'rk'::jsonb -> 'tax' @> '{"rate_bp": 0, "confirmed": false, "status": "amber"}'
  and (:'rk'::jsonb -> 'tax' ->> 'at_3pct_to_date_cents')::int = (pg_temp.rk_row(:'rk', 'R3') ->> 'impact_cents')::int);
update public.settings set tax_rate_bp = 300 where id = 1;
select public.risk_at(now()) as rk_tax \gset
update public.settings set tax_rate_bp = 0 where id = 1;
select pg_temp.check('risk: with the tax rate set at 3% the tax is already counted: R3 is ₱0 and the rate counts as confirmed',
  (pg_temp.rk_row(:'rk_tax', 'R3') ->> 'impact_cents')::int = 0 and (pg_temp.rk_row(:'rk_tax', 'R3') ->> 'expected_cents')::int = 0
  and :'rk_tax'::jsonb -> 'tax' @> '{"rate_bp": 300, "confirmed": true, "status": "green"}');

-- ───────── The owner's review ─────────
select pg_temp.check('risk: never reviewed: the Monday review is due', :'rk'::jsonb -> 'review' = '{"due": true, "last_at": null}');
:as_owner
select public.review_risk('R5', 20, '  two suppliers now  ');
reset role;
select public.risk_at(now()) as rk2 \gset
select pg_temp.check('risk: after the owner sets R5 at 20%: likelihood 0.2 from the owner, the note kept, expected 20% × 7 empty days; still due (R3, R6)',
  pg_temp.rk_row(:'rk2', 'R5') @> '{"likelihood": 0.2, "likelihood_from": "owner", "reviewed": {"likelihood_pct": 20, "note": "two suppliers now"}}'
  and (pg_temp.rk_row(:'rk2', 'R5') ->> 'expected_cents')::numeric = round(0.2 * (pg_temp.rk_row(:'rk2', 'R5') ->> 'impact_cents')::numeric)
  and (:'rk2'::jsonb -> 'review' ->> 'due')::boolean and :'rk2'::jsonb -> 'review' ->> 'last_at' is not null
  and (select count(*) = 1 and bool_and(reviewed_by = '11111111-1111-1111-1111-111111111111') from public.risk_reviews));
-- R3 set 8 days ago (too old for this week's review), R6 today
insert into public.risk_reviews (risk_id, likelihood_pct, note, reviewed_by, reviewed_at)
values ('R3', 50, null, '11111111-1111-1111-1111-111111111111', now() - interval '8 days');
:as_owner
select public.review_risk('R6', 10, null);
reset role;
select public.risk_at(now()) as rk2 \gset
select pg_temp.check('risk: a review older than 7 days still counts but the review is due again',
  pg_temp.rk_row(:'rk2', 'R3') @> '{"likelihood": 0.5, "likelihood_from": "owner"}'
  and (:'rk2'::jsonb -> 'review' ->> 'due')::boolean);
:as_owner
select public.review_risk('R3', 0, 'accountant: not due yet');
select public.risk_report() as rk2 \gset
reset role;
select pg_temp.check('risk: R3, R5 and R6 all set this week: not due; R3 at 0% confirms the tax (green, ₱0 expected)',
  not (:'rk2'::jsonb -> 'review' ->> 'due')::boolean
  and pg_temp.rk_row(:'rk2', 'R3') @> '{"likelihood": 0, "likelihood_from": "owner", "expected_cents": 0}'
  and :'rk2'::jsonb -> 'tax' @> '{"confirmed": true, "status": "green"}');

-- ───────── A payout that leaves the fund below nothing: the plan can't pay any piece ─────────
-- The next batch is then the one the shop needs (one batch's need), on both pages: Opportunity cost's payout line (D1)
-- and R6 here are one figure.
begin;
insert into public.fund_releases (amount_cents, owner_cents, manager_cents, released_on, created_at)
values (900000, 600000, 300000, public.manila_today() - 1, pg_temp.rk_at(1, '09:00'));
select now() as rk_now \gset
select public.risk_at(:'rk_now') as rk4, public.batch_plan_at(:'rk_now') as rk_plan4,
       public.opportunity_at(:'rk_now', 'month', 0) as rk_opp4 \gset
rollback;
select pg_temp.check('risk: a ₱9,000 payout leaves the fund below ₱0: the plan orders nothing, the next batch is its need, and D1 = R6 = that need less the fund',
  (:'rk_plan4'::jsonb -> 'order' ->> 'pieces')::int = 0 and (:'rk_plan4'::jsonb -> 'need' ->> 'pieces')::numeric > 0
  and (:'rk4'::jsonb -> 'next_batch' ->> 'source') = 'plan'
  and (:'rk4'::jsonb -> 'next_batch' ->> 'cost_cents')::numeric = (:'rk_plan4'::jsonb -> 'need' ->> 'cost_cents')::numeric
  and (:'rk4'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric < 0
  and (:'rk_opp4'::jsonb -> 'other' -> 'payout' ->> 'next_batch_cents')::numeric = (:'rk_plan4'::jsonb -> 'need' ->> 'cost_cents')::numeric
  and (:'rk_opp4'::jsonb -> 'other' -> 'payout' ->> 'fund_cents')::numeric = (:'rk4'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric
  and (:'rk_opp4'::jsonb -> 'other' -> 'payout' ->> 'uncovered_cents')::numeric
      = least(900000, (:'rk4'::jsonb -> 'next_batch' ->> 'short_at_order_cents')::numeric)
  and (:'rk_opp4'::jsonb -> 'other' -> 'payout' ->> 'uncovered_cents')::numeric = (pg_temp.rk_row(:'rk4', 'R6') ->> 'impact_cents')::numeric
  and :'rk_opp4'::jsonb -> 'status' ->> 'payout' = 'red');
-- Short: after that payout the plan's Suggested (what the fund pays on pick-up 4 times in 5) is below its Minimum. The
-- Minimum is then the mark for the reserve: red under it (even above the Suggested), green from it, never amber.
begin;
insert into public.fund_releases (amount_cents, owner_cents, manager_cents, released_on, created_at)
values (900000, 600000, 300000, public.manila_today() - 1, pg_temp.rk_at(1, '09:00'));
select r ->> 'status' as rk_s_status, (r -> 'min' ->> 'cost_cents')::bigint as rk_s_min,
       (r -> 'suggested' ->> 'cost_cents')::bigint as rk_s_sug
  from (select public.batch_plan_at(now()) -> 'range' as r) x \gset
select pg_temp.rk_payout_with_reserve(0) as rk_s0 \gset
select pg_temp.rk_payout_with_reserve((:rk_s_sug + :rk_s_min) / 2) as rk_s1 \gset
select pg_temp.rk_payout_with_reserve(:rk_s_min - 1) as rk_s2 \gset
select pg_temp.rk_payout_with_reserve(:rk_s_min) as rk_s3 \gset
rollback;
select pg_temp.check('risk: short (the Suggested below the Minimum): the reserve is red under the Minimum, even above the Suggested, and green from it; never amber',
  :'rk_s_status' = 'short' and :rk_s_sug < :rk_s_min
  and :'rk_s0'::jsonb -> 'status' ->> 'reserve' = 'red' and :'rk_s1'::jsonb -> 'status' ->> 'reserve' = 'red'
  and :'rk_s2'::jsonb -> 'status' ->> 'reserve' = 'red' and :'rk_s3'::jsonb -> 'status' ->> 'reserve' = 'green'
  and (:'rk_s1'::jsonb ->> 'reserve_cents')::bigint > :rk_s_sug and (:'rk_s3'::jsonb ->> 'reserve_cents')::bigint = :rk_s_min
  and :'rk_s3'::jsonb -> 'reserve_for' = jsonb_build_object('batch_no', 2, 'suggested_cents', :rk_s_sug, 'min_cents', :rk_s_min));

-- ───────── A batch on the way, 3 days past due ─────────
-- Batch 2 ordered 10 days ago (entered today: its order counts from noon), 10 Grape at ₱150 + ₱100 fees, ₱500 paid
:as_manager
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 10, 'shipping_cents', 10000,
  'items', jsonb_build_array(jsonb_build_object('product_id', 'd2000000-0000-4000-8000-000000000002', 'qty', 10, 'unit_cost_cents', 15000)),
  'payment', jsonb_build_object('amount_cents', 50000, 'source', 'company'))) as rk_b2 \gset
reset role;
select now() as rk_now \gset
select public.risk_at(:'rk_now') as rk3, public.batch_plan_at(:'rk_now') as rk_plan3, public.finance_now() as rk_fin3 \gset
select pg_temp.check('risk: the next batch is Batch 2 on the way: what it still owes (₱1,100); fund now = Finance''s plus what it owes',
  :'rk3'::jsonb -> 'next_batch' ->> 'source' = 'on_the_way' and (:'rk3'::jsonb -> 'next_batch' ->> 'batch_no')::int = 2
  and :'rk3'::jsonb -> 'next_batch' -> 'to_pay' = '[2]'::jsonb and :'rk'::jsonb -> 'next_batch' -> 'to_pay' = 'null'::jsonb
  and (:'rk3'::jsonb -> 'next_batch' ->> 'cost_cents')::int = 110000
  and (:'rk3'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric
      = (:'rk_fin3'::jsonb ->> 'cash')::numeric - (:'rk_fin3'::jsonb ->> 'tax_reserve')::numeric
        - (:'rk_fin3'::jsonb ->> 'supplier_reserve')::numeric + 110000
  and (:'rk_fin3'::jsonb ->> 'supplier_reserve')::numeric = 110000
  and (:'rk3'::jsonb -> 'next_batch' ->> 'short_at_order_cents')::numeric
      = greatest(0, 110000 - (:'rk3'::jsonb -> 'next_batch' ->> 'fund_now_cents')::numeric)
  and (:'rk3'::jsonb -> 'payout' ->> 'next_batch_cents')::int = 110000);
select pg_temp.check('risk: a batch 3 days past its due day is red under late batches',
  jsonb_array_length(:'rk3'::jsonb -> 'stock' -> 'late_batches') = 1
  and (:'rk3'::jsonb -> 'stock' -> 'late_batches' -> 0 ->> 'batch_no')::int = 2
  and (:'rk3'::jsonb -> 'stock' -> 'late_batches' -> 0 ->> 'days_past_due')::numeric > 2
  and :'rk3'::jsonb -> 'stock' -> 'late_batches' -> 0 ->> 'status' = 'red'
  and pg_temp.rk_keys(:'rk3'::jsonb -> 'stock' -> 'late_batches' -> 0) = 'batch_no,days_past_due,due_at,status');
select pg_temp.check('risk: R1 with that batch already due and pods for 3.6 days: the wait left stays up to 3 days, so empty first about 1 time in 10, a small risk (green), never none; the plan now targets Batch 3',
  (pg_temp.rk_row(:'rk3', 'R1') ->> 'likelihood')::numeric between 0.01 and 0.2 and (pg_temp.rk_row(:'rk3', 'R1') ->> 'expected_cents')::int between 1 and 2000
  and pg_temp.rk_row(:'rk3', 'R1') ->> 'status' = 'green' and (pg_temp.rk_row(:'rk3', 'R1') -> 'facts' ->> 'batch_no')::int = 2
  and (pg_temp.rk_row(:'rk3', 'R1') -> 'facts' ->> 'on_the_way')::boolean
  and (:'rk_plan3'::jsonb -> 'target' ->> 'batch_no')::int = 3
  and (:'rk3'::jsonb -> 'payout' ->> 'suggested_cents')::numeric <= (:'rk3'::jsonb -> 'payout' ->> 'safe_cents')::numeric);
-- The reserve with Batch 2 on the way is for Batch 3, the batch the plan sizes. Batch 2's ₱1,100 is held back in Safe to
-- distribute already (owed to suppliers). The ₱500 kept went to Batch 2, a company batch recorded after it was set.
select pg_temp.check('risk: a batch on the way: the reserve is for Batch 3, the batch after it (the plan''s Suggested and Minimum), never Batch 2''s ₱1,100 bill; the ₱500 kept went to Batch 2, so ₱0: red',
  (:'rk3'::jsonb -> 'payout' -> 'reserve_for' ->> 'batch_no')::int = 3
  and (:'rk3'::jsonb -> 'payout' -> 'reserve_for' ->> 'batch_no')::int = (:'rk_plan3'::jsonb -> 'target' ->> 'batch_no')::int
  and (:'rk3'::jsonb -> 'payout' -> 'reserve_for' ->> 'suggested_cents')::bigint = (:'rk_plan3'::jsonb -> 'range' -> 'suggested' ->> 'cost_cents')::bigint
  and (:'rk3'::jsonb -> 'payout' -> 'reserve_for' ->> 'min_cents')::bigint = (:'rk_plan3'::jsonb -> 'range' -> 'min' ->> 'cost_cents')::bigint
  and (:'rk3'::jsonb -> 'payout' -> 'reserve_for' ->> 'min_cents')::bigint > 0
  and (:'rk3'::jsonb -> 'payout' ->> 'next_batch_cents')::int = 110000 and (:'rk3'::jsonb -> 'next_batch' ->> 'batch_no')::int = 2
  and (:'rk3'::jsonb -> 'payout' ->> 'reserve_cents')::int = 0 and :'rk3'::jsonb -> 'payout' -> 'status' ->> 'reserve' = 'red');
-- The reserve at ₱0, at Batch 2's bill, under and at the Minimum, between it and the Suggested, under and at the Suggested
-- (one moment: a transaction, rolled back)
begin;
select (r -> 'min' ->> 'cost_cents')::bigint as rk_min, (r -> 'suggested' ->> 'cost_cents')::bigint as rk_sug
  from (select public.batch_plan_at(now()) -> 'range' as r) x \gset
select pg_temp.rk_payout_with_reserve(0) as rk_q0 \gset
select pg_temp.rk_payout_with_reserve(110000) as rk_q_bill \gset
select pg_temp.rk_payout_with_reserve(:rk_min - 1) as rk_q1 \gset
select pg_temp.rk_payout_with_reserve(:rk_min) as rk_q2 \gset
select pg_temp.rk_payout_with_reserve((:rk_min + :rk_sug) / 2) as rk_q3 \gset
select pg_temp.rk_payout_with_reserve(:rk_sug - 1) as rk_q4 \gset
select pg_temp.rk_payout_with_reserve(:rk_sug) as rk_q5 \gset
rollback;
select pg_temp.check('risk: the reserve against Batch 3 (Batch 2 on the way): ₱0 and under the Minimum red; from the Minimum to under the Suggested amber; at the Suggested green',
  :rk_min > 0 and :rk_min < :rk_sug
  and :'rk_q0'::jsonb -> 'status' ->> 'reserve' = 'red' and :'rk_q1'::jsonb -> 'status' ->> 'reserve' = 'red'
  and :'rk_q2'::jsonb -> 'status' ->> 'reserve' = 'amber' and :'rk_q3'::jsonb -> 'status' ->> 'reserve' = 'amber'
  and :'rk_q4'::jsonb -> 'status' ->> 'reserve' = 'amber' and :'rk_q5'::jsonb -> 'status' ->> 'reserve' = 'green'
  and (:'rk_q0'::jsonb ->> 'reserve_cents')::bigint = 0 and (:'rk_q3'::jsonb ->> 'reserve_cents')::bigint = (:rk_min + :rk_sug) / 2
  and (:'rk_q5'::jsonb ->> 'reserve_cents')::bigint = :rk_sug
  -- the reserve doesn't move the plan: the same batch and amounts at every reserve
  and (select count(distinct q -> 'reserve_for') = 1 and bool_and((q -> 'reserve_for' ->> 'batch_no')::int = 3)
         from unnest(array[:'rk_q0', :'rk_q_bill', :'rk_q1', :'rk_q2', :'rk_q3', :'rk_q4', :'rk_q5']::jsonb[]) q));
select pg_temp.check('risk: kept at exactly Batch 2''s ₱1,100 bill (On track by the old check), the reserve is judged by Batch 3''s range: under its Minimum, red',
  (:'rk_q_bill'::jsonb ->> 'reserve_cents')::int = 110000 and (:'rk_q_bill'::jsonb ->> 'next_batch_cents')::int = 110000
  and 110000 < :rk_min and :'rk_q_bill'::jsonb -> 'status' ->> 'reserve' = 'red');

-- ───────── No names ─────────
reset role;
select pg_temp.check('risk: no buyer''s name (as typed or as the buyer key, any case) and no customer_name anywhere in the report',
  exists (select 1 from public.sales where customer_name = 'Zed Buyer')
  and not pg_temp.has_buyer(:'rk'::text) and position('customer_name' in :'rk'::text) = 0
  and not pg_temp.has_buyer(:'rk3'::text) and position('customer_name' in :'rk3'::text) = 0);
