-- Reseller price checks: supabase/migrations/20261212000000_reseller_price.sql, and resellers pay at checkout
-- (20261225000000_reseller_pay_at_checkout.sql, marked "25 Dec").
-- Included from pos_test.sql after report_helpers.sql (it uses clean_shop, has_buyer and :as_owner / :as_manager /
-- :as_cashier) and before money_test.sql. Runs on the emptied test shop; buyers are made up.
reset role;
select pg_temp.clean_shop();

-- A pod (₱320, cost ₱145) and a device (₱350, cost ₱190); one batch of 20 + 5 with ₱75 of shipping: ₱3 a piece, so a
-- piece lands at ₱148 (pod) and ₱193 (device).
:as_owner
select public.save_product(null, '{"brand": "Rs", "name": "Pod", "variant": "Mint", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as rs_pod \gset
select public.save_product(null, '{"brand": "Rs", "name": "Device", "new_category": "Devices", "price_cents": 35000, "cost_cents": 19000}') as rs_dev \gset
select public.receive_batch(format('{"shipping_cents": 7500, "items": [{"product_id": "%s", "qty": 20, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 5, "unit_cost_cents": 19000}]}',
  :'rs_pod', :'rs_dev')::jsonb) as rs_batch \gset

-- A sale p (jsonb text) with this client_ref and these items, the rest filled in.
create function pg_temp.rs_sale(p_ref text, p_items text, p_extra text default '') returns jsonb language plpgsql as $$
begin
  return public.complete_sale(format('{"client_ref": "%s", "payment_method": "cash", "age_verified": true, "items": %s%s}',
                                     p_ref, p_items, p_extra)::jsonb);
end $$;
grant execute on function pg_temp.rs_sale(text, text, text) to authenticated;

-- ───────── Staff: no reseller prices ─────────
:as_cashier
select pg_temp.rs_sale('cccccccc-0000-4000-8000-000000000001', format('[{"product_id": "%s", "quantity": 1}]', :'rs_pod'));
select pg_temp.expect_error('reseller: staff can''t sell at reseller prices',
  format($$select pg_temp.rs_sale('cccccccc-0000-4000-8000-000000000002', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, :'rs_pod'),
  'Reseller prices need an owner or manager');
select pg_temp.expect_error('reseller: staff can''t either on a retried tap of a sale already made',
  format($$select pg_temp.rs_sale('cccccccc-0000-4000-8000-000000000001', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, :'rs_pod'),
  'Reseller prices need an owner or manager');

-- ───────── Owner or manager: the price rules ─────────
:as_manager
select pg_temp.expect_error('reseller: each item needs its reseller price',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 2}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, gen_random_uuid(), :'rs_pod'),
  'Type the reseller price for Rs Pod · Mint');
select pg_temp.expect_error('reseller: a price that isn''t a JSON number of whole centavos counts as not typed',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 2, "price_cents": "28000"}, {"product_id": "%s", "quantity": 1, "price_cents": 28000.5}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$,
         gen_random_uuid(), :'rs_pod', :'rs_dev'),
  'Type the reseller price');
select pg_temp.expect_error('reseller: a price sent as text that isn''t a number is refused in words, not a cast error',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": "abc"}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, gen_random_uuid(), :'rs_pod'),
  'Type the reseller price');
select pg_temp.expect_error('reseller: at least ₱1',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 99}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, gen_random_uuid(), :'rs_pod'),
  'at least ₱1');
select pg_temp.expect_error('reseller: never above the regular price',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 32001}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$, gen_random_uuid(), :'rs_pod'),
  'can''t be more than its regular price (₱320.00)');
select pg_temp.expect_error('reseller: one price per product in a sale',
  format($$select pg_temp.rs_sale('%1$s', '[{"product_id": "%2$s", "quantity": 1, "price_cents": 28000}, {"product_id": "%2$s", "quantity": 1, "price_cents": 27000}]', ', "reseller": true, "customer_name": "Zed Reseller"')$$,
         gen_random_uuid(), :'rs_pod'),
  'one reseller price');
select pg_temp.expect_error('reseller: no discount on top',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "Zed Reseller", "discount_cents": 100')$$, gen_random_uuid(), :'rs_pod'),
  'No discount on a reseller sale');
select pg_temp.expect_error('reseller: the reseller''s name is required',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "  "')$$, gen_random_uuid(), :'rs_pod'),
  'Add the reseller''s name');
