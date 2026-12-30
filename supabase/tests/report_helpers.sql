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

-- True when p names any buyer in the shop's sales or reservations, in any case: as typed (trimmed) or by the app's buyer
-- key (lower case, spaces collapsed), as a whole word, so "ana" in "Banana" is no hit. Call it as postgres (it reads
-- every sale). The reports must return none.
create function pg_temp.has_buyer(p text) returns boolean language sql stable as $$
  select exists (
    select 1
      from (select lower(btrim(x.n)) as k from (select customer_name as n from public.sales
                                                union select customer_name from public.reservations) x
             where nullif(btrim(x.n), '') is not null
            union
            select lower(regexp_replace(btrim(x.n), '\s+', ' ', 'g')) from (select customer_name as n from public.sales
                                                                           union select customer_name from public.reservations) x
             where nullif(btrim(x.n), '') is not null) b
     where lower(p) ~ ('(^|[^[:alnum:]_])' || regexp_replace(b.k, '([^[:alnum:] ])', '\\\1', 'g') || '($|[^[:alnum:]_])'))
$$;

create function pg_temp.clean_shop() returns void language plpgsql as $$
begin
  truncate public.sale_items, public.sale_payments, public.sales, public.reservations, public.stock_movements,
           public.batch_order_lines, public.batch_payments, public.stock_batches, public.expenses,
           public.fund_releases, public.fund_set_asides, public.capital_contributions, public.product_costs,
           public.products, public.categories, public.risk_reviews, public.owner_repayments, public.cash_moves,
           public.money_counts cascade;
  update public.settings set tax_rate_bp = 0, restock_lead_days = 7, restock_buffer_days = 3, restock_cover_days = 14,
    split_owner_parts = 2, split_manager_parts = 1 where id = 1;
  update public.profiles set role = 'owner', active = true where id = '11111111-1111-1111-1111-111111111111';
  update public.profiles set role = 'manager', active = true where id = '33333333-3333-3333-3333-333333333333';
  update public.profiles set role = 'cashier', active = true where id = '22222222-2222-2222-2222-222222222222';
end $$;

-- The checks every per-batch range must pass (RANGE.md section 4), '' when it does, else what failed: the suggestion is
-- never above the Maximum (per kind) nor the cap; below the Minimum ⇔ "short" ⇔ the Minimum costs more than the cap;
-- one piece more along the path (cost(T + 1) = goods at p_up / p_ud + the fee line p_fa + p_fb × T) would not fit, unless
-- it is the Maximum; cost = goods + fees in each box; the Minimum's pods last a whole delivery on average, and the batch
-- after each box is ordered no later than on average; the keys are BatchRange's (lib/batch-plan.ts).
create function pg_temp.range_problems(r jsonb, p_cap numeric, p_up numeric, p_ud numeric, p_fa numeric, p_fb numeric)
returns text language plpgsql as $$
declare
  v_s   jsonb := r -> 'suggested';
  v_mn  jsonb := r -> 'min';
  v_mx  jsonb := r -> 'max';
  v_t   bigint := (r -> 'suggested' ->> 'pieces')::bigint;
  v_q   bigint;
  v_c   numeric;
  v_box jsonb;
  v_bad text := '';
