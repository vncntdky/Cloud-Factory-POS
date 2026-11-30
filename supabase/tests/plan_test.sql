-- plan checks (M2: the per-batch plan, batch_plan()). Owner: package P1.
-- Included from pos_test.sql after money_test.sql. Fixtures are written as postgres with their own moments; the plan is
-- read at today's Manila midnight (pl_at) so every hand value below is exact. Buyers are made up.
reset role;
select pg_temp.clean_shop();

-- A moment p_days_ago days before today, Manila time.
create function pg_temp.p1_at(p_days_ago int, p_time time) returns timestamptz language sql as $$
  select ((public.manila_today() - p_days_ago) + p_time) at time zone 'Asia/Manila'
$$;
-- Sorted keys of a JSON object, comma-separated.
create function pg_temp.p1_keys(p jsonb) returns text language sql as $$
  select string_agg(k, ',' order by k) from jsonb_object_keys(p) k
$$;
-- A batch: ordered (or not), its pieces on the shelf at p_arrived (null: still on the way), paid in full by the owners.
create function pg_temp.p1_batch(p_no int, p_ordered date, p_arrived timestamptz, p_created timestamptz, p_fees int, p_lines jsonb)
returns uuid language plpgsql as $$
declare
  v_b    uuid;
  e      jsonb;
  v_cost bigint := p_fees;
begin
  insert into public.stock_batches (batch_no, ordered_on, received_on, shipping_cents, created_at)
  values (p_no, p_ordered, (p_arrived at time zone 'Asia/Manila')::date, p_fees, p_created) returning id into v_b;
  for e in select * from jsonb_array_elements(p_lines) loop
    if p_ordered is not null then
      insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents, created_at)
      values (v_b, (e ->> 'p')::uuid, (e ->> 'qty')::int, (e ->> 'cost')::int, p_created);
    end if;
    if p_arrived is not null then
      update public.products set on_hand = on_hand + (e ->> 'qty')::int where id = (e ->> 'p')::uuid;
      insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
      values ((e ->> 'p')::uuid, 'restock', (e ->> 'qty')::int, (select on_hand from public.products where id = (e ->> 'p')::uuid),
              (e ->> 'cost')::int, v_b, p_arrived);
      insert into public.product_costs (product_id, cost_cents) values ((e ->> 'p')::uuid, (e ->> 'cost')::int)
      on conflict (product_id) do update set cost_cents = excluded.cost_cents;
    end if;
    v_cost := v_cost + (e ->> 'qty')::int * (e ->> 'cost')::int;
  end loop;
  if p_arrived is not null then
    insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
    values (v_b, v_cost, (p_arrived at time zone 'Asia/Manila')::date, 'owner', p_arrived);
  end if;
  return v_b;
end $$;
-- A sale on credit ("Not paid yet") at p_at: lines [{p, qty}] at the product's price.
create function pg_temp.p1_sell(p_at timestamptz, p_buyer text, p_lines jsonb)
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
  values (gen_random_uuid(), (p_at at time zone 'Asia/Manila')::date, v_total, v_total, 'unpaid', true, p_buyer, v_total, p_at)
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

select pg_temp.p1_at(0, '00:00') as pl_at \gset

