-- Shared scaffold for the report checks (money, plan, opportunity, scorecard, risk, golden).
-- Owner: package P0 (the lead); the checks before the wipe, by the DB integration. Included from the end of
-- pos_test.sql, after every older check.
--
--   select pg_temp.clean_shop();   -- as postgres, in a statement of its own: empties the test shop (risk_reviews too),
--                                  -- resets settings and staff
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
           public.products, public.categories, public.risk_reviews cascade;
  update public.settings set tax_rate_bp = 0, restock_lead_days = 7, restock_buffer_days = 3, restock_cover_days = 14,
    split_owner_parts = 2, split_manager_parts = 1 where id = 1;
  update public.profiles set role = 'owner', active = true where id = '11111111-1111-1111-1111-111111111111';
  update public.profiles set role = 'manager', active = true where id = '33333333-3333-3333-3333-333333333333';
  update public.profiles set role = 'cashier', active = true where id = '22222222-2222-2222-2222-222222222222';
end $$;

-- ───────── Before the wipe: the reports on the full pos_test shop ─────────
-- Every older check has run, so this shop has a bit of everything: batches on the way and paid ahead, owners' and
-- investors' payments, voids, counts, losses, reservations, credit sales by buyers typed in several ways. And batches
-- that sold within seconds of coming in, which makes the plan's pace millions of pods a day.
select public.finance_now() as rh_fin, public.money_basis_at(now()) as rh_basis \gset
select pg_temp.check('reports on the full test shop: the fund now is Finance''s cash − tax still owed − owed to suppliers, what batches on the way still owe added back (it is the cost tested or paid first)',
  (:'rh_basis'::jsonb ->> 'fund0')::numeric
    = (:'rh_fin'::jsonb ->> 'cash')::numeric - (:'rh_fin'::jsonb ->> 'tax_reserve')::numeric
      - (:'rh_fin'::jsonb ->> 'supplier_reserve')::numeric
      + (select coalesce(sum(greatest(0, bm.owed_cents)), 0) from public.batch_money() bm where bm.received_on is null)
  and exists (select 1 from public.batch_money() bm where bm.received_on is null and bm.owed_cents > 0)
  and public.inventory_reserve_at(now()) = (:'rh_fin'::jsonb ->> 'inventory_reserve')::numeric);
select clock_timestamp() as rh_t0 \gset
select public.batch_plan_at(now()) as rh_plan \gset
select extract(epoch from clock_timestamp() - :'rh_t0'::timestamptz) as rh_secs \gset
select pg_temp.check('reports on the full test shop: with a pace of millions a day the plan still answers in under 5 seconds (it halves its search, no count-down from the need) and stays within the money',
  :rh_secs < 5 and (:'rh_plan'::jsonb -> 'need' ->> 'pieces')::numeric > 1000000
  and (:'rh_plan'::jsonb -> 'order' ->> 'pieces')::int > 0 and (:'rh_plan'::jsonb -> 'order' ->> 'capped')::boolean
  and (:'rh_plan'::jsonb -> 'order' ->> 'cost_cents')::numeric <= (:'rh_plan'::jsonb -> 'money' ->> 'cap_cents')::numeric);
-- every report as of now (as postgres: the public RPCs are these behind a role check), and no buyer's name in any
create temporary table rh_out (k text primary key, r jsonb);
insert into rh_out values
  ('plan', :'rh_plan'::jsonb), ('risk', public.risk_at(now())), ('credit', public.collection_stats_at(now())),
  ('opp_q', public.opportunity_at(now(), 'quarter', 0)), ('opp_m', public.opportunity_at(now(), 'month', 0)),
  ('opp_w1', public.opportunity_at(now(), 'week', 1)), ('period_q', public.period_report_at(now(), 'quarter', 0)),
  ('period_m', public.period_report_at(now(), 'month', 0)), ('shelf_q', public.shelf_report_at(now(), 'quarter', 0)),
  ('shelf_m', public.shelf_report_at(now(), 'month', 0));
select pg_temp.check('reports on the full test shop: every report runs, and none has a buyer''s name (5 ways of typing 4 buyers) or a customer_name key',
  (select count(*) = 10 and bool_and(r is not null and jsonb_typeof(r) = 'object') from rh_out)
  and (select count(distinct btrim(customer_name)) >= 4 from public.sales where nullif(btrim(customer_name), '') is not null)
  and not exists (select 1 from rh_out o, (select distinct btrim(customer_name) as n from public.sales
                                             where nullif(btrim(customer_name), '') is not null) b
                   where position(b.n in o.r::text) > 0 or position('customer_name' in o.r::text) > 0));
drop table rh_out;

select pg_temp.clean_shop();
select pg_temp.check('report scaffold: the test shop can be emptied and the three roles are set',
  not exists (select 1 from public.sales) and not exists (select 1 from public.products)
  and (select count(*) = 3 from public.profiles where active and id in ('11111111-1111-1111-1111-111111111111',
       '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')));