begin
  if r is null or jsonb_typeof(r) <> 'object' then
    return 'no range';
  end if;
  if (v_s ->> 'pods')::int > (v_mx ->> 'pods')::int or (v_s ->> 'devices')::int > (v_mx ->> 'devices')::int then
    v_bad := v_bad || ' above the Maximum;';
  end if;
  if ((v_s ->> 'pieces')::int < (v_mn ->> 'pieces')::int) is distinct from (r ->> 'status' = 'short') then
    v_bad := v_bad || ' below the Minimum but not short;';
  end if;
  if (r ->> 'status' = 'short') is distinct from ((v_mn ->> 'cost_cents')::numeric > p_cap) then
    v_bad := v_bad || ' short but the Minimum fits the cap;';
  end if;
  if (v_s ->> 'cost_cents')::numeric > p_cap then
    v_bad := v_bad || ' over the cap;';
  end if;
  if v_t < (v_mx ->> 'pieces')::bigint then
    v_q := public.batch_range_pods(v_t + 1, (v_mn ->> 'pods')::bigint, (v_mn ->> 'devices')::bigint,
                                   (v_mx ->> 'pods')::bigint, (v_mx ->> 'devices')::bigint);
    v_c := round(v_q * p_up + (v_t + 1 - v_q) * p_ud) + round(greatest(0, p_fa + p_fb * (v_t + 1)));
    if v_c <= p_cap then
      v_bad := v_bad || ' one piece more fits the cap;';
    end if;
  end if;
  foreach v_box in array array[v_mn, v_mx, v_s] loop
    if (v_box ->> 'cost_cents')::numeric <> (v_box ->> 'goods_cents')::numeric + (v_box ->> 'fees_cents')::numeric
       or (v_box ->> 'pieces')::int <> (v_box ->> 'pods')::int + (v_box ->> 'devices')::int then
      v_bad := v_bad || ' a box doesn''t add up;';
    end if;
    if (select string_agg(k, ',' order by k) from jsonb_object_keys(v_box) k)
       <> 'cost_cents,devices,fees_cents,goods_cents,next_order_by,pieces,pods,pods_last_days' then
      v_bad := v_bad || ' box keys;';
    end if;
  end loop;
  -- was: the batch after the Minimum isn't due before it arrives. Without a spare that is the same thing (next_order_by =
  -- order_at + pods_last_days); since 25 Dec the batch after keeps a spare, so its day can come before the arrival.
  if (v_mn ->> 'pods_last_days')::numeric
     < round((extract(epoch from (r ->> 'arrives_about')::timestamptz - (r ->> 'order_at')::timestamptz) / 86400)::numeric, 1) then
    v_bad := v_bad || ' the Minimum''s pods don''t last a delivery;';
  end if;
  foreach v_box in array array[v_mn, v_mx, v_s] loop
    if (v_box ->> 'next_order_by')::timestamptz
       > (r ->> 'order_at')::timestamptz + ((v_box ->> 'pods_last_days')::float8 + 0.06) * interval '1 day' then
      v_bad := v_bad || ' the batch after is ordered later than on average;';
    end if;
  end loop;
  if (select string_agg(k, ',' order by k) from jsonb_object_keys(r) k)
       <> 'arrives_about,devices_out_since,exact,fee_floor_pieces,gap_days,max,min,order_at,rag,reasons,status,suggested,top_up'
     or (select string_agg(k, ',' order by k) from jsonb_object_keys(r -> 'top_up') k)
       <> 'cover_80_cents,cover_95_cents,mean_if_needed_cents,p_needed'
     or (select string_agg(k, ',' order by k) from jsonb_object_keys(r -> 'exact') k)
       <> 'bridge_devices,bridge_pods,left_devices,left_pods,need_devices,need_pods,waiting_pods' then
    v_bad := v_bad || ' keys;';
  end if;
  if r ->> 'rag' is distinct from (case r ->> 'status' when 'short' then 'red' when 'at_min' then 'amber' else 'green' end) then
    v_bad := v_bad || ' rag;';
  end if;
  return v_bad;
end $$;
-- The plan's order is its range's suggestion (pods, devices, pieces, goods, fees, cost).
create function pg_temp.order_is_suggested(p jsonb) returns boolean language sql as $$
  select (p -> 'range' -> 'suggested') - 'pods_last_days' - 'next_order_by'
         = (p -> 'order') - 'capped' - 'fee_fixed_cents' - 'fee_per_piece_cents'
$$;

-- ───────── Before the wipe: the reports on the full pos_test shop ─────────
-- Every older check has run, so this shop has a bit of everything: batches on the way and paid ahead, owners' and
-- investors' payments, voids, counts, losses, reservations, credit sales by buyers typed in several ways. And batches
-- whose pods sold within a second of coming in, which made the plan's pace millions of pods a day before each batch's
-- life counted as at least 1 day.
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
-- was: "with a pace of millions a day the plan still answers in under 5 seconds", need > 1,000,000 pieces and an order
-- over 0: each batch's life now counts as at least 1 day, so the pace is what was sold (the fund here is far below ₱0, so
-- the order is 0 pieces; below, the same shop with ₱500,000 of capital)
select pg_temp.check('reports on the full test shop: batches whose pods all sold within a second of coming in count 1 day each: the pods'' history pace is pods sold ÷ those batches (4.5 a day here, not millions)',
  (select bool_and(x.last_at - x.at < interval '1 day') and count(*) >= 5
          and (:'rh_plan'::jsonb -> 'pace' ->> 'pods_history')::numeric = round(sum(x.pods) / count(*), 3)
          and (:'rh_plan'::jsonb -> 'rule' -> 'switch' ->> 'sold_out_batches')::int = count(*)
     from (select a.at, sum(l.qty) as pods, max(l.at) as last_at
             from (select z.at, lead(z.at) over (order by z.at, z.batch_no) as nx
                     from (select b.batch_no, min(m.created_at) as at
                             from public.stock_movements m join public.stock_batches b on b.id = m.batch_id
                            where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= now()
                            group by b.batch_no) z) a
             join public.plan_sale_lines_at(now()) l on l.kind = 'pod' and l.at >= a.at and l.at < a.nx
            group by a.at) x)
  and (:'rh_plan'::jsonb -> 'pace' ->> 'pods')::numeric < 10);