-- ───────── Who can see it ─────────
:as_cashier
select pg_temp.expect_error('plan: staff can''t see the plan', $$select public.batch_plan()$$, 'Only owners and managers');
reset role;
:as_manager
select pg_temp.check('plan: a manager sees the plan', public.batch_plan() ? 'order');
reset role;
select pg_temp.check('plan: anon can''t run batch_plan; the internal plan functions are not for authenticated',
  not has_function_privilege('anon', 'public.batch_plan()', 'execute')
  and has_function_privilege('authenticated', 'public.batch_plan()', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_plan_at(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.plan_sale_lines_at(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.plan_split_at(timestamptz, uuid, timestamptz, text, int)', 'execute'));

-- ───────── An empty shop ─────────
select public.batch_plan_at(now()) as pl \gset
select pg_temp.check('plan: an empty shop has no current batch, orders nothing and says why',
  :'pl'::jsonb -> 'current_batch' = 'null'::jsonb and (:'pl'::jsonb -> 'order' ->> 'pieces')::int = 0
  and length(:'pl'::jsonb -> 'rule' ->> 'reason') > 0 and :'pl'::jsonb -> 'items' = '[]'::jsonb
  and (:'pl'::jsonb -> 'target' ->> 'batch_no')::int = 1);

-- ───────── Three batches: two sold out, the third on the shelf ─────────
-- Apple and Berry are pods; Puff is a device. Everything sold on credit (nothing collected yet: the fund is exact).
insert into public.categories (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Test Pods'),
                                                ('c1000000-0000-4000-8000-000000000002', 'Test Device');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Apple', 30000),
  ('c2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Berry', 30000),
  ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000002', 'Test Device', 'Puff', 35000);
\set pl_apple '{"p": "c2000000-0000-4000-8000-000000000001"'
\set pl_berry '{"p": "c2000000-0000-4000-8000-000000000002"'
\set pl_puff '{"p": "c2000000-0000-4000-8000-000000000003"'
-- Batch 1 (no order day) came 30 days ago at 10:00; 10 pods sold, the last 25 days ago at 12:00 (life 5 d 2 h).
select pg_temp.p1_batch(1, null, pg_temp.p1_at(30, '10:00'), pg_temp.p1_at(30, '10:00'), 10000,
  format('[%s, "qty": 5, "cost": 15000}, %s, "qty": 5, "cost": 15000}]', :'pl_apple', :'pl_berry')::jsonb) as pl_b1 \gset
select pg_temp.p1_sell(pg_temp.p1_at(29, '12:00'), 'Buyer 01', format('[%s, "qty": 2}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(27, '12:00'), 'Buyer 02', format('[%s, "qty": 3}]', :'pl_berry')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(25, '12:00'), 'Buyer 03', format('[%s, "qty": 3}, %s, "qty": 2}]', :'pl_apple', :'pl_berry')::jsonb) as pl_x \gset
-- Batch 2 (no order day) 20 days ago at 10:00; 8 pods, the last 17 days ago at 12:00 (life 3 d 2 h); two new buyers.
select pg_temp.p1_batch(2, null, pg_temp.p1_at(20, '10:00'), pg_temp.p1_at(20, '10:00'), 12000,
  format('[%s, "qty": 4, "cost": 15000}, %s, "qty": 4, "cost": 15000}]', :'pl_apple', :'pl_berry')::jsonb) as pl_b2 \gset
select pg_temp.p1_sell(pg_temp.p1_at(19, '12:00'), 'Buyer 04', format('[%s, "qty": 4}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(17, '12:00'), 'Buyer 05', format('[%s, "qty": 4}]', :'pl_berry')::jsonb) as pl_x \gset
-- Batch 3 ordered 10 days ago (entered then), came 3 days ago at 10:00 (7 days): 4 Apple, 6 Berry, 4 Puff.
select pg_temp.p1_batch(3, public.manila_today() - 10, pg_temp.p1_at(3, '10:00'), pg_temp.p1_at(10, '10:00'), 15000,
  format('[%s, "qty": 4, "cost": 15000}, %s, "qty": 6, "cost": 15000}, %s, "qty": 4, "cost": 20000}]',
         :'pl_apple', :'pl_berry', :'pl_puff')::jsonb) as pl_b3 \gset
-- First burst 10:30, 11:00, 11:45 (gaps under an hour: 4 pods, 1 Puff); then a day apart. Apple sells out.
select pg_temp.p1_sell(pg_temp.p1_at(3, '10:30'), 'Zed Buyer', format('[%s, "qty": 1}, %s, "qty": 1}]', :'pl_apple', :'pl_puff')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(3, '11:00'), 'Buyer 06', format('[%s, "qty": 2}]', :'pl_berry')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(3, '11:45'), 'Buyer 07', format('[%s, "qty": 1}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(2, '12:00'), 'Buyer 08', format('[%s, "qty": 1}, %s, "qty": 1}]', :'pl_berry', :'pl_puff')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(1, '12:00'), 'Buyer 09', format('[%s, "qty": 2}, %s, "qty": 1}]', :'pl_apple', :'pl_puff')::jsonb) as pl_x \gset

select public.batch_plan_at(:'pl_at') as pl \gset
select pg_temp.check('plan: the current batch is Batch 3, 2.58 days on the shelf; 3 pods and 1 device on hand',
  (:'pl'::jsonb -> 'current_batch' ->> 'batch_no')::int = 3 and (:'pl'::jsonb -> 'current_batch' ->> 'days_on_shelf')::numeric = 2.58
  and :'pl'::jsonb -> 'on_hand' = '{"pods": 3, "devices": 1}'::jsonb);
-- μ = 18 pods ÷ (61/12 + 37/12 days); W = least(13.92 empty days × μ, 4 pods in the burst) = 4;
-- pace = (7 − 4 + 7μ) ÷ (31/12 + 7) = 1.923
select pg_temp.check('plan: earlier batches'' pace μ = 18 ÷ 8.17 days = 2.204; buyers who waited W = 4 (the first burst''s pods)',
  (:'pl'::jsonb -> 'pace' ->> 'pods_history')::numeric = round(18 / (98 / 12.0), 3)
  and (:'pl'::jsonb -> 'pace' ->> 'waiting_buyers')::numeric = 4 and not (:'pl'::jsonb -> 'pace' ->> 'guess')::boolean);
select pg_temp.check('plan: pods'' steady pace (7 − W + 7μ) ÷ (t + 7) = 1.923 a day',
  (:'pl'::jsonb -> 'pace' ->> 'pods')::numeric = round((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7), 3));
-- ν = 2 new buyers ÷ 37/12 days; devices after the burst 2 in 2 d 12 h 15 m: (2 + 7ν) ÷ (t + 7) = 0.688
select pg_temp.check('plan: devices'' pace leans on new buyers a day in Batch 2 (ν = 0.649): (2 + 7ν) ÷ (2.51 + 7) = 0.688',
  (:'pl'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric = round(2 / (37 / 12.0), 3)
  and (:'pl'::jsonb -> 'pace' ->> 'devices')::numeric = round((2 + 7 * 2 / (37 / 12.0)) / (2 + 12.25 / 24 + 7), 3));
select pg_temp.check('plan: one measured 7-day delivery: L 7, spread 1.75, triangle 5-7-10; rhythm 10 days',
  :'pl'::jsonb -> 'delivery' = '{"lead_days": 7.00, "lead_sd": 1.75, "lo_days": 5.00, "hi_days": 10.00, "measured": 1, "guess": false, "rhythm_days": 10.00}'::jsonb);
select pg_temp.check('plan: pods last 3 ÷ 1.923 days: empty then, order-by 7 days before (passed: red); the target is Batch 4',
  abs(extract(epoch from (:'pl'::jsonb ->> 'empty_at')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (3 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)))))) < 1
  and abs(extract(epoch from (:'pl'::jsonb -> 'target' ->> 'order_by')::timestamptz
                         - ((:'pl'::jsonb ->> 'empty_at')::timestamptz - interval '7 days'))) < 1
  and :'pl'::jsonb -> 'target' ->> 'order_by_status' = 'red' and (:'pl'::jsonb -> 'target' ->> 'batch_no')::int = 4);
select pg_temp.check('plan: fees follow the line of fees against pieces (10, 8, 14 pieces: ₱58.57 + ₱6.07 a piece)',
  (:'pl'::jsonb -> 'order' ->> 'fee_fixed_cents')::int = 5857 and (:'pl'::jsonb -> 'order' ->> 'fee_per_piece_cents')::int = 607);
select pg_temp.check('plan: switch not met: 2 of 7 sold out, 1 of 5 deliveries, 0 of 4 order gaps; plan per batch until Batch 7',
  :'pl'::jsonb -> 'rule' ->> 'kind' = 'per_batch' and not (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'met')::boolean
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'sold_out_batches')::int = 2
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'measured_deliveries')::int = 1
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'order_gaps')::int = 0
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'spread_pct') is not null
  and position('Batch 7' in :'pl'::jsonb -> 'rule' ->> 'reason') > 0);
