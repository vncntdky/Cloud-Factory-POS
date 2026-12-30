-- plan checks (M2: the per-batch plan, batch_plan(); 25 Dec: the order-by day keeps a spare). Owner: package P1.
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
-- A range box as "pods+devices=cost cents".
create function pg_temp.rbox(b jsonb) returns text language sql as $$
  select format('%s+%s=%s', b ->> 'pods', b ->> 'devices', b ->> 'cost_cents')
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
  and not has_function_privilege('authenticated', 'public.batch_plan_at(timestamptz, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.plan_sale_lines_at(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.plan_split_at(timestamptz, uuid, timestamptz, text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_range_at(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_range_bounds(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_range_pods(bigint, bigint, bigint, bigint, bigint)', 'execute')
  and not has_function_privilege('anon', 'public.batch_range_at(jsonb)', 'execute')
  and not exists (select 1
                    from (values ('public.pod_days_at(timestamptz)'),
                                 ('public.pods_gone_by(numeric, float8, float8, float8, int)'),
                                 ('public.pods_out_first(numeric, float8, float8, float8, int, float8, float8, float8)'),
                                 ('public.pods_empty_days(numeric, float8, float8, int, float8, float8, float8)'),
                                 ('public.pods_order_by(numeric, float8, float8, int, float8, float8, float8)'),
                                 ('public.pods_order_at(float8, float8, int, float8, float8, float8)'),
                                 ('public.plan_batches(timestamptz, timestamptz, text)'),
                                 ('public.first_burst_end(timestamptz, timestamptz)')) f(sig)
                   cross join (values ('anon'), ('authenticated')) r(role)
                   where has_function_privilege(r.role, f.sig, 'execute')));

-- ───────── An empty shop ─────────
select public.batch_plan_at(now()) as pl \gset
select pg_temp.check('plan: an empty shop has no current batch and no range, orders nothing and says why',
  :'pl'::jsonb -> 'current_batch' = 'null'::jsonb and (:'pl'::jsonb -> 'order' ->> 'pieces')::int = 0
  and :'pl'::jsonb -> 'range' = 'null'::jsonb and :'pl'::jsonb -> 'need' = '{"pods": 0, "devices": 0, "pieces": 0, "cost_cents": 0}'::jsonb
  and :'pl'::jsonb -> 'rule' ->> 'reason' = 'No batch has come in yet, so there is nothing to plan from.'
  and :'pl'::jsonb -> 'items' = '[]'::jsonb and (:'pl'::jsonb -> 'target' ->> 'batch_no')::int = 1);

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
-- Batch 2 sold for 37/12 days only, so Batch 1's 61/12 count too (25 Dec: until they lasted 5 days together; was 0.649 over
-- Batch 2 alone, and a pace of 0.688): ν = 5 new buyers ÷ 98/12 days; devices after the burst 2 in 2 d 12 h 15 m:
-- (2 + 7ν) ÷ (t + 7) = 0.661
select pg_temp.check('plan: devices'' pace leans on new buyers a day in Batches 1 and 2 (ν = 0.612): (2 + 7ν) ÷ (2.51 + 7) = 0.661',
  (:'pl'::jsonb -> 'pace' ->> 'new_buyers_a_day')::numeric = round(5 / (98 / 12.0), 3)
  and (:'pl'::jsonb -> 'pace' ->> 'devices')::numeric = round((2 + 7 * 5 / (98 / 12.0)) / (2 + 12.25 / 24 + 7), 3));
select pg_temp.check('plan: one measured 7-day delivery: L 7, spread 1.75, triangle 5-7-10; rhythm 10 days',
  :'pl'::jsonb -> 'delivery' = '{"lead_days": 7.00, "lead_sd": 1.75, "lo_days": 5.00, "hi_days": 10.00, "measured": 1, "guess": false, "rhythm_days": 10.00}'::jsonb);
-- The spare (25 Dec). Ten full days began with pods on the shelf: 29 to 25 days ago (Batch 1: 2, 0, 3, 0, 5 pods sold), 19
-- to 17 (Batch 2: 4, 0, 4) and the last two (Batch 3: 1, 2). Average 2.1, variance 3.43: they swing 1.63 times what pure
-- luck gives. The order-by days below are worked out apart from the database: fixtures/spare_20261225.py, cases().
create function pg_temp.p1_days(t text) returns numeric language sql stable as $$
  select extract(epoch from t::timestamptz - pg_temp.p1_at(0, '00:00')) / 86400
$$;
-- was "order-by 7 days before": that is the average day now (average_by), and the order-by keeps the spare before it
select pg_temp.check('plan: pods last 3 ÷ 1.923 days: empty then, on average ordered 7 days before; the order-by day keeps a spare: 7.51 days ago (passed: red); the target is Batch 4',
  abs(extract(epoch from (:'pl'::jsonb ->> 'empty_at')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (3 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)))))) < 1
  and abs(extract(epoch from (:'pl'::jsonb -> 'target' ->> 'average_by')::timestamptz
                         - ((:'pl'::jsonb ->> 'empty_at')::timestamptz - interval '7 days'))) < 1
  and abs(pg_temp.p1_days(:'pl'::jsonb -> 'target' ->> 'order_by') + 7.5124) < 0.001
  and :'pl'::jsonb -> 'target' ->> 'order_by_status' = 'red' and (:'pl'::jsonb -> 'target' ->> 'batch_no')::int = 4);
select pg_temp.check('plan: ten full days began with pods, which swing 1.63 times what pure luck gives (3.43 ÷ 2.1); order when 24 pods are left; ordered now, the 3 pods run out first 99.1% of the time',
  (:'pl'::jsonb -> 'pace' ->> 'days_seen')::int = 10 and (:'pl'::jsonb -> 'pace' ->> 'swing')::numeric = 1.63
  and (:'pl'::jsonb -> 'target' ->> 'order_at_pods')::int = 24 and abs((:'pl'::jsonb -> 'target' ->> 'out_first_now')::numeric - 0.9914) <= 0.0001);
select pg_temp.check('plan: fees follow the line of fees against pieces (10, 8, 14 pieces: ₱58.57 + ₱6.07 a piece)',
  (:'pl'::jsonb -> 'order' ->> 'fee_fixed_cents')::int = 5857 and (:'pl'::jsonb -> 'order' ->> 'fee_per_piece_cents')::int = 607);
select pg_temp.check('plan: switch not met: 2 of 7 sold out, 1 of 5 deliveries, 0 of 4 order gaps; plan per batch until Batch 7',
  :'pl'::jsonb -> 'rule' ->> 'kind' = 'per_batch' and not (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'met')::boolean
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'sold_out_batches')::int = 2
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'measured_deliveries')::int = 1
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'order_gaps')::int = 0
  and (:'pl'::jsonb -> 'rule' -> 'switch' ->> 'spread_pct') is not null
  and position('Batch 7' in :'pl'::jsonb -> 'rule' ->> 'reason') > 0);
-- The range for Batch 4 (RANGE.md R1-R8): the order-by has passed, so it is ordered now and arrives in 7 days. Pods:
-- 3 − 7 × 1.923 = −10.46, so 10.46 pod buyers wait and nothing is left; the Puff runs out (1 − 7 × 0.661 < 0).
-- Need = 1.923 × 10 + 10.46 + 1.645 √(17 × 1.923 × 2.76 + 1.923² × 1.75²) = 46.27 pods (lump 69 ÷ 25 = 2.76);
-- 0.661 × 10 + 1.645 √(17 × 0.661 + 0.661² × 1.75²) = 12.44 devices: the box 47 + 13 = 60 (D2: was 46.27 + 12.84).
-- Minimum = the bridge 1.923 × 7 + 10.46 = 23.92 → 24 pods, 0.661 × 7 = 4.63 → 5 devices: 29 pieces, 24 × ₱150 + 5 × ₱200
-- + ₱58.57 + ₱6.07 × 29 = ₱4,834.64. Fee floor ⌈₱58.57 ÷ (10% × ₱150 − ₱6.07)⌉ = 7 (the profit a piece is ₱150 for both).
select pg_temp.check('plan: what one batch needs is a box, each kind rounded up: 46.27 + 12.44 → 47 + 13 = 60 pieces, ₱10,072.86 (RANGE.md D2)',
  :'pl'::jsonb -> 'need' = '{"pods": 47, "devices": 13, "pieces": 60, "cost_cents": 1007286}'::jsonb
  and (:'pl'::jsonb -> 'range' -> 'exact') = '{"waiting_pods": 10.46, "left_pods": 0, "left_devices": 0, "bridge_pods": 23.92, "bridge_devices": 4.63, "need_pods": 46.27, "need_devices": 12.44}'::jsonb);