select pg_temp.check('reports on the full test shop: the plan answers in under 5 seconds, stays within the money (₱0: the fund is below ₱0) and its order is its range''s suggestion',
  :rh_secs < 5 and (:'rh_plan'::jsonb -> 'money' ->> 'cap_cents')::numeric = 0
  and (:'rh_plan'::jsonb -> 'order' ->> 'pieces')::int = 0 and (:'rh_plan'::jsonb -> 'order' ->> 'capped')::boolean
  and :'rh_plan'::jsonb -> 'range' ->> 'status' = 'short' and pg_temp.order_is_suggested(:'rh_plan'::jsonb)
  and pg_temp.range_problems(:'rh_plan'::jsonb -> 'range', 0, 10000, 20000, 0, 0) = '');
begin;
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (50000000, public.manila_today(), now() - interval '1 minute');
select public.batch_plan_at(now()) as rh_plan_cap \gset
rollback;
select pg_temp.check('reports on the full test shop with ₱500,000 more in the fund: an order over 0, within the cap, its range''s suggestion, and the flavour list costs what the order says',
  (:'rh_plan_cap'::jsonb -> 'order' ->> 'pieces')::int > 0
  and (:'rh_plan_cap'::jsonb -> 'order' ->> 'cost_cents')::numeric <= (:'rh_plan_cap'::jsonb -> 'money' ->> 'cap_cents')::numeric
  and pg_temp.order_is_suggested(:'rh_plan_cap'::jsonb)
  and (select sum((i ->> 'qty')::int * (i ->> 'unit_cost_cents')::numeric) from jsonb_array_elements(:'rh_plan_cap'::jsonb -> 'items') i)
      = (:'rh_plan_cap'::jsonb -> 'order' ->> 'goods_cents')::numeric);
-- every report as of now (as postgres: the public RPCs are these behind a role check), and no buyer's name in any
create temporary table rh_out (k text primary key, r jsonb);
insert into rh_out values
  ('plan', :'rh_plan'::jsonb), ('risk', public.risk_at(now())), ('credit', public.collection_stats_at(now())),
  ('opp_q', public.opportunity_at(now(), 'quarter', 0)), ('opp_m', public.opportunity_at(now(), 'month', 0)),
  ('opp_w1', public.opportunity_at(now(), 'week', 1)), ('period_q', public.period_report_at(now(), 'quarter', 0)),
  ('period_m', public.period_report_at(now(), 'month', 0)), ('shelf_q', public.shelf_report_at(now(), 'quarter', 0)),
  ('shelf_m', public.shelf_report_at(now(), 'month', 0)), ('home', public.home_at(now()));
select pg_temp.check('reports on the full test shop: every report runs, and none has a buyer''s name (5 ways of typing 4 buyers, as typed or as the buyer key, any case) or a customer_name key',
  (select count(*) = 11 and bool_and(r is not null and jsonb_typeof(r) = 'object') from rh_out)
  and (select count(distinct btrim(customer_name)) >= 4 from public.sales where nullif(btrim(customer_name), '') is not null)
  -- the helper itself: it finds the buyer key 'juan cruz' and 'JUAN' in any case, and not 'ana' inside 'Banana'
  and pg_temp.has_buyer('{"k": "juan cruz"}') and pg_temp.has_buyer('{"k": "JUAN"}') and not pg_temp.has_buyer('{"k": "Banana"}')
  and not exists (select 1 from rh_out o where pg_temp.has_buyer(o.r::text) or position('customer_name' in o.r::text) > 0));
drop table rh_out;

select pg_temp.clean_shop();
select pg_temp.check('report scaffold: the test shop can be emptied and the three roles are set',
  not exists (select 1 from public.sales) and not exists (select 1 from public.products)
  and (select count(*) = 3 from public.profiles where active and id in ('11111111-1111-1111-1111-111111111111',
       '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')));