-- Nothing collected and nothing in the fund: the cap is ₱0.
select pg_temp.check('plan: with ₱0 in the fund the plan orders nothing and says the money capped it',
  (:'pl'::jsonb -> 'money' ->> 'cap_cents')::int = 0 and (:'pl'::jsonb -> 'order' ->> 'pieces')::int = 0
  and (:'pl'::jsonb -> 'order' ->> 'capped')::boolean and (:'pl'::jsonb -> 'need' ->> 'pieces')::numeric > 0);
select pg_temp.check('plan: names no buyer', position('Zed' in :'pl') = 0 and position('customer_name' in :'pl') = 0
  and position('Buyer 0' in :'pl') = 0);

-- Capital in the fund: never over the cap.
begin;
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (100000, public.manila_today(), :'pl_at'::timestamptz - interval '1 hour');
select public.batch_plan_at(:'pl_at') as pl_1k \gset
rollback;
begin;
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (500000, public.manila_today(), :'pl_at'::timestamptz - interval '1 hour');
select public.batch_plan_at(:'pl_at') as pl_5k \gset
rollback;
begin;
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (5000000, public.manila_today(), :'pl_at'::timestamptz - interval '1 hour');
select public.batch_plan_at(:'pl_at') as pl_50k \gset
rollback;
select pg_temp.check('plan: never over the cap: ₱1,000 buys 5 pieces (4 pods, 1 device), ₱5,000 more, ₱50,000 all one batch needs',
  (:'pl_1k'::jsonb -> 'money' ->> 'cap_cents')::int = 100000 and (:'pl_1k'::jsonb -> 'order' ->> 'cost_cents')::int <= 100000
  and (:'pl_1k'::jsonb -> 'order' ->> 'pieces')::int = 5 and (:'pl_1k'::jsonb -> 'order' ->> 'pods')::int = 4
  and (:'pl_1k'::jsonb -> 'order' ->> 'capped')::boolean
  and (:'pl_5k'::jsonb -> 'order' ->> 'cost_cents')::int <= (:'pl_5k'::jsonb -> 'money' ->> 'cap_cents')::int
  and (:'pl_5k'::jsonb -> 'order' ->> 'pieces')::int > 5
  and (:'pl_50k'::jsonb -> 'order' ->> 'cost_cents')::int <= (:'pl_50k'::jsonb -> 'money' ->> 'cap_cents')::int
  and not (:'pl_50k'::jsonb -> 'order' ->> 'capped')::boolean
  and (:'pl_50k'::jsonb -> 'order' ->> 'pieces')::int = ceil((:'pl_50k'::jsonb -> 'need' ->> 'pieces')::numeric));
