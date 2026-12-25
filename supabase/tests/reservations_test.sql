-- Selling reservations checks: supabase/migrations/20261225010000_sell_reservations.sql, and 20261225020000_sale_keeps_reserved_pieces.sql
-- (a sale can't take pieces reserved for another customer) at the end.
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

-- ───────── Pieces reserved for another customer stay on the shelf ─────────
-- A sale rung up on Sell, not from a reservation: items [[product, pieces], …].
create function pg_temp.sr_ring(p_items jsonb, p_buyer text, p_more jsonb default '{}') returns jsonb language sql as $$
  select public.complete_sale(
    jsonb_build_object('client_ref', gen_random_uuid(), 'payment_method', 'cash', 'age_verified', true, 'customer_name', p_buyer,
      'items', (select jsonb_agg(jsonb_build_object('product_id', i ->> 0, 'quantity', i -> 1)) from jsonb_array_elements(p_items) i))
    || p_more);
$$;
grant execute on function pg_temp.sr_ring(jsonb, text, jsonb) to authenticated;
:as_owner
select public.save_product(null, '{"name": "Cherry", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_cherry \gset
select public.save_product(null, '{"name": "Lime", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_lime \gset
select public.save_product(null, '{"name": "Plum", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_plum \gset
select public.receive_batch(format('{"items": [{"product_id": "%s", "qty": 4, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 10, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 4, "unit_cost_cents": 14500}]}',
  :'sr_cherry', :'sr_lime', :'sr_plum')::jsonb) as sr_batch \gset

-- The bug: 4 on the shelf, 3 held for Juan, and a sale of all 4 to Ana went through.
:as_cashier
select pg_temp.sr_hold(:'sr_cherry', 'Juan Cruz', 3) as sr_j \gset
select count(*) as sr_sales from public.sales \gset
select pg_temp.expect_error('reserved pieces: 4 on the shelf, 3 held for Juan: a sale of all 4 to Ana is refused, in the register''s words',
  format($$select pg_temp.sr_ring('[["%s", 4]]', 'Ana Lim')$$, :'sr_cherry'), 'Only 1 of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: the same product on two lines counts together',
  format($$select pg_temp.sr_ring('[["%1$s", 1], ["%1$s", 1]]', 'Ana Lim')$$, :'sr_cherry'), 'Only 1 of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: one product short, and nothing else in the sale is sold',
  format($$select pg_temp.sr_ring('[["%s", 2], ["%s", 2]]', 'Ana Lim')$$, :'sr_lime', :'sr_cherry'), 'Only 1 of Cherry free to sell (3 reserved)');
select pg_temp.check('reserved pieces: a refused sale changes nothing',
  (select count(*) = :sr_sales from public.sales) and pg_temp.sr_state(:'sr_j') = 'active 3'
  and pg_temp.sr_left(:'sr_cherry') = '4 on the shelf, 3 held' and pg_temp.sr_left(:'sr_lime') = '10 on the shelf, 0 held');
select format('{"client_ref": "%s", "payment_method": "cash", "age_verified": true, "customer_name": "Ana Lim", "items": [{"product_id": "%s", "quantity": 1}]}',
  gen_random_uuid(), :'sr_cherry') as sr_tap2 \gset
select public.complete_sale(:'sr_tap2') as sr_7 \gset
select pg_temp.check('reserved pieces: the piece that is free sells', pg_temp.sr_left(:'sr_cherry') = '3 on the shelf, 3 held');
select pg_temp.check('reserved pieces: the same tap sent twice is still answered with the sale made, with none free now',
  (select r ->> 'id' = :'sr_7'::jsonb ->> 'id' and (r ->> 'repeat')::boolean from public.complete_sale(:'sr_tap2') r));
select pg_temp.expect_error('reserved pieces: none free, and it says so',
  format($$select pg_temp.sr_ring('[["%s", 1]]', 'Ana Lim')$$, :'sr_cherry'), 'None of Cherry free to sell (3 reserved)');
-- It would not close the reservation, and two buyers can share a first name: Sell next to the name does both.
select pg_temp.expect_error('reserved pieces: nor to Juan when rung up by hand',
  format($$select pg_temp.sr_ring('[["%s", 1]]', 'Juan Cruz')$$, :'sr_cherry'), 'None of Cherry free to sell (3 reserved)');

-- What doesn't free them: an id that isn't one of this product's open reservations.
select pg_temp.sr_hold(:'sr_lime', 'Ana Lim', 1) as sr_l \gset
select pg_temp.expect_error('reserved pieces: selling Ana''s reservation of another product doesn''t free Juan''s pieces',
  format($$select pg_temp.sr_sell('[["%s", 1], ["%s", 1]]', 'Ana Lim', array['%s']::uuid[])$$, :'sr_lime', :'sr_cherry', :'sr_l'),
  'None of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: nor does an unknown reservation',
  format($$select pg_temp.sr_sell('[["%s", 1]]', 'Ana Lim', array[gen_random_uuid()])$$, :'sr_cherry'), 'None of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: nor an empty one in the list',
  format($$select pg_temp.sr_sell('[["%s", 1]]', 'Ana Lim', array[null]::uuid[])$$, :'sr_cherry'), 'None of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: nor no list at all',
  format($$select pg_temp.sr_sell('[["%s", 1]]', 'Ana Lim', null)$$, :'sr_cherry'), 'None of Cherry free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: nor Juan''s own, sold to Ana',
  format($$select pg_temp.sr_sell('[["%s", 1]]', 'Ana Lim', array['%s']::uuid[])$$, :'sr_cherry', :'sr_j'), 'Those pieces are reserved for Juan Cruz');

-- A customer's own reservation: fewer pieces than it holds, the same, more.
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_cherry', 1)), 'Juan Cruz', array[:'sr_j']::uuid[]);
select pg_temp.check('reserved pieces: Juan''s own sell to Juan: 1 of the 3, with no piece free for anyone else',
  pg_temp.sr_state(:'sr_j') = 'active 2' and pg_temp.sr_left(:'sr_cherry') = '2 on the shelf, 2 held');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_cherry', 2)), 'Juan Cruz', array[:'sr_j']::uuid[]);
select pg_temp.check('reserved pieces: then the last 2, all that Juan has left',
  pg_temp.sr_state(:'sr_j') = 'sold 2 with a sale' and pg_temp.sr_left(:'sr_cherry') = '0 on the shelf, 0 held');
select pg_temp.sr_hold(:'sr_lime', 'Juan Cruz', 4) as sr_k \gset
select pg_temp.sr_hold(:'sr_lime', 'Juan Cruz', 2) as sr_k2 \gset
select pg_temp.expect_error('reserved pieces: more than Juan holds, up to what is held for others (10 on the shelf, Juan''s 4 and 2, Ana''s 1)',
  format($$select pg_temp.sr_sell('[["%s", 10]]', 'Juan Cruz', array['%s', '%s']::uuid[])$$, :'sr_lime', :'sr_k', :'sr_k2'),
  'Only 9 of Lime free to sell (1 reserved)');
select pg_temp.expect_error('reserved pieces: another reservation of Juan''s that this sale doesn''t sell stays held',
  format($$select pg_temp.sr_sell('[["%s", 8]]', 'Juan Cruz', array['%s']::uuid[])$$, :'sr_lime', :'sr_k'),
  'Only 7 of Lime free to sell (3 reserved)');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_lime', 9)), 'Juan Cruz', array[:'sr_k', :'sr_k2']::uuid[]);
select pg_temp.check('reserved pieces: 9 sell to Juan (the 6 held and the 3 free); Ana''s 1 is still there',
  pg_temp.sr_state(:'sr_k') = 'sold 4 with a sale' and pg_temp.sr_state(:'sr_k2') = 'sold 2 with a sale'
  and pg_temp.sr_state(:'sr_l') = 'active 1' and pg_temp.sr_left(:'sr_lime') = '1 on the shelf, 1 held');

-- Cancelled pieces are anyone's again; a shelf short of what is promised has none free, and the customer gets what is there.
select public.close_reservation(:'sr_l');
select pg_temp.sr_ring(jsonb_build_array(jsonb_build_array(:'sr_lime', 1)), 'Pedro Reyes');
select pg_temp.check('reserved pieces: a cancelled reservation holds nothing', pg_temp.sr_left(:'sr_lime') = '0 on the shelf, 0 held');
select pg_temp.sr_hold(:'sr_plum', 'Maria Santos', 3) as sr_n \gset
:as_manager
select public.adjust_stock(:'sr_plum', 'waste', 2, null, 'Damaged', :'sr_batch');
select pg_temp.expect_error('reserved pieces: 2 on the shelf, 3 promised: none free, and never a number below 0',
  format($$select pg_temp.sr_ring('[["%s", 1]]', 'Pedro Reyes')$$, :'sr_plum'), 'None of Plum free to sell (3 reserved)');
select pg_temp.expect_error('reserved pieces: Maria''s 3 are not all there: the count check says so',
  format($$select pg_temp.sr_sell('[["%s", 3]]', 'Maria Santos', array['%s']::uuid[])$$, :'sr_plum', :'sr_n'), 'Only 2 left of Plum');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_plum', 2)), 'Maria Santos', array[:'sr_n']::uuid[]);
select pg_temp.check('reserved pieces: Maria can still have the 2 that are, and 1 stays promised',
  pg_temp.sr_state(:'sr_n') = 'active 1' and pg_temp.sr_left(:'sr_plum') = '0 on the shelf, 1 held');
select public.close_reservation(:'sr_n');

-- Past its Hold until day it still holds them, until someone cancels it (End of day, SOP 12).
:as_owner
select public.save_product(null, '{"name": "Fig", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_fig \gset
select public.receive_batch(format('{"items": [{"product_id": "%s", "qty": 5, "unit_cost_cents": 14500}]}', :'sr_fig')::jsonb) as sr_batch2 \gset
:as_cashier
select pg_temp.sr_hold(:'sr_fig', 'Juan Cruz', 2) as sr_q \gset
select pg_temp.sr_hold(:'sr_fig', 'Maria Santos', 2) as sr_r \gset
reset role;
update public.reservations set hold_until = public.manila_today() - 3 where id = :'sr_q';
:as_cashier
select pg_temp.expect_error('reserved pieces: a reservation past its Hold until day still counts',
  format($$select pg_temp.sr_ring('[["%s", 2]]', 'Ana Lim')$$, :'sr_fig'), 'Only 1 of Fig free to sell (4 reserved)');

-- ───────── Sell anyway: the owner or a manager lets pieces come off the reservations named ─────────
-- Fig: 5 on the shelf, Juan's 2, then Maria's 2. {reservation: pieces that may come off it}.
create function pg_temp.sr_anyway(p_product uuid, p_qty int, p_take jsonb, p_buyer text default 'Ana Lim', p_more jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.sr_ring(jsonb_build_array(jsonb_build_array(p_product, p_qty)), p_buyer, jsonb_build_object('take_reserved', p_take) || p_more);
$$;
grant execute on function pg_temp.sr_anyway(uuid, int, jsonb, text, jsonb) to authenticated;
select pg_temp.expect_error('sell anyway: not staff',
  format($$select pg_temp.sr_anyway('%s', 2, '{"%s": 1}')$$, :'sr_fig', :'sr_r'), 'Selling pieces reserved for someone else needs an owner or manager');
select pg_temp.expect_error('sell anyway: staff can''t in a customer''s own reservation either',
  format($$select pg_temp.sr_sell('[["%s", 4]]', 'Juan Cruz', array['%s']::uuid[], '{"take_reserved": {"%s": 1}}')$$, :'sr_fig', :'sr_q', :'sr_r'),
  'Selling pieces reserved for someone else needs an owner or manager');
:as_owner
select pg_temp.expect_error('sell anyway: the owner''s ordinary sale is refused like anyone''s',
  format($$select pg_temp.sr_ring('[["%s", 2]]', 'Ana Lim')$$, :'sr_fig'), 'Only 1 of Fig free to sell (4 reserved)');
:as_manager
select pg_temp.expect_error('sell anyway: so is a manager''s',
  format($$select pg_temp.sr_ring('[["%s", 2]]', 'Ana Lim')$$, :'sr_fig'), 'Only 1 of Fig free to sell (4 reserved)');
select pg_temp.expect_error('sell anyway: refused when more must come off than was let (another phone reserved more since)',
  format($$select pg_temp.sr_anyway('%s', 4, '{"%s": 2}')$$, :'sr_fig', :'sr_r'), 'Only 1 of Fig free to sell (4 reserved)');
select pg_temp.expect_error('sell anyway: 0 or fewer pieces, an unknown reservation and another product''s don''t help',
  format($$select pg_temp.sr_anyway('%s', 2, '{"%s": 0, "%s": -5, "%s": 9, "%s": 9, "Juan": 9}')$$, :'sr_fig', :'sr_q', :'sr_r', gen_random_uuid(), :'sr_old'),
  'Only 1 of Fig free to sell (4 reserved)');
select pg_temp.expect_error('sell anyway: a list of reservations with no pieces isn''t enough',
  format($$select pg_temp.sr_ring('[["%s", 2]]', 'Ana Lim', '{"take_reserved": ["%s", "%s"]}')$$, :'sr_fig', :'sr_q', :'sr_r'),
  'Only 1 of Fig free to sell (4 reserved)');
select pg_temp.check('sell anyway: the refused ones took nothing off any reservation',
  pg_temp.sr_state(:'sr_q') = 'active 2' and pg_temp.sr_state(:'sr_r') = 'active 2' and pg_temp.sr_left(:'sr_fig') = '5 on the shelf, 4 held'
  and pg_temp.sr_state(:'sr_old') = 'active 1');  -- Ana's Grape
select pg_temp.sr_anyway(:'sr_fig', 2, jsonb_build_object(:'sr_r', 1)) as sr_8 \gset
select pg_temp.check('sell anyway: a manager sells 2 with 1 free: 1 comes off Maria''s, the rest stays open',
  pg_temp.sr_state(:'sr_r') = 'active 1' and pg_temp.sr_state(:'sr_q') = 'active 2' and pg_temp.sr_left(:'sr_fig') = '3 on the shelf, 3 held');
select pg_temp.sr_anyway(:'sr_fig', 1, jsonb_build_object(:'sr_q', 2, :'sr_r', 1));
select pg_temp.check('sell anyway: only what the sale needs comes off, the newest reservation first; with nothing left it is cancelled, not sold',
  pg_temp.sr_state(:'sr_r') = 'cancelled 1' and pg_temp.sr_state(:'sr_q') = 'active 2' and pg_temp.sr_left(:'sr_fig') = '2 on the shelf, 2 held'
  and (select closed_by = '33333333-3333-3333-3333-333333333333' and closed_at is not null from public.reservations where id = :'sr_r'));
select pg_temp.expect_error('sell anyway: never more than the shelf has',
  format($$select pg_temp.sr_anyway('%s', 3, '{"%s": 2}')$$, :'sr_fig', :'sr_q'), 'Only 2 left of Fig');
:as_owner
select format('{"client_ref": "%s", "payment_method": "cash", "age_verified": true, "customer_name": "Ana Lim", "items": [{"product_id": "%s", "quantity": 1}], "take_reserved": {"%s": 1}}',
  gen_random_uuid(), :'sr_fig', :'sr_q') as sr_tap3 \gset
select public.complete_sale(:'sr_tap3') as sr_9 \gset
select pg_temp.check('sell anyway: the owner too, and the same tap sent twice takes it off once',
  (select r ->> 'id' = :'sr_9'::jsonb ->> 'id' and (r ->> 'repeat')::boolean from public.complete_sale(:'sr_tap3') r)
  and pg_temp.sr_state(:'sr_q') = 'active 1' and pg_temp.sr_left(:'sr_fig') = '1 on the shelf, 1 held');
select pg_temp.sr_anyway(:'sr_fig', 1, jsonb_build_object(:'sr_q', 1), 'Zed Reseller',
  jsonb_build_object('reseller', true, 'items', jsonb_build_array(jsonb_build_object('product_id', :'sr_fig', 'quantity', 1, 'price_cents', 28000)))) as sr_10 \gset
select pg_temp.check('sell anyway: at a reseller price as well',
  (:'sr_10'::jsonb ->> 'reseller')::boolean and pg_temp.sr_state(:'sr_q') = 'cancelled 1' and pg_temp.sr_left(:'sr_fig') = '0 on the shelf, 0 held');

-- Two customers, and a shelf that lost pieces: neither gets the other's, until the manager says whose.
select public.adjust_stock(:'sr_fig', 'count', 5, null, null, :'sr_batch2');
:as_cashier
select pg_temp.sr_hold(:'sr_fig', 'Juan Cruz', 3) as sr_q \gset
select pg_temp.sr_hold(:'sr_fig', 'Maria Santos', 2) as sr_r \gset
:as_manager
select public.adjust_stock(:'sr_fig', 'waste', 2, null, 'Damaged', :'sr_batch2');
:as_cashier
select pg_temp.expect_error('sell anyway: 3 on the shelf for Juan''s 3 and Maria''s 2: Juan''s pick-up would take Maria''s',
  format($$select pg_temp.sr_sell('[["%s", 3]]', 'Juan Cruz', array['%s']::uuid[])$$, :'sr_fig', :'sr_q'), 'Only 1 of Fig free to sell (2 reserved)');
:as_manager
select pg_temp.expect_error('sell anyway: the reservation being sold can''t be the one that gives way',
  format($$select pg_temp.sr_sell('[["%s", 3]]', 'Juan Cruz', array['%s']::uuid[], '{"take_reserved": {"%s": 3}}')$$, :'sr_fig', :'sr_q', :'sr_q'),
  'Only 1 of Fig free to sell (2 reserved)');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_fig', 3)), 'Juan Cruz', array[:'sr_q']::uuid[],
  jsonb_build_object('take_reserved', jsonb_build_object(:'sr_r', 2)));
select pg_temp.check('sell anyway: with a customer''s own reservation: Juan''s is sold, Maria''s cancelled',
  pg_temp.sr_state(:'sr_q') = 'sold 3 with a sale' and pg_temp.sr_state(:'sr_r') = 'cancelled 2' and pg_temp.sr_left(:'sr_fig') = '0 on the shelf, 0 held');
reset role;
select pg_temp.check('sell anyway: the activity log has what came off and the cancelling, by the manager',
  (select count(*) = 1 from public.audit_log where tbl = 'reservations' and op = 'update' and old ->> 'qty' = '2' and new ->> 'qty' = '1'
     and actor = '33333333-3333-3333-3333-333333333333')
  and (select count(*) = 1 from public.audit_log where tbl = 'reservations' and op = 'update' and row_id = :'sr_r'
     and new ->> 'status' = 'cancelled' and actor = '33333333-3333-3333-3333-333333333333'));

-- ───────── "Let the register sell more than the stock count" on: reserved pieces stay protected ─────────
-- Guava isn't counted in yet: 0 on the shelf, by the app.
update public.settings set allow_negative_stock = true where id = 1;
:as_owner
select public.save_product(null, '{"name": "Guava", "new_category": "Pods", "price_cents": 32000, "cost_cents": 14500}') as sr_guava \gset
:as_cashier
select pg_temp.sr_hold(:'sr_guava', 'Juan Cruz', 2) as sr_s \gset
select pg_temp.expect_error('selling past the count: not when pieces are reserved for someone else',
  format($$select pg_temp.sr_ring('[["%s", 1]]', 'Ana Lim')$$, :'sr_guava'), 'None of Guava free to sell (2 reserved)');
select pg_temp.sr_ring(jsonb_build_array(jsonb_build_array(:'sr_fig', 1)), 'Ana Lim');
select pg_temp.check('selling past the count: a product nobody reserved sells as before', pg_temp.sr_left(:'sr_fig') = '-1 on the shelf, 0 held');
select pg_temp.sr_sell(jsonb_build_array(jsonb_build_array(:'sr_guava', 1)), 'Juan Cruz', array[:'sr_s']::uuid[]);
select pg_temp.check('selling past the count: a customer''s own reservation too',
  pg_temp.sr_state(:'sr_s') = 'active 1' and pg_temp.sr_left(:'sr_guava') = '-1 on the shelf, 1 held');
:as_manager
select public.adjust_stock(:'sr_guava', 'count', 9, null, null, :'sr_batch2');
:as_cashier
select pg_temp.sr_ring(jsonb_build_array(jsonb_build_array(:'sr_guava', 8)), 'Ana Lim');
select pg_temp.check('selling past the count: once it is counted in, what is free sells', pg_temp.sr_left(:'sr_guava') = '1 on the shelf, 1 held');
:as_owner
select pg_temp.sr_anyway(:'sr_guava', 3, jsonb_build_object(:'sr_s', 1));
select pg_temp.check('selling past the count: Sell anyway, and then the count stops nothing',
  pg_temp.sr_state(:'sr_s') = 'cancelled 1' and pg_temp.sr_left(:'sr_guava') = '-2 on the shelf, 0 held');
reset role;
update public.settings set allow_negative_stock = false where id = 1;

-- ───────── Two phones at once ─────────
-- Each phone is a connection of its own (dblink, part of the postgresql package). The first one's part is done but not
-- saved yet when the second one's starts: the second must wait for it, then go by what it did. That holds as long as a
-- sale and reserve_product both lock the product's row before they look at its pieces. Answers what the second was told.
reset role;
create schema sr_phones;
create extension dblink schema sr_phones;
\set sr_link 'host=' :HOST ' port=' :PORT ' dbname=' :DBNAME ' user=' :USER
create function pg_temp.sr_together(p_link text, p_first text, p_second text) returns text language plpgsql as $$
declare
  v_pid    int[] := '{}';
  v_waited boolean := false;
  v_said   text := 'done';
  v_phone  text;
begin
  foreach v_phone in array array['first', 'second'] loop
    perform sr_phones.dblink_connect(v_phone, p_link);
    v_pid := v_pid || (select pid from sr_phones.dblink(v_phone, 'select pg_backend_pid()') t(pid int));
    perform sr_phones.dblink_exec(v_phone, 'set role authenticated; set request.jwt.claim.sub = ''22222222-2222-2222-2222-222222222222''');
  end loop;
  perform sr_phones.dblink_exec('first', 'begin');
  perform * from sr_phones.dblink('first', p_first) t(answer text);
  perform sr_phones.dblink_send_query('second', p_second);
  for i in 1..1000 loop  -- at most 10 seconds, in practice one or two rounds
    v_waited := v_pid[1] = any (pg_blocking_pids(v_pid[2]));
    exit when v_waited or sr_phones.dblink_is_busy('second') = 0;
    perform pg_sleep(0.01);
  end loop;
  perform sr_phones.dblink_exec('first', 'commit');
  begin
    perform * from sr_phones.dblink_get_result('second') t(answer text);
  exception when others then
    v_said := sqlerrm;
  end;
  perform sr_phones.dblink_disconnect('first'), sr_phones.dblink_disconnect('second');
  return case when v_waited then 'waited: ' else 'did not wait: ' end || v_said;
end $$;
-- What each phone sends: reserve pieces, or sell them (from these reservations, or rung up by hand).
create function pg_temp.sr_reserves(p_product uuid, p_name text, p_qty int) returns text language sql as $$
  select format('select public.reserve_product(%L)::text', jsonb_build_object('product_id', p_product, 'customer_name', p_name, 'qty', p_qty));
$$;
create function pg_temp.sr_sells(p_product uuid, p_name text, p_qty int, p_holds uuid[] default null) returns text language sql as $$
  select format(case when p_holds is null then 'select public.complete_sale(%L)::text' else 'select public.sell_reservations(%L, %L)::text' end,
    jsonb_build_object('client_ref', gen_random_uuid(), 'payment_method', 'cash', 'age_verified', true, 'customer_name', p_name,
      'items', jsonb_build_array(jsonb_build_object('product_id', p_product, 'quantity', p_qty))), p_holds);
$$;
:as_owner
select public.receive_batch(format('{"items": [{"product_id": "%s", "qty": 4, "unit_cost_cents": 14500}, {"product_id": "%s", "qty": 4, "unit_cost_cents": 14500}]}',
  :'sr_cherry', :'sr_plum')::jsonb);
reset role;
select pg_temp.check('two phones: 3 of 4 are being reserved for Juan while the other phone sells all 4: the sale waits, then is refused',
  pg_temp.sr_together(:'sr_link', pg_temp.sr_reserves(:'sr_cherry', 'Juan Cruz', 3), pg_temp.sr_sells(:'sr_cherry', 'Ana Lim', 4))
    = 'waited: Only 1 of Cherry free to sell (3 reserved)'
  and pg_temp.sr_left(:'sr_cherry') = '4 on the shelf, 3 held');
select pg_temp.check('two phones: the last free piece is being sold while the other phone reserves it: none left to reserve',
  pg_temp.sr_together(:'sr_link', pg_temp.sr_sells(:'sr_cherry', 'Ana Lim', 1), pg_temp.sr_reserves(:'sr_cherry', 'Maria Santos', 1))
    = 'waited: Only 0 left to reserve'
  and pg_temp.sr_left(:'sr_cherry') = '3 on the shelf, 3 held');
select id as sr_o from public.reservations where product_id = :'sr_cherry' and status = 'active' and customer_name = 'Juan Cruz' \gset
select pg_temp.check('two phones: both sell Juan''s reservation: once',
  pg_temp.sr_together(:'sr_link', pg_temp.sr_sells(:'sr_cherry', 'Juan Cruz', 3, array[:'sr_o']::uuid[]),
                      pg_temp.sr_sells(:'sr_cherry', 'Juan Cruz', 3, array[:'sr_o']::uuid[])) like 'waited: Only 0 left of Cherry.%'
  and pg_temp.sr_state(:'sr_o') = 'sold 3 with a sale' and pg_temp.sr_left(:'sr_cherry') = '0 on the shelf, 0 held');
:as_cashier
select pg_temp.sr_hold(:'sr_plum', 'Maria Santos', 3);
reset role;
select pg_temp.check('two phones: both sell the last free piece: once',
  pg_temp.sr_together(:'sr_link', pg_temp.sr_sells(:'sr_plum', 'Ana Lim', 1), pg_temp.sr_sells(:'sr_plum', 'Pedro Reyes', 1))
    = 'waited: None of Plum free to sell (3 reserved)'
  and pg_temp.sr_left(:'sr_plum') = '3 on the shelf, 3 held');
drop extension dblink;
drop schema sr_phones;

-- ───────── Only the two checkouts can say which reservations are sold ─────────
select pg_temp.check('reserved pieces: the app can''t call make_sale, or it could sell anyone''s pieces',
  not has_function_privilege('anon', 'public.make_sale(jsonb, uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.make_sale(jsonb, uuid[])', 'execute')
  and not has_function_privilege('anon', 'public.complete_sale(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.complete_sale(jsonb)', 'execute'));
