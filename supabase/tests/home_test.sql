-- Home checks (25 Dec: 20261225040000_home.sql): Risk's to-do lines and Can pay out, home_report, Owed's late marks.
-- Included from pos_test.sql after owner_money_test.sql, whose helpers it uses with plan_test.sql's (pg_temp.p1_at,
-- p1_batch, p1_sell, p1_keys). Fixtures are written as postgres with their own moments; Risk is read at 10:00 today
-- (hm_at), two days to the minute after the newest batch came. Buyers are made up.
reset role;
select pg_temp.clean_shop();

-- ───────── Who can see it ─────────
:as_cashier
select pg_temp.expect_error('home: staff can''t see Home', $$select public.home_report()$$, 'Only owners and managers');
select pg_temp.expect_error('home: nor what to do today', $$select public.home_today()$$, 'Only owners and managers');
reset role;
:as_manager
select pg_temp.check('home: a manager sees Home', public.home_report() ? 'month' and public.home_today() ? 'to_do');
reset role;
select pg_temp.check('home: anon can''t run home_report or home_today; their internal parts are not for anyone signed in',
  not has_function_privilege('anon', 'public.home_report()', 'execute')
  and not has_function_privilege('anon', 'public.home_today()', 'execute')
  and has_function_privilege('authenticated', 'public.home_today()', 'execute')
  and has_function_privilege('authenticated', 'public.home_report()', 'execute')
  and not exists (select 1 from (values ('public.home_at(timestamptz)'), ('public.batch_so_far_at(timestamptz)'), ('public.risk_at(timestamptz, boolean)')) f(sig)
                   cross join (values ('anon'), ('authenticated')) r(role) where has_function_privilege(r.role, f.sig, 'execute'))
  and not has_function_privilege('anon', 'public.collectibles()', 'execute'));

-- Home's part of Risk (home_today) at a moment is the whole report's, less what only Risks shows: true when every key is
-- there and equal
create function pg_temp.hm_same(p_at timestamptz) returns boolean language sql stable as $$
  select public.risk_at(p_at, true)
         = r - 'empty_day_cents' - 'register' - 'total_expected_cents' - 'review' - 'concentration'
           || case when jsonb_typeof(r -> 'next_batch') = 'object'
                   then jsonb_build_object('next_batch', (r -> 'next_batch') - 'wait_days_at_order' - 'wait_cost_at_order_cents' - 'what_if'
                                           #- '{pickup,wait_days}' #- '{pickup,wait_cost_cents}' #- '{status,wait}') else '{}'::jsonb end
    from (select public.risk_at(p_at) as r) x
$$;

-- ───────── An empty shop ─────────
select public.home_at(now()) as hm, public.risk_at(now()) as hm_rk, pg_temp.hm_same(now()) as hm_same0 \gset
select pg_temp.check('home: an empty shop: ₱0 everywhere, no batch, nothing before to compare with; one line to do (the tax rate); nothing to pay out: no profit yet',
  :'hm'::jsonb -> 'cash' = '{"cents": 0, "register_cents": 0, "gcash_cents": 0, "maya_cents": 0, "bank_cents": 0}'::jsonb
  and :'hm'::jsonb -> 'sold' = '{"today_cents": 0, "yesterday_cents": 0}'::jsonb
  and :'hm'::jsonb -> 'owed' = jsonb_build_object('cents', 0, 'sales', 0, 'buyers', 0, 'soon_cents', 0, 'soon_by', public.manila_today() + 6)
  and :'hm'::jsonb -> 'batch' = 'null'::jsonb and (:'hm'::jsonb -> 'month' ->> 'back')::int = 0
  and :'hm'::jsonb -> 'month' -> 'net_profit' = '{"cur": 0, "prev": null}'::jsonb and :'hm'::jsonb -> 'month' -> 'prev_from' = 'null'::jsonb
  and :'hm_rk'::jsonb -> 'to_do' = '[{"id": "tax_rate", "status": "amber"}]'::jsonb
  and :'hm_rk'::jsonb -> 'payout' @> '{"can_pay_out_cents": 0, "kept_for_batch_cents": 0, "owner_cents": 0, "manager_cents": 0, "why": "no_profit"}');

-- ───────── The shop ─────────
-- Apple is a pod (₱300, costs ₱150); Puff a device (₱350, costs ₱200). Five batches of 24 Apple, paid in full by the
-- owners: 100, 75, 50 and 25 days ago at 10:00, and Batch 5 (with 6 Puff) 2 days ago at 10:00; Batches 4 and 5 were
-- ordered 7 days before they came. In its first two days Batch 1 sold 3 pods, Batch 2 5, Batch 3 6, Batch 4 4, Batch 5 5;
-- each of the first four sold 1 a day after that, until its 20th. All cash, but for the sales on credit further down.
insert into public.categories (id, name) values ('f1000000-0000-4000-8000-000000000001', 'Home Pods'),
                                                ('f1000000-0000-4000-8000-000000000002', 'Home Device');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'Home Pods', 'Apple', 30000),
  ('f2000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000002', 'Home Device', 'Puff', 35000);
\set hm_apple '{"p": "f2000000-0000-4000-8000-000000000001"'
\set hm_puff '{"p": "f2000000-0000-4000-8000-000000000002"'
-- n pods sold for cash at p_at
create function pg_temp.hm_cash(p_at timestamptz, p_n int, p_reseller boolean default false) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := pg_temp.p1_sell(p_at, 'Buyer 50', jsonb_build_array(jsonb_build_object('p', 'f2000000-0000-4000-8000-000000000001', 'qty', p_n)));
  update public.sales set payment_method = 'cash', balance_cents = 0, reseller = p_reseller,
                          customer_name = case when p_reseller then 'Reseller A' end where id = v_id;
  return v_id;
end $$;
-- one day, one pod, at noon
create function pg_temp.hm_run(p_from int, p_n int) returns void language plpgsql as $$
begin
  for i in 0 .. p_n - 1 loop
    perform pg_temp.hm_cash(pg_temp.p1_at(p_from - i, '12:00'), 1);
  end loop;