select pg_temp.check('plan: cost = goods at the cost per piece + fees(T) = ₱58.57 + ₱6.07 × T (₱1,000: 4 × ₱150 + ₱200 + ₱88.93)',
  (:'pl_1k'::jsonb -> 'order' ->> 'goods_cents')::int = 80000 and (:'pl_1k'::jsonb -> 'order' ->> 'fees_cents')::int = 8893
  and (:'pl_1k'::jsonb -> 'order' ->> 'cost_cents')::int = 88893);
select pg_temp.check('plan: pods = round(pieces × pods needed ÷ pieces needed), the rest devices',
  (:'pl_50k'::jsonb -> 'order' ->> 'pods')::int
    = round((:'pl_50k'::jsonb -> 'order' ->> 'pieces')::int * (:'pl_50k'::jsonb -> 'need' ->> 'pods')::numeric
            / (:'pl_50k'::jsonb -> 'need' ->> 'pieces')::numeric)
  and (:'pl_50k'::jsonb -> 'order' ->> 'devices')::int
    = (:'pl_50k'::jsonb -> 'order' ->> 'pieces')::int - (:'pl_50k'::jsonb -> 'order' ->> 'pods')::int);
select pg_temp.check('plan: the flavours add up to the pods ordered, none below 0; Apple (fastest, sold out) gets the most',
  (select sum((i ->> 'qty')::int) filter (where i ->> 'kind' = 'pod') = (:'pl_50k'::jsonb -> 'order' ->> 'pods')::int
          and sum((i ->> 'qty')::int) filter (where i ->> 'kind' = 'device') = (:'pl_50k'::jsonb -> 'order' ->> 'devices')::int
          and bool_and((i ->> 'qty')::int >= 0)
          and max((i ->> 'qty')::int) filter (where i ->> 'product' = 'Apple')
              > max((i ->> 'qty')::int) filter (where i ->> 'product' = 'Berry')
     from jsonb_array_elements(:'pl_50k'::jsonb -> 'items') i));