select pg_temp.check('plan: the range for Batch 4: Minimum 24 + 5 = ₱4,834.64 (the bridge), Maximum = the need 47 + 13 = ₱10,072.86; fee floor 7 pieces; ordered now, arrives in 7 days',
  pg_temp.rbox(:'pl'::jsonb -> 'range' -> 'min') = '24+5=483464' and pg_temp.rbox(:'pl'::jsonb -> 'range' -> 'max') = '47+13=1007286'
  and (:'pl'::jsonb -> 'range' ->> 'fee_floor_pieces')::int = 7 and (:'pl'::jsonb -> 'range' ->> 'gap_days')::numeric = 7
  and (:'pl'::jsonb -> 'range' ->> 'order_at')::timestamptz = :'pl_at'::timestamptz
  and (:'pl'::jsonb -> 'range' ->> 'arrives_about')::timestamptz = :'pl_at'::timestamptz + interval '7 days'
  and (:'pl'::jsonb -> 'range' ->> 'arrives_about') = (:'pl'::jsonb -> 'target' ->> 'arrives_about'));
-- Nothing collected and nothing in the fund: the cap is ₱0.
select pg_temp.check('plan: with ₱0 in the fund the plan orders nothing: short, the money capped it; owner money for the Minimum is all of it, needed every time',
  (:'pl'::jsonb -> 'money' ->> 'cap_cents')::int = 0 and (:'pl'::jsonb -> 'order' ->> 'pieces')::int = 0
  and (:'pl'::jsonb -> 'order' ->> 'capped')::boolean and (:'pl'::jsonb -> 'need' ->> 'pieces')::int = 60
  and :'pl'::jsonb -> 'range' ->> 'status' = 'short' and :'pl'::jsonb -> 'range' ->> 'rag' = 'red'
  and :'pl'::jsonb -> 'range' -> 'reasons' = '["fund_below_min"]'::jsonb
  and :'pl'::jsonb -> 'range' -> 'top_up' = '{"p_needed": 1, "cover_80_cents": 483464, "cover_95_cents": 483464, "mean_if_needed_cents": 483464}'::jsonb
  and :'pl'::jsonb -> 'range' -> 'devices_out_since' = 'null'::jsonb
  and pg_temp.order_is_suggested(:'pl'::jsonb)
  and pg_temp.range_problems(:'pl'::jsonb -> 'range', 0, 15000, 20000, 41000 / 7.0, 4250 / 7.0) = '');
select pg_temp.check('plan: names no buyer (as typed or as the buyer key, any case)',
  exists (select 1 from public.sales where nullif(btrim(customer_name), '') is not null)
  and not pg_temp.has_buyer(:'pl') and position('customer_name' in :'pl') = 0);
-- When P20 can't be worked out (a stand-in fund_odds with no money figures, rolled back), the plan says why instead of a
-- "short" range against a cap of ₱0 (review R1-6: greatest(0, null) is 0, so that reason could never show)
begin;
create or replace function public.fund_odds(p_basis jsonb, p jsonb) returns jsonb language sql stable set search_path = '' as $$
  select '{"mean_cents": null, "p5_cents": null, "p20_cents": null, "p50_cents": null, "p_short": null, "e_short_cents": null,
           "pickup_from": null, "pickup_to": null, "mix_v": [], "mix_w": []}'::jsonb $$;
select public.batch_plan_at(:'pl_at') as pl_nop20 \gset
rollback;
select pg_temp.check('plan: with no P20 the money on pick-up is unknown (not ₱0): no range, and the plan says so',
  :'pl'::jsonb -> 'range' <> 'null'::jsonb
  and :'pl_nop20'::jsonb -> 'range' = 'null'::jsonb and :'pl_nop20'::jsonb -> 'money' -> 'cap_cents' = 'null'::jsonb
  and :'pl_nop20'::jsonb -> 'rule' ->> 'reason' = 'The money on pick-up can''t be worked out yet.'
  and (:'pl_nop20'::jsonb -> 'order' ->> 'pieces')::int = 0
  and (select prosrc from pg_proc where oid = 'public.fund_odds(jsonb, jsonb)'::regprocedure) like '%fund_odds_week%');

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
select pg_temp.check('plan: never over the cap: ₱1,000 buys 5 pieces (4 pods, 1 device), ₱5,000 30, ₱50,000 the Maximum, all one batch needs (60 pieces)',
  (:'pl_1k'::jsonb -> 'money' ->> 'cap_cents')::int = 100000 and (:'pl_1k'::jsonb -> 'order' ->> 'cost_cents')::int <= 100000
  and (:'pl_1k'::jsonb -> 'order' ->> 'pieces')::int = 5 and (:'pl_1k'::jsonb -> 'order' ->> 'pods')::int = 4
  and (:'pl_1k'::jsonb -> 'order' ->> 'capped')::boolean
  and (:'pl_5k'::jsonb -> 'order' ->> 'cost_cents')::int <= (:'pl_5k'::jsonb -> 'money' ->> 'cap_cents')::int
  and (:'pl_5k'::jsonb -> 'order' ->> 'pieces')::int = 30
  and (:'pl_50k'::jsonb -> 'order' ->> 'cost_cents')::int <= (:'pl_50k'::jsonb -> 'money' ->> 'cap_cents')::int
  and not (:'pl_50k'::jsonb -> 'order' ->> 'capped')::boolean
  -- was: = ceil(need.pieces); the need is now the box itself (RANGE.md D2)
  and (:'pl_50k'::jsonb -> 'order' ->> 'pieces')::int = (:'pl_50k'::jsonb -> 'need' ->> 'pieces')::int);
select pg_temp.check('plan: cost = goods at the cost per piece + fees(T) = ₱58.57 + ₱6.07 × T (₱1,000: 4 × ₱150 + ₱200 + ₱88.93)',
  (:'pl_1k'::jsonb -> 'order' ->> 'goods_cents')::int = 80000 and (:'pl_1k'::jsonb -> 'order' ->> 'fees_cents')::int = 8893
  and (:'pl_1k'::jsonb -> 'order' ->> 'cost_cents')::int = 88893);
-- was: "pods = round(pieces × pods needed ÷ pieces needed)". RANGE.md D3: the order walks the range's path: up to the
-- Minimum in its shape (5 pieces: round(5 × 24 ÷ 29) = 4 pods), above it each kind from its Minimum towards its Maximum
-- (30 pieces: 24 + round(1 × 23 ÷ 31) = 25 pods, 5 devices; 31 would be 25 + 6 = ₱5,196.79, over the ₱5,000).
-- With the spare (25 Dec) the batch after 25 pods is due 3.87 days on, before these come: next_before_arrival (it was none)
select pg_temp.check('plan: the order is the range''s suggestion along its path: ₱1,000 → 4 + 1 (short), ₱5,000 → 25 + 5 = ₱4,990.71 (between, the batch after due before it arrives), ₱50,000 → the Maximum 47 + 13 (at_max)',
  pg_temp.rbox(:'pl_1k'::jsonb -> 'range' -> 'suggested') = '4+1=88893' and :'pl_1k'::jsonb -> 'range' ->> 'status' = 'short'
  and :'pl_1k'::jsonb -> 'range' -> 'reasons' = '["fund_below_min", "next_before_arrival"]'::jsonb
  and pg_temp.rbox(:'pl_5k'::jsonb -> 'range' -> 'suggested') = '25+5=499071' and :'pl_5k'::jsonb -> 'range' ->> 'status' = 'between'
  and :'pl_5k'::jsonb -> 'range' -> 'reasons' = '["next_before_arrival"]'::jsonb and :'pl_5k'::jsonb -> 'range' ->> 'rag' = 'green'
  and abs(pg_temp.p1_days(:'pl_5k'::jsonb -> 'range' -> 'suggested' ->> 'next_order_by') - 3.8666) < 0.001
  and pg_temp.rbox(:'pl_50k'::jsonb -> 'range' -> 'suggested') = '47+13=1007286' and :'pl_50k'::jsonb -> 'range' ->> 'status' = 'at_max'
  and pg_temp.order_is_suggested(:'pl_1k'::jsonb) and pg_temp.order_is_suggested(:'pl_5k'::jsonb)
  and pg_temp.order_is_suggested(:'pl_50k'::jsonb)
  and pg_temp.range_problems(:'pl_1k'::jsonb -> 'range', 100000, 15000, 20000, 41000 / 7.0, 4250 / 7.0) = ''
  and pg_temp.range_problems(:'pl_5k'::jsonb -> 'range', 500000, 15000, 20000, 41000 / 7.0, 4250 / 7.0) = ''
  and pg_temp.range_problems(:'pl_50k'::jsonb -> 'range', 5000000, 15000, 20000, 41000 / 7.0, 4250 / 7.0) = '');