-- (25 Dec) Resellers pay at checkout: never Not paid yet, whoever rings it up.
select pg_temp.expect_error('reseller: the manager can''t put a reseller sale on Not paid yet',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "Zed Reseller", "payment_method": "unpaid"')$$, gen_random_uuid(), :'rs_pod'),
  'A reseller pays at checkout: pick how they paid');
:as_owner
select pg_temp.expect_error('reseller: nor can the owner',
  format($$select pg_temp.rs_sale('%s', '[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', ', "reseller": true, "customer_name": "Zed Reseller", "payment_method": "unpaid"')$$, gen_random_uuid(), :'rs_pod'),
  'A reseller pays at checkout: pick how they paid');
:as_manager
select pg_temp.check('reseller: nothing was sold by the refused tries', (select count(*) = 1 from public.sales));

-- A good one: 10 pods at ₱280 (sent as 6 + 4, one price) and a device at ₱330, ₱3,200 cash.
select pg_temp.rs_sale('dddddddd-0000-4000-8000-000000000001',
  format('[{"product_id": "%1$s", "quantity": 6, "price_cents": 28000}, {"product_id": "%2$s", "quantity": 1, "price_cents": 33000}, {"product_id": "%1$s", "quantity": 4, "price_cents": 28000}]', :'rs_pod', :'rs_dev'),
  ', "reseller": true, "customer_name": "Zed Reseller", "tendered_cents": 320000') as rs1 \gset
select (:'rs1'::jsonb ->> 'id') as rs_id \gset
select pg_temp.check('reseller: the sale is priced at the typed prices, tagged, with the change',
  (:'rs1'::jsonb ->> 'total_cents')::int = 313000 and (:'rs1'::jsonb ->> 'change_cents')::int = 7000
  and (:'rs1'::jsonb ->> 'reseller')::boolean);
select pg_temp.check('reseller: the sale row keeps the tag, no discount and the reseller''s name',
  (select reseller and subtotal_cents = 313000 and discount_cents = 0 and total_cents = 313000 and customer_name = 'Zed Reseller'
     from public.sales where id = :'rs_id'));
select pg_temp.check('reseller: each line keeps what it was sold at',
  (select string_agg(format('%s:%s@%s=%s', split_part(name, ' ', 2), quantity, unit_price_cents, line_total_cents), ',' order by name)
     from public.sale_items where sale_id = :'rs_id') = 'Device:1@33000=33000,Pod:10@28000=280000');
select pg_temp.check('reseller: the pieces left the shelf',
  (select string_agg(coalesce(variant, name) || '=' || on_hand, ',' order by name) from public.products) = 'Device=4,Mint=9');

-- The same tap again, with other prices: the sale already made, as it was made.
select pg_temp.rs_sale('dddddddd-0000-4000-8000-000000000001', format('[{"product_id": "%s", "quantity": 1, "price_cents": 100}]', :'rs_pod'),
  ', "reseller": true, "customer_name": "Zed Reseller"') as rs_again \gset
select pg_temp.check('reseller: a retried tap returns the first sale, its total and tag, and sells nothing more',
  (:'rs_again'::jsonb ->> 'repeat')::boolean and (:'rs_again'::jsonb ->> 'id') = :'rs_id'
  and (:'rs_again'::jsonb ->> 'total_cents')::int = 313000 and (:'rs_again'::jsonb ->> 'reseller')::boolean
  and (select count(*) = 2 from public.sales) and (select on_hand = 9 from public.products where id = :'rs_pod'));
-- (25 Dec) The same tap sent again as Not paid yet: still the first sale, paid in cash, nothing owed.
select pg_temp.rs_sale('dddddddd-0000-4000-8000-000000000001', format('[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', :'rs_pod'),
  ', "reseller": true, "customer_name": "Zed Reseller", "payment_method": "unpaid"') as rs_again_unpaid \gset
select pg_temp.check('reseller: a retried tap sent as Not paid yet returns the first sale, still paid in cash with nothing owed',
  (:'rs_again_unpaid'::jsonb ->> 'repeat')::boolean and (:'rs_again_unpaid'::jsonb ->> 'id') = :'rs_id'
  and (:'rs_again_unpaid'::jsonb ->> 'balance_cents')::int = 0
  and (select payment_method = 'cash' and balance_cents = 0 from public.sales where id = :'rs_id') and (select count(*) = 2 from public.sales));