end $$;
select pg_temp.p1_batch(1, null, pg_temp.p1_at(100, '10:00'), pg_temp.p1_at(100, '10:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(99, '12:00'), 3) as hm_x \gset
select pg_temp.hm_run(97, 17);
select pg_temp.p1_batch(2, null, pg_temp.p1_at(75, '10:00'), pg_temp.p1_at(75, '10:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(74, '12:00'), 5) as hm_x \gset
select pg_temp.hm_run(72, 15);
select pg_temp.p1_batch(3, null, pg_temp.p1_at(50, '10:00'), pg_temp.p1_at(50, '10:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(49, '12:00'), 6) as hm_x \gset
select pg_temp.hm_run(47, 14);
select pg_temp.p1_batch(4, public.manila_today() - 32, pg_temp.p1_at(25, '10:00'), pg_temp.p1_at(32, '10:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(24, '12:00'), 4) as hm_x \gset
select pg_temp.hm_run(22, 16);
select pg_temp.p1_batch(5, public.manila_today() - 9, pg_temp.p1_at(2, '10:00'), pg_temp.p1_at(9, '10:00'), 10000,
  format('[%s, "qty": 24, "cost": 15000}, %s, "qty": 6, "cost": 20000}]', :'hm_apple', :'hm_puff')::jsonb) as hm_b5 \gset
select pg_temp.hm_cash(pg_temp.p1_at(1, '12:00'), 5) as hm_s5 \gset
select pg_temp.p1_at(0, '10:00') as hm_at \gset

-- ───────── This batch against the earlier ones ─────────
-- Batch 5 at 10:00 today is 2.00 days old. n pods sold in it (its one sale changed to n), and Home's batch then
create function pg_temp.hm_b5(p_n int, p_at timestamptz) returns jsonb language plpgsql as $$
declare
  v_sale uuid := (select id from public.sales where created_at = pg_temp.p1_at(1, '12:00'));
begin
  update public.sale_items set quantity = p_n where sale_id = v_sale;
  update public.stock_movements set delta = -p_n where sale_id = v_sale;
  return public.batch_so_far_at(p_at);
end $$;
begin;
select pg_temp.hm_b5(5, :'hm_at') as hm_u, pg_temp.hm_b5(6, :'hm_at') as hm_u6, pg_temp.hm_b5(7, :'hm_at') as hm_f7, pg_temp.hm_b5(3, :'hm_at') as hm_u3,
       pg_temp.hm_b5(2, :'hm_at') as hm_s2, pg_temp.hm_b5(1, :'hm_at') as hm_s1 \gset
rollback;
select pg_temp.check('home batch: 5 pods sold in 2.00 days; Batches 1 to 4 had sold 3 to 6 at that age: usual, also at the most (6) and the least (3); 7 is faster than every one, 2 and 1 slower',
  :'hm_u'::jsonb = jsonb_build_object('batch_no', 5, 'batch_id', :'hm_b5', 'days', 2.00, 'sold', 5, 'low', 3, 'high', 6, 'earlier', 4, 'status', 'usual')
  and :'hm_u6'::jsonb ->> 'status' = 'usual' and (:'hm_u6'::jsonb ->> 'sold')::int = 6 and :'hm_u3'::jsonb ->> 'status' = 'usual'
  and :'hm_f7'::jsonb ->> 'status' = 'faster' and :'hm_s2'::jsonb ->> 'status' = 'slower' and :'hm_s1'::jsonb ->> 'status' = 'slower'
  and (:'hm_s1'::jsonb ->> 'sold')::int = 1);
begin;
select pg_temp.hm_cash(pg_temp.p1_at(1, '15:00'), 9, true) as hm_x, pg_temp.hm_cash(pg_temp.p1_at(74, '15:00'), 9, true) as hm_x2 \gset
select public.batch_so_far_at(:'hm_at') as hm_rs \gset
rollback;
select pg_temp.check('home batch: 9 pods to a reseller yesterday, and 9 in Batch 2''s first two days, change nothing: reseller orders are left out',
  :'hm_rs'::jsonb = :'hm_u'::jsonb);
-- Batch 4's pods all gone (counted at 0) a day after it came, then Batch 3's too: 3 to compare, then 2
begin;
insert into public.stock_movements (product_id, kind, delta, on_hand_after, created_at)
select 'f2000000-0000-4000-8000-000000000001', 'count', -sum(m.delta), 0, pg_temp.p1_at(24, '11:00')
  from public.stock_movements m where m.product_id = 'f2000000-0000-4000-8000-000000000001' and m.created_at < pg_temp.p1_at(24, '11:00');
select public.batch_so_far_at(:'hm_at') as hm_3 \gset
insert into public.stock_movements (product_id, kind, delta, on_hand_after, created_at)
select 'f2000000-0000-4000-8000-000000000001', 'count', -sum(m.delta), 0, pg_temp.p1_at(49, '11:00')
  from public.stock_movements m where m.product_id = 'f2000000-0000-4000-8000-000000000001' and m.created_at < pg_temp.p1_at(49, '11:00');
select public.batch_so_far_at(:'hm_at') as hm_2 \gset
rollback;
select pg_temp.check('home batch: an earlier batch whose pods were gone at that age doesn''t count: 3 left to compare still give a range (3 to 6); with 2 there is no range and no status',
  :'hm_3'::jsonb @> '{"earlier": 3, "low": 3, "high": 6, "sold": 5, "status": "usual"}'
  and :'hm_2'::jsonb @> '{"earlier": 2, "low": null, "high": null, "sold": 5, "status": null}');
-- 24 days after Batch 5 came, Batch 4 no longer compares (Batch 5 came 23 days after it); at 26 days none does (25 days)
select public.batch_so_far_at(pg_temp.p1_at(-22, '10:00')) as hm_24, public.batch_so_far_at(pg_temp.p1_at(-24, '10:00')) as hm_26 \gset
select pg_temp.check('home batch: an earlier batch counts only until the next one came: at 24 days Batches 1 to 3, at 26 none',
  :'hm_24'::jsonb @> '{"days": 24.00, "earlier": 3, "low": 20, "high": 20, "sold": 5, "status": "slower"}'
  and :'hm_26'::jsonb @> '{"days": 26.00, "earlier": 0, "low": null, "status": null}');
-- The pods run out: the count stops there (yesterday 12:00, 1.08 days), for this batch and for the ones it is compared to
begin;
insert into public.stock_movements (product_id, kind, delta, on_hand_after, created_at)
select 'f2000000-0000-4000-8000-000000000001', 'count', -35, 5, pg_temp.p1_at(1, '11:00');
select pg_temp.hm_b5(5, :'hm_at') as hm_out, pg_temp.hm_b5(5, pg_temp.p1_at(-9, '10:00')) as hm_out9 \gset
rollback;
select pg_temp.check('home batch: once the pods have run out it stays at that moment (5 pods in 1.08 days, against the earlier ones'' 1.08 days), 9 days later too: a batch that sold out never reads as slow',
  :'hm_out'::jsonb @> '{"days": 1.08, "sold": 5, "low": 3, "high": 6, "earlier": 4, "status": "usual"}' and :'hm_out9'::jsonb = :'hm_out'::jsonb);

-- ───────── To do: each line, its edges, and the order ─────────
create function pg_temp.hm_todo(p_at timestamptz) returns jsonb language sql stable as $$ select public.risk_at(p_at) -> 'to_do' $$;
-- one line of a to-do list (null when it isn't there)
create function pg_temp.hm_line(p jsonb, p_id text) returns jsonb language sql immutable as $$
  select l from jsonb_array_elements(p) l where l ->> 'id' = p_id
$$;
-- the ids in order, a red one in capitals
create function pg_temp.hm_ids(p jsonb) returns text language sql immutable as $$
  select string_agg(case when l ->> 'status' = 'red' then upper(l ->> 'id') else l ->> 'id' end, ' ' order by o) from jsonb_array_elements(p) with ordinality t(l, o)
$$;
-- the pods on the shelf counted at p_n, a minute before 10:00
create function pg_temp.hm_count(p_n int) returns void language sql as $$
  delete from public.stock_movements where note = 'home count';
  insert into public.stock_movements (product_id, kind, delta, on_hand_after, note, created_at)
  select 'f2000000-0000-4000-8000-000000000001', 'count', p_n - sum(m.delta), p_n, 'home count', pg_temp.p1_at(0, '09:59')
    from public.stock_movements m where m.product_id = 'f2000000-0000-4000-8000-000000000001';
$$;
select public.risk_at(:'hm_at') as hm_rk, public.batch_plan_at(:'hm_at') as hm_plan \gset
select pg_temp.check('home to do: 35 pods, order by in 10 days: no order line. Nothing is set aside for Batch 6 (its Minimum is ₱1,150): Act now; the tax rate: Watch',
  pg_temp.hm_ids(:'hm_rk'::jsonb -> 'to_do') = 'SET_ASIDE tax_rate'
  and pg_temp.hm_line(:'hm_rk'::jsonb -> 'to_do', 'set_aside')
      = '{"id": "set_aside", "status": "red", "batch_no": 6, "suggested_cents": 520000, "min_cents": 115000, "kept_cents": 0}'::jsonb
  and pg_temp.hm_line(:'hm_rk'::jsonb -> 'to_do', 'tax_rate') = '{"id": "tax_rate", "status": "amber"}'::jsonb
  and (:'hm_plan'::jsonb -> 'target' ->> 'order_by')::timestamptz > :'hm_at'::timestamptz + interval '3 days');

-- Order: from 14 to 24 pods on the shelf the order-by day goes from passed, to within 3 days, to later
create temporary table hm_order (n int, order_by timestamptz, status text, to_do jsonb, card jsonb);
begin;
create function pg_temp.hm_orders() returns setof hm_order language plpgsql as $$
declare
  r jsonb;
begin
  for k in 14 .. 24 loop
    perform pg_temp.hm_count(k);
    r := public.risk_at(pg_temp.p1_at(0, '10:00'));
    return next (k, (r -> 'stock' ->> 'order_by')::timestamptz, r -> 'stock' ->> 'order_by_status', r -> 'to_do', r -> 'next_batch')::hm_order;
  end loop;
end $$;
select jsonb_agg(to_jsonb(o)) as hm_o from pg_temp.hm_orders() o \gset
rollback;
insert into hm_order select * from jsonb_populate_recordset(null::hm_order, :'hm_o'::jsonb);
select pg_temp.check('home to do: "order today" (Act now) exactly while the order-by day has passed, up to 16 pods; "order by" (Watch) from 17, the pods to order at, while it is within 3 days; then no line. Each names Batch 6 and the day',
  (select count(*) = 11
          and bool_and((order_by < :'hm_at'::timestamptz) = (n <= 16)
                       and pg_temp.hm_line(to_do, 'order_now') is not distinct from
                           case when n <= 16 then jsonb_build_object('id', 'order_now', 'status', 'red', 'batch_no', 6, 'order_by', order_by, 'on_the_way', null) end
                       and pg_temp.hm_line(to_do, 'order_by') is not distinct from
                           case when n >= 17 and order_by <= :'hm_at'::timestamptz + interval '3 days'
                                then jsonb_build_object('id', 'order_by', 'status', 'amber', 'batch_no', 6, 'order_by', order_by) end
                       and (n > 16 or to_do -> 0 ->> 'id' = 'order_now'))
          and count(*) filter (where pg_temp.hm_line(to_do, 'order_now') is not null) = 3
          and count(*) filter (where pg_temp.hm_line(to_do, 'order_by') is not null) between 2 and 7
     from hm_order));
select pg_temp.check('home next batch: the plan''s order with its day, its status, the 17 pods to order at and the pods left; no delivery day',
  (select bool_and((card ->> 'pods_left')::int = n and (card ->> 'order_at_pods')::int = 17 and (card ->> 'order_by')::timestamptz = order_by
                   and card ->> 'order_by_status' = status and card ->> 'source' = 'plan' and (card ->> 'pods')::int > 0
                   and card -> 'expected_on' = 'null'::jsonb and card -> 'days_late' = 'null'::jsonb) from hm_order));
drop table hm_order;

-- A batch on the way: Batch 6, ordered 9 days ago at 09:00 (10 Apple, ₱1,600), due 7 days later: 2 days ago at 09:00
begin;
select pg_temp.p1_batch(6, public.manila_today() - 9, null, pg_temp.p1_at(9, '09:00'), 10000, format('[%s, "qty": 10, "cost": 15000}]', :'hm_apple')::jsonb) as hm_b6 \gset
select pg_temp.hm_todo(pg_temp.p1_at(1, '08:30')) as hm_l0, pg_temp.hm_todo(pg_temp.p1_at(1, '09:00')) as hm_l1, pg_temp.hm_todo(pg_temp.p1_at(0, '09:00')) as hm_l2,
       pg_temp.hm_same(:'hm_at') as hm_same1, pg_temp.hm_todo(:'hm_at') as hm_l3, pg_temp.hm_todo(pg_temp.p1_at(-1, '09:00')) as hm_l4, public.risk_at(:'hm_at') -> 'next_batch' as hm_nb,
       public.risk_at(pg_temp.p1_at(3, '09:00')) -> 'next_batch' as hm_nb0 \gset
-- paid in full: the next batch to pay for is the plan's (Batch 7), and the late one still shows
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (:'hm_b6', 160000, public.manila_today() - 9, 'company', pg_temp.p1_at(9, '09:00'));
select public.risk_at(:'hm_at') as hm_paid, pg_temp.hm_same(:'hm_at') as hm_same2 \gset
-- with 8 pods on the shelf the order-by day for Batch 7 is within 3 days (18 pods with Batch 6's); with none it has passed
select pg_temp.hm_count(8);
select public.risk_at(:'hm_at') as hm_wait8 \gset
select pg_temp.hm_count(0);
select public.risk_at(:'hm_at') as hm_wait0, pg_temp.hm_same(:'hm_at') as hm_same3 \gset
-- and 13 and 16 days after its order: the slowest delivery so far is 10
select public.risk_at(pg_temp.p1_at(-4, '09:00')) as hm_late13, public.risk_at(pg_temp.p1_at(-7, '09:00')) as hm_late16 \gset
rollback;
create function pg_temp.hm_r1(p jsonb) returns jsonb language sql immutable as $$
  select x from jsonb_array_elements(p -> 'register') x where x ->> 'id' = 'R1'
$$;
select pg_temp.check('home risks: the empty shelf waits for Batch 6 while it is on the way, also once it is paid in full and the next to pay for is Batch 7; with nothing on the way, for the plan''s Batch 6',
  pg_temp.hm_r1(:'hm_paid'::jsonb) -> 'facts' @> '{"on_the_way": true, "batch_no": 6}' and (:'hm_paid'::jsonb -> 'next_batch' ->> 'batch_no')::int = 7
  and pg_temp.hm_r1(:'hm_rk'::jsonb) -> 'facts' @> '{"on_the_way": false, "batch_no": 6}');
select pg_temp.check('home risks: no pods left and Batch 6 later than its usual delivery (7 days): one empty day on average, Act now, as long as it is on the way (9, 13 and 16 days after its order; the slowest so far is 10)',
  (select bool_and((x.r ->> 'likelihood')::numeric = 1 and (x.r -> 'facts' ->> 'days')::numeric = 1 and x.r ->> 'status' = 'red'
                   and x.r ->> 'expected_cents' = x.r -> 'facts' ->> 'empty_day_cents' and (x.r ->> 'expected_cents')::numeric > 0)
     from (values (pg_temp.hm_r1(:'hm_wait0'::jsonb)), (pg_temp.hm_r1(:'hm_late13'::jsonb)), (pg_temp.hm_r1(:'hm_late16'::jsonb))) x(r)));

-- A delivery of devices only: Batch 6, 4 Puff, today at 09:00. The 35 pods on the shelf go on selling
begin;
select pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '09:00'), pg_temp.p1_at(0, '09:00'), 10000, format('[%s, "qty": 4, "cost": 20000}]', :'hm_puff')::jsonb) as hm_x \gset
select public.batch_plan_at(:'hm_at') as hm_dplan, public.risk_at(:'hm_at') as hm_drk, public.batch_so_far_at(:'hm_at') as hm_db, pg_temp.hm_same(:'hm_at') as hm_same4 \gset
rollback;
select pg_temp.check('home: a delivery of devices only changes neither the pods'' pace nor the order-by day; the plan goes on from Batch 5 to Batch 7, the money for it is still kept, and this batch is still Batch 5',
  :'hm_dplan'::jsonb -> 'pace' -> 'pods' = :'hm_plan'::jsonb -> 'pace' -> 'pods' and (:'hm_dplan'::jsonb -> 'pace' ->> 'pods')::numeric > 0
  and (:'hm_dplan'::jsonb -> 'current_batch' ->> 'batch_no')::int = 5 and (:'hm_dplan'::jsonb -> 'target' ->> 'batch_no')::int = 7
  and :'hm_dplan'::jsonb -> 'target' -> 'order_by' = :'hm_plan'::jsonb -> 'target' -> 'order_by'
  and (:'hm_dplan'::jsonb -> 'on_hand' ->> 'devices')::int = 10 and jsonb_typeof(:'hm_dplan'::jsonb -> 'range') = 'object'
  and (:'hm_drk'::jsonb -> 'payout' ->> 'kept_for_batch_cents')::bigint = (:'hm_drk'::jsonb -> 'payout' -> 'reserve_for' ->> 'suggested_cents')::bigint
  and (:'hm_drk'::jsonb -> 'payout' ->> 'kept_for_batch_cents')::bigint >= 115000
  and pg_temp.hm_line(:'hm_drk'::jsonb -> 'to_do', 'set_aside') ->> 'batch_no' = '7'
  and :'hm_db'::jsonb = :'hm_u'::jsonb and :'hm_same4'::boolean);
-- Devices in a batch of their own. The 6 Puff of Batch 5 all sold yesterday at 15:00, 3 hours after the batch's first sales;
-- then a, 4 Puff today at 09:00 as Batch 6; b, 10 Apple at 08:00 as Batch 6 and 4 Puff at 09:00 as Batch 7; c, the other way
-- round; d, 4 of another device, Gem (₱180), as Batch 6; e, 10 Apple at 08:00 as Batch 6, 6 new buyers of one each by 08:30,
-- and 10 Apple at 09:00 as Batch 7; f, the same a minute apart, nobody in between (e and f: 4 new buyers in Batch 4's time,
-- and the buyer of the 6 Puff is new too);
-- h, 10 Puff at 06:00 as Batch 6, 5 sold by 06:50 and 1 at 09:00; i, 10 Apple and 2 Gem at 08:00 as Batch 6, then Gem is
-- switched off
create function pg_temp.hm_devs(p_order text) returns jsonb language plpgsql as $$
declare
  v_apple jsonb := '{"p": "f2000000-0000-4000-8000-000000000001", "qty": 10, "cost": 15000}';
  v_puff jsonb := '{"p": "f2000000-0000-4000-8000-000000000002", "qty": 4, "cost": 20000}';
  v_gem jsonb := '{"p": "f2000000-0000-4000-8000-000000000003", "qty": 4, "cost": 18000}';
  v_one jsonb := '[{"p": "f2000000-0000-4000-8000-000000000001", "qty": 1}]';
  v_dev jsonb := '[{"p": "f2000000-0000-4000-8000-000000000002", "qty": 1}]';
  v_out jsonb;
begin
  perform pg_temp.p1_sell(pg_temp.p1_at(1, '15:00'), 'Buyer 50', '[{"p": "f2000000-0000-4000-8000-000000000002", "qty": 6}]');
  if p_order in ('d', 'i') then
    insert into public.products (id, category_id, brand, name, price_cents)
    values ('f2000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000002', 'Home Device', 'Gem', 35000);
  end if;
  if p_order in ('a', 'd') then
    perform pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '09:00'), pg_temp.p1_at(0, '09:00'), 10000, jsonb_build_array(case p_order when 'a' then v_puff else v_gem end));
  elsif p_order in ('b', 'c') then
    perform pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '08:00'), pg_temp.p1_at(0, '08:00'), 10000, jsonb_build_array(case p_order when 'b' then v_apple else v_puff end));
    perform pg_temp.p1_batch(7, null, pg_temp.p1_at(0, '09:00'), pg_temp.p1_at(0, '09:00'), 10000, jsonb_build_array(case p_order when 'b' then v_puff else v_apple end));
  elsif p_order in ('e', 'f') then
    perform pg_temp.p1_sell(pg_temp.p1_at(20, '15:00'), 'Buyer 6' || g, v_one) from generate_series(1, 4) g;
    perform pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '08:00'), pg_temp.p1_at(0, '08:00'), 10000, jsonb_build_array(v_apple));
    if p_order = 'e' then
      perform pg_temp.p1_sell(pg_temp.p1_at(0, '08:00') + g * interval '5 minutes', 'Buyer 7' || g, v_one) from generate_series(1, 6) g;
    end if;
    perform pg_temp.p1_batch(7, null, pg_temp.p1_at(0, case p_order when 'e' then '09:00' else '08:01' end::time), pg_temp.p1_at(0, '08:00'), 10000, jsonb_build_array(v_apple));
  elsif p_order = 'h' then
    perform pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '06:00'), pg_temp.p1_at(0, '06:00'), 10000, jsonb_build_array(v_puff || '{"qty": 10}'));
    perform pg_temp.p1_sell(pg_temp.p1_at(0, '06:00') + g * interval '10 minutes', 'Buyer 50', v_dev) from generate_series(1, 5) g;
    perform pg_temp.p1_sell(pg_temp.p1_at(0, '09:00'), 'Buyer 50', v_dev);
  elsif p_order = 'i' then
    perform pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '08:00'), pg_temp.p1_at(0, '08:00'), 10000, jsonb_build_array(v_apple, v_gem || '{"qty": 2}'));
    update public.products set active = false where name = 'Gem';
  end if;
  v_out := public.batch_plan_at(pg_temp.p1_at(0, '10:00'));
  raise exception using errcode = 'P0002', message = v_out::text;     -- undone, the plan kept