-- RANGE.md D4: the batch after this one is due when the pods ordered run out, less the delivery, never before this
-- order: ₱1,000's 4 pods don't cover the 10.46 buyers waiting, so it is due now; the Maximum's 47 last
-- (47 − 10.46) ÷ 1.923 = 19.0 days after it arrives. (25 Dec) Its batch after keeps the spare: due 12.03 days on, not 19.0.
select pg_temp.check('plan: next.order_by is the suggestion''s next order-by: now for ₱1,000 (4 pods for 10.46 waiting), 12.03 days on for the Maximum, whose pods last 19.0 days',
  (:'pl_1k'::jsonb -> 'next' ->> 'order_by') = (:'pl_1k'::jsonb -> 'range' -> 'suggested' ->> 'next_order_by')
  and (:'pl_1k'::jsonb -> 'next' ->> 'order_by')::timestamptz = :'pl_at'::timestamptz
  and (:'pl_1k'::jsonb -> 'range' -> 'suggested' ->> 'pods_last_days')::numeric = 0
  and (:'pl_50k'::jsonb -> 'next' ->> 'order_by') = (:'pl_50k'::jsonb -> 'range' -> 'suggested' ->> 'next_order_by')
  and (:'pl_50k'::jsonb -> 'range' -> 'suggested' ->> 'pods_last_days')::numeric = 19.0
  and abs(pg_temp.p1_days(:'pl_50k'::jsonb -> 'next' ->> 'order_by') - 12.0334) < 0.001);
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
-- was "order-by = now + (3 + 12 pods) ÷ pace − L" (0.80 days on, Watch): the average day now
select pg_temp.check('plan: with Batch 4 on the way the target is Batch 5: on average now + (3 + 12 pods) ÷ pace − L, with the spare 3.13 days ago (red); ordered now, the 15 pods run out first 42% of the time',
  (:'pl_otw'::jsonb -> 'target' ->> 'batch_no')::int = 5
  and abs(extract(epoch from (:'pl_otw'::jsonb -> 'target' ->> 'average_by')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (15 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)) - 7)))) < 1
  and abs(pg_temp.p1_days(:'pl_otw'::jsonb -> 'target' ->> 'order_by') + 3.1334) < 0.001
  and :'pl_otw'::jsonb -> 'target' ->> 'order_by_status' = 'red' and (:'pl_otw'::jsonb -> 'target' ->> 'order_at_pods')::int = 24
  and abs((:'pl_otw'::jsonb -> 'target' ->> 'out_first_now')::numeric - 0.4225) <= 0.0001
  and abs(extract(epoch from (:'pl_otw'::jsonb ->> 'empty_at')::timestamptz
                         - (:'pl_at'::timestamptz + interval '1 day' * (15 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)))))) < 1);
select pg_temp.check('plan: the BatchPlan keys, exactly (lib/batch-plan.ts; "range" added: RANGE.md section 2)',
  pg_temp.p1_keys(:'pl_otw'::jsonb) = 'current_batch,delivery,empty_at,items,money,need,next,on_hand,on_the_way,order,pace,range,rule,run_at,target,today'
  and pg_temp.range_problems(:'pl_otw'::jsonb -> 'range', (:'pl_otw'::jsonb -> 'money' ->> 'cap_cents')::numeric,
                             15000, 20000, 41000 / 7.0, 4250 / 7.0) = ''
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'rule') = 'kind,reason,switch'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'rule' -> 'switch') = 'about,measured_deliveries,met,need_deliveries,need_gaps,need_sold_out,need_spread_pct,order_gaps,sold_out_batches,spread_pct'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'current_batch') = 'arrived_at,batch_id,batch_no,days_on_shelf'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'pace') = 'days_seen,devices,guess,new_buyers_a_day,pods,pods_history,swing,waiting_buyers'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'delivery') = 'guess,hi_days,lead_days,lead_sd,lo_days,measured,rhythm_days'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'on_hand') = 'devices,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'on_the_way' -> 0) = 'batch_id,batch_no,cost_cents,days_past_due,devices,due_at,ordered_on,owed_cents,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'target') = 'arrives_about,average_by,batch_no,order_at_pods,order_by,order_by_status,out_first_now'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'need') = 'cost_cents,devices,pieces,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'money') = 'cap_cents,due_first_cents,mean_cents,p20_cents,p5_cents,p_short,pickup_from,pickup_to'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'order') = 'capped,cost_cents,devices,fee_fixed_cents,fee_per_piece_cents,fees_cents,goods_cents,pieces,pods'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'items' -> 0) = 'kind,line,on_hand,product,product_id,qty,unit_cost_cents'
  and pg_temp.p1_keys(:'pl_otw'::jsonb -> 'next') = 'both_paid_by,both_paid_p,order_by'
  and pg_temp.p1_keys(:'pl'::jsonb) = pg_temp.p1_keys(:'pl_otw'::jsonb));

-- ───────── D3: the countdown on the flavour list's own costs ─────────
-- Apple at ₱250 (Berry ₱150): the cost a pod averages ₱190 over what Batch 3 brought, but Apple, the fastest, gets most
-- of the pods. With ₱5,000 the estimate allows 24 pieces (20 + 4 at ₱190 = ₱4,804.29); the flavour list's own costs
-- bring the order down to 22 (18 + 4: Apple 11, Berry 7, Puff 4 = ₱4,600 + fees ₱192.14). The suggestion is that order.
begin;
update public.product_costs set cost_cents = 25000 where product_id = 'c2000000-0000-4000-8000-000000000001';
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (500000, public.manila_today(), :'pl_at'::timestamptz - interval '1 hour');
select public.batch_plan_at(:'pl_at') as pl_mix \gset
-- one piece more (23: 19 pods, 4 devices) at the flavour list's own costs + fees
select (select sum(x.qty * x.unit_cost_cents) from public.plan_split_at(:'pl_at', :'pl_b3', pg_temp.p1_at(3, '10:00'), 'pod', 19) x)
       + (select sum(x.qty * x.unit_cost_cents) from public.plan_split_at(:'pl_at', :'pl_b3', pg_temp.p1_at(3, '10:00'), 'device', 4) x)
       + round(41000 / 7.0 + 4250 / 7.0 * 23) as pl_mix23 \gset