-- Without the switch, a price sent is ignored (the regular price, as before).
select pg_temp.rs_sale('dddddddd-0000-4000-8000-000000000002', format('[{"product_id": "%s", "quantity": 1, "price_cents": 100}]', :'rs_pod'),
  ', "reseller": "true", "customer_name": "Walk In"') as rs_plain \gset
select pg_temp.check('reseller: without the switch (a JSON true), a price sent is ignored and the sale isn''t tagged',
  (:'rs_plain'::jsonb ->> 'total_cents')::int = 32000 and not (:'rs_plain'::jsonb ->> 'reseller')::boolean
  and (select not s.reseller and i.unit_price_cents = 32000
         from public.sales s join public.sale_items i on i.sale_id = s.id where s.id = (:'rs_plain'::jsonb ->> 'id')::uuid));

-- ───────── The table checks behind the function ─────────
reset role;
select pg_temp.expect_error('reseller: a tagged sale needs a buyer (table check)',
  $$insert into public.sales (client_ref, subtotal_cents, total_cents, payment_method, age_verified, reseller)
    values (gen_random_uuid(), 100, 100, 'cash', true, true)$$, 'sales_reseller_needs_buyer');
select pg_temp.expect_error('reseller: a tagged sale has no discount (table check)',
  $$insert into public.sales (client_ref, subtotal_cents, discount_cents, total_cents, payment_method, age_verified, customer_name, reseller)
    values (gen_random_uuid(), 100, 10, 90, 'cash', true, 'Zed Reseller', true)$$, 'sales_reseller_no_discount');
select pg_temp.expect_error('reseller: a tagged sale is never Not paid yet (table check, a new sale)',
  $$insert into public.sales (client_ref, subtotal_cents, total_cents, payment_method, age_verified, customer_name, balance_cents, reseller)
    values (gen_random_uuid(), 100, 100, 'unpaid', true, 'Zed Reseller', 100, true)$$, 'sales_reseller_paid');
select pg_temp.expect_error('reseller: a paid one can''t be turned into Not paid yet (table check, a change)',
  format($$update public.sales set payment_method = 'unpaid' where id = '%s'$$, :'rs_id'), 'sales_reseller_paid');
select pg_temp.check('reseller: the activity log has the sale with its tag, by the manager',
  exists (select 1 from public.audit_log where tbl = 'sales' and op = 'insert' and row_id = :'rs_id'
            and new ->> 'reseller' = 'true' and actor = '33333333-3333-3333-3333-333333333333'));

-- ───────── Reports ─────────
:as_cashier
select public.sales_summary(public.manila_today(), public.manila_today()) as rs_sum_staff \gset
:as_manager
select public.sales_summary(public.manila_today(), public.manila_today()) as rs_sum \gset
select pg_temp.check('reseller: the Sales tab summary counts the reseller orders: orders, pieces, what they paid',
  :'rs_sum'::jsonb -> 'reseller' = '{"orders": 1, "pieces": 11, "cents": 313000}'::jsonb
  and :'rs_sum_staff'::jsonb -> 'reseller' = :'rs_sum'::jsonb -> 'reseller'
  and (:'rs_sum'::jsonb ->> 'net_cents')::int = 377000 and (:'rs_sum'::jsonb ->> 'discount_cents')::int = 0);
select pg_temp.check('reseller: the Restock tab''s per-product pace leaves reseller orders out (2 shop pods, 0 devices)',
  (select sold = 2 from public.sales_pace(28) where product_id = :'rs_pod')
  and (select sold = 0 and last_sold_at is not null from public.sales_pace(28) where product_id = :'rs_dev'));
:as_owner
select public.finance_report(public.manila_today() - 30, public.manila_today()) as rs_fin \gset
reset role;
select pg_temp.check('reseller: finance counts the reseller orders inside sales and cost of goods: 1 order, 11 pieces, ₱3,130, ₱1,673 landed',
  (:'rs_fin'::jsonb -> 'end' ->> 'reseller_orders')::int = 1 and (:'rs_fin'::jsonb -> 'end' ->> 'reseller_pieces')::int = 11
  and (:'rs_fin'::jsonb -> 'end' ->> 'reseller_net')::int = 313000
  and (:'rs_fin'::jsonb -> 'end' ->> 'reseller_cogs')::int = 167300
  and (:'rs_fin'::jsonb -> 'end' ->> 'net')::int = 377000 and (:'rs_fin'::jsonb -> 'end' ->> 'gross')::int = 377000
  and (:'rs_fin'::jsonb -> 'end' ->> 'cogs')::int = 196900
  and (:'rs_fin'::jsonb -> 'start' ->> 'reseller_orders')::int = 0);
