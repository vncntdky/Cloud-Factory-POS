-- Selling reservations checks: supabase/migrations/20261225010000_sell_reservations.sql.
-- Included from pos_test.sql after report_helpers.sql (it uses clean_shop and :as_owner / :as_manager / :as_cashier) and
-- before money_test.sql. Runs on the emptied test shop; customers are made up. Reserving and cancelling are checked in
-- pos_test.sql.
reset role;
select pg_temp.clean_shop();

:as_owner
select public.save_product(null, '{"name": "Mint", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_mint \gset
select public.save_product(null, '{"name": "Mango", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_mango \gset
select public.save_product(null, '{"name": "Grape", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_grape \gset
select public.receive_batch(format('{"items": [{"product_id": "%s", "qty": 20, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 20, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 20, "unit_cost_cents": 14500}]}',
  :'sr_mint', :'sr_mango', :'sr_grape')::jsonb);

-- Hold pieces for someone; sell items [[product, pieces], …] with these reservations; what a reservation says now.
create function pg_temp.sr_hold(p_product uuid, p_name text, p_qty int) returns uuid language sql as $$
  select public.reserve_product(jsonb_build_object('product_id', p_product, 'customer_name', p_name, 'qty', p_qty));
$$;
create function pg_temp.sr_sell(p_items jsonb, p_buyer text, p_holds uuid[], p_more jsonb default '{}') returns jsonb language sql as $$
  select public.sell_reservations(
    jsonb_build_object('client_ref', gen_random_uuid(), 'payment_method', 'cash', 'age_verified', true, 'customer_name', p_buyer,
      'items', (select jsonb_agg(jsonb_build_object('product_id', i ->> 0, 'quantity', i -> 1)) from jsonb_array_elements(p_items) i))
    || p_more, p_holds);
$$;
create function pg_temp.sr_state(p_id uuid) returns text language sql as $$
  select concat_ws(' ', status, qty, case when sale_id is not null then 'with a sale' end) from public.reservations where id = p_id;
$$;
create function pg_temp.sr_left(p_product uuid) returns text language sql as $$
  select format('%s on the shelf, %s held', on_hand,
                (select coalesce(sum(qty), 0) from public.reservations where product_id = p_product and status = 'active'))
    from public.products where id = p_product;
$$;
grant execute on function pg_temp.sr_hold(uuid, text, int), pg_temp.sr_sell(jsonb, text, uuid[], jsonb), pg_temp.sr_state(uuid),
  pg_temp.sr_left(uuid) to authenticated;

-- ───────── Every reservation the sale fulfils closes with it ─────────
:as_cashier
select pg_temp.sr_hold(:'sr_mint', 'Juan Cruz', 3) as sr_a \gset
select pg_temp.sr_hold(:'sr_mango', 'Juan Cruz', 2) as sr_b \gset
select pg_temp.sr_hold(:'sr_mint', 'Maria Santos', 1) as sr_m \gset
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_mint', 3), jsonb_build_array(:'sr_mango', 2), jsonb_build_array(:'sr_grape', 1)),
  'Juan Cruz', array[:'sr_a', :'sr_b']::uuid[]) as sr_1 \gset
select pg_temp.check('sell reservations: two reserved products in one sale both close as sold, with that sale''s id, by who sold them',
  (select count(*) = 2 and bool_and(status = 'sold' and sale_id = (:'sr_1'::jsonb ->> 'id')::uuid and closed_at is not null
                                    and closed_by = '22222222-2222-2222-2222-222222222222')
     from public.reservations where id in (:'sr_a', :'sr_b')));
select pg_temp.check('sell reservations: the sale is an ordinary one (6 pieces at regular prices, the buyer''s name)',
  (:'sr_1'::jsonb ->> 'total_cents')::int = 192000 and (:'sr_1'::jsonb ->> 'sale_number')::int = 1
  and (select customer_name = 'Juan Cruz' and not reseller and (select sum(quantity) = 6 from public.sale_items where sale_id = s.id)
         from public.sales s where id = (:'sr_1'::jsonb ->> 'id')::uuid));
select pg_temp.check('sell reservations: another customer''s reservation of the same product stays, and the free count is right again',
  pg_temp.sr_state(:'sr_m') = 'active 1' and pg_temp.sr_left(:'sr_mint') = '17 on the shelf, 1 held'
  and pg_temp.sr_left(:'sr_mango') = '18 on the shelf, 0 held');

-- ───────── Another customer's reservation is never closed ─────────
select pg_temp.sr_hold(:'sr_mango', 'Juan Cruz', 2) as sr_c \gset
select pg_temp.expect_error('sell reservations: a sale to someone else is refused',
  format($$select pg_temp.sr_sell('[["%s", 2]]', 'Pedro Reyes', array['%s']::uuid[])$$, :'sr_mango', :'sr_c'),
  'Those pieces are reserved for Juan Cruz. Put that name on the sale');
select pg_temp.expect_error('sell reservations: so is a sale that closes two customers'' reservations',
  format($$select pg_temp.sr_sell('[["%s", 1], ["%s", 2]]', 'Juan Cruz', array['%s', '%s']::uuid[])$$, :'sr_mint', :'sr_mango', :'sr_c', :'sr_m'),
  'Those pieces are reserved for Maria Santos');
select pg_temp.expect_error('sell reservations: with no name typed too',
  format($$select pg_temp.sr_sell('[["%s", 1], ["%s", 2]]', null, array['%s', '%s']::uuid[])$$, :'sr_mint', :'sr_mango', :'sr_c', :'sr_m'),
  'Those pieces are reserved for Maria Santos');
select pg_temp.expect_error('sell reservations: a sale the database refuses closes nothing (cash short)',
  format($$select pg_temp.sr_sell('[["%s", 2]]', 'Juan Cruz', array['%s']::uuid[], '{"tendered_cents": 100}')$$, :'sr_mango', :'sr_c'),
  'Cash received is less than the total');
select pg_temp.check('sell reservations: the refused sales left everything as it was',
  (select count(*) = 1 from public.sales) and pg_temp.sr_state(:'sr_c') = 'active 2' and pg_temp.sr_state(:'sr_m') = 'active 1'
  and pg_temp.sr_left(:'sr_mint') = '17 on the shelf, 1 held' and pg_temp.sr_left(:'sr_mango') = '18 on the shelf, 2 held');

-- ───────── The same customer, however the name is typed ─────────
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_mango', 2)), '  juan   CRUZ ', array[:'sr_c']::uuid[]);
select pg_temp.check('sell reservations: capitals and spaces in the name don''t matter', pg_temp.sr_state(:'sr_c') = 'sold 2 with a sale');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_mint', 1)), '', array[:'sr_m']::uuid[]);
select pg_temp.check('sell reservations: a sale with no name closes it too, and stays without one',
  pg_temp.sr_state(:'sr_m') = 'sold 1 with a sale'
  and (select s.customer_name is null from public.sales s join public.reservations h on h.sale_id = s.id where h.id = :'sr_m'));

-- ───────── Fewer or more pieces than held ─────────
select pg_temp.sr_hold(:'sr_grape', 'Ana Lim', 3) as sr_d \gset
select format('{"client_ref": "%s", "payment_method": "cash", "age_verified": true, "customer_name": "Ana Lim", "items": [{"product_id": "%s", "quantity": 2}]}',
  gen_random_uuid(), :'sr_grape') as sr_tap \gset
select public.sell_reservations(:'sr_tap', array[:'sr_d']::uuid[]) as sr_2 \gset
select pg_temp.check('sell reservations: fewer pieces than held: the rest stays reserved',
  pg_temp.sr_state(:'sr_d') = 'active 1' and pg_temp.sr_left(:'sr_grape') = '17 on the shelf, 1 held');
select public.sell_reservations(:'sr_tap', array[:'sr_d']::uuid[]) as sr_3 \gset
select pg_temp.check('sell reservations: the same tap sent twice is one sale, and takes the pieces off the reservation once',
  (:'sr_3'::jsonb ->> 'repeat')::boolean and :'sr_3'::jsonb ->> 'id' = :'sr_2'::jsonb ->> 'id'
  and pg_temp.sr_state(:'sr_d') = 'active 1' and pg_temp.sr_left(:'sr_grape') = '17 on the shelf, 1 held');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_grape', 4)), 'Ana Lim', array[:'sr_d']::uuid[]) as sr_4 \gset
select pg_temp.check('sell reservations: more pieces than held: it closes with the sale that took its last piece',
  (select status = 'sold' and sale_id = (:'sr_4'::jsonb ->> 'id')::uuid from public.reservations where id = :'sr_d')
  and pg_temp.sr_left(:'sr_grape') = '13 on the shelf, 0 held');

-- Two reservations of one product: the one sent first fills first, whichever is older.
select pg_temp.sr_hold(:'sr_grape', 'Ana Lim', 2) as sr_old \gset
select pg_temp.sr_hold(:'sr_grape', 'Ana Lim', 3) as sr_new \gset
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_grape', 4)), 'Ana Lim', array[:'sr_new', :'sr_old']::uuid[]);
select pg_temp.check('sell reservations: two of one product fill in the order sent (4 pieces: the 3, then 1 of the 2)',
  pg_temp.sr_state(:'sr_new') = 'sold 3 with a sale' and pg_temp.sr_state(:'sr_old') = 'active 1');

-- ───────── What isn't sold here stays; what is closed stays closed ─────────
select pg_temp.sr_hold(:'sr_mint', 'Ana Lim', 2) as sr_e \gset
select public.close_reservation(:'sr_e');
select pg_temp.sr_hold(:'sr_mango', 'Ana Lim', 1) as sr_f \gset
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_mint', 2)), 'Ana Lim', array[:'sr_e', :'sr_f', gen_random_uuid()]::uuid[]) as sr_5 \gset
select pg_temp.check('sell reservations: one cancelled meanwhile stays cancelled and the sale stands',
  pg_temp.sr_state(:'sr_e') = 'cancelled 2' and exists (select 1 from public.sales where id = (:'sr_5'::jsonb ->> 'id')::uuid));
select pg_temp.check('sell reservations: one whose product isn''t in the sale stays as it was', pg_temp.sr_state(:'sr_f') = 'active 1');
select public.close_reservation(:'sr_f');
select pg_temp.check('sell reservations: cancelling still works', pg_temp.sr_state(:'sr_f') = 'cancelled 1');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_mint', 1)), 'Ana Lim', '{}'::uuid[]);
select pg_temp.check('sell reservations: with none sent it is an ordinary sale', pg_temp.sr_state(:'sr_old') = 'active 1'
  and pg_temp.sr_left(:'sr_mint') = '13 on the shelf, 0 held');

-- ───────── A reseller's reservations, in one sale at the agreed prices (SOP 20) ─────────
:as_manager
select pg_temp.sr_hold(:'sr_mint', 'Zed Reseller', 5) as sr_g \gset
select pg_temp.sr_hold(:'sr_mango', 'Zed Reseller', 5) as sr_h \gset
select pg_temp.sr_sell('[]', 'Zed Reseller', array[:'sr_g', :'sr_h']::uuid[],
  format('{"reseller": true, "items": [{"product_id": "%s", "quantity": 5, "price_cents": 28000}, {"product_id": "%s", "quantity": 5, "price_cents": 27000}]}',
    :'sr_mint', :'sr_mango')::jsonb) as sr_6 \gset
select pg_temp.check('sell reservations: a reseller''s two flavours close in one sale at reseller prices',
  (:'sr_6'::jsonb ->> 'reseller')::boolean and (:'sr_6'::jsonb ->> 'total_cents')::int = 275000
  and pg_temp.sr_state(:'sr_g') = 'sold 5 with a sale' and pg_temp.sr_state(:'sr_h') = 'sold 5 with a sale');

-- ───────── Who may; the activity log ─────────
reset role;
select pg_temp.check('sell reservations: the activity log has the pieces taken off and the close, by the cashier',
  (select count(*) = 1 from public.audit_log where tbl = 'reservations' and op = 'update' and row_id = :'sr_d'
     and old ->> 'qty' = '3' and new ->> 'qty' = '1' and actor = '22222222-2222-2222-2222-222222222222')
  and (select count(*) = 1 from public.audit_log where tbl = 'reservations' and op = 'update' and row_id = :'sr_d'
     and new ->> 'status' = 'sold' and actor = '22222222-2222-2222-2222-222222222222'));
select pg_temp.check('sell reservations: signed-in people only, and nobody writes to reservations directly',
  not has_function_privilege('anon', 'public.sell_reservations(jsonb, uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.sell_reservations(jsonb, uuid[])', 'execute')
  and not has_table_privilege('authenticated', 'public.reservations', 'update'));
update public.profiles set active = false where id = '22222222-2222-2222-2222-222222222222';
:as_cashier
select pg_temp.expect_error('sell reservations: an account that is switched off can''t sell',
  format($$select pg_temp.sr_sell('[["%s", 1]]', 'Ana Lim', array['%s']::uuid[])$$, :'sr_grape', :'sr_old'), 'Your account isn''t active');
reset role;
update public.profiles set active = true where id = '22222222-2222-2222-2222-222222222222';