rollback;
select pg_temp.check('plan: a flavour that costs more than the average: the order counts down to what the flavour list''s own costs fit (24 → 22 pieces, ₱4,792.14), and the suggestion is that order',
  pg_temp.rbox(:'pl_mix'::jsonb -> 'order') = '18+4=479214' and (:'pl_mix'::jsonb -> 'order' ->> 'goods_cents')::int = 460000
  and pg_temp.order_is_suggested(:'pl_mix'::jsonb)
  and (select sum((i ->> 'qty')::int * (i ->> 'unit_cost_cents')::int) from jsonb_array_elements(:'pl_mix'::jsonb -> 'items') i) = 460000
  and (select string_agg(format('%s %s', i ->> 'product', i ->> 'qty'), ', ' order by i ->> 'product') from jsonb_array_elements(:'pl_mix'::jsonb -> 'items') i)
      = 'Apple 11, Berry 7, Puff 4'
  and :pl_mix23 > 500000 and :'pl_mix'::jsonb -> 'range' ->> 'status' = 'short'
  and (:'pl_mix'::jsonb -> 'range' -> 'min' ->> 'cost_cents')::int > 500000
  and pg_temp.rbox(:'pl_mix'::jsonb -> 'range' -> 'min') = '24+5=579464');

-- ───────── D5: the money on pick-up is counted from the planned order, also with nothing on the way ─────────
-- 40 more Berry in Batch 3: 43 pods last 22.4 days, so Batch 4 is ordered 7.27 days from now (green; on average 15.36, the
-- order-by until 25 Dec). Its pick-up is 5 to 10 days after that order: whole days 12 to 16 (days 20 to 24 without the
-- spare; counted from now it would be days 5 to 9).
begin;
update public.products set on_hand = on_hand + 40 where id = 'c2000000-0000-4000-8000-000000000002';
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
select p.id, 'restock', 40, p.on_hand, 15000, :'pl_b3', :'pl_at'::timestamptz - interval '1 hour'
  from public.products p where p.id = 'c2000000-0000-4000-8000-000000000002';
select public.batch_plan_at(:'pl_at') as pl_ahead \gset
rollback;
select pg_temp.check('plan: with the order-by 7.27 days ahead (15.36 on average) and nothing on the way, the pick-up is counted from it: days 12 to 16, not 5 to 9 (RANGE.md D5)',
  :'pl_ahead'::jsonb -> 'on_the_way' = '[]'::jsonb and :'pl_ahead'::jsonb -> 'target' ->> 'order_by_status' = 'green'
  and abs(pg_temp.p1_days(:'pl_ahead'::jsonb -> 'target' ->> 'average_by') - (43 / ((3 + 7 * 18 / (98 / 12.0)) / (31 / 12.0 + 7)) - 7)) < 0.0001
  and abs(pg_temp.p1_days(:'pl_ahead'::jsonb -> 'target' ->> 'order_by') - 7.2723) < 0.001
  and abs((:'pl_ahead'::jsonb -> 'target' ->> 'out_first_now')::numeric - 0.0010) <= 0.0001
  and (:'pl_ahead'::jsonb -> 'money' ->> 'pickup_from')::date = public.manila_today() + 12
  and (:'pl_ahead'::jsonb -> 'money' ->> 'pickup_to')::date = public.manila_today() + 16
  and (:'pl_ahead'::jsonb -> 'range' ->> 'order_at') = (:'pl_ahead'::jsonb -> 'target' ->> 'order_by'));

-- ───────── The range itself: batch_range_at's hand-checkable cases (RANGE.md section 4) ─────────
-- Shared inputs unless a case says otherwise: now = the order moment, Tue 1 Dec 00:00; pods sell 4 a day, devices 1;
-- delivery 7 days (spread 1.5), a batch every 9 days, lumps 1; nothing on the shelf or on the way; a pod costs ₱165 (list
-- ₱340), a device ₱200 (₱350); fees ₱174 a batch + ₱2.25 a piece; the fund on pick-up ₱14,000 4 times in 5 (= the cap)
-- and ₱3,000 19 times in 20.
create function pg_temp.rt(p jsonb default '{}') returns jsonb language sql as $$
  select '{"at": "2026-12-01 00:00+08", "order_at": "2026-12-01 00:00+08", "pace_pods": 4, "pace_devices": 1,
           "lead_days": 7, "lead_sd": 1.5, "rhythm_days": 9, "lump_pods": 1, "lump_devices": 1, "on_pods": 0,
           "on_devices": 0, "on_the_way": [], "unit_pod_cents": 16500, "unit_device_cents": 20000,
           "price_pod_cents": 34000, "price_device_cents": 35000, "fee_fixed_cents": 17400, "fee_per_piece_cents": 225,
           "cap_cents": 1400000, "p20_cents": 1400000, "p5_cents": 300000}'::jsonb || p
$$;
-- days from Tue 1 Dec 00:00 (Manila) to a moment, 4 decimals
create function pg_temp.rdays(t text) returns numeric language sql as $$
  select round(extract(epoch from t::timestamptz - timestamptz '2026-12-01 00:00+08') / 86400, 4)
$$;
select public.batch_range_at(pg_temp.rt()) as rt1,
       public.batch_range_at(pg_temp.rt('{"cap_cents": 800000, "p20_cents": 800000, "mix_v": [600000, 1000000, 1500000], "mix_w": [0.25, 0.25, 0.5]}')) as rt2,
       public.batch_range_at(pg_temp.rt('{"cap_cents": 0, "p20_cents": -50000, "p5_cents": -120000}')) as rt2b,
       public.batch_range_at(pg_temp.rt('{"cap_cents": 1095575, "p20_cents": 1095575}')) as rt3,
       public.batch_range_at(pg_temp.rt('{"cap_cents": 2000000, "p20_cents": 2000000}')) as rt4,
       public.batch_range_at(pg_temp.rt('{"cap_cents": 2000000, "p20_cents": 2000000, "pace_devices": 0.03}')) as rt4b,
       public.batch_range_at(pg_temp.rt('{"pace_pods": 0.5, "pace_devices": 0.1, "on_pods": 3, "on_devices": 1, "cap_cents": 400000, "p20_cents": 400000}')) as rt5,
       public.batch_range_at(pg_temp.rt('{"pace_pods": 3, "on_pods": 4, "on_the_way": [{"pods": 30, "devices": 15, "due_at": "2026-12-06 00:00+08"}], "order_at": "2026-12-04 00:00+08", "cap_cents": 600000, "p20_cents": 600000}')) as rt6 \gset
-- R-T1: 4 × 7 = 28 pod buyers wait at the arrival; spare 1.645 √(16 × 4 + 16 × 2.25) = 16.45 → need 36 + 28 + 16.45 =
-- 80.45 → 81; devices 9 + 1.645 √(16 + 2.25) = 16.03 → 17; bridge 28 + 28 = 56 and 7; profit a piece (4 × ₱175 + ₱150) ÷ 5
-- = ₱170 → fee floor ⌈₱174 ÷ (₱17 − ₱2.25)⌉ = 12 (under the bridge).
select pg_temp.check('range R-T1: 28 pod buyers waiting; need 80.45 + 16.03 → box 81 + 17; bridge 56 + 7; fee floor 12; a 7-day gap',
  :'rt1'::jsonb -> 'exact' = '{"waiting_pods": 28, "left_pods": 0, "left_devices": 0, "bridge_pods": 56, "bridge_devices": 7, "need_pods": 80.45, "need_devices": 16.03}'::jsonb
  and (:'rt1'::jsonb ->> 'fee_floor_pieces')::int = 12 and (:'rt1'::jsonb ->> 'gap_days')::numeric = 7
  and pg_temp.rdays(:'rt1'::jsonb ->> 'order_at') = 0 and pg_temp.rdays(:'rt1'::jsonb ->> 'arrives_about') = 7);