select pg_temp.check('reseller: the balance still adds up',
  ((:'rs_fin'::jsonb -> 'end' ->> 'cash')::numeric + (:'rs_fin'::jsonb -> 'end' ->> 'receivables')::numeric
   + (:'rs_fin'::jsonb -> 'end' ->> 'inventory')::numeric + (:'rs_fin'::jsonb -> 'end' ->> 'on_the_way')::numeric)
  = ((:'rs_fin'::jsonb -> 'end' ->> 'tax_payable')::numeric + (:'rs_fin'::jsonb -> 'end' ->> 'owed_suppliers')::numeric
     + (:'rs_fin'::jsonb -> 'end' ->> 'owed_owner')::numeric
     + (:'rs_fin'::jsonb -> 'end' ->> 'capital')::numeric + (:'rs_fin'::jsonb -> 'end' ->> 'retained')::numeric));
select pg_temp.check('reseller: the plan leaves reseller orders out of the pace',
  not exists (select 1 from public.plan_sale_lines_at(now()) where sale_id = :'rs_id')
  and (select count(*) = 2 from public.plan_sale_lines_at(now())));
select pg_temp.check('reseller: no report names the reseller',
  not pg_temp.has_buyer(:'rs_sum'::text) and not pg_temp.has_buyer(:'rs_sum_staff'::text) and not pg_temp.has_buyer(:'rs_fin'::text));

-- ───────── Void ─────────
:as_manager
select public.void_sale(:'rs_id', 'Test reseller void');
select public.sales_summary(public.manila_today(), public.manila_today()) -> 'reseller' as rs_sum_v \gset
:as_owner
select public.finance_report(public.manila_today() - 30, public.manila_today()) -> 'end' as rs_fin_v \gset
reset role;
select pg_temp.check('reseller: a voided reseller sale leaves the reseller figures, and its pieces go back',
  :'rs_sum_v'::jsonb = '{"orders": 0, "pieces": 0, "cents": 0}'::jsonb
  and (:'rs_fin_v'::jsonb ->> 'reseller_orders')::int = 0 and (:'rs_fin_v'::jsonb ->> 'reseller_net')::int = 0
  and (:'rs_fin_v'::jsonb ->> 'reseller_cogs')::int = 0
  and (select on_hand = 18 from public.products where id = :'rs_pod'));

-- ───────── (25 Dec) Every other way to pay works, and Not paid yet stays for other buyers ─────────
:as_manager
select pg_temp.rs_sale(gen_random_uuid()::text, format('[{"product_id": "%s", "quantity": 1, "price_cents": 28000}]', :'rs_pod'),
         format(', "reseller": true, "customer_name": "Zed Reseller", "payment_method": "%s", "reference": "R-1"', m))
  from unnest(array['gcash', 'maya', 'card', 'bank_transfer']) m;
select pg_temp.rs_sale('dddddddd-0000-4000-8000-000000000003', format('[{"product_id": "%s", "quantity": 1}]', :'rs_pod'),
  ', "reseller": false, "customer_name": "Walk In", "payment_method": "unpaid"') as rs_credit \gset
select public.collectibles() as rs_owed \gset
:as_owner
select public.finance_report(public.manila_today() - 30, public.manila_today()) -> 'end' as rs_fin_p \gset
reset role;
select pg_temp.check('reseller: GCash, Maya, card and bank transfer all work, each paid in full',
  (select string_agg(payment_method::text, ',' order by payment_method) = 'gcash,maya,card,bank_transfer' and sum(total_cents) = 112000
          and sum(balance_cents) = 0
     from public.sales where reseller and status = 'completed')
  and (:'rs_fin_p'::jsonb ->> 'reseller_orders')::int = 4 and (:'rs_fin_p'::jsonb ->> 'reseller_net')::int = 112000);
select pg_temp.check('reseller: a sale without the switch can still be Not paid yet, and only it is owed (Collectibles and Finance)',
  (:'rs_credit'::jsonb ->> 'balance_cents')::int = 32000 and not (:'rs_credit'::jsonb ->> 'reseller')::boolean
  and jsonb_array_length(:'rs_owed'::jsonb) = 1 and (:'rs_owed'::jsonb -> 0 ->> 'id') = (:'rs_credit'::jsonb ->> 'id')
  and (:'rs_fin_p'::jsonb ->> 'receivables')::int = 32000);
