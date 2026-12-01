-- ───────── Activity log (owner only): supabase/migrations/20261201050000_activity_log.sql ─────────
-- Included from pos_test.sql before the report tests (they wipe the test shop). Each action runs as the person who would
-- do it in the app; the checks read audit_log as postgres, from the row mark taken before the action (:au_m).
reset role;
-- The SQLSTATE a statement fails with (null when it works).
create function pg_temp.err_code(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;

-- The backfill, run again on the shop the tests above made: a 'before' row for each row of each table with an entry
-- time, at that time and by whom.
delete from public.audit_log;
select public.audit_backfill();
select pg_temp.check('activity: the backfill copies each row as it is, at its entry time and by whom',
  (select count(*) from public.audit_log where tbl = 'sales') = (select count(*) from public.sales)
  and (select count(*) from public.audit_log where tbl = 'expenses') = (select count(*) from public.expenses)
  and (select count(*) from public.audit_log where tbl = 'profiles') = (select count(*) from public.profiles)
  and (select count(*) from public.sales) > 0 and (select count(*) from public.expenses) > 0
  and not exists (select 1 from public.audit_log l join public.sales s on s.id::text = l.row_id
                   where l.tbl = 'sales' and (l.at <> s.created_at or l.actor is distinct from s.created_by or l.new <> to_jsonb(s)))
  and (select bool_and(op = 'before' and old is null) from public.audit_log));
select pg_temp.check('activity: the backfill leaves out a sale''s and a void''s own stock changes, and tables with no entry time',
  (select count(*) from public.audit_log where tbl = 'stock_movements')
    = (select count(*) from public.stock_movements where kind not in ('sale', 'void'))
  and exists (select 1 from public.stock_movements where kind = 'sale')
  and not exists (select 1 from public.audit_log where tbl in ('categories', 'settings', 'product_costs', 'risk_reviews')));

-- A new product with its cost (owner).
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.save_product(null, '{"brand": "Audit", "name": "Pod", "variant": "Kiwi", "price_cents": 30000, "cost_cents": 20000}') as au_p \gset
reset role;
select pg_temp.check('activity: a new product logs the product and its cost, by the owner',
  (select string_agg(tbl || ':' || op, ',' order by id) = 'products:insert,product_costs:insert'
          and bool_and(actor = '11111111-1111-1111-1111-111111111111' and row_id = :'au_p')
     from public.audit_log where id > :au_m));

-- A delivery already here (manager): the batch, its restock and its payment. The product's stock on hand and the same
-- cost again are not edits.
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.receive_batch(format('{"items": [{"product_id": "%s", "qty": 6, "unit_cost_cents": 20000}]}', :'au_p')::jsonb) as au_b \gset
reset role;
select pg_temp.check('activity: a restock is logged with its batch and payment, by the manager; the stock count is not an edit',
  (select string_agg(tbl || ':' || op, ',' order by id) = 'stock_batches:insert,stock_movements:insert,batch_payments:insert'
          and bool_and(actor = '33333333-3333-3333-3333-333333333333')
     from public.audit_log where id > :au_m)
  and (select new ->> 'kind' = 'restock' and (new ->> 'delta')::int = 6 and new ->> 'batch_id' = :'au_b'
         from public.audit_log where id > :au_m and tbl = 'stock_movements'));

-- A cash sale through checkout (cashier).
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.complete_sale(format('{"client_ref": "%s", "payment_method": "cash", "age_verified": true, "items": [{"product_id": "%s", "quantity": 2}]}',
  gen_random_uuid(), :'au_p')::jsonb) ->> 'id' as au_s1 \gset
reset role;
select pg_temp.check('activity: a sale through checkout logs one sales row, by the cashier; its stock changes and the stock count are not logged',
  (select count(*) = 1 and bool_and(tbl = 'sales' and op = 'insert' and row_id = :'au_s1' and (new ->> 'total_cents')::int = 60000
                                    and actor = '22222222-2222-2222-2222-222222222222')
     from public.audit_log where id > :au_m)
  and exists (select 1 from public.stock_movements where sale_id = :'au_s1' and kind = 'sale'));

-- A Not paid yet sale to a made-up buyer, collected (cashier).
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.complete_sale(format('{"client_ref": "%s", "payment_method": "unpaid", "customer_name": "Buyer A", "age_verified": true, "items": [{"product_id": "%s", "quantity": 1}]}',
  gen_random_uuid(), :'au_p')::jsonb) ->> 'id' as au_s2 \gset
select public.record_payment(:'au_s2', 30000, 'gcash', 'ref1');
reset role;
select pg_temp.check('activity: collecting logs the payment; what the buyer still owes is not an edit of the sale',
  (select string_agg(tbl || ':' || op, ',' order by id) = 'sales:insert,sale_payments:insert' from public.audit_log where id > :au_m)
  and (select (new ->> 'amount_cents')::int = 30000 and new ->> 'sale_id' = :'au_s2'
         from public.audit_log where id > :au_m and tbl = 'sale_payments'));

-- A void (manager): what changed on the sale, not the pieces going back.
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.void_sale(:'au_s1', 'Wrong flavour');
reset role;
select pg_temp.check('activity: a void logs only what changed on the sale, not the pieces going back',
  (select count(*) = 1 and bool_and(tbl = 'sales' and op = 'update' and old ->> 'status' = 'completed' and new ->> 'status' = 'voided'
                                    and new ->> 'void_reason' = 'Wrong flavour' and not new ? 'total_cents')
     from public.audit_log where id > :au_m)
  and exists (select 1 from public.stock_movements where sale_id = :'au_s1' and kind = 'void'));

-- A loss, then the restock fixed (manager): the fix logs the pieces received, not the stock after each later change.
select id as au_mv from public.stock_movements where batch_id = :'au_b' and kind = 'restock' \gset
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.adjust_stock(:'au_p', 'waste', 1, null, 'Leaked', :'au_b');
select public.edit_stock_change(:'au_mv', 7, 20000);
reset role;
select pg_temp.check('activity: a loss logs once; fixing a restock logs its pieces, not the stock after each later change',
  (select string_agg(tbl || ':' || op, ',' order by id) = 'stock_movements:insert,stock_movements:update' from public.audit_log where id > :au_m)
  and (select old = '{"delta": 6}' and new = '{"delta": 7}' and row_id = :'au_mv' from public.audit_log where id > :au_m and op = 'update'));

-- An edit (owner): only the price changed; an update that changes nothing.
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.save_product(:'au_p', '{"brand": "Audit", "name": "Pod", "variant": "Kiwi", "price_cents": 32000, "cost_cents": 20000}');
update public.settings set business_name = business_name where id = 1;
reset role;
select pg_temp.check('activity: an edit logs only the fields that changed, old and new; an edit that changes nothing logs nothing',
  (select count(*) = 1 and bool_and(tbl = 'products' and op = 'update' and row_id = :'au_p'
                                    and old = '{"price_cents": 30000}' and new = '{"price_cents": 32000}')
     from public.audit_log where id > :au_m));

-- A delete (owner): the whole row as it was.
select coalesce(max(id), 0) as au_m from public.audit_log \gset
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.add_expense('{"category": "rent", "amount_cents": 50000, "note": "Audit rent"}') as au_e \gset
select public.delete_expense(:'au_e');
reset role;
select pg_temp.check('activity: a delete logs the whole row as it was',
  (select string_agg(op, ',' order by id) = 'insert,delete' from public.audit_log where id > :au_m and tbl = 'expenses')
  and (select new is null and row_id = :'au_e' and (old ->> 'amount_cents')::int = 50000 and old ->> 'note' = 'Audit rent'
         and old ->> 'category' = 'rent' from public.audit_log where id > :au_m and op = 'delete'));

-- The owner's feed: today, newest first, names and what each row was about.
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.audit_feed(public.manila_today(), public.manila_today()) as au_f \gset
select public.audit_feed(public.manila_today(), public.manila_today(), 'expenses') as au_fe \gset
select public.audit_feed(public.manila_today(), public.manila_today(), null, '33333333-3333-3333-3333-333333333333') as au_fm \gset
reset role;
select pg_temp.check('activity: the feed lists today newest first, each row with its person''s name and exactly the keys the app reads',
  (select bool_and((x.r ->> 'at')::timestamptz >= coalesce((y.r ->> 'at')::timestamptz, '-infinity'))
         from jsonb_array_elements(:'au_f'::jsonb -> 'rows') with ordinality x(r, n)
         left join jsonb_array_elements(:'au_f'::jsonb -> 'rows') with ordinality y(r, n) on y.n = x.n + 1)
  and jsonb_array_length(:'au_f'::jsonb -> 'rows') = (select count(*) from public.audit_log
                                                       where (at at time zone 'Asia/Manila')::date = public.manila_today())
  and not (:'au_f'::jsonb ->> 'more')::boolean
  and (select array_agg(k order by k) from jsonb_object_keys(:'au_f'::jsonb -> 'rows' -> 0) k)
      = '{actor,at,batch_no,buyer,id,name,new,old,op,product,row_id,sale_no,staff,tbl}'
  and (select array_agg(k order by k) from jsonb_object_keys(:'au_f'::jsonb) k) = '{more,people,rows}');
select pg_temp.check('activity: the feed names the sale, buyer, product, batch and staff each row is about',
  exists (select 1 from jsonb_array_elements(:'au_f'::jsonb -> 'rows') r
           where r ->> 'tbl' = 'sales' and r ->> 'op' = 'insert' and r ->> 'row_id' = :'au_s1' and r ->> 'name' = 'Cashier B'
             and (r ->> 'sale_no')::int = (select sale_number from public.sales where id = :'au_s1'))
  and exists (select 1 from jsonb_array_elements(:'au_f'::jsonb -> 'rows') r
               where r ->> 'tbl' = 'sale_payments' and r ->> 'buyer' = 'Buyer A' and r ->> 'name' = 'Cashier B'
                 and (r ->> 'sale_no')::int = (select sale_number from public.sales where id = :'au_s2'))
  and exists (select 1 from jsonb_array_elements(:'au_f'::jsonb -> 'rows') r
               where r ->> 'tbl' = 'stock_movements' and r ->> 'op' = 'insert' and r ->> 'product' = 'Audit Pod · Kiwi'
                 and (r ->> 'batch_no')::int = (select batch_no from public.stock_batches where id = :'au_b') and r ->> 'name' = 'Max Manager')
  and exists (select 1 from jsonb_array_elements(:'au_f'::jsonb -> 'rows') r
               where r ->> 'tbl' = 'products' and r ->> 'op' = 'update' and r ->> 'product' = 'Audit Pod · Kiwi' and r ->> 'name' = 'Olive Owner')
  and exists (select 1 from jsonb_array_elements(:'au_f'::jsonb -> 'rows') r
               where r ->> 'tbl' = 'profiles' and r ->> 'staff' = 'Max Manager'));
select pg_temp.check('activity: the feed filters by kind and by person, and lists the people',
  jsonb_array_length(:'au_fe'::jsonb -> 'rows') >= 2
  and (select bool_and(r ->> 'tbl' = 'expenses') from jsonb_array_elements(:'au_fe'::jsonb -> 'rows') r)
  and jsonb_array_length(:'au_fm'::jsonb -> 'rows') >= 4
  and (select bool_and(r ->> 'actor' = '33333333-3333-3333-3333-333333333333') from jsonb_array_elements(:'au_fm'::jsonb -> 'rows') r)
  and (:'au_f'::jsonb -> 'people') @> '[{"id": "33333333-3333-3333-3333-333333333333", "name": "Max Manager"}]'
  and jsonb_array_length(:'au_f'::jsonb -> 'people') = (select count(*) from public.profiles));

-- At most 500 rows, by Manila day: 501 on 1 Jan 2001 (the last at 23:59 Manila) and one at 00:00 on 2 Jan.
insert into public.audit_log (at, tbl, op) select timestamptz '2001-01-01 12:00+08', 'expenses', 'before' from generate_series(1, 500);
insert into public.audit_log (at, tbl, op) values ('2001-01-01 23:59+08', 'expenses', 'before'), ('2001-01-02 00:00+08', 'expenses', 'before');
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.audit_feed('2001-01-01', '2001-01-01') as au_c1, public.audit_feed('2001-01-02', '2001-01-02') as au_c2 \gset
reset role;
select pg_temp.check('activity: the feed shows at most 500 rows and says there are more; days are Manila days',
  jsonb_array_length(:'au_c1'::jsonb -> 'rows') = 500 and (:'au_c1'::jsonb ->> 'more')::boolean
  and (:'au_c1'::jsonb -> 'rows' -> 0 ->> 'at')::timestamptz = '2001-01-01 23:59+08'
  and jsonb_array_length(:'au_c2'::jsonb -> 'rows') = 1 and not (:'au_c2'::jsonb ->> 'more')::boolean);
delete from public.audit_log where at < '2001-01-03';

-- Nobody else: the manager and the cashier get 42501 from the feed and can't read the table; anon can do neither.
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select pg_temp.err_code('select public.audit_feed(current_date, current_date)') as au_mf,
       pg_temp.err_code('select count(*) from public.audit_log') as au_mt \gset
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select pg_temp.err_code('select public.audit_feed(current_date, current_date)') as au_cf,
       pg_temp.err_code('select count(*) from public.audit_log') as au_ct \gset
reset role;
select pg_temp.check('activity: a manager and a cashier get 42501 from the feed and can''t read or write the log',
  :'au_mf' = '42501' and :'au_mt' = '42501' and :'au_cf' = '42501' and :'au_ct' = '42501'
  and not has_table_privilege('authenticated', 'public.audit_log', 'select')
  and not has_table_privilege('authenticated', 'public.audit_log', 'insert')
  and not has_table_privilege('authenticated', 'public.audit_log', 'update')
  and not has_table_privilege('authenticated', 'public.audit_log', 'delete'));
select pg_temp.check('activity: anon can''t run the feed or read the log; nobody signed in can run the trigger or the backfill',
  not has_function_privilege('anon', 'public.audit_feed(date, date, text, uuid)', 'execute')
  and not has_table_privilege('anon', 'public.audit_log', 'select')
  and has_function_privilege('authenticated', 'public.audit_feed(date, date, text, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_row()', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_backfill()', 'execute'));
