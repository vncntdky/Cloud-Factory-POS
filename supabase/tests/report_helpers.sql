-- Shared scaffold for the report checks (money, plan, opportunity, scorecard, risk, golden).
-- Owner: package P0 (the lead). Included from the end of pos_test.sql, after every older check.
--
--   select pg_temp.clean_shop();   -- as postgres, in a statement of its own: empties the test shop, resets settings and staff
--   :as_owner   :as_manager   :as_cashier   -- psql variables: sign in as that person (role authenticated)
--   reset role;                    -- back to postgres (for fixtures and internal *_at functions)
--
-- Fixture inserts that skip the app's rules run as postgres inside
--   begin; set local session_replication_role = replica; … commit;
-- Dates are relative to the run day (public.manila_today() - n) so the suite never goes stale.
-- Buyers in fixtures are made up ("Zed Buyer", "Buyer 07"); never real names.
reset role;

\set as_owner 'set role authenticated; set request.jwt.claim.sub = ''11111111-1111-1111-1111-111111111111'';'
\set as_manager 'set role authenticated; set request.jwt.claim.sub = ''33333333-3333-3333-3333-333333333333'';'
\set as_cashier 'set role authenticated; set request.jwt.claim.sub = ''22222222-2222-2222-2222-222222222222'';'

create function pg_temp.clean_shop() returns void language plpgsql as $$
begin
  truncate public.sale_items, public.sale_payments, public.sales, public.reservations, public.stock_movements,
           public.batch_order_lines, public.batch_payments, public.stock_batches, public.expenses,
           public.fund_releases, public.fund_set_asides, public.capital_contributions, public.product_costs,
           public.products, public.categories cascade;
  update public.settings set tax_rate_bp = 0, restock_lead_days = 7, restock_buffer_days = 3, restock_cover_days = 14,
    split_owner_parts = 2, split_manager_parts = 1 where id = 1;
  update public.profiles set role = 'owner', active = true where id = '11111111-1111-1111-1111-111111111111';
  update public.profiles set role = 'manager', active = true where id = '33333333-3333-3333-3333-333333333333';
  update public.profiles set role = 'cashier', active = true where id = '22222222-2222-2222-2222-222222222222';
end $$;

select pg_temp.clean_shop();
select pg_temp.check('report scaffold: the test shop can be emptied and the three roles are set',
  not exists (select 1 from public.sales) and not exists (select 1 from public.products)
  and (select count(*) = 3 from public.profiles where active and id in ('11111111-1111-1111-1111-111111111111',
       '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')));