-- 80 pieces: 56 + round(24 × 25 ÷ 35) = 68 pods, 12 devices = ₱11,220 + ₱2,400 + ₱354 = ₱13,974; 81 pieces = 69 + 12 =
-- ₱14,141.25, over the ₱14,000.
select pg_temp.check('range R-T1: Minimum 56 + 7 = ₱10,955.75; Maximum 81 + 17 = ₱17,159.50; suggested 68 + 12 = ₱13,974: between, [devices_out]; owner money for the Minimum ₱0 (4 in 5) and ₱7,955.75 (19 in 20)',
  pg_temp.rbox(:'rt1'::jsonb -> 'min') = '56+7=1095575' and pg_temp.rbox(:'rt1'::jsonb -> 'max') = '81+17=1715950'
  and pg_temp.rbox(:'rt1'::jsonb -> 'suggested') = '68+12=1397400'
  and (:'rt1'::jsonb -> 'suggested' ->> 'goods_cents')::int = 1362000 and (:'rt1'::jsonb -> 'suggested' ->> 'fees_cents')::int = 35400
  and :'rt1'::jsonb ->> 'status' = 'between' and :'rt1'::jsonb ->> 'rag' = 'green' and :'rt1'::jsonb -> 'reasons' = '["devices_out"]'::jsonb
  and :'rt1'::jsonb -> 'top_up' = '{"p_needed": 0, "cover_80_cents": 0, "cover_95_cents": 795575, "mean_if_needed_cents": null}'::jsonb);
-- The pods of each box last (P − 28) ÷ 4 days after the arrival: 7 at the Minimum (the batch after is due the day this
-- one arrives), 10 at the suggestion, 13.25 at the Maximum.
select pg_temp.check('range R-T1: the batch after is due at +7 days (the arrival) at the Minimum, +10 at the suggestion, +13.25 at the Maximum',
  pg_temp.rdays(:'rt1'::jsonb -> 'min' ->> 'next_order_by') = 7 and pg_temp.rdays(:'rt1'::jsonb -> 'suggested' ->> 'next_order_by') = 10
  and pg_temp.rdays(:'rt1'::jsonb -> 'max' ->> 'next_order_by') = 13.25
  and (:'rt1'::jsonb -> 'min' ->> 'pods_last_days')::numeric = 7 and (:'rt1'::jsonb -> 'suggested' ->> 'pods_last_days')::numeric = 10
  and (:'rt1'::jsonb -> 'max' ->> 'pods_last_days')::numeric = 13.3);
-- R-T2: 45 pieces: round(45 × 56 ÷ 63) = 40 pods, 5 devices = ₱7,875.25; 46 = 41 + 5 = ₱8,042.50 > ₱8,000. Its 40 pods
-- last (40 − 28) ÷ 4 = 3 days, so the batch after is due before this one arrives. The mixture: ₱6,000 and ₱10,000 are
-- under the Minimum's ₱10,955.75 (1 time in 2), short by ₱4,955.75 and ₱955.75: ₱2,955.75 on average when short.
select pg_temp.check('range R-T2: a ₱8,000 cap: suggested 40 + 5 = ₱7,875.25, short, [fund_below_min, next_before_arrival, devices_out]; owner money ₱2,955.75 (4 in 5), ₱7,955.75 (19 in 20), needed 1 time in 2',
  pg_temp.rbox(:'rt2'::jsonb -> 'suggested') = '40+5=787525' and :'rt2'::jsonb ->> 'status' = 'short' and :'rt2'::jsonb ->> 'rag' = 'red'
  and :'rt2'::jsonb -> 'reasons' = '["fund_below_min", "next_before_arrival", "devices_out"]'::jsonb
  and pg_temp.rdays(:'rt2'::jsonb -> 'suggested' ->> 'next_order_by') = 3
  and :'rt2'::jsonb -> 'top_up' = '{"p_needed": 0.5, "cover_80_cents": 295575, "cover_95_cents": 795575, "mean_if_needed_cents": 295575}'::jsonb);
select pg_temp.check('range R-T2 with no money (cap ₱0, P20 −₱500, P5 −₱1,200): nothing suggested, short, [fund_below_min, devices_out]; owner money ₱11,455.75 and ₱12,155.75',
  pg_temp.rbox(:'rt2b'::jsonb -> 'suggested') = '0+0=0' and (:'rt2b'::jsonb -> 'suggested' ->> 'pieces')::int = 0
  and :'rt2b'::jsonb ->> 'status' = 'short' and :'rt2b'::jsonb -> 'reasons' = '["fund_below_min", "devices_out"]'::jsonb
  and (:'rt2b'::jsonb -> 'top_up' ->> 'cover_80_cents')::int = 1145575 and (:'rt2b'::jsonb -> 'top_up' ->> 'cover_95_cents')::int = 1215575);
select pg_temp.check('range R-T3: a cap of exactly the Minimum''s ₱10,955.75: at_min (amber), the suggestion is the Minimum',
  :'rt3'::jsonb ->> 'status' = 'at_min' and :'rt3'::jsonb ->> 'rag' = 'amber' and :'rt3'::jsonb -> 'suggested' = :'rt3'::jsonb -> 'min'
  and :'rt3'::jsonb -> 'reasons' = '["devices_out"]'::jsonb);
select pg_temp.check('range R-T4: a ₱20,000 cap: at_max (green), the suggestion is the Maximum 81 + 17',
  :'rt4'::jsonb ->> 'status' = 'at_max' and :'rt4'::jsonb ->> 'rag' = 'green' and :'rt4'::jsonb -> 'suggested' = :'rt4'::jsonb -> 'max'
  and pg_temp.rbox(:'rt4'::jsonb -> 'max') = '81+17=1715950');
-- R-T4 with devices at 0.03 a day: need 0.27 + 1.645 √(16 × 0.03 + 0.0009 × 2.25) = 1.41 → 2; 30 days of sales 0.9 → 1;
-- bridge 0.21 → 1.
select pg_temp.check('range R-T4 with devices at 0.03 a day: the 30-day guard cuts the devices to 1 (the need box says 2): Minimum 56 + 1 = ₱9,742.25, Maximum 81 + 1 = ₱13,923.50, [max_30_days, devices_out]',
  pg_temp.rbox(:'rt4b'::jsonb -> 'min') = '56+1=974225' and pg_temp.rbox(:'rt4b'::jsonb -> 'max') = '81+1=1392350'
  and (:'rt4b'::jsonb -> 'exact' ->> 'need_devices')::numeric = 1.41 and (:'rt4b'::jsonb -> 'exact' ->> 'bridge_devices')::numeric = 0.21
  and :'rt4b'::jsonb ->> 'status' = 'at_max' and :'rt4b'::jsonb -> 'reasons' = '["max_30_days", "devices_out"]'::jsonb);
-- R-T5: 3 − 0.5 × 7 = −0.5 pods (0.5 buyer waiting); 1 − 0.1 × 7 = 0.3 devices left; bridge 4.0 + 0.4 → 4 + 1 = 5, under
-- the fee floor ⌈₱174 ÷ (10% × ₱170.83 − ₱2.25)⌉ = 12: the 7 more go in the need's shape (9.81 pods, 2.70 devices:
-- round(7 × 0.7845) = 5 pods), Minimum 9 + 3.
select pg_temp.check('range R-T5: slow lines: the fee floor (12) lifts the Minimum to 9 + 3 = ₱2,286; Maximum 10 + 3 = ₱2,453.25; at_max, no reasons',
  :'rt5'::jsonb -> 'exact' = '{"waiting_pods": 0.5, "left_pods": 0, "left_devices": 0.3, "bridge_pods": 4, "bridge_devices": 0.4, "need_pods": 9.81, "need_devices": 2.70}'::jsonb
  and (:'rt5'::jsonb ->> 'fee_floor_pieces')::int = 12
  and pg_temp.rbox(:'rt5'::jsonb -> 'min') = '9+3=228600' and pg_temp.rbox(:'rt5'::jsonb -> 'max') = '10+3=245325'
  and :'rt5'::jsonb ->> 'status' = 'at_max' and :'rt5'::jsonb -> 'reasons' = '[]'::jsonb
  and :'rt5'::jsonb -> 'devices_out_since' = 'null'::jsonb);