select pg_temp.check('plan: P(short) is worked out at the order''s cost (₱0 when the fund is sure to cover it)',
  (:'pl_50k'::jsonb -> 'money' ->> 'p_short')::numeric = 0 and (:'pl_50k'::jsonb -> 'money' ->> 'p20_cents')::int = 5000000);

-- Before Batch 3 came (5 days ago): nothing measured yet, Batch 3 on the way, Batch 2 the current one.
select public.batch_plan_at(pg_temp.p1_at(5, '00:00')) as pl_early \gset
select pg_temp.check('plan: with no delivery measured, L is the 7-day starting guess; Batch 3 is on the way, Batch 2 is current',
  (:'pl_early'::jsonb -> 'delivery' ->> 'lead_days')::numeric = 7 and (:'pl_early'::jsonb -> 'delivery' ->> 'guess')::boolean
  and (:'pl_early'::jsonb -> 'delivery' ->> 'measured')::int = 0
  and (:'pl_early'::jsonb -> 'current_batch' ->> 'batch_no')::int = 2
  and (:'pl_early'::jsonb -> 'on_the_way' -> 0 ->> 'batch_no')::int = 3
  and (:'pl_early'::jsonb -> 'on_the_way' -> 0 ->> 'pods')::int = 10
  and (:'pl_early'::jsonb -> 'target' ->> 'batch_no')::int = 4);
-- Batch 2's pods ran out 17 days ago at 12:00: μ = 10 ÷ 61/12; W = least(4.92 days × μ, 4) = 4; (8 − 4 + 7μ) ÷ (37/12 + 7)
select pg_temp.check('plan: a sold-out batch''s days on the shelf end when its pods ran out',
  (:'pl_early'::jsonb -> 'current_batch' ->> 'days_on_shelf')::numeric = round(37 / 12.0, 2)
  and (:'pl_early'::jsonb -> 'pace' ->> 'pods')::numeric = round((8 - 4 + 7 * 10 / (61 / 12.0)) / (37 / 12.0 + 7), 3));
select public.batch_plan_at(pg_temp.p1_at(25, '00:00')) as pl_first \gset
select pg_temp.check('plan: with one batch the fees are the last batch''s fees; its pace is a starting guess',
  (:'pl_first'::jsonb -> 'order' ->> 'fee_fixed_cents')::int = 10000 and (:'pl_first'::jsonb -> 'order' ->> 'fee_per_piece_cents')::int = 0
  and (:'pl_first'::jsonb -> 'pace' ->> 'guess')::boolean and :'pl_first'::jsonb -> 'pace' -> 'pods_history' = 'null'::jsonb);