exception when no_data_found then
  return sqlerrm::jsonb;
end $$;
-- the devices in the order: "Gem:180 Puff:200" (their cost)
create function pg_temp.hm_dev_lines(p jsonb) returns text language sql immutable as $$
  select string_agg((i ->> 'product') || ':' || ((i ->> 'unit_cost_cents')::int / 100), ' ' order by i ->> 'product')
    from jsonb_array_elements(p -> 'items') i where i ->> 'kind' = 'device'
$$;
select pg_temp.hm_devs('none') as hm_dn, pg_temp.hm_devs('a') as hm_da, pg_temp.hm_devs('b') as hm_dbb, pg_temp.hm_devs('c') as hm_dc, pg_temp.hm_devs('d') as hm_dd \gset
select pg_temp.check('plan: the days with no device on the shelf don''t slow the devices'' pace: 6 sold in 3 hours, gone for 18, 4 more an hour ago: (6 + 7ν) ÷ (7 + 4/24)',
  (:'hm_dn'::jsonb -> 'on_hand' ->> 'devices')::int = 0 and (:'hm_da'::jsonb -> 'on_hand' ->> 'devices')::int = 4
  and abs((:'hm_dn'::jsonb -> 'pace' ->> 'devices')::numeric - (6 + 7 * (:'hm_dn'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric) / (7 + 3 / 24.0)) < 0.002
  and abs((:'hm_da'::jsonb -> 'pace' ->> 'devices')::numeric - (6 + 7 * (:'hm_da'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric) / (7 + 4 / 24.0)) < 0.002);
select pg_temp.check('plan: pods in one batch and devices in another: devices are still in the order, whichever came first (the pods'' batch is the current one)',
  (:'hm_dbb'::jsonb -> 'current_batch' ->> 'batch_no')::int = 6 and (:'hm_dc'::jsonb -> 'current_batch' ->> 'batch_no')::int = 7
  and (:'hm_dbb'::jsonb -> 'range' -> 'max' ->> 'devices')::int > 0 and (:'hm_dc'::jsonb -> 'range' -> 'max' ->> 'devices')::int > 0
  and pg_temp.hm_dev_lines(:'hm_dbb'::jsonb) = 'Puff:200' and pg_temp.hm_dev_lines(:'hm_dc'::jsonb) = 'Puff:200');
select pg_temp.check('plan: another device in a batch of its own: the order lists both, each at its own cost',
  pg_temp.hm_dev_lines(:'hm_dd'::jsonb) = 'Gem:180 Puff:200' and (:'hm_dd'::jsonb -> 'current_batch' ->> 'batch_no')::int = 5);
select pg_temp.hm_devs('e') as hm_de, pg_temp.hm_devs('f') as hm_df, pg_temp.hm_devs('h') as hm_dh, pg_temp.hm_devs('i') as hm_di \gset
select pg_temp.check('plan: two parcels of pods an hour or a minute apart: the new buyers a day come from the last batches that sold for 5 days together (1 + 1.08 + 18.08 days with 11 new buyers, not 1 day with 6; 19.17 days with 5), so the devices'' order neither jumps nor stops',
  (:'hm_de'::jsonb -> 'current_batch' ->> 'batch_no')::int = 7 and (:'hm_df'::jsonb -> 'current_batch' ->> 'batch_no')::int = 7
  and (:'hm_de'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric = round(11 / (1 + 26 / 24.0 + 434 / 24.0), 3)
  and (:'hm_df'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric = round(5 / (26 / 24.0 + 434 / 24.0), 3)
  and (:'hm_df'::jsonb -> 'range' -> 'max' ->> 'devices')::int > 0 and pg_temp.hm_dev_lines(:'hm_df'::jsonb) = 'Puff:200');
select pg_temp.check('plan: devices that come after the pods had a first burst of their own (5 of 6 in the first hour), left out of their pace like the pods'': (6 + 1 + 7ν) ÷ (7 + 3/24 + 4/24)',
  (:'hm_dh'::jsonb -> 'current_batch' ->> 'batch_no')::int = 5 and (:'hm_dh'::jsonb -> 'on_hand' ->> 'devices')::int = 4
  and abs((:'hm_dh'::jsonb -> 'pace' ->> 'devices')::numeric - (7 + 7 * (:'hm_dh'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric) / (7 + 7 / 24.0)) < 0.002);
select pg_temp.check('plan: the last batch''s device is switched off: the devices are planned from the last batch with one still for sale',
  (:'hm_di'::jsonb -> 'current_batch' ->> 'batch_no')::int = 6 and pg_temp.hm_dev_lines(:'hm_di'::jsonb) = 'Puff:200'
  and (:'hm_di'::jsonb -> 'range' -> 'max' ->> 'devices')::int > 0);
-- Kit, a device in a category of its own: 3 came with Batch 5 and all sold yesterday; then 10 Apple today at 08:00 as Batch 6
-- and a Puff sold at 09:30. The order of 12 devices two days after Batch 6 came
begin;
insert into public.categories (id, name) values ('f1000000-0000-4000-8000-000000000003', 'Home Device Kits');
insert into public.products (id, category_id, brand, name, price_cents)
values ('f2000000-0000-4000-8000-000000000004', 'f1000000-0000-4000-8000-000000000003', 'Home Device Kits', 'Kit', 60000);
insert into public.product_costs (product_id, cost_cents) values ('f2000000-0000-4000-8000-000000000004', 30000);
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
values ('f2000000-0000-4000-8000-000000000004', 'restock', 3, 3, 30000, :'hm_b5', pg_temp.p1_at(2, '10:00'));
select pg_temp.p1_sell(pg_temp.p1_at(1, '14:00'), 'Buyer 50', '[{"p": "f2000000-0000-4000-8000-000000000004", "qty": 3}]') as hm_x \gset
select pg_temp.p1_batch(6, null, pg_temp.p1_at(0, '08:00'), pg_temp.p1_at(0, '08:00'), 10000, format('[%s, "qty": 10, "cost": 15000}]', :'hm_apple')::jsonb) as hm_bk \gset
select pg_temp.p1_sell(pg_temp.p1_at(0, '09:30'), 'Buyer 50', format('[%s, "qty": 1}]', :'hm_puff')::jsonb) as hm_x \gset
select string_agg(x.product || ' ' || x.qty, ', ' order by x.product) as hm_kit
  from public.plan_split_at(pg_temp.p1_at(-2, '08:00'), :'hm_bk', pg_temp.p1_at(0, '08:00'), 'device', 12) x \gset
rollback;
select pg_temp.check('plan: a device in a category of its own that sold out before the pods came: it takes the devices'' average speed (0.5 a day, like Puff) and stays in the order: of 17 pieces 8.5 each, Puff has 5',
  :'hm_kit' = 'Kit 8, Puff 4');
-- 8 pods left, and Batch 6, 4 Puff paid in full, on the way since 2 days ago
begin;
select pg_temp.hm_count(8);
select pg_temp.p1_batch(6, public.manila_today() - 2, null, pg_temp.p1_at(2, '11:00'), 0, format('[%s, "qty": 4, "cost": 20000}]', :'hm_puff')::jsonb) as hm_x \gset
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (:'hm_x', 80000, public.manila_today() - 2, 'company', pg_temp.p1_at(2, '11:00'));
select public.risk_at(:'hm_at') as hm_dw, public.batch_plan_at(:'hm_at') as hm_dwp, pg_temp.hm_same(:'hm_at') as hm_same5 \gset
rollback;
select pg_temp.check('home risks: only devices on the way: the empty shelf waits for the next batch of pods, Batch 7, ordered now: the same odds as Next batch, and its order line doesn''t lean on Batch 6',
  pg_temp.hm_r1(:'hm_dw'::jsonb) -> 'facts' @> '{"on_the_way": false, "batch_no": 7}' and jsonb_array_length(:'hm_dwp'::jsonb -> 'on_the_way') = 1
  and pg_temp.hm_r1(:'hm_dw'::jsonb) -> 'likelihood' = :'hm_dwp'::jsonb -> 'target' -> 'out_first_now' and (pg_temp.hm_r1(:'hm_dw'::jsonb) ->> 'likelihood')::numeric > 0.1
  and pg_temp.hm_line(:'hm_dw'::jsonb -> 'to_do', 'order_now') @> '{"batch_no": 7, "on_the_way": null}' and :'hm_same5'::boolean);
select pg_temp.check('home risks: a late batch still to pay for is paid over the next 3 days, as the shelf waits for it, not all today',
  (:'hm_nb'::jsonb ->> 'days_late')::int = 2 and (:'hm_nb'::jsonb -> 'pickup' ->> 'from')::date = public.manila_today()
  and (:'hm_nb'::jsonb -> 'pickup' ->> 'to')::date = public.manila_today() + 2);
select pg_temp.check('home to do: a batch on the way is late from 1 day past its due day (Watch, also at 2 days), Act now after that; no line 23.5 hours past it. Whole days, and the batch''s own page',
  pg_temp.hm_line(:'hm_l0'::jsonb, 'batch_late') is null
  and pg_temp.hm_line(:'hm_l1'::jsonb, 'batch_late') = jsonb_build_object('id', 'batch_late', 'status', 'amber', 'batch_no', 6, 'batch_id', :'hm_b6', 'days', 1)
  and pg_temp.hm_line(:'hm_l2'::jsonb, 'batch_late') = jsonb_build_object('id', 'batch_late', 'status', 'amber', 'batch_no', 6, 'batch_id', :'hm_b6', 'days', 2)
  and pg_temp.hm_line(:'hm_l3'::jsonb, 'batch_late') = jsonb_build_object('id', 'batch_late', 'status', 'red', 'batch_no', 6, 'batch_id', :'hm_b6', 'days', 2)
  and pg_temp.hm_line(:'hm_l4'::jsonb, 'batch_late') = jsonb_build_object('id', 'batch_late', 'status', 'red', 'batch_no', 6, 'batch_id', :'hm_b6', 'days', 3));
select pg_temp.check('home next batch: a batch on the way: its 10 pods and what it still owes, when it is due and how many days late; no order-by day, no pods to order at',
  :'hm_nb'::jsonb @> '{"source": "on_the_way", "batch_no": 6, "pods": 10, "devices": 0, "cost_cents": 160000, "days_late": 2,
                       "order_by": null, "order_by_status": null, "order_at_pods": null, "pods_left": null}'
  and (:'hm_nb'::jsonb ->> 'expected_on')::date = public.manila_today() - 2
  and (:'hm_nb0'::jsonb ->> 'days_late')::int = 0 and (:'hm_nb0'::jsonb ->> 'expected_on')::date = public.manila_today() - 2);
select pg_temp.check('home next batch: Batch 6 paid in full and still on the way: the next to pay for is the plan''s Batch 7, with its order-by day but not the pods to order at (the ones on the way count too); Batch 6 still shows as late',
  :'hm_paid'::jsonb -> 'next_batch' @> '{"source": "plan", "batch_no": 7, "order_at_pods": null, "pods_left": null, "expected_on": null}'
  and :'hm_paid'::jsonb -> 'next_batch' ->> 'order_by' = :'hm_paid'::jsonb -> 'stock' ->> 'order_by'
  and pg_temp.hm_line(:'hm_paid'::jsonb -> 'to_do', 'batch_late') ->> 'status' = 'red');
select pg_temp.check('home to do: while Batch 6 is on the way, "order Batch 7 by" shows within 3 days; once that day has passed it is "order today", first and Act now as on Next batch, and names Batch 6',
  pg_temp.hm_line(:'hm_wait8'::jsonb -> 'to_do', 'order_by') = jsonb_build_object('id', 'order_by', 'status', 'amber', 'batch_no', 7,
                                                                                 'order_by', :'hm_wait8'::jsonb -> 'stock' -> 'order_by')
  and pg_temp.hm_line(:'hm_wait8'::jsonb -> 'to_do', 'order_now') is null
  and :'hm_wait0'::jsonb -> 'stock' ->> 'order_by_status' = 'red'
  and :'hm_wait0'::jsonb -> 'to_do' -> 0 = jsonb_build_object('id', 'order_now', 'status', 'red', 'batch_no', 7,
                                                              'order_by', :'hm_wait0'::jsonb -> 'stock' -> 'order_by', 'on_the_way', 6)
  and pg_temp.hm_line(:'hm_wait0'::jsonb -> 'to_do', 'order_by') is null);
select pg_temp.check('home: what Home reads (home_today) is the whole Risk report''s, key for key: an empty shop, a late batch on the way still to pay, the same one paid, and with no pods left',
  :'hm_same0'::boolean and :'hm_same1'::boolean and :'hm_same2'::boolean and :'hm_same3'::boolean);

-- The pick-up: Batch 6 ordered today at 08:00 and not paid, the fund at ₱5,000, and four buyers who owe ₱3,000 in all
-- (nine sales on credit were paid in 1 to 12 days). Its bill goes from ₱7,800 to ₱10,600 in steps of ₱200.
create temporary table hm_pick (bill int, p_short numeric, status text, line jsonb);
begin;
select pg_temp.p1_sell(pg_temp.p1_at(80 - g, '18:00'), 'Buyer ' || lpad(g::text, 2, '0'), format('[%s, "qty": 1}]', :'hm_apple')::jsonb) from generate_series(1, 9) g;
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
select s.id, s.total_cents, 'cash', s.business_date + d.n, s.created_at + d.n * interval '1 day'
  from (select id, total_cents, business_date, created_at, row_number() over (order by created_at) as k from public.sales where payment_method = 'unpaid') s
  join unnest(array[1, 2, 3, 4, 5, 6, 8, 10, 12]) with ordinality d(n, k) on d.k = s.k;
update public.sales set balance_cents = 0 where payment_method = 'unpaid';
select pg_temp.p1_sell(pg_temp.p1_at(1, '18:00') - (g % 3) * interval '1 day', 'Buyer ' || (20 + g), format('[%s, "qty": %s}]', :'hm_apple', q)::jsonb)
  from unnest(array[4, 3, 2, 1]) with ordinality u(q, g);
insert into public.expenses (spent_on, category, amount_cents, created_at)
select public.manila_today() - 90, 'rent', (public.finance_derive(public.finance_totals(public.manila_today())) ->> 'cash')::bigint - 500000, pg_temp.p1_at(90, '07:00');
select pg_temp.p1_batch(6, public.manila_today(), null, pg_temp.p1_at(0, '08:00'), 0, format('[%s, "qty": 10, "cost": 15000}]', :'hm_apple')::jsonb) as hm_b6 \gset
create function pg_temp.hm_picks(p_batch uuid) returns setof hm_pick language plpgsql as $$
declare
  r jsonb;
begin
  for k in 0 .. 14 loop
    update public.stock_batches set shipping_cents = 780000 + k * 20000 - 150000 where id = p_batch;
    r := public.risk_at(pg_temp.p1_at(0, '10:00'));
    return next ((r -> 'next_batch' ->> 'cost_cents')::int, (r -> 'next_batch' -> 'pickup' ->> 'p_short')::numeric, r -> 'next_batch' -> 'status' ->> 'pickup',
                 (select l from jsonb_array_elements(r -> 'to_do') l where l ->> 'id' = 'pickup_short'))::hm_pick;
  end loop;
end $$;
select jsonb_agg(to_jsonb(o)) as hm_o from pg_temp.hm_picks(:'hm_b6') o \gset
rollback;
insert into hm_pick select * from jsonb_populate_recordset(null::hm_pick, :'hm_o'::jsonb);
select pg_temp.check('home to do: Batch 6''s pick-up shows from short 1 time in 10 (Watch) and past 3 in 10 (Act now), with the chance; under that there is no line',
  (select count(*) = 15 and bool_and(line is not distinct from case when p_short >= 0.10 then
                                       jsonb_build_object('id', 'pickup_short', 'status', case when p_short > 0.30 then 'red' else 'amber' end,
                                                          'batch_no', 6, 'p_short', p_short) end
                                     and status = case when p_short > 0.30 then 'red' when p_short >= 0.10 then 'amber' else 'green' end)
          -- the steps go right up to both edges
          and max(p_short) filter (where p_short < 0.10) > 0.09 and min(p_short) filter (where p_short >= 0.10) < 0.13
          and max(p_short) filter (where p_short <= 0.30) > 0.28 and min(p_short) filter (where p_short > 0.30) < 0.33
     from hm_pick));
drop table hm_pick;

-- What is set aside, against Batch 6's Suggested ₱5,200 and Minimum ₱1,150
create function pg_temp.hm_reserve(p_cents bigint) returns jsonb language plpgsql as $$
begin
  delete from public.fund_set_asides where note = 'home';
  insert into public.fund_set_asides (amount_cents, note, created_at) values (p_cents, 'home', pg_temp.p1_at(0, '09:00'));
  return public.risk_at(pg_temp.p1_at(0, '10:00'));
end $$;
begin;
select pg_temp.hm_reserve(114999) as hm_r1, pg_temp.hm_reserve(115000) as hm_r2, pg_temp.hm_reserve(519999) as hm_r3, pg_temp.hm_reserve(520000) as hm_r4,
       pg_temp.hm_reserve(2000000) as hm_r5 \gset
rollback;
select pg_temp.check('home to do: set money aside: Act now a centavo under the Minimum, Watch from it, still Watch a centavo under the Suggested, no line from it; with what is kept, the Suggested and the Minimum',
  (select bool_and(pg_temp.hm_line(r -> 'to_do', 'set_aside') is not distinct from
                   case when s is not null then jsonb_build_object('id', 'set_aside', 'status', s, 'batch_no', 6, 'suggested_cents', 520000,
                                                                   'min_cents', 115000, 'kept_cents', kept) end)
     from (values (:'hm_r1'::jsonb, 'red', 114999), (:'hm_r2'::jsonb, 'amber', 115000), (:'hm_r3'::jsonb, 'amber', 519999),
                  (:'hm_r4'::jsonb, null, 520000), (:'hm_r5'::jsonb, null, 2000000)) v(r, s, kept)));

-- Sales on credit by age (Late after 7 days, Very late after 30: the starting guess, no credit sale paid in full yet)
create function pg_temp.hm_owed(p_ages int[]) returns jsonb language plpgsql as $$
begin
  delete from public.sales where payment_method = 'unpaid';
  for i in 1 .. array_length(p_ages, 1) loop
    perform pg_temp.p1_sell(pg_temp.p1_at(p_ages[i], '19:00'), 'Buyer 6' || i, jsonb_build_array(jsonb_build_object('p', 'f2000000-0000-4000-8000-000000000001', 'qty', i)));
  end loop;
  return public.risk_at(pg_temp.p1_at(0, '10:00'));
end $$;
begin;
select pg_temp.hm_owed(array[7, 3]) -> 'to_do' as hm_c1, pg_temp.hm_owed(array[7, 8, 30]) -> 'to_do' as hm_c2, pg_temp.hm_owed(array[7, 8, 30, 31]) -> 'to_do' as hm_c3 \gset
rollback;
select pg_temp.check('home to do: collect: nothing at 7 days; from 8 to 30 days the Late money and its sales (Watch); from 31 days only the Very late one (Act now)',
  pg_temp.hm_line(:'hm_c1'::jsonb, 'collect') is null
  and pg_temp.hm_line(:'hm_c2'::jsonb, 'collect') = '{"id": "collect", "status": "amber", "cents": 150000, "sales": 2, "late": "late"}'::jsonb
  and pg_temp.hm_line(:'hm_c3'::jsonb, 'collect') = '{"id": "collect", "status": "red", "cents": 120000, "sales": 1, "late": "very_late"}'::jsonb);

-- The owner lent ₱1,000 (to be paid back): a line while some of it can be paid back
begin;
insert into public.capital_contributions (amount_cents, put_in_on, pay_back, created_at) values (100000, public.manila_today() - 3, true, pg_temp.p1_at(3, '09:00'));
select pg_temp.hm_reserve(0) as hm_o1, pg_temp.hm_reserve(2590000) as hm_o2, pg_temp.hm_reserve(2650000) as hm_o3 \gset
rollback;
select pg_temp.check('home to do: pay the owner back (Watch) what the cash allows: all ₱1,000, ₱600 with ₱25,900 set aside of ₱26,500, and no line when nothing is left after the reserve',
  pg_temp.hm_line(:'hm_o1'::jsonb -> 'to_do', 'pay_owner') = '{"id": "pay_owner", "status": "amber", "cents": 100000}'::jsonb
  and pg_temp.hm_line(:'hm_o2'::jsonb -> 'to_do', 'pay_owner') = '{"id": "pay_owner", "status": "amber", "cents": 60000}'::jsonb
  and pg_temp.hm_line(:'hm_o3'::jsonb -> 'to_do', 'pay_owner') is null
  and (:'hm_o2'::jsonb -> 'payout' ->> 'can_pay_back_cents')::int = 60000);

-- The tax rate: until it is set, or the owner settles it at 0% or 100%
begin;
update public.settings set tax_rate_bp = 300 where id = 1;
select pg_temp.hm_todo(:'hm_at') as hm_t3 \gset
update public.settings set tax_rate_bp = 0 where id = 1;
insert into public.risk_reviews (risk_id, likelihood_pct, reviewed_by, reviewed_at) values ('R3', 50, '11111111-1111-1111-1111-111111111111', pg_temp.p1_at(2, '09:00'));
select pg_temp.hm_todo(:'hm_at') as hm_t50 \gset
insert into public.risk_reviews (risk_id, likelihood_pct, reviewed_by, reviewed_at) values ('R3', 0, '11111111-1111-1111-1111-111111111111', pg_temp.p1_at(1, '09:00'));
select pg_temp.hm_todo(:'hm_at') as hm_t0 \gset
rollback;
select pg_temp.check('home to do: confirm the tax rate (Watch) until it is set or the owner settles it (0% likely); at 50% likely it stays',
  pg_temp.hm_line(:'hm_t3'::jsonb, 'tax_rate') is null and pg_temp.hm_line(:'hm_t0'::jsonb, 'tax_rate') is null
  and pg_temp.hm_line(:'hm_t50'::jsonb, 'tax_rate') = '{"id": "tax_rate", "status": "amber"}'::jsonb);
-- The owner saves the rate where the line sends them: 0% is an answer too, 3% needs no review
begin;
:as_owner
select public.home_today() as hm_tb, public.set_tax_rate(0) as hm_x \gset
select public.home_today() as hm_ta, public.set_tax_rate(300) as hm_x \gset
reset role;
select jsonb_agg(jsonb_build_array(risk_id, likelihood_pct, reviewed_by)) as hm_tr from public.risk_reviews \gset
rollback;
select pg_temp.check('home to do: saving the tax rate as 0% confirms it: the line goes, and R3 is on record at 0% likely, set by the owner (once: 3% records none)',
  pg_temp.hm_line(:'hm_tb'::jsonb -> 'to_do', 'tax_rate') is not null and :'hm_tb'::jsonb -> 'tax' ->> 'confirmed' = 'false'
  and pg_temp.hm_line(:'hm_ta'::jsonb -> 'to_do', 'tax_rate') is null and :'hm_ta'::jsonb -> 'tax' @> '{"rate_bp": 0, "confirmed": true, "status": "green"}'
  and :'hm_tr'::jsonb = '[["R3", 0, "11111111-1111-1111-1111-111111111111"]]');

-- Many at once. First: 10 pods and nothing on the way, ₱2,050 kept (Batch 6's Minimum then), ₱600 Late; then the same with
-- a sale 31 days old, and ₱0 kept. Then a batch on the way 2 days late, ₱1,150 kept, ₱600 Late, 18 pods in all, ₱1,000 lent.
begin;
select pg_temp.hm_count(10);
select pg_temp.hm_owed(array[3, 9]) as hm_x, pg_temp.hm_reserve(205000) -> 'to_do' as hm_m1 \gset
select pg_temp.hm_owed(array[3, 9, 31]) as hm_x, pg_temp.hm_reserve(0) -> 'to_do' as hm_m2 \gset
select pg_temp.p1_batch(6, public.manila_today() - 9, null, pg_temp.p1_at(9, '09:00'), 10000, format('[%s, "qty": 10, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
insert into public.capital_contributions (amount_cents, put_in_on, pay_back, created_at) values (100000, public.manila_today() - 3, true, pg_temp.p1_at(3, '09:00'));
select pg_temp.hm_owed(array[3, 9]) as hm_x, pg_temp.hm_count(8), pg_temp.hm_reserve(115000) -> 'to_do' as hm_m3 \gset
rollback;
select pg_temp.check('home to do: the order: Act now lines first, then order today, the late batch, the pick-up, money aside, collect, order by, the owner, the tax rate',
  pg_temp.hm_ids(:'hm_m1'::jsonb) = 'ORDER_NOW set_aside collect tax_rate'
  and pg_temp.hm_ids(:'hm_m2'::jsonb) = 'ORDER_NOW SET_ASIDE COLLECT tax_rate'
  and pg_temp.hm_ids(:'hm_m3'::jsonb) = 'BATCH_LATE set_aside collect order_by pay_owner tax_rate');

-- ───────── Can pay out ─────────
-- By Finance's own figures: 0 while the owner is owed, else the lower of profit kept and cash − tax still to pay − owed to
-- suppliers − the next batch (the most of what is kept, its Suggested and its Minimum), in whole pesos (the batch up, the
-- payout down); the owner and manager share it as a payout does; suggested and hold repeat it; why only when it is 0. True
-- when a payout block r says so.
create function pg_temp.hm_payout_ok(y jsonb) returns boolean language plpgsql stable as $$
declare
  f      jsonb := public.finance_now();
  st     public.settings := (select s from public.settings s where s.id = 1);
  v_kept numeric := 100 * ceil(greatest((f ->> 'inventory_reserve')::numeric, (y -> 'reserve_for' ->> 'suggested_cents')::numeric, (y -> 'reserve_for' ->> 'min_cents')::numeric) / 100);
  v_left numeric := (f ->> 'cash')::numeric - (f ->> 'tax_reserve')::numeric - (f ->> 'supplier_reserve')::numeric;
  v_can  numeric := 100 * floor(greatest(0, least((f ->> 'retained')::numeric, v_left - v_kept)) / 100);
  v_why  text := case when v_can > 0 then null when (f ->> 'retained')::numeric <= 0 then 'no_profit' when (f ->> 'cash')::numeric <= 0 then 'no_cash'
                      when v_left <= 0 then 'bills' else 'next_batch' end;
begin
  if (f ->> 'owed_owner')::numeric > 0 then
    v_can := 0;
    v_why := 'owner_owed';
  end if;
  return (y ->> 'can_pay_out_cents')::numeric = v_can and (y ->> 'kept_for_batch_cents')::numeric = v_kept
     and (y ->> 'suggested_cents')::numeric = v_can and (y ->> 'hold_cents')::numeric = v_kept
     and (y ->> 'owner_cents')::numeric + (y ->> 'manager_cents')::numeric = v_can
     and (y ->> 'manager_cents')::numeric = round(v_can * st.split_manager_parts / (st.split_owner_parts + st.split_manager_parts))
     and (y ->> 'safe_cents')::numeric = (f ->> 'safe_to_distribute')::numeric and v_can <= (f ->> 'safe_to_distribute')::numeric
     and (y ->> 'tax_cents')::numeric = (f ->> 'tax_reserve')::numeric and (y ->> 'suppliers_cents')::numeric = (f ->> 'supplier_reserve')::numeric
     and (y ->> 'why') is not distinct from v_why and y -> 'status' -> 'suggested' = 'null'::jsonb;
end $$;
-- Cash ₱25,500 (85 pods at ₱300, every batch paid by the owners); profit kept ₱12,395.83 (25,500 − 85 × (₱150 + ₱100 ÷ 24
-- of fees)). Batch 6's Suggested is ₱5,200, so the profit is the lower, in whole pesos: 2 parts ₱8,263.33, 1 part ₱4,131.67.
select pg_temp.check('home can pay out: ₱12,395, all the profit kept (₱12,395.83) in whole pesos (cash ₱25,500 − the next batch ₱5,200 is more): owner ₱8,263.33, manager ₱4,131.67; no reason to give',
  pg_temp.hm_payout_ok(:'hm_rk'::jsonb -> 'payout')
  and :'hm_rk'::jsonb -> 'payout' @> '{"can_pay_out_cents": 1239500, "kept_for_batch_cents": 520000, "owner_cents": 826333, "manager_cents": 413167, "why": null}');
begin;
select pg_temp.hm_reserve(2000000) -> 'payout' as hm_p1, pg_temp.hm_reserve(2600000) -> 'payout' as hm_p2 \gset
select pg_temp.hm_payout_ok(:'hm_p2'::jsonb) as hm_p2_ok \gset
rollback;
select pg_temp.check('home can pay out: more set aside than the Suggested takes its place: with ₱20,000 kept, ₱5,500; with ₱26,000 kept, more than the cash, ₱0 because of the next batch',
  :'hm_p1'::jsonb @> '{"can_pay_out_cents": 550000, "kept_for_batch_cents": 2000000, "safe_cents": 550000, "why": null}'
  and :'hm_p2'::jsonb @> '{"can_pay_out_cents": 0, "kept_for_batch_cents": 2600000, "why": "next_batch"}' and :'hm_p2_ok'::boolean);
-- A batch on the way that still owes ₱14,100 (its supplier bill comes off first), then the plan's Batch 7
begin;
select pg_temp.p1_batch(6, public.manila_today() - 1, null, pg_temp.p1_at(1, '09:00'), 0, format('[%s, "qty": 94, "cost": 15000}]', :'hm_apple')::jsonb) as hm_b6 \gset
select public.risk_at(:'hm_at') -> 'payout' as hm_p3, public.batch_plan_at(:'hm_at') -> 'range' -> 'suggested' ->> 'cost_cents' as hm_s7 \gset
select pg_temp.hm_payout_ok(:'hm_p3'::jsonb) as hm_p3_ok \gset
-- what the app allows doesn't change: the owner can still pay out up to Safe to distribute, above Can pay out, split 2 : 1
select public.finance_now() ->> 'safe_to_distribute' as hm_safe, (:'hm_p3'::jsonb ->> 'can_pay_out_cents')::int as hm_can \gset
:as_owner
select pg_temp.expect_error('home can pay out: a payout above Safe to distribute is still refused', format('select public.release_profits(%s)', :hm_safe + 1), 'The app allows up to');
savepoint a;
select public.release_profits(:hm_safe) as hm_f1 \gset
reset role;
select amount_cents as hm_f1a from public.fund_releases where id = :'hm_f1' \gset
rollback to savepoint a;
:as_owner
select public.release_profits(:hm_can) as hm_f2 \gset
reset role;
select owner_cents as hm_f2o, manager_cents as hm_f2m from public.fund_releases where id = :'hm_f2' \gset
rollback;
select pg_temp.check('home can pay out: with Batch 6 on the way owing ₱14,100 the app allows ₱11,400, and Can pay out takes off Batch 7 too: ₱11,400 − its Suggested',
  :'hm_p3_ok'::boolean and (:'hm_p3'::jsonb ->> 'safe_cents')::int = 1140000 and :hm_s7 > 0
  and (:'hm_p3'::jsonb ->> 'can_pay_out_cents')::int = 1140000 - :hm_s7 and :hm_can > 0
  and :'hm_p3'::jsonb -> 'reserve_for' ->> 'batch_no' = '7');
select pg_temp.check('home can pay out: the limit release_profits enforces is unchanged (all of Safe to distribute, above Can pay out), and a payout of Can pay out is split as it says',
  :hm_f1a = :hm_safe and :hm_safe = 1140000 and :hm_can < :hm_safe
  and :hm_f2o = (:'hm_p3'::jsonb ->> 'owner_cents')::int and :hm_f2m = (:'hm_p3'::jsonb ->> 'manager_cents')::int);
-- The supplier bill alone takes it all; no profit yet; the owner is owed; 3% tax still to pay; another split
begin;
select pg_temp.p1_batch(6, public.manila_today() - 1, null, pg_temp.p1_at(1, '09:00'), 0, format('[%s, "qty": 175, "cost": 15000}]', :'hm_apple')::jsonb) as hm_b6 \gset
select public.risk_at(:'hm_at') -> 'payout' as hm_p4 \gset
select pg_temp.hm_payout_ok(:'hm_p4'::jsonb) as hm_p4_ok \gset
rollback;
-- Batch 6 on the way, ₱25,500 of goods all paid by the company fund: nothing owed and no cash. Then only ₱500 of cash and
-- 3% tax not paid yet (₱765): the bills take it all.
begin;
select pg_temp.p1_batch(6, public.manila_today() - 1, null, pg_temp.p1_at(1, '09:00'), 0, format('[%s, "qty": 170, "cost": 15000}]', :'hm_apple')::jsonb) as hm_b6 \gset
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, wallet, created_at) values (:'hm_b6', 2550000, public.manila_today() - 1, 'company', 'cash', pg_temp.p1_at(1, '10:00'));
select public.risk_at(:'hm_at') -> 'payout' as hm_p8 \gset
select pg_temp.hm_payout_ok(:'hm_p8'::jsonb) as hm_p8_ok \gset
update public.batch_payments set amount_cents = 2500000 where batch_id = :'hm_b6';
update public.batch_order_lines set unit_cost_cents = 14705 where batch_id = :'hm_b6';
update public.settings set tax_rate_bp = 300 where id = 1;
select public.risk_at(:'hm_at') -> 'payout' as hm_p9 \gset
select pg_temp.hm_payout_ok(:'hm_p9'::jsonb) as hm_p9_ok \gset
rollback;
begin;
insert into public.expenses (spent_on, category, amount_cents, created_at) values (public.manila_today() - 95, 'rent', 1300000, pg_temp.p1_at(95, '09:00'));
select public.risk_at(:'hm_at') -> 'payout' as hm_p5 \gset
select pg_temp.hm_payout_ok(:'hm_p5'::jsonb) as hm_p5_ok \gset
rollback;
begin;
insert into public.capital_contributions (amount_cents, put_in_on, pay_back, created_at) values (100000, public.manila_today() - 3, true, pg_temp.p1_at(3, '09:00'));
select public.risk_at(:'hm_at') -> 'payout' as hm_p6 \gset
select pg_temp.hm_payout_ok(:'hm_p6'::jsonb) as hm_p6_ok \gset
rollback;
begin;
update public.settings set tax_rate_bp = 300, split_owner_parts = 3, split_manager_parts = 2 where id = 1;
select pg_temp.hm_reserve(2000000) -> 'payout' as hm_p7 \gset
select pg_temp.hm_payout_ok(:'hm_p7'::jsonb) as hm_p7_ok \gset
rollback;
select pg_temp.check('home can pay out: ₱0 with no cash left after paying for the batch on the way (no_cash), and when 3% tax still to pay is more than the ₱500 left (bills)',
  :'hm_p8_ok'::boolean and :'hm_p8'::jsonb @> '{"can_pay_out_cents": 0, "why": "no_cash", "tax_cents": 0, "suppliers_cents": 0}'
  and :'hm_p9_ok'::boolean and :'hm_p9'::jsonb @> '{"can_pay_out_cents": 0, "why": "bills", "tax_cents": 76500}');
select pg_temp.check('home can pay out: ₱0 when a ₱26,250 supplier bill takes all the cash (bills), when there is no profit kept (no_profit: ₱13,000 of rent leaves −₱604.17, though ₱12,500 is in cash), and while the owner is owed ₱1,000 (owner_owed)',
  :'hm_p4_ok'::boolean and :'hm_p4'::jsonb @> '{"can_pay_out_cents": 0, "why": "bills", "safe_cents": 0, "suppliers_cents": 2625000}'
  and :'hm_p5_ok'::boolean and :'hm_p5'::jsonb @> '{"can_pay_out_cents": 0, "why": "no_profit"}'
  and :'hm_p6_ok'::boolean and :'hm_p6'::jsonb @> '{"can_pay_out_cents": 0, "why": "owner_owed", "owed_owner_cents": 100000, "can_pay_back_cents": 100000}');
select pg_temp.check('home can pay out: 3% tax not paid yet comes off (₱25,500 − ₱765 − ₱20,000 kept = ₱4,735), split 3 : 2 as set: ₱2,841 and ₱1,894',
  :'hm_p7_ok'::boolean and :'hm_p7'::jsonb @> '{"can_pay_out_cents": 473500, "owner_cents": 284100, "manager_cents": 189400, "why": null}');

-- The first batch on the shelf half a day, 2 pods sold: nothing to plan from yet
begin;
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('f1000000-0000-4000-8000-000000000001', 'Home Pods');
insert into public.products (id, category_id, brand, name, price_cents) values ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'Home Pods', 'Apple', 30000);
select pg_temp.p1_batch(1, null, pg_temp.p1_at(1, '22:00'), pg_temp.p1_at(1, '22:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(0, '08:00'), 2) as hm_x \gset
select public.risk_at(:'hm_at') as hm_young, public.batch_plan_at(:'hm_at') as hm_yplan \gset
rollback;
select pg_temp.check('home: too early to plan (the first batch is 12 hours old): no line about ordering, the pick-up or money aside, no order-by day on the card; only what is set aside (nothing) is kept from what can be paid out',
  :'hm_yplan'::jsonb -> 'range' = 'null'::jsonb and :'hm_yplan'::jsonb -> 'target' ->> 'order_by' is not null
  and pg_temp.hm_ids(:'hm_young'::jsonb -> 'to_do') = 'tax_rate'
  and :'hm_young'::jsonb -> 'next_batch' @> '{"source": "plan", "order_by": null, "order_by_status": null, "order_at_pods": null, "pods_left": null}'
  and :'hm_young'::jsonb -> 'payout' @> '{"kept_for_batch_cents": 0, "can_pay_out_cents": 29100}');

-- ───────── Home's figures are the other reports' ─────────
-- Now, with ten credit sales paid in 1, 1, 2, 2, 3, 3, 4, 5, 8 and 10 days, two still owed (₱300 today, ₱600 from 2 days
-- ago), ₱600 sold for cash and ₱300 by GCash today, and ₱20 of supplies. Read by the manager, through the app's own calls.
begin;
select pg_temp.p1_sell(pg_temp.p1_at(40, '18:00') - g * interval '1 minute', 'Buyer ' || lpad(g::text, 2, '0'), format('[%s, "qty": 1}]', :'hm_apple')::jsonb) from generate_series(1, 10) g;
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
select s.id, s.total_cents, 'cash', s.business_date + d.n, s.created_at + d.n * interval '1 day'
  from (select id, total_cents, business_date, created_at, row_number() over (order by created_at) as k from public.sales where payment_method = 'unpaid') s
  join unnest(array[1, 1, 2, 2, 3, 3, 4, 5, 8, 10]) with ordinality d(n, k) on d.k = s.k;
update public.sales set balance_cents = 0 where payment_method = 'unpaid';
select pg_temp.p1_sell(now(), 'Buyer 31', format('[%s, "qty": 1}]', :'hm_apple')::jsonb), pg_temp.p1_sell(pg_temp.p1_at(2, '18:00'), 'Buyer 32', format('[%s, "qty": 2}]', :'hm_apple')::jsonb);
select pg_temp.hm_cash(now(), 2), pg_temp.hm_cash(now(), 1) as hm_g \gset
update public.sales set payment_method = 'gcash', reference = 'GC-9' where id = :'hm_g';
insert into public.expenses (spent_on, category, amount_cents, created_at) values (public.manila_today(), 'supplies', 2000, now());
select pg_temp.hm_reserve(0) is not null as hm_x \gset
:as_manager
select public.home_report() as hm, public.risk_report() as hm_rk, public.finance_report(public.manila_today() - 30, public.manila_today()) as hm_fin,
       public.sales_summary(public.manila_today(), public.manila_today()) as hm_s0, public.sales_summary(public.manila_today() - 1, public.manila_today() - 1) as hm_s1 \gset
select (:'hm'::jsonb -> 'month' ->> 'back')::int as hm_back \gset
select public.period_report('month', :hm_back) as hm_m, public.period_report('month', :hm_back + 1) as hm_m1,
       public.opportunity_report('month', :hm_back) as hm_op, public.opportunity_report('month', :hm_back + 1) as hm_op1 \gset
reset role;
select pg_temp.has_buyer(:'hm') or pg_temp.has_buyer(:'hm_rk') as hm_named, count(distinct customer_name) as hm_buyers from public.sales where customer_name like 'Buyer%' \gset
rollback;
select pg_temp.check('home: cash is Finance''s (now), the register what Finance expects in it, GCash its ₱300, Maya and the bank ₱0; the places add up',
  (:'hm'::jsonb -> 'cash' ->> 'cents')::numeric = (:'hm_fin'::jsonb -> 'now' ->> 'cash')::numeric
  and (:'hm'::jsonb -> 'cash' ->> 'register_cents')::numeric = (:'hm_fin'::jsonb -> 'now' -> 'register' ->> 'expected')::numeric
  and (:'hm'::jsonb -> 'cash' ->> 'gcash_cents')::numeric = (:'hm_fin'::jsonb -> 'now' -> 'wallets' -> 'places' -> 'gcash' ->> 'cents')::numeric
  and (:'hm'::jsonb -> 'cash' ->> 'gcash_cents')::int = 30000 and (:'hm'::jsonb -> 'cash' ->> 'maya_cents')::int = 0
  and (:'hm'::jsonb -> 'cash' ->> 'bank_cents')::int = 0
  and (:'hm'::jsonb -> 'cash' ->> 'register_cents')::int + 30000 = (:'hm'::jsonb -> 'cash' ->> 'cents')::int);
select pg_temp.check('home: sold today ₱1,200 and yesterday ₱1,500 are Sales'' net sales for those days',
  :'hm'::jsonb -> 'sold' = '{"today_cents": 120000, "yesterday_cents": 150000}'::jsonb
  and (:'hm'::jsonb -> 'sold' ->> 'today_cents')::numeric = (:'hm_s0'::jsonb ->> 'net_cents')::numeric
  and (:'hm'::jsonb -> 'sold' ->> 'yesterday_cents')::numeric = (:'hm_s1'::jsonb ->> 'net_cents')::numeric);
-- By the end of the 7th day: ₱300 aged 0 comes in 7, 8 and 9 times in 10 (slow, usual, fast), ₱600 aged 2 8 in 10, 7 in 8
-- and always: ₱690, ₱765 and ₱870, on average ₱775
select pg_temp.check('home: owed ₱900 on 2 sales by 2 buyers, as Risk says; about ₱800 of it by the 7th day counted with today (₱775 over the three weeks, to the nearest ₱100)',
  :'hm'::jsonb -> 'owed' = jsonb_build_object('cents', 90000, 'sales', 2, 'buyers', 2, 'soon_cents', 80000, 'soon_by', public.manila_today() + 6)
  and :'hm'::jsonb -> 'owed' -> 'cents' = :'hm_rk'::jsonb -> 'credit' -> 'owed_cents'
  and :'hm'::jsonb -> 'owed' -> 'sales' = :'hm_rk'::jsonb -> 'credit' -> 'owed_sales'
  and :'hm'::jsonb -> 'owed' -> 'buyers' = :'hm_rk'::jsonb -> 'credit' -> 'owed_buyers');
select pg_temp.check('home: the month is the Weekly review''s and Empty shelves'' month, value for value and status for status: this month, or the last one on days 1 to 7',
  :hm_back = case when extract(day from public.manila_today()) <= 7 then 1 else 0 end
  and :'hm'::jsonb -> 'month' = jsonb_build_object(
    'back', :hm_back, 'from', :'hm_m'::jsonb -> 'period' -> 'from', 'to', :'hm_m'::jsonb -> 'period' -> 'to',
    'prev_from', :'hm_m'::jsonb -> 'period' -> 'prev_from', 'prev_to', :'hm_m'::jsonb -> 'period' -> 'prev_to',
    'net_profit', jsonb_build_object('cur', :'hm_m'::jsonb -> 'cur' -> 'net_profit_cents', 'prev', :'hm_m1'::jsonb -> 'cur' -> 'net_profit_cents'),
    'sold_a_day', jsonb_build_object('cur', :'hm_m'::jsonb -> 'per_day' -> 'net_cents', 'prev', :'hm_m1'::jsonb -> 'per_day' -> 'net_cents'),
    'margin_pct', jsonb_build_object('cur', :'hm_m'::jsonb -> 'ratios' -> 'margin_pct', 'prev', :'hm_m1'::jsonb -> 'ratios' -> 'margin_pct'),
    'lost', jsonb_build_object('cur', :'hm_op'::jsonb -> 'lost' -> 'low_cents', 'prev', :'hm_op1'::jsonb -> 'lost' -> 'low_cents', 'status', :'hm_op'::jsonb -> 'status' -> 'lost'),
    'made', jsonb_build_object('cur', :'hm_m'::jsonb -> 'cash' -> 'made_cents', 'prev', :'hm_m1'::jsonb -> 'cash' -> 'made_cents', 'status', :'hm_m'::jsonb -> 'cash' -> 'made_status'),
    'owed_days', jsonb_build_object('cur', :'hm_m'::jsonb -> 'owed_days' -> 'at_end', 'prev', :'hm_m1'::jsonb -> 'owed_days' -> 'at_end',
                                    'usual', :'hm_m'::jsonb -> 'owed_days' -> 'usual_days', 'status', :'hm_m'::jsonb -> 'owed_days' -> 'status'))
  and (:'hm'::jsonb -> 'month' -> 'net_profit' ->> 'prev')::numeric <> 0 and (:'hm'::jsonb -> 'month' -> 'made' ->> 'prev') is not null);
select pg_temp.check('home: the report''s keys, exactly; Home and Risk name none of the 12 buyers (as typed or as the buyer key, any case)',
  pg_temp.p1_keys(:'hm'::jsonb) = 'batch,cash,month,owed,run_at,sold,today'
  and pg_temp.p1_keys(:'hm'::jsonb -> 'batch') = 'batch_id,batch_no,days,earlier,high,low,sold,status'
  and :hm_buyers = 12 and not :'hm_named'::boolean and position('Buyer' in :'hm') = 0 and position('customer_name' in :'hm') = 0
  and position('Buyer' in :'hm_rk') = 0 and position('customer_name' in :'hm_rk') = 0);
-- What should come in is never shown as more than what is owed: ten sales paid the day after, and one Puff (₱350) owed
begin;
select pg_temp.p1_sell(pg_temp.p1_at(40, '18:00') - g * interval '1 minute', 'Buyer ' || lpad(g::text, 2, '0'), format('[%s, "qty": 1}]', :'hm_apple')::jsonb) from generate_series(1, 10) g;
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
select s.id, s.total_cents, 'cash', s.business_date + 1, s.created_at + interval '1 day' from public.sales s where s.payment_method = 'unpaid';
update public.sales set balance_cents = 0 where payment_method = 'unpaid';
select pg_temp.p1_sell(pg_temp.p1_at(0, '09:00'), 'Buyer 33', format('[%s, "qty": 1}]', :'hm_puff')::jsonb) as hm_x \gset
select public.home_at(:'hm_at') -> 'owed' as hm_ow \gset
rollback;
select pg_temp.check('home: ₱350 owed and sure to come within the week reads ₱350, not ₱400', (:'hm_ow'::jsonb ->> 'cents')::int = 35000 and (:'hm_ow'::jsonb ->> 'soon_cents')::int = 35000);

-- ───────── Owed by buyers: Late and Very late ─────────
-- Late after 5 days and Very late after 12 (ten sales paid in 1 to 10 days). Owed: ₱300 today, ₱300 from 5 days ago (not
-- late), ₱600 of ₱900 from 6 days ago and ₱300 from 12 (late), ₱600 from 13 and ₱300 from 40 (very late); one voided
create function pg_temp.hm_owe(p_ago int, p_n int, p_buyer text) returns uuid language sql as $$
  select pg_temp.p1_sell(case when p_ago = 0 then now() else pg_temp.p1_at(p_ago, '18:00') end, p_buyer,
                         jsonb_build_array(jsonb_build_object('p', 'f2000000-0000-4000-8000-000000000001', 'qty', p_n)))
$$;
begin;
select pg_temp.hm_owe(60, 1, 'Buyer ' || lpad(g::text, 2, '0')) from generate_series(1, 10) g;
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
select s.id, s.total_cents, 'cash', s.business_date + d.n, s.created_at + d.n * interval '1 day'
  from (select id, total_cents, business_date, created_at, row_number() over (order by sale_number) as k from public.sales where payment_method = 'unpaid') s
  join unnest(array[1, 1, 2, 2, 3, 3, 4, 5, 8, 10]) with ordinality d(n, k) on d.k = s.k;
update public.sales set balance_cents = 0 where payment_method = 'unpaid';
select pg_temp.hm_owe(0, 1, 'Buyer 41'), pg_temp.hm_owe(5, 1, 'Buyer 42'), pg_temp.hm_owe(6, 3, 'Buyer 43') as hm_part, pg_temp.hm_owe(12, 1, 'Buyer 44'),
       pg_temp.hm_owe(13, 2, 'Buyer 45'), pg_temp.hm_owe(40, 1, 'Buyer 46'), pg_temp.hm_owe(20, 4, 'Buyer 47') as hm_void \gset
insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at) values (:'hm_part', 30000, 'cash', public.manila_today() - 3, pg_temp.p1_at(3, '18:00'));
update public.sales set balance_cents = 60000 where id = :'hm_part';
update public.sales set status = 'voided', voided_at = now(), balance_cents = 0 where id = :'hm_void';
select public.risk_at(now()) as hm_ork \gset
:as_cashier
select public.collectibles() as hm_col \gset
reset role;
update public.profiles set active = false where id = '22222222-2222-2222-2222-222222222222';
:as_cashier
select public.collectibles() is null as hm_off \gset
reset role;
rollback;
select pg_temp.check('owed: each sale has its days and its mark: Late from 6 to 12 days, Very late from 13 (Late after 5, Very late after 12), oldest first; staff still get the list with names, someone inactive gets nothing',
  (select jsonb_agg(jsonb_build_array(c ->> 'customer_name', c -> 'days', c -> 'late', c -> 'balance_cents') order by o)
     from jsonb_array_elements(:'hm_col'::jsonb) with ordinality t(c, o))
    = '[["Buyer 46", 40, "very_late", 30000], ["Buyer 45", 13, "very_late", 60000], ["Buyer 44", 12, "late", 30000],
        ["Buyer 43", 6, "late", 60000], ["Buyer 42", 5, null, 30000], ["Buyer 41", 0, null, 30000]]'::jsonb
  and (select bool_and(pg_temp.p1_keys(c) = 'balance_cents,business_date,created_at,customer_name,days,id,items,late,sale_number,total_cents')
         from jsonb_array_elements(:'hm_col'::jsonb) c)
  and :'hm_off'::boolean);
select pg_temp.check('owed: the marked sales add up to Risk''s Late (₱900 on 2) and Very late (₱900 on 2) money, and all of them to what is owed; Home''s line collects the Very late first',
  (select (:'hm_ork'::jsonb -> 'credit' ->> 'late_cents')::numeric = sum((c ->> 'balance_cents')::numeric) filter (where c ->> 'late' = 'late')
          and (:'hm_ork'::jsonb -> 'credit' ->> 'very_late_cents')::numeric = sum((c ->> 'balance_cents')::numeric) filter (where c ->> 'late' = 'very_late')
          and (:'hm_ork'::jsonb -> 'credit' ->> 'owed_cents')::numeric = sum((c ->> 'balance_cents')::numeric)
          and (:'hm_ork'::jsonb -> 'credit' ->> 'late_sales')::int = count(*) filter (where c ->> 'late' = 'late')
          and (:'hm_ork'::jsonb -> 'credit' ->> 'very_late_sales')::int = count(*) filter (where c ->> 'late' = 'very_late')
          and count(*) filter (where c ->> 'late' = 'late') = 2 and count(*) filter (where c ->> 'late' = 'very_late') = 2
     from jsonb_array_elements(:'hm_col'::jsonb) c)
  and (:'hm_ork'::jsonb -> 'credit' ->> 'late_after')::int = 5 and (:'hm_ork'::jsonb -> 'credit' ->> 'very_late_after')::int = 12
  and pg_temp.hm_line(:'hm_ork'::jsonb -> 'to_do', 'collect') = '{"id": "collect", "status": "red", "cents": 90000, "sales": 2, "late": "very_late"}'::jsonb);

-- ───────── The month in a new shop ─────────
-- A shop that opened on the 3rd of last month: on the 5th it shows that month (there is none before it); from the 1st to
-- the 7th of this month it shows last month, whole; from the 8th this month against last month's days open.
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('f1000000-0000-4000-8000-000000000001', 'Home Pods');
insert into public.products (id, category_id, brand, name, price_cents) values ('f2000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001', 'Home Pods', 'Apple', 30000);
select public.manila_today() - (date_trunc('month', public.manila_today()::timestamp) - interval '1 month')::date as hm_1st \gset
select pg_temp.p1_batch(1, null, pg_temp.p1_at(:hm_1st - 2, '10:00'), pg_temp.p1_at(:hm_1st - 2, '10:00'), 10000, format('[%s, "qty": 24, "cost": 15000}]', :'hm_apple')::jsonb) as hm_x \gset
select pg_temp.hm_cash(pg_temp.p1_at(:hm_1st - 3, '12:00'), 2) as hm_x \gset
create function pg_temp.hm_month(p_at timestamptz) returns jsonb language sql stable as $$ select public.home_at(p_at) -> 'month' $$;
select pg_temp.hm_month(pg_temp.p1_at(:hm_1st - 4, '12:00')) as hm_d5, pg_temp.hm_month((date_trunc('month', public.manila_today()::timestamp)) at time zone 'Asia/Manila') as hm_n1,
       pg_temp.hm_month((date_trunc('month', public.manila_today()::timestamp) + interval '7 days' - interval '1 second') at time zone 'Asia/Manila') as hm_n7,
       pg_temp.hm_month((date_trunc('month', public.manila_today()::timestamp) + interval '7 days') at time zone 'Asia/Manila') as hm_n8 \gset
select pg_temp.check('home month: opened on the 3rd of last month: on the 5th it shows that month so far (₱200 a day over 3 days open), with nothing before it',
  (:'hm_d5'::jsonb ->> 'back')::int = 0 and (:'hm_d5'::jsonb ->> 'from')::date = public.manila_today() - :hm_1st
  and (:'hm_d5'::jsonb ->> 'to')::date = public.manila_today() - :hm_1st + 4 and (:'hm_d5'::jsonb -> 'sold_a_day' ->> 'cur')::int = 20000
  and :'hm_d5'::jsonb -> 'prev_from' = 'null'::jsonb and :'hm_d5'::jsonb -> 'prev_to' = 'null'::jsonb
  and (select bool_and(:'hm_d5'::jsonb -> k -> 'prev' = 'null'::jsonb) from unnest(array['net_profit', 'sold_a_day', 'margin_pct', 'lost', 'made', 'owed_days']) k));
select pg_temp.check('home month: on days 1 to 7 last month, whole; from the 8th this month against last month',
  (select bool_and((m ->> 'back')::int = 1 and (m ->> 'from')::date = public.manila_today() - :hm_1st
                   and (m ->> 'to')::date = date_trunc('month', public.manila_today()::timestamp)::date - 1 and m -> 'prev_from' = 'null'::jsonb
                   and m -> 'made' -> 'prev' = 'null'::jsonb)
     from (values (:'hm_n1'::jsonb), (:'hm_n7'::jsonb)) v(m))
  and (:'hm_n8'::jsonb ->> 'back')::int = 0 and (:'hm_n8'::jsonb ->> 'from')::date = date_trunc('month', public.manila_today()::timestamp)::date
  and (:'hm_n8'::jsonb ->> 'prev_from')::date = public.manila_today() - :hm_1st
  and :'hm_n8'::jsonb -> 'made' -> 'prev' = :'hm_n7'::jsonb -> 'made' -> 'cur' and :'hm_n8'::jsonb -> 'lost' -> 'prev' = :'hm_n7'::jsonb -> 'lost' -> 'cur');
reset role;