-- R-T6: ordered at +3 days, arrives +10; the batch on the way (due +5) brings 30 pods and 15 devices first:
-- pods 4 + 30 − 3 × 10 = 4 left; devices sell out by +5 (lost sales, D1: no buyer waits for a device), then 15 − 5 = 10
-- left. Need 27 + 13.59 − 4 = 36.59 → 37, 9 + 7.03 − 10 = 6.03 → 7; bridge 21 − 4 = 17 and 0. 33 pieces: 17 +
-- round(16 × 20 ÷ 27) = 29 pods, 4 devices = ₱5,833.25; 34 = 30 + 4 = ₱6,000.50 > ₱6,000.
select pg_temp.check('range R-T6: a batch on the way, due before this one arrives: 4 pods and 10 devices left (D1); Minimum 17 + 0 = ₱3,017.25, Maximum 37 + 7 = ₱7,778, suggested 29 + 4 = ₱5,833.25: between, [two_on_the_way, devices_out]',
  (:'rt6'::jsonb -> 'exact' ->> 'left_pods')::numeric = 4 and (:'rt6'::jsonb -> 'exact' ->> 'left_devices')::numeric = 10
  and (:'rt6'::jsonb -> 'exact' ->> 'need_pods')::numeric = 36.59 and (:'rt6'::jsonb -> 'exact' ->> 'need_devices')::numeric = 6.03
  and pg_temp.rbox(:'rt6'::jsonb -> 'min') = '17+0=301725' and pg_temp.rbox(:'rt6'::jsonb -> 'max') = '37+7=777800'
  and pg_temp.rbox(:'rt6'::jsonb -> 'suggested') = '29+4=583325'
  and :'rt6'::jsonb ->> 'status' = 'between' and :'rt6'::jsonb -> 'reasons' = '["two_on_the_way", "devices_out"]'::jsonb
  and pg_temp.rdays(:'rt6'::jsonb ->> 'order_at') = 3 and pg_temp.rdays(:'rt6'::jsonb ->> 'arrives_about') = 10
  and pg_temp.rdays(:'rt6'::jsonb -> 'min' ->> 'next_order_by') = 10 and pg_temp.rdays(:'rt6'::jsonb -> 'suggested' ->> 'next_order_by') = 14);
select pg_temp.check('range: every hand case passes the range checks (never above the Maximum or the cap; short ⇔ below the Minimum ⇔ the Minimum over the cap; one piece more wouldn''t fit; boxes add up; keys)',
  pg_temp.range_problems(:'rt1'::jsonb, 1400000, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt2'::jsonb, 800000, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt2b'::jsonb, 0, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt3'::jsonb, 1095575, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt4'::jsonb, 2000000, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt4b'::jsonb, 2000000, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt5'::jsonb, 400000, 16500, 20000, 17400, 225) = ''
  and pg_temp.range_problems(:'rt6'::jsonb, 600000, 16500, 20000, 17400, 225) = '');
-- No fixed fees: no fee floor (null, not "never under 0 pieces"); a supplier's fee line that falls with the pieces never
-- makes the fees go below ₱0; a moment when devices ran out is shown only while none are on the shelf.
select pg_temp.check('range: no fixed fees means no fee floor; fees never go below ₱0; devices_out_since only while no device is on the shelf',
  public.batch_range_at(pg_temp.rt('{"fee_fixed_cents": 0}')) -> 'fee_floor_pieces' = 'null'::jsonb
  and (public.batch_range_at(pg_temp.rt('{"fee_fixed_cents": 2000, "fee_per_piece_cents": -100}')) -> 'max' ->> 'fees_cents')::int = 0
  and public.batch_range_at(pg_temp.rt('{"devices_out_since": "2026-11-30 08:14+08"}')) ->> 'devices_out_since' is not null
  and public.batch_range_at(pg_temp.rt('{"devices_out_since": "2026-11-30 08:14+08", "on_devices": 2}')) -> 'devices_out_since' = 'null'::jsonb);

-- ───────── Batches that sold within minutes; a range only once there is something to plan from ─────────
reset role;
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Test Pods');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Apple', 30000);
-- Batch 1 came 3 days ago at 10:00 and its 10 pods sold within 5 minutes; Batch 2 came 2 days ago at 10:00, nothing sold.
select pg_temp.p1_batch(1, null, pg_temp.p1_at(3, '10:00'), pg_temp.p1_at(3, '10:00'), 10000,
  format('[%s, "qty": 10, "cost": 15000}]', :'pl_apple')::jsonb) as pl_f1 \gset