-- The order rhythm stays between 7 and 30 days.
begin;
update public.stock_batches set received_on = public.manila_today() - 16 where batch_no = 1;
update public.stock_batches set received_on = public.manila_today() - 13 where batch_no = 2;
select (public.batch_plan_at(:'pl_at') -> 'delivery' ->> 'rhythm_days')::numeric as pl_r3 \gset
update public.stock_batches set received_on = public.manila_today() - 90 where batch_no = 1;
update public.stock_batches set received_on = public.manila_today() - 50 where batch_no = 2;
select (public.batch_plan_at(:'pl_at') -> 'delivery' ->> 'rhythm_days')::numeric as pl_r40 \gset
rollback;
select pg_temp.check('plan: order days 3 apart → rhythm 7 days; 40 apart → 30 days', :pl_r3 = 7 and :pl_r40 = 30);

-- Batch 4 ordered 9 days ago (entered then), on the way, ₱500 paid: the plan is for Batch 5.
begin;
select pg_temp.p1_batch(4, public.manila_today() - 9, null, pg_temp.p1_at(9, '09:00'), 5000,
  format('[%s, "qty": 6, "cost": 15000}, %s, "qty": 6, "cost": 15000}, %s, "qty": 2, "cost": 20000}]',
         :'pl_apple', :'pl_berry', :'pl_puff')::jsonb) as pl_b4 \gset
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
values (:'pl_b4', 50000, public.manila_today() - 9, 'company', pg_temp.p1_at(9, '09:00'));
select public.batch_plan_at(:'pl_at') as pl_otw \gset
rollback;
select pg_temp.check('plan: a batch on the way: due 7 days after it was ordered, 1.63 days past due, ₱1,750 still owed',
  (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'batch_no')::int = 4 and (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'pods')::int = 12
  and (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'devices')::int = 2
  and (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'due_at')::timestamptz = pg_temp.p1_at(2, '09:00')
  and (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'days_past_due')::numeric = 1.63
  and (:'pl_otw'::jsonb -> 'on_the_way' -> 0 ->> 'owed_cents')::int = 175000
  and (:'pl_otw'::jsonb -> 'money' ->> 'due_first_cents')::int = 175000);
select pg_temp.check('plan: with Batch 4 on the way the target is Batch 5, order-by = now + (3 + 12 pods) ÷ pace − L',
  (:'pl_otw'::jsonb -> 'target' ->> 'batch_no')::int = 5
  and abs(extract(epoch from (:'pl_otw'::jsonb -> 'target' ->> 'order_by')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (15 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)) - 7)))) < 1
  and abs(extract(epoch from (:'pl_otw'::jsonb ->> 'empty_at')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (15 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)))))) < 1);
select pg_temp.check('plan: the BatchPlan keys, exactly (lib/batch-plan.ts)',
  pg_temp.p1_keys(:'pl_otw'::jsonb) = 'current_batch,delivery,empty_at,items,money,need,next,on_hand,on_the_way,order,pace,rule,run_at,target,today'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'rule') = 'kind,reason,switch'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'rule' -> 'switch') = 'about,measured_deliveries,met,need_deliveries,need_gaps,need_sold_out,need_spread_pct,order_gaps,sold_out_batches,spread_pct'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'current_batch') = 'arrived_at,batch_id,batch_no,days_on_shelf'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'pace') = 'devices,guess,new_buyers_a_day,pods,pods_history,waiting_buyers'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'delivery') = 'guess,hi_days,lead_days,lead_sd,lo_days,measured,rhythm_days'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'on_hand') = 'devices,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'on_the_way' -> 0) = 'batch_id,batch_no,cost_cents,days_past_due,devices,due_at,ordered_on,owed_cents,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'target') = 'arrives_about,batch_no,order_by,order_by_status'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'need') = 'cost_cents,devices,pieces,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'money') = 'cap_cents,due_first_cents,mean_cents,p20_cents,p5_cents,p_short,pickup_from,pickup_to'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'order') = 'capped,cost_cents,devices,fee_fixed_cents,fee_per_piece_cents,fees_cents,goods_cents,pieces,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'items' -> 0) = 'kind,line,on_hand,product,product_id,qty,unit_cost_cents'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'next') = 'both_paid_by,both_paid_p,order_by'
  and pg_temp.p1_keys(:'pl'::jsonb) = pg_temp.p1_keys(:'pl_otw'::jsonb));