select pg_temp.p1_sell(pg_temp.p1_at(3, '10:01'), 'Buyer 01', format('[%s, "qty": 3}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(3, '10:03'), 'Buyer 02', format('[%s, "qty": 3}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(pg_temp.p1_at(3, '10:05'), 'Buyer 03', format('[%s, "qty": 4}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_batch(2, null, pg_temp.p1_at(2, '10:00'), pg_temp.p1_at(2, '10:00'), 10000,
  format('[%s, "qty": 10, "cost": 15000}]', :'pl_apple')::jsonb) as pl_f2 \gset
select public.batch_plan_at(:'pl_at') as pl_fast \gset
-- μ = 10 pods ÷ 1 day (the life is 5 minutes; counted as 1 day), not 10 ÷ 5 minutes = 2,880 a day. Pace = (0 − 0 + 7 × 10)
-- ÷ (1 day 14 hours + 7).
select pg_temp.check('plan: a batch whose pods all sold within 5 minutes counts a life of 1 day: μ = 10 a day (not 2,880), pace 70 ÷ 8.58 = 8.155',
  (:'pl_fast'::jsonb -> 'pace' ->> 'pods_history')::numeric = 10
  and (:'pl_fast'::jsonb -> 'pace' ->> 'pods')::numeric = round(70 / (38 / 24.0 + 7), 3)
  and (:'pl_fast'::jsonb -> 'rule' -> 'switch' ->> 'sold_out_batches')::int = 1
  and not (:'pl_fast'::jsonb -> 'pace' ->> 'guess')::boolean and :'pl_fast'::jsonb -> 'range' <> 'null'::jsonb);

-- The first batch, on the shelf 12 hours (2 sold): a starting guess from half a day is too early to plan from.
begin;
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Test Pods');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Apple', 30000);
select pg_temp.p1_batch(1, null, :'pl_at'::timestamptz - interval '12 hours', :'pl_at'::timestamptz - interval '12 hours', 10000,
  format('[%s, "qty": 10, "cost": 15000}]', :'pl_apple')::jsonb) as pl_x \gset
select pg_temp.p1_sell(:'pl_at'::timestamptz - interval '6 hours', 'Buyer 01', format('[%s, "qty": 2}]', :'pl_apple')::jsonb) as pl_x \gset
select public.batch_plan_at(:'pl_at') as pl_young \gset
rollback;
-- The first batch, 3 days on the shelf, nothing sold: no pace to plan from.
begin;
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Test Pods');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Apple', 30000);
select pg_temp.p1_batch(1, null, pg_temp.p1_at(3, '10:00'), pg_temp.p1_at(3, '10:00'), 10000,
  format('[%s, "qty": 10, "cost": 15000}]', :'pl_apple')::jsonb) as pl_x \gset
select public.batch_plan_at(:'pl_at') as pl_unsold \gset
rollback;
select pg_temp.check('plan: no range (and no order) while the first batch has been on the shelf under a day: "Too early"',
  :'pl_young'::jsonb -> 'range' = 'null'::jsonb and (:'pl_young'::jsonb -> 'order' ->> 'pieces')::int = 0
  and not (:'pl_young'::jsonb -> 'order' ->> 'capped')::boolean and (:'pl_young'::jsonb -> 'pace' ->> 'guess')::boolean
  and :'pl_young'::jsonb -> 'rule' ->> 'reason' = 'Too early: the first batch has been on the shelf less than a day.'
  and :'pl_young'::jsonb -> 'next' ->> 'order_by' is null and (:'pl_young'::jsonb -> 'current_batch' ->> 'batch_no')::int = 1);
select pg_temp.check('plan: no range (and no order) while nothing has sold: no pace to plan from',
  :'pl_unsold'::jsonb -> 'range' = 'null'::jsonb and (:'pl_unsold'::jsonb -> 'order' ->> 'pieces')::int = 0
  and (:'pl_unsold'::jsonb -> 'pace' ->> 'pods')::numeric = 0 and (:'pl_unsold'::jsonb -> 'pace' ->> 'devices')::numeric = 0
  and :'pl_unsold'::jsonb -> 'rule' ->> 'reason' = 'Nothing has sold from this batch yet, so there is no pace to plan from.'
  and :'pl_unsold'::jsonb -> 'need' = '{"pods": 0, "devices": 0, "pieces": 0, "cost_cents": 0}'::jsonb);
-- The other plan moments pass the range checks too, each with its own fee line: before Batch 3 came the line of 2
-- batches falls (₱200 − ₱10 a piece: the fees never go below ₱0); with one batch, its ₱100; 40 more Berry make Batch 3
-- 54 pieces. Every order is its range's suggestion.
select pg_temp.check('plan: every other moment passes the range checks, and its order is the suggestion',
  pg_temp.range_problems(:'pl_early'::jsonb -> 'range', (:'pl_early'::jsonb -> 'money' ->> 'cap_cents')::numeric, 15000, 0, 20000, -1000) = ''
  and pg_temp.range_problems(:'pl_first'::jsonb -> 'range', (:'pl_first'::jsonb -> 'money' ->> 'cap_cents')::numeric, 15000, 0, 10000, 0) = ''
  and pg_temp.range_problems(:'pl_fast'::jsonb -> 'range', (:'pl_fast'::jsonb -> 'money' ->> 'cap_cents')::numeric, 15000, 0, 10000, 0) = ''
  and (select pg_temp.range_problems(:'pl_ahead'::jsonb -> 'range', (:'pl_ahead'::jsonb -> 'money' ->> 'cap_cents')::numeric, 15000, 20000,
                                     regr_intercept(f, n)::numeric, regr_slope(f, n)::numeric) = ''
         from (values (10000, 10), (12000, 8), (15000, 54)) v(f, n))
  and pg_temp.order_is_suggested(:'pl_early'::jsonb) and pg_temp.order_is_suggested(:'pl_first'::jsonb)
  and pg_temp.order_is_suggested(:'pl_fast'::jsonb) and pg_temp.order_is_suggested(:'pl_ahead'::jsonb)
  and pg_temp.order_is_suggested(:'pl_otw'::jsonb)
  and :'pl_early'::jsonb -> 'range' -> 'reasons' ? 'two_on_the_way'
  and (:'pl_early'::jsonb -> 'range' -> 'max' ->> 'fees_cents')::int = 0
  and position('Buyer' in :'pl_otw') + position('Buyer' in :'pl_mix') + position('Buyer' in :'pl_fast') = 0);

-- ───────── The spare: the pods against the delivery (25 Dec) ─────────
-- pods_out_first against the same chances worked out apart from the database (fixtures/spare_20261225.py --grid: log-gamma
-- functions, where the database adds logarithms pod by pod): its own 20 slices of the delivery, and the exact triangle
-- (4,000 slices). The shop of 25 Dec, the golden shop, a calm and slow shop, a one-sided delivery, and shops 50 and 150
-- times as busy (900 and 3,000 pods), where the first chances are too small for the plain numbers.
select count(*) as pl_g_n, max(abs(public.pods_out_first(g.n, g.d, g.pace, g.swing, g.seen, g.lo, g.usual, g.hi) - g.p20)) as pl_g_20,
       max(abs(public.pods_out_first(g.n, g.d, g.pace, g.swing, g.seen, g.lo, g.usual, g.hi) - g.exact)) as pl_g_exact
  from (values
  (1, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.986934303, 0.986993),
  (1, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.999707357, 0.999709),
  (1, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.999995218, 0.999995),
  (1, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.999999988, 1.000000),
  (10, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.490030869, 0.490068),
  (10, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.861847653, 0.861929),
  (10, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.982006397, 0.982024),
  (10, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.999560038, 0.999561),
  (20, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.107260695, 0.107187),
  (20, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.418094312, 0.418094),
  (20, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.778660686, 0.778709),
  (20, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.976762030, 0.976774),
  (32, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.010667747, 0.010648),
  (32, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.093458816, 0.093415),
  (32, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.353922640, 0.353912),
  (32, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.798459680, 0.798489),
  (44, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.000793882, 0.000791),
  (44, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.013662952, 0.013647),
  (44, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.099987410, 0.099958),
  (44, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.467799616, 0.467804),
  (70, -3, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.000001661, 0.000002),
  (70, 0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.000094379, 0.000094),
  (70, 3.4783, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.002309853, 0.002307),
  (70, 9, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.050073667, 0.050059),
  (3, -6, 3.045, 3, 4, 5, 7, 10, 0.501064327, 0.500956),
  (3, 0, 3.045, 3, 4, 5, 7, 10, 0.993996603, 0.994004),
  (3, 2, 3.045, 3, 4, 5, 7, 10, 0.998224180, 0.998226),
  (13, -6, 3.045, 3, 4, 5, 7, 10, 0.071550329, 0.071423),
  (13, 0, 3.045, 3, 4, 5, 7, 10, 0.782646069, 0.782705),
  (13, 2, 3.045, 3, 4, 5, 7, 10, 0.889302830, 0.889336),
  (36, -6, 3.045, 3, 4, 5, 7, 10, 0.000499051, 0.000496),
  (36, 0, 3.045, 3, 4, 5, 7, 10, 0.136511914, 0.136483),
  (36, 2, 3.045, 3, 4, 5, 7, 10, 0.269257157, 0.269249),
  (12, 1, 0.4, 1.2, 30, 0.5, 1, 4, 0.000012536, 0.000013),
  (0.4, 0, 1, 2, 10, 5, 7, 10, 0.972941325, 0.972954),
  (150, 4, 12, 6, 20, 5, 7, 10, 0.331913276, 0.331887),
  (60, 2, 5, 1.2, 200, 3, 3, 6, 0.000176313, 0.000175),
  (900, 0, 120, 4, 40, 5, 7, 10, 0.426814996, 0.426612),
  (3000, 0, 400, 8, 60, 5, 7, 10, 0.423368155, 0.423105)
  ) g(n, d, pace, swing, seen, lo, usual, hi, p20, exact) \gset
select pg_temp.check('spare: the chance the pods run out before the batch comes is the independent calculation''s on a grid of 39 cases (20 slices of the delivery within a millionth, the exact triangle within 0.04%)',
  :pl_g_n = 39 and :pl_g_20 < 0.000001 and :pl_g_exact < 0.0004);
select pg_temp.check('spare: with no pods they are out already (100%); with nothing selling, or a batch that would be here by now, never (0%); part of a pod counts as one; a delivery of one fixed day works',
  public.pods_out_first(0, 0, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = 1 and public.pods_out_first(-2.5, 0, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = 1
  and public.pods_out_first(5, 0, 0, 3.5, 52, 4.5, 6.5, 9.5) = 0 and public.pods_out_first(5, -9.5, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = 0
  and public.pods_out_first(4.2, 1, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = public.pods_out_first(5, 1, 2.8, 3.5, 52, 4.5, 6.5, 9.5)
  and abs(public.pods_out_first(20, 0, 2.8, 3.5, 52, 6.5, 6.5, 6.5) - public.pods_out_first(20, 0, 2.8, 3.5, 52, 6.499, 6.5, 6.501)) < 0.0001);
-- the empty days those odds come to, for Risks: the same independent calculation, over 4,000 slices of the wait
select pg_temp.check('spare: the average empty days before the batch comes are the independent calculation''s (11 cases, 40 slices of the wait within a hundredth of a day)',
  (select count(*) = 11 and max(abs(public.pods_empty_days(g.n, g.pace, g.swing, g.seen, g.lo, g.usual, g.hi) - g.exact)) < 0.01
     from (values
  (0, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 6.83333),
  (1, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 6.10288),
  (10, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 2.91331),
  (20, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.87228),
  (32, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.13537),
  (44, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.01553),
  (70, 2.763, 3.47, 52, 4.5, 6.5, 9.5, 0.00008),
  (13, 3.045, 4.2492, 28, 5, 7, 10, 2.74758),
  (12, 0.4, 1.2, 30, 0.5, 1, 4, 0.00000),
  (60, 5, 1.2, 200, 3, 3, 6, 0.00000),
  (900, 120, 4, 40, 5, 7, 10, 0.38749)
  ) g(n, pace, swing, seen, lo, usual, hi, exact)));
select pg_temp.check('spare: no empty days when nothing sells, or for a batch that would be here by now; with no pods left, all of the wait',
  public.pods_empty_days(5, 0, 3.5, 52, 4.5, 6.5, 9.5) = 0 and public.pods_empty_days(5, 2.8, 3.5, 52, 0, 0, 0) = 0
  and public.pods_empty_days(0, 2.8, 3.5, 52, 0, 0, 0) = 0 and abs(public.pods_empty_days(-2, 2.8, 3.5, 52, 6.5, 6.5, 6.5) - 6.5) < 0.1);
-- the order-by on 7 × 4 × 3 shops: pods on the shelf, pods a day, how much they swing
create temporary table pl_by as
select n, pace, swing, public.pods_order_by(n, pace, swing, 40, 4.5, 6.5, 9.5) as by_days, n / pace - 6.5 as average
  from unnest(array[1, 5, 13, 32, 44, 70, 110]) n, unnest(array[0.4, 1.9, 2.763, 6]::float8[]) pace, unnest(array[1.2, 3.47, 8]::float8[]) swing;
select pg_temp.check('spare: the order-by is the last moment when the pods run out first at most 1 time in 10 (a minute and a half later it is more), always before the average day',
  (select count(*) = 84 and bool_and(public.pods_out_first(n, by_days, pace, swing, 40, 4.5, 6.5, 9.5) <= 0.10
                                     and public.pods_out_first(n, by_days + 0.001, pace, swing, 40, 4.5, 6.5, 9.5) > 0.10
                                     and by_days < average and by_days > -9.5) from pl_by));
select pg_temp.check('spare: more pods or a slower pace move the order-by later',
  (select bool_and(coalesce(by_days > fewer, true)) from (select by_days, lag(by_days) over (partition by pace, swing order by n) as fewer from pl_by) x)
  and (select bool_and(coalesce(by_days < slower, true)) from (select by_days, lag(by_days) over (partition by n, swing order by pace) as slower from pl_by) x));
select pg_temp.check('spare: the pods to order at are the fewest that outlast a delivery ordered now 9 times in 10: with one fewer the order-by has passed',
  (select bool_and(public.pods_out_first(x.k, 0, x.pace, x.swing, 40, 4.5, 6.5, 9.5) <= 0.10
                   and public.pods_out_first(x.k - 1, 0, x.pace, x.swing, 40, 4.5, 6.5, 9.5) > 0.10
                   and public.pods_order_by(x.k, x.pace, x.swing, 40, 4.5, 6.5, 9.5) > -0.001
                   and public.pods_order_by(x.k - 1, x.pace, x.swing, 40, 4.5, 6.5, 9.5) < 0)
     from (select distinct pace, swing, public.pods_order_at(pace, swing, 40, 4.5, 6.5, 9.5) as k from pl_by) x)
  and public.pods_order_at(2.763, 3.47, 52, 4.5, 6.5, 9.5) = 32 and public.pods_order_at(0, 3, 40, 4.5, 6.5, 9.5) is null);
select pg_temp.check('spare: with no pods left, or none selling, the order-by is the slowest delivery ago; with sales so wild that even the average day keeps 9 in 10, it is the average day, never later',
  public.pods_order_by(0, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = -9.5 and public.pods_order_by(-3, 2.8, 3.5, 52, 4.5, 6.5, 9.5) = -9.5
  and public.pods_order_by(5, 0, 3.5, 52, 4.5, 6.5, 9.5) = -9.5
  and public.pods_out_first(1, 1 / 3.0 - 6.5, 3, 130, 40, 4.5, 6.5, 9.5) <= 0.10
  and abs(public.pods_order_by(1, 3, 130, 40, 4.5, 6.5, 9.5) - (1 / 3.0 - 6.5)) < 1e-9);
drop table pl_by;
-- How much the days swing: with under 10 full days that began with pods it is 3 (Batch 1's shop, read 25 days ago: 4 days);
-- calm days never count as under 1.2. The day of the arrival itself, days that began with nothing, devices and reseller
-- orders don't count.
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Test Pods'),
                                                ('c1000000-0000-4000-8000-000000000002', 'Test Device');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'Test Pods', 'Apple', 30000),
  ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000002', 'Test Device', 'Puff', 35000);
select pg_temp.p1_batch(1, null, pg_temp.p1_at(14, '10:00'), pg_temp.p1_at(14, '10:00'), 0,
  format('[%s, "qty": 12, "cost": 15000}, %s, "qty": 9, "cost": 20000}]', :'pl_apple', :'pl_puff')::jsonb) as pl_x \gset
-- one pod a day from the day it came to 3 days ago (12 days), 9 Puffs in one sale 5 days ago; the last two days began empty
select pg_temp.p1_sell(pg_temp.p1_at(g, '12:00'), 'Buyer 01', format('[%s, "qty": 1}]', :'pl_apple')::jsonb) from generate_series(3, 14) g;
select pg_temp.p1_sell(pg_temp.p1_at(5, '15:00'), 'Buyer 02', format('[%s, "qty": 9}]', :'pl_puff')::jsonb) as pl_x \gset
select days as pl_cd, swing as pl_cs from public.pod_days_at(:'pl_at') \gset
select days as pl_yd, swing as pl_ys from public.pod_days_at(pg_temp.p1_at(6, '00:00')) \gset
begin;
update public.sales set reseller = true, payment_method = 'cash', balance_cents = 0
 where business_date = public.manila_today() - 8;
select days as pl_rd, swing as pl_rs from public.pod_days_at(:'pl_at') \gset
rollback;
select pg_temp.check('spare: 11 full days began with pods (not the day they came, nor the 2 that began empty), one pod sold on each: calm, so the swing is the least, 1.2; read when 7 days were seen it is the starting 3',
  :pl_cd = 11 and :pl_cs = 1.2 and :pl_yd = 7 and :pl_ys = 3);
select pg_temp.check('spare: a reseller order''s day still counts, with none of its pods sold (11 days, 10 pods: still calm)',
  :pl_rd = 11 and :pl_rs = 1.2);
select pg_temp.check('spare: before anything has come there are no days, and the swing is the starting 3',
  (select days = 0 and swing = 3 from public.pod_days_at(pg_temp.p1_at(40, '00:00'))));

-- The range with a spare for the batch after (R-T1 with sales swinging 2 times, 30 days seen, a 5-7-10 delivery). At the
-- arrival 28, 40 and 53 pods are left for it (Minimum, suggestion, Maximum): it is due 4.01, 6.49 and 9.20 days on, where
-- the average gives 7, 10 and 13.25 (fixtures/spare_20261225.py's order_by). Nothing else changes but the reason.
select public.batch_range_at(pg_temp.rt('{"swing": 2, "days_seen": 30, "lead_lo": 5, "lead_hi": 10}')) as rt1s \gset
select pg_temp.check('range R-T1 with a spare: the batch after is due at +4.01, +6.49 and +9.20 days (7, 10 and 13.25 on average): before this one arrives at the suggestion; the boxes, their costs and how long their pods last are as without it',
  abs(pg_temp.rdays(:'rt1s'::jsonb -> 'min' ->> 'next_order_by') - 4.0117) <= 0.001
  and abs(pg_temp.rdays(:'rt1s'::jsonb -> 'suggested' ->> 'next_order_by') - 6.4921) <= 0.001
  and abs(pg_temp.rdays(:'rt1s'::jsonb -> 'max' ->> 'next_order_by') - 9.2027) <= 0.001
  and :'rt1s'::jsonb -> 'reasons' = '["next_before_arrival", "devices_out"]'::jsonb
  and (:'rt1s'::jsonb - 'reasons') #- '{min,next_order_by}' #- '{max,next_order_by}' #- '{suggested,next_order_by}'
      = (:'rt1'::jsonb - 'reasons') #- '{min,next_order_by}' #- '{max,next_order_by}' #- '{suggested,next_order_by}'
  and pg_temp.range_problems(:'rt1s'::jsonb, 1400000, 16500, 20000, 17400, 225) = '');
