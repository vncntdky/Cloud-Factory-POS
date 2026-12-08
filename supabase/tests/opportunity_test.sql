-- Opportunity cost checks (M3: report_window, shelf_rates_at, opportunity_at, opportunity_report). Owner: package P2.
-- Included from pos_test.sql after report_helpers.sql; runs in autocommit (each statement its own now()).
-- Ports the scorecard harness cases (analysis/scorecard/tests/harness_v4.py, harness_v4d.py) to relative days, plus
-- one case for each of the five carried rule fixes. Buyers are made up ("Zed Buyer").
reset role;

-- ───────── Helpers (also used by scorecard_test.sql) ─────────
-- a moment p_days days (fractions allowed) after p_d0; the Manila day p_days whole days after p_d0; days in an interval
create function pg_temp.opp_at(p_d0 timestamptz, p_days numeric) returns timestamptz language sql immutable as $$
  select p_d0 + make_interval(secs => (p_days * 86400)::float8) $$;
create function pg_temp.opp_day(p_d0 timestamptz, p_days jsonb) returns date language sql stable as $$
  select case when p_days is null or p_days = 'null'::jsonb then null
              else (p_d0 at time zone 'Asia/Manila')::date + floor((p_days #>> '{}')::numeric)::int end $$;
create function pg_temp.opp_days(p interval) returns numeric language sql immutable as $$ select extract(epoch from p) / 86400 $$;

-- A test shop as the harness builds it: days are offsets from p_d0 (Manila midnight), rows go in as postgres with the
-- app's triggers off. Keys: products [[key, active, category]], batches [[no, ordered day, received day, entered day]],
-- lines [[batch no, product, qty, cost]], sales [[key, day, method, total, product, status, voided day]] (one piece
-- each), moves [[product, kind, delta, batch no, day, cost, sale key]], payments [[sale key, amount, day]],
-- bpay [[batch no, amount, paid day, source, entered day]], capital [[amount, day]], releases [[amount, day]],
-- expenses [[category, amount, day]], bp (tax rate). Every sale's buyer is "Zed Buyer".
create function pg_temp.opp_load(p_d0 timestamptz, p jsonb) returns void language plpgsql as $$
declare
  x jsonb;
  n int := 0;
begin
  perform pg_temp.clean_shop();
  perform set_config('session_replication_role', 'replica', true);
  update public.settings set tax_rate_bp = coalesce((p ->> 'bp')::int, 0) where id = 1;
  for x in select * from jsonb_array_elements(coalesce(p -> 'products', '[]')) loop
    if x ->> 2 is not null and not exists (select 1 from public.categories c where c.name = x ->> 2) then
      insert into public.categories (name) values (x ->> 2);
    end if;
    insert into public.products (id, name, price_cents, active, category_id)
    values (md5('p' || (x ->> 0))::uuid, x ->> 0, 100, coalesce((x ->> 1)::boolean, true),
            (select c.id from public.categories c where c.name = x ->> 2));
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'batches', '[]')) loop
    insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at)
    values (md5('b' || (x ->> 0))::uuid, (x ->> 0)::int, pg_temp.opp_day(p_d0, x -> 1), pg_temp.opp_day(p_d0, x -> 2),
            pg_temp.opp_at(p_d0, (x ->> 3)::numeric));
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'lines', '[]')) loop
    insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents)
    values (md5('b' || (x ->> 0))::uuid, md5('p' || (x ->> 1))::uuid, (x ->> 2)::int, (x ->> 3)::int);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'sales', '[]')) loop
    n := n + 1;
    insert into public.sales (id, client_ref, sale_number, business_date, status, subtotal_cents, total_cents, payment_method,
                              age_verified, created_at, customer_name, voided_at, balance_cents)
    values (md5('s' || (x ->> 0))::uuid, gen_random_uuid(), n, pg_temp.opp_day(p_d0, x -> 1), (x ->> 5)::public.sale_status,
            (x ->> 3)::int, (x ->> 3)::int, (x ->> 2)::public.payment_method, true, pg_temp.opp_at(p_d0, (x ->> 1)::numeric),
            'Zed Buyer', case when x ->> 6 is not null then pg_temp.opp_at(p_d0, (x ->> 6)::numeric) end,
            case when x ->> 2 = 'unpaid' and x ->> 5 = 'completed'
                 then (x ->> 3)::int - coalesce((select sum((y ->> 1)::int) from jsonb_array_elements(coalesce(p -> 'payments', '[]')) y
                                                 where y ->> 0 = x ->> 0), 0) else 0 end);
    insert into public.sale_items (sale_id, product_id, name, unit_price_cents, quantity, line_total_cents)
    values (md5('s' || (x ->> 0))::uuid, md5('p' || (x ->> 4))::uuid, x ->> 4, (x ->> 3)::int, 1, (x ->> 3)::int);
  end loop;
  insert into public.stock_movements (product_id, kind, delta, on_hand_after, sale_id, unit_cost_cents, batch_id, created_at)
  select md5('p' || (e ->> 0))::uuid, e ->> 1, (e ->> 2)::int,
         sum((e ->> 2)::int) over (partition by e ->> 0 order by (e ->> 4)::numeric, o),
         case when e ->> 6 is not null then md5('s' || (e ->> 6))::uuid end, (e ->> 5)::int,
         case when e ->> 3 is not null then md5('b' || (e ->> 3))::uuid end, pg_temp.opp_at(p_d0, (e ->> 4)::numeric)
    from jsonb_array_elements(coalesce(p -> 'moves', '[]')) with ordinality m(e, o);
  update public.products pr set on_hand = coalesce((select sum(m.delta) from public.stock_movements m where m.product_id = pr.id), 0);
  insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at)
  select md5('s' || (e ->> 0))::uuid, (e ->> 1)::int, 'cash', pg_temp.opp_day(p_d0, e -> 2), pg_temp.opp_at(p_d0, (e ->> 2)::numeric)
    from jsonb_array_elements(coalesce(p -> 'payments', '[]')) e;
  insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
  select md5('b' || (e ->> 0))::uuid, (e ->> 1)::bigint, pg_temp.opp_day(p_d0, e -> 2), e ->> 3, pg_temp.opp_at(p_d0, (e ->> 4)::numeric)
    from jsonb_array_elements(coalesce(p -> 'bpay', '[]')) e;
  insert into public.capital_contributions (amount_cents, put_in_on, created_at)
  select (e ->> 0)::bigint, pg_temp.opp_day(p_d0, e -> 1), pg_temp.opp_at(p_d0, (e ->> 1)::numeric)
    from jsonb_array_elements(coalesce(p -> 'capital', '[]')) e;
  insert into public.fund_releases (amount_cents, owner_cents, manager_cents, released_on, created_at)
  select (e ->> 0)::int, (e ->> 0)::int - (e ->> 0)::int / 3, (e ->> 0)::int / 3, pg_temp.opp_day(p_d0, e -> 1), pg_temp.opp_at(p_d0, (e ->> 1)::numeric)
    from jsonb_array_elements(coalesce(p -> 'releases', '[]')) e;
  insert into public.expenses (category, amount_cents, spent_on, created_at)
  select e ->> 0, (e ->> 1)::int, pg_temp.opp_day(p_d0, e -> 2), pg_temp.opp_at(p_d0, (e ->> 2)::numeric)
    from jsonb_array_elements(coalesce(p -> 'expenses', '[]')) e;
end $$;

-- A stretch with its cause days at the top (late, money, unknown, supplier), as the checks read them
create function pg_temp.opp_stretch(r jsonb, i int) returns jsonb language sql immutable as $$
  select (r -> 'stretches' -> i) || jsonb_build_object(
    'late', r -> 'stretches' -> i -> 'causes' -> 'late' -> 'days', 'money', r -> 'stretches' -> i -> 'causes' -> 'money' -> 'days',
    'unknown', r -> 'stretches' -> i -> 'causes' -> 'unknown' -> 'days', 'supplier', r -> 'stretches' -> i -> 'causes' -> 'supplier' -> 'days')
$$;
-- The one stretch of an app-form flow read at p_at: its fields, and its cause days summed over this month and the one
-- before (a stretch that began last month shows in both, each with its own part); n = how many stretches there are
create function pg_temp.opp_flow(p_at timestamptz) returns jsonb language sql stable as $$
  with r as (select public.opportunity_at(p_at, 'month', 0) as m0, public.opportunity_at(p_at, 'month', 1) as m1),
       s as (select e from r, jsonb_array_elements(r.m0 -> 'stretches') e
             union all select e from r, jsonb_array_elements(r.m1 -> 'stretches') e)
  select coalesce((select s.e from s order by s.e ->> 'started_at' limit 1), '{}'::jsonb) || jsonb_build_object(
    'n', (select count(distinct s.e ->> 'started_at') from s),
    'late', (select coalesce(sum((s.e -> 'causes' -> 'late' ->> 'days')::numeric), 0) from s),
    'money', (select coalesce(sum((s.e -> 'causes' -> 'money' ->> 'days')::numeric), 0) from s),
    'unknown', (select coalesce(sum((s.e -> 'causes' -> 'unknown' ->> 'days')::numeric), 0) from s),
    'supplier', (select coalesce(sum((s.e -> 'causes' -> 'supplier' ->> 'days')::numeric), 0) from s),
    'empty_now', (select r.m0 -> 'empty_now' from r))
$$;
-- Checks each field the expectation names: cause days within 0.011 (2 decimals, maybe two periods), days late within
-- 0.006, moments to the minute in Manila, the rest exactly. A failing check names the fields that differ.
create function pg_temp.opp_check(p_name text, s jsonb, e jsonb) returns void language plpgsql as $$
declare
  k   text;
  v   jsonb;
  got jsonb;
  bad text := '';
begin
  if s is null then
    insert into results values (p_name || ' (no stretch)', false);
    return;
  end if;
  for k, v in select * from jsonb_each(e) loop
    got := coalesce(s -> k, 'null'::jsonb);
    if k in ('late', 'money', 'unknown', 'supplier', 'days_late') then
      if not ((got = 'null' and v = 'null') or (got <> 'null' and v <> 'null'
              and abs((got #>> '{}')::numeric - (v #>> '{}')::numeric) <= case when k = 'days_late' then 0.006 else 0.011 end)) then
        bad := bad || format(' %s %s want %s;', k, got, v);
      end if;
    elsif k in ('due_at', 'counted_from', 'money_enough_at', 'expected_arrival', 'latest_on_time', 'started_at', 'ended_at') then
      if coalesce(to_char((got #>> '{}')::timestamptz at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI'), '-')
         <> coalesce(to_char((v #>> '{}')::timestamptz at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI'), '-') then
        bad := bad || format(' %s %s want %s;', k, got, v);
      end if;
    elsif got <> v then
      bad := bad || format(' %s %s want %s;', k, got, v);
    end if;
  end loop;
  insert into results values (p_name || case when bad = '' then '' else ' (' || bad || ')' end, bad = '');
end $$;
create function pg_temp.opp_keys(j jsonb, want text) returns boolean language sql immutable as $$
  select jsonb_typeof(j) = 'object'
     and (select string_agg(k, ',' order by k) from jsonb_object_keys(j) k)
       = (select string_agg(x, ',' order by x) from unnest(string_to_array(want, ',')) x)
$$;
grant execute on all functions in schema pg_temp to authenticated;

-- ───────── Who can see it; bad input ─────────
:as_cashier
select pg_temp.expect_error('opportunity: staff can''t see the opportunity cost report',
  $$select public.opportunity_report('month', 0)$$, 'Only owners and managers');
:as_manager
select pg_temp.check('opportunity: a manager sees the report', public.opportunity_report() ? 'stretches');
select pg_temp.expect_error('opportunity: a period other than Week, Month or Quarter is refused',
  $$select public.opportunity_report('year', 0)$$, 'Pick Week, Month or Quarter');
select pg_temp.expect_error('opportunity: more than 52 periods back is refused',
  $$select public.opportunity_report('week', 99)$$, 'up to 52 before');
reset role;
select pg_temp.check('opportunity: anon can''t run the report; signed-in users can''t run its internal parts',
  not has_function_privilege('anon', 'public.opportunity_report(text, int)', 'execute')
  and has_function_privilege('authenticated', 'public.opportunity_report(text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.opportunity_at(timestamptz, text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.report_window(text, int, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.shelf_rates_core(timestamptz, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.shelf_rates_at(timestamptz, date)', 'execute')
  and not has_function_privilege('anon', 'public.opportunity_at(timestamptz, text, int)', 'execute'));

-- ───────── Windows: Wednesday 25 Nov 2026, the shop open since 5 Jan 2026 ─────────
select pg_temp.opp_load('2026-01-05 00:00+08', '{"products": [["P1", true]], "batches": [[1, null, 0, 0]],
  "moves": [["P1", "opening", 5, 1, 0.5, 10000, null]]}');
select pg_temp.check('opportunity: This week on a Wednesday = Monday to Wednesday, 3 days; the week before Monday to Sunday',
  (select f = '2026-11-23' and l = '2026-11-29' and e = '2026-11-25' and days = 3 and pf = '2026-11-16' and pe = '2026-11-22'
          and prev_days = 7 and today = '2026-11-25' and first_day = '2026-01-05'
     from public.report_window('week', 0, '2026-11-25 12:00+08')));
select pg_temp.check('opportunity: Last week = the Monday to Sunday before, all 7 days',
  (select f = '2026-11-16' and l = '2026-11-22' and e = '2026-11-22' and days = 7 and pf = '2026-11-09' and pe = '2026-11-15'
     from public.report_window('week', 1, '2026-11-25 12:00+08')));
select pg_temp.check('opportunity: month and quarter windows (this month to today; the quarter before)',
  (select f = '2026-11-01' and l = '2026-11-30' and e = '2026-11-25' and days = 25 and pf = '2026-10-01' and pe = '2026-10-31' and prev_days = 31
     from public.report_window('month', 0, '2026-11-25 12:00+08'))
  and (select f = '2026-10-01' and l = '2026-12-31' and e = '2026-11-25' and days = 56 and pf = '2026-07-01' and pe = '2026-09-30'
     from public.report_window('quarter', 0, '2026-11-25 12:00+08'))
  and (select f = '2026-07-01' and l = '2026-09-30' and e = '2026-09-30' and days = 92 and pf = '2026-04-01' and pe = '2026-06-30'
     from public.report_window('quarter', 1, '2026-11-25 12:00+08')));
select public.opportunity_at('2026-11-25 12:00+08', 'quarter', 4) as r_old \gset
select pg_temp.check('opportunity: a period before the first day has 0 days and an empty but valid report',
  (:'r_old'::jsonb -> 'period' ->> 'days')::int = 0 and (:'r_old'::jsonb -> 'period' ->> 'from') = '2025-10-01'
  and jsonb_array_length(:'r_old'::jsonb -> 'stretches') = 0 and (:'r_old'::jsonb -> 'shelf' ->> 'empty_days')::numeric = 0
  and :'r_old'::jsonb -> 'lost' -> 'low_cents' = 'null' and :'r_old'::jsonb -> 'other' = 'null'
  and :'r_old'::jsonb -> 'status' ->> 'lost' = 'green');
select public.opportunity_at('2026-11-25 12:00+08', 'week', 0) as r_w \gset
select pg_temp.check('opportunity: the report''s keys and its period''s keys are the contract''s',
  pg_temp.opp_keys(:'r_w'::jsonb, 'run_at,period,shelf,lost,causes,empty_now,stretches,other,status')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'period', 'kind,back,today,first_day,from,last,to,days,prev_from,prev_to,prev_days,window_from')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'shelf', 'full_shelf,on_shelf_avg,shelf_pct,prev_shelf_pct,empty_days,thin_days,full_days,pace_open,pace_full,full_pcs_per_day,thin_pcs_per_day,pcs,credit_share,gp_per_pc_cents,empty_day_cents,full_day_cents,lead_days,lead_guess,measured_deliveries')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'lost', 'low_pcs,high_pcs,low_sales_cents,high_sales_cents,low_cents,high_cents,saved_low_cents,saved_high_cents,sellout_cents')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'causes', 'late,supplier,money,unknown')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'causes' -> 'late', 'days,cents')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'other', 'owed_now_cents,owed_avg_30d_cents,owed_avg_cost_month_cents,owed_now_cost_month_cents,stock_cents,stock_cost_month_cents,money_rate_pct_month,payout')
  and pg_temp.opp_keys(:'r_w'::jsonb -> 'status', 'lost,saved,late,supplier,money,unknown,payout,empty_now')
  and :'r_w'::jsonb -> 'period' ->> 'kind' = 'week' and (:'r_w'::jsonb -> 'period' ->> 'window_from') = '2026-08-28');

-- ───────── Harness cases on synthetic rows: day 0 = the first of last month, read on day 20 (Month, This) ─────────
select (date_trunc('month', public.manila_today()::timestamp) - interval '1 month') at time zone 'Asia/Manila' as d0 \gset

-- RB-1: a count ends the stretch (day 10 -> 11); Batch 2, ordered day 5, is on the way then and arrives day 14
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 10000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 5, 14, 5]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "count", 1, 1, 11, null, null],
            ["P1", "restock", 1, 2, 14, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 14, "company", 14.5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity RB-1: count-ended, the batch on the way arrives later: Batch 2, ordered late 1 day',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'money', 0, 'unknown', 0, 'supplier', 0, 'ended_by', 'count', 'batch_no', 2,
    'ordered_on', pg_temp.opp_day(:'d0', '5'), 'due_at', pg_temp.opp_at(:'d0', 12), 'days_late', 2.0, 'is_open', false,
    'started_at', pg_temp.opp_at(:'d0', 10), 'ended_at', pg_temp.opp_at(:'d0', 11)));
select pg_temp.check('opportunity RB-1: one stretch in the period',
  jsonb_array_length(:'r'::jsonb -> 'stretches') = 1 and :'r'::jsonb -> 'empty_now' = 'null');

-- RB-2: count-ended, nothing on the way; Batch 2 is ordered on day 12, after the stretch
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 10000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 12, 16, 12]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "count", 1, 1, 11, null, null],
            ["P1", "restock", 1, 2, 16, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 16, "company", 16.5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity RB-2: count-ended, nothing on the way, a batch ordered later: no batch, no due day',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'money', 0, 'ended_by', 'count', 'batch_no', null, 'ordered_on', null,
    'days_late', null, 'due_at', null, 'latest_on_time', pg_temp.opp_at(:'d0', 3)));

-- RB-3: count-ended, Batch 2 (ordered day 5) and Batch 3 (day 8) on the way; Batch 3 comes first
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 10000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 5, 16, 5], [3, 8, 14, 8]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "count", 1, 1, 11, null, null],
            ["P1", "restock", 1, 3, 14, 100000, null], ["P1", "restock", 1, 2, 16, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 16, "company", 16.5], [3, 100000, 14, "company", 14.5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity RB-3: count-ended, two on the way, the later order first: Batch 2 (the earlier order)',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'ended_by', 'count', 'batch_no', 2, 'days_late', 2.0, 'due_at', pg_temp.opp_at(:'d0', 12)));

-- EB-V: as RB-1 with a void (the day-10 sale voided on day 11) instead of the count
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s0", 2, "unpaid", 10000, "P1", "completed"], ["s1", 10, "unpaid", 10000, "P1", "voided"]],
  "batches": [[1, null, 0, 0], [2, 5, 14, 5]],
  "moves": [["P1", "opening", 2, 1, 0, 10000, null], ["P1", "sale", -1, null, 2, null, "s0"], ["P1", "sale", -1, null, 10, null, "s1"],
            ["P1", "void", 1, null, 11, null, "s1"], ["P1", "restock", 1, 2, 14, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 14, "company", 14.5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity EB-V: void-ended, the batch on the way arrives later: ended by the void, Batch 2',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'ended_by', 'void', 'batch_no', 2, 'days_late', 2.0));

-- E5 (control): ordered day 7, before the day-10 sell-out; came day 20 -> ordered late 4, supplier 6. Sums. (The sale
-- is ₱300 here, not the harness's ₱100 at cost, so the pesos aren't all 0.)
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 30000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 7, 20, 7]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "restock", 1, 2, 20, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 7, "company", 7]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 27), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity E5: ordered before the sell-out, arrived late: ordered late 4 days, supplier 6',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 4, 'supplier', 6, 'money', 0, 'unknown', 0, 'ended_by', 'batch', 'batch_no', 2));
select pg_temp.check('opportunity sums (E5): cause days add up to the empty days; cause pesos to the "about"; saved = ordered late',
  abs((select sum((v ->> 'days')::numeric) from jsonb_each(:'r'::jsonb -> 'causes') c(k, v)) - (:'r'::jsonb -> 'shelf' ->> 'empty_days')::numeric) <= 0.02
  and abs((select sum((v ->> 'cents')::numeric) from jsonb_each(:'r'::jsonb -> 'causes') c(k, v)) - (:'r'::jsonb -> 'lost' ->> 'low_cents')::numeric) <= 4
  and (:'r'::jsonb -> 'lost' ->> 'saved_low_cents') = (:'r'::jsonb -> 'causes' -> 'late' ->> 'cents')
  and abs((:'r'::jsonb -> 'lost' ->> 'saved_high_cents')::numeric - (:'r'::jsonb -> 'causes' -> 'late' ->> 'cents')::numeric
          - (:'r'::jsonb -> 'causes' -> 'unknown' ->> 'cents')::numeric) <= 1
  and (:'r'::jsonb -> 'lost' ->> 'low_cents')::numeric > 0);
select pg_temp.check('opportunity statuses (E5): 10 empty days in 27 is red; ordered late red; supplier 6 days red; no order day green',
  :'r'::jsonb -> 'status' ->> 'lost' = 'red' and :'r'::jsonb -> 'status' ->> 'late' = 'red' and :'r'::jsonb -> 'status' ->> 'saved' = 'red'
  and :'r'::jsonb -> 'status' ->> 'supplier' = 'red' and :'r'::jsonb -> 'status' ->> 'unknown' = 'green'
  and :'r'::jsonb -> 'status' ->> 'money' = 'green' and :'r'::jsonb -> 'status' ->> 'empty_now' = 'green');
select pg_temp.check('opportunity: shelf_rates_at gives the same pace, profit a piece and empty-day pesos as the report',
  (select (x ->> 'open_rate') = (:'r'::jsonb -> 'shelf' ->> 'pace_open') and (x ->> 'gp_per_pc_cents') = (:'r'::jsonb -> 'shelf' ->> 'gp_per_pc_cents')
          and (x ->> 'empty_day_cents') = (:'r'::jsonb -> 'shelf' ->> 'empty_day_cents') and (x ->> 'full_shelf') = (:'r'::jsonb -> 'shelf' ->> 'full_shelf')
          and (x ->> 'lead_days') = (:'r'::jsonb -> 'shelf' ->> 'lead_days')
          and pg_temp.opp_keys(x, 'open_rate,full_rate,price_cents,gp_per_pc_cents,empty_day_cents,full_shelf,lead_days,lead_guess,measured_deliveries')
     from public.shelf_rates_at(pg_temp.opp_at(:'d0', 27), (pg_temp.opp_at(:'d0', 27) at time zone 'Asia/Manila')::date) x));
select pg_temp.check('opportunity: Last month has no "other costs" section',
  public.opportunity_at(pg_temp.opp_at(:'d0', 27), 'month', 1) -> 'other' = 'null' and :'r'::jsonb -> 'other' <> 'null');

-- E3 (and fix 4): no order day, paid ahead (dated day 5, entered day 20): no order day 3, supplier 7; the batch is due
-- the payment's moment (the end of day 5) + the usual 7 days, not "no due day" (a ₱300 sale, so the pesos aren't 0)
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 30000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, null, 20, 20]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "restock", 1, 2, 20, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 5, "company", 20]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 27), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity fix 4 (E3): no order day, paid ahead -> due the payment''s moment + 7 days; no order day 3, supplier 7',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('unknown', 3, 'supplier', 7, 'late', 0, 'money', 0, 'batch_no', 2, 'ordered_on', null,
    'order_time_known', null, 'counted_from', pg_temp.opp_at(:'d0', 6) - interval '1 second', 'counted_from_time_known', false,
    'due_at', pg_temp.opp_at(:'d0', 13) - interval '1 second'));
select pg_temp.check('opportunity sums (E3): saved top end = ordered late + no order day; no order day is amber',
  abs((:'r'::jsonb -> 'lost' ->> 'saved_high_cents')::numeric - (:'r'::jsonb -> 'causes' -> 'late' ->> 'cents')::numeric
      - (:'r'::jsonb -> 'causes' -> 'unknown' ->> 'cents')::numeric) <= 1
  and (:'r'::jsonb -> 'lost' ->> 'saved_low_cents')::numeric = 0 and (:'r'::jsonb -> 'lost' ->> 'saved_high_cents')::numeric > 0
  and abs((select sum((v ->> 'cents')::numeric) from jsonb_each(:'r'::jsonb -> 'causes') c(k, v)) - (:'r'::jsonb -> 'lost' ->> 'low_cents')::numeric) <= 4
  and :'r'::jsonb -> 'status' ->> 'unknown' = 'amber' and :'r'::jsonb -> 'status' ->> 'saved' = 'green');

-- E9b: another batch still owed (no order day) holds the fund: ordered late 1, waiting for money 8
select pg_temp.opp_load(:'d0', '{"products": [["P1", true], ["P2", true]], "capital": [[600000, 0], [200000, 24]],
  "sales": [["s2", 6, "unpaid", 10000, "P2", "completed"], ["s1", 10, "unpaid", 10000, "P1", "completed"]],
  "batches": [[1, null, 0, 0], [2, 12, 19, 12], [3, null, 4, 4]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P2", "restock", 1, 3, 4, 200000, null], ["P2", "sale", -1, null, 6, null, "s2"],
            ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "restock", 1, 2, 19, 500000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 500000, 12, "company", 12], [3, 200000, 25, "company", 25.0417]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 27), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity E9b: another batch owed with no order day: ordered late 1, waiting for money 8',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'money', 8, 'supplier', 0, 'unknown', 0, 'batch_no', 2));
select pg_temp.check('opportunity E9b: waiting for money is red',
  :'r'::jsonb -> 'status' ->> 'money' = 'red'
  and abs((select sum((v ->> 'days')::numeric) from jsonb_each(:'r'::jsonb -> 'causes') c(k, v)) - (:'r'::jsonb -> 'shelf' ->> 'empty_days')::numeric) <= 0.02);

-- N4: empty now, Batch 2 on the way (ordered and paid ₱5,000 day 9; the fund held ₱4,000 until a buyer paid day 4)
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[400000, 0]],
  "sales": [["s1", 1, "unpaid", 200000, "P1", "completed"], ["s2", 10, "unpaid", 200000, "P1", "completed"]],
  "payments": [["s1", 200000, 4]], "batches": [[1, null, 0, 0], [2, 9, null, 9]], "lines": [[2, "P1", 5, 100000]],
  "moves": [["P1", "opening", 2, 1, 0, 100000, null], ["P1", "sale", -1, null, 1, null, "s1"], ["P1", "sale", -1, null, 10, null, "s2"]],
  "bpay": [[1, 200000, 0, "owner", 0], [2, 500000, 9, "company", 9]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 12), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity N4: empty now, batch on the way: waiting for money 1, ordered late 1 so far; due day 16',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('money', 1, 'late', 1, 'is_open', true, 'ended_at', null, 'ended_by', null, 'batch_no', 2,
    'money_enough_at', pg_temp.opp_at(:'d0', 4), 'days_late', 5, 'due_at', pg_temp.opp_at(:'d0', 16), 'expected_arrival', pg_temp.opp_at(:'d0', 16)));
select pg_temp.check('opportunity: empty now -> shown, red, expected at the later of now and its due day, and costs more by then',
  :'r'::jsonb -> 'empty_now' <> 'null' and :'r'::jsonb -> 'status' ->> 'empty_now' = 'red'
  and (:'r'::jsonb -> 'empty_now' ->> 'batch_no')::int = 2
  and (:'r'::jsonb -> 'empty_now' ->> 'expected_arrival')::timestamptz
      = greatest((:'r'::jsonb ->> 'run_at')::timestamptz, (:'r'::jsonb -> 'empty_now' ->> 'due_at')::timestamptz)
  and (:'r'::jsonb -> 'empty_now' ->> 'since')::timestamptz = pg_temp.opp_at(:'d0', 10)
  and abs((:'r'::jsonb -> 'empty_now' ->> 'days')::numeric - 2) <= 0.01
  and (:'r'::jsonb -> 'empty_now' ->> 'to_arrival_cents')::numeric >= (:'r'::jsonb -> 'empty_now' ->> 'cents')::numeric
  and (:'r'::jsonb -> 'stretches' -> 0 -> 'to_arrival' ->> 'money_cents')::numeric > 0
  and (:'r'::jsonb -> 'stretches' -> 0 -> 'to_arrival' ->> 'late_cents')::numeric
      > (:'r'::jsonb -> 'stretches' -> 0 -> 'causes' -> 'late' ->> 'cents')::numeric);
select pg_temp.check('opportunity: a stretch''s keys, its causes'', to_arrival''s and empty_now''s are the contract''s',
  pg_temp.opp_keys(:'r'::jsonb -> 'stretches' -> 0, 'started_at,ended_at,is_open,ended_by,batch_no,ordered_on,order_time_known,counted_from,counted_from_time_known,latest_on_time,money_enough_at,days_late,lead_days,lead_guess,days,cents,causes,due_at,expected_arrival,to_arrival')
  and pg_temp.opp_keys(:'r'::jsonb -> 'stretches' -> 0 -> 'causes', 'late,supplier,money,unknown')
  and pg_temp.opp_keys(:'r'::jsonb -> 'stretches' -> 0 -> 'causes' -> 'money', 'days,cents')
  and pg_temp.opp_keys(:'r'::jsonb -> 'stretches' -> 0 -> 'to_arrival', 'cents,late_cents,money_cents,supplier_cents')
  and pg_temp.opp_keys(:'r'::jsonb -> 'empty_now', 'since,days,cents,batch_no,due_at,expected_arrival,to_arrival_cents'));
select pg_temp.check('opportunity: a batch on the way 2 days past its due day makes the supplier status red',
  public.opportunity_at(pg_temp.opp_at(:'d0', 18.5), 'month', 0) -> 'status' ->> 'supplier' = 'red'
  and :'r'::jsonb -> 'status' ->> 'supplier' = 'green');

-- N4r (8 Dec): N4 with the ₱4,000 capital to be paid back, ₱1,500 of it paid back to the owner on day 6, and ₱1,000 more
-- capital on day 8. The fund: ₱4,000 (day 0), ₱6,000 (day 4), ₱4,500 (day 6), ₱5,500 (day 8), against ₱5,000 paid on
-- day 9. A pay-back leaves the fund like a payout: enough only from day 8, so 1 day ordered late (N4: day 4, 5 days).
-- The 2 empty days so far split as in N4 (each minute asks whether an order 7 days before it could have been paid: ₱4,000
-- on day 3.5, ₱6,000 on day 4.5, before the pay-back).
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[400000, 0], [100000, 8]],
  "sales": [["s1", 1, "unpaid", 200000, "P1", "completed"], ["s2", 10, "unpaid", 200000, "P1", "completed"]],
  "payments": [["s1", 200000, 4]], "batches": [[1, null, 0, 0], [2, 9, null, 9]], "lines": [[2, "P1", 5, 100000]],
  "moves": [["P1", "opening", 2, 1, 0, 100000, null], ["P1", "sale", -1, null, 1, null, "s1"], ["P1", "sale", -1, null, 10, null, "s2"]],
  "bpay": [[1, 200000, 0, "owner", 0], [2, 500000, 9, "company", 9]]}');
update public.capital_contributions set pay_back = true where amount_cents = 400000;
insert into public.owner_repayments (amount_cents, paid_on, created_at)
values (150000, (pg_temp.opp_at(:'d0', 6) at time zone 'Asia/Manila')::date, pg_temp.opp_at(:'d0', 6));
select public.opportunity_at(pg_temp.opp_at(:'d0', 12), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity N4r: a pay-back to the owner leaves the fund like a payout: enough from day 8, 1 day late; waiting for money 1, ordered late 1 so far',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('money', 1, 'late', 1, 'is_open', true, 'batch_no', 2,
    'money_enough_at', pg_temp.opp_at(:'d0', 8), 'days_late', 1, 'due_at', pg_temp.opp_at(:'d0', 16)));
select pg_temp.check('opportunity N4r: the causes'' days add up to the empty days',
  abs((select sum((v ->> 'days')::numeric) from jsonb_each(:'r'::jsonb -> 'causes') c(k, v)) - (:'r'::jsonb -> 'shelf' ->> 'empty_days')::numeric) <= 0.02);

-- ───────── The five carried rule fixes (scorecard README, Status 30 Nov) ─────────
-- Fix 1: Batch 2 entered on day 15, after it came (day 14 18:00), with a payment dated its order day (= its arrival
-- day) entered with it: paid on pick-up at the arrival (step 1), not paid ahead at noon of the order day. The fund held
-- ₱500 until day 9 and ₱1,500 after: enough at the arrival, so no waiting for money (step 0 would say 4.75 days of it).
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[50000, 0], [100000, 9]],
  "sales": [["s1", 10, "unpaid", 10000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 14, 14, 15]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "restock", 1, 2, 14.75, 100000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 100000, 14, "company", 15]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity fix 1: a batch entered after it came, paid with it on its order day, is paid on pick-up',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('money', 0, 'late', 4.75, 'supplier', 0, 'batch_no', 2, 'counted_from', null,
    'ended_by', 'batch', 'order_time_known', false));

-- Fix 2: Batch 2 came on day 5; the shelf emptied on day 8 and a second restock of Batch 2 (a top-up) came on day 12.
-- That stretch ends as 'other' with no batch, not "with Batch 2" (it came days earlier)
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 3, "cash", 10000, "P1", "completed"], ["s2", 8, "cash", 10000, "P1", "completed"]],
  "batches": [[1, null, 0, 0], [2, 2, 5, 2]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 3, null, "s1"], ["P1", "restock", 1, 2, 5, 10000, null],
            ["P1", "sale", -1, null, 8, null, "s2"], ["P1", "restock", 1, 2, 12, 10000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 20000, 5, "company", 5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity fix 2: the batch''s arrival ends its stretch (with it)',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('ended_by', 'batch', 'batch_no', 2, 'started_at', pg_temp.opp_at(:'d0', 3), 'ended_at', pg_temp.opp_at(:'d0', 5)));
select pg_temp.opp_check('opportunity fix 2: a top-up restock of a batch that came earlier ends a stretch as other, with no batch',
  pg_temp.opp_stretch(:'r', 1), jsonb_build_object('ended_by', 'other', 'batch_no', null, 'started_at', pg_temp.opp_at(:'d0', 8),
    'ended_at', pg_temp.opp_at(:'d0', 12), 'late', 4));

-- Fix 3: a ₱300 sale on day 4 voided on day 25, after the read (day 20): profit a piece counts the kept sale only,
-- (₱300 - ₱100 cost) / 1 piece, as Finance (which reads today's status) does
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 2, "cash", 30000, "P1", "completed"], ["s2", 4, "cash", 30000, "P1", "voided", 25]],
  "batches": [[1, null, 0, 0]],
  "moves": [["P1", "opening", 3, 1, 0, 10000, null], ["P1", "sale", -1, null, 2, null, "s1"], ["P1", "sale", -1, null, 4, null, "s2"],
            ["P1", "void", 1, null, 25, null, "s2"]],
  "bpay": [[1, 30000, 0, "owner", 0]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.check('opportunity fix 3: profit a piece counts completed sales only (a sale voided after the read is out)',
  (:'r'::jsonb -> 'shelf' ->> 'gp_per_pc_cents')::numeric = 20000
  and (public.shelf_rates_at(pg_temp.opp_at(:'d0', 20), (pg_temp.opp_at(:'d0', 20) at time zone 'Asia/Manila')::date) ->> 'gp_per_pc_cents')::numeric = 20000);

-- Fix 5: as RB-2, but Batch 2 (ordered day 12, after the stretch) costs ₱100,000 and is company-paid. The "nothing on
-- order" yardstick is the latest company-paid batch booked by the stretch's end (none), so it is ordered late, not
-- waiting for money
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 10, "unpaid", 10000, "P1", "completed"]], "batches": [[1, null, 0, 0], [2, 12, 16, 12]],
  "moves": [["P1", "opening", 1, 1, 0, 10000, null], ["P1", "sale", -1, null, 10, null, "s1"], ["P1", "count", 1, 1, 11, null, null],
            ["P1", "restock", 1, 2, 16, 10000000, null]],
  "bpay": [[1, 10000, 0, "owner", 0], [2, 10000000, 16, "company", 16.5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.opp_check('opportunity fix 5: a big company-paid batch booked after the stretch doesn''t make it "waiting for money"',
  pg_temp.opp_stretch(:'r', 0), jsonb_build_object('late', 1, 'money', 0, 'batch_no', null));

-- ───────── Other costs (This period): what buyers owe and the stock, at 3% a month; a payout before the next order ─────────
-- ₱9,000 capital, a ₱500 cash sale and a ₱200 credit sale on day 2, a ₱4,000 payout on day 5; read on day 20
select pg_temp.opp_load(:'d0', '{"products": [["P1", true]], "capital": [[900000, 0]],
  "sales": [["s1", 2, "cash", 50000, "P1", "completed"], ["s2", 2, "unpaid", 20000, "P1", "completed"]],
  "batches": [[1, null, 0, 0]],
  "moves": [["P1", "opening", 3, 1, 0, 10000, null], ["P1", "sale", -1, null, 2, null, "s1"], ["P1", "sale", -1, null, 2, null, "s2"]],
  "bpay": [[1, 30000, 0, "owner", 0]], "releases": [[400000, 5]]}');
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select public.finance_now() as fn \gset
select public.finance_derive(public.finance_totals((pg_temp.opp_at(:'d0', 20) at time zone 'Asia/Manila')::date)) as fd \gset
select pg_temp.check('opportunity other: owed ₱200 now and ₱180.95 on average over the 21 days open (19 of them owed), at 3% a month',
  (:'r'::jsonb -> 'other' ->> 'owed_now_cents')::int = 20000 and (:'r'::jsonb -> 'other' ->> 'owed_avg_30d_cents')::int = 18095
  and (:'r'::jsonb -> 'other' ->> 'owed_avg_cost_month_cents')::int = 543 and (:'r'::jsonb -> 'other' ->> 'owed_now_cost_month_cents')::int = 600
  and (:'r'::jsonb -> 'other' ->> 'money_rate_pct_month')::numeric = 3);
select pg_temp.check('opportunity other: the stock is Finance''s inventory at landed cost, at 3% a month',
  (:'r'::jsonb -> 'other' ->> 'stock_cents')::numeric = (:'fd'::jsonb ->> 'inventory')::numeric
  and (:'r'::jsonb -> 'other' ->> 'stock_cents')::numeric = 10000
  and (:'r'::jsonb -> 'other' ->> 'stock_cost_month_cents')::numeric = 300);
select pg_temp.check('opportunity payout: with nothing on the way, the fund is Finance''s cash less tax and what suppliers are owed',
  (:'r'::jsonb -> 'other' -> 'payout' ->> 'fund_cents')::numeric
    = (:'fn'::jsonb ->> 'cash')::numeric - (:'fn'::jsonb ->> 'tax_reserve')::numeric - (:'fn'::jsonb ->> 'supplier_reserve')::numeric
  and (:'r'::jsonb -> 'other' -> 'payout' ->> 'fund_cents')::numeric = 550000
  and (:'r'::jsonb -> 'other' -> 'payout' ->> 'released_cents')::numeric = 400000
  and (:'r'::jsonb -> 'other' -> 'payout' ->> 'released_on')::date = pg_temp.opp_day(:'d0', '5')
  and pg_temp.opp_keys(:'r'::jsonb -> 'other' -> 'payout', 'uncovered_cents,released_cents,released_on,next_batch_cents,fund_cents'));
-- Batch 2 (₱8,000) ordered on day 6, after the payout, nothing paid yet: the payout left ₱2,500 of it uncovered
begin;
set local session_replication_role = replica;
insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at) values (md5('b2')::uuid, 2, pg_temp.opp_day(:'d0', '6'), null, pg_temp.opp_at(:'d0', 6));
insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents, created_at) values (md5('b2')::uuid, md5('pP1')::uuid, 1, 800000, pg_temp.opp_at(:'d0', 6));
commit;
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.check('opportunity payout: least(payout, next batch - fund) = least(₱4,000, ₱8,000 - ₱5,500) = ₱2,500, red',
  (:'r'::jsonb -> 'other' -> 'payout' ->> 'uncovered_cents')::numeric = 250000
  and (:'r'::jsonb -> 'other' -> 'payout' ->> 'next_batch_cents')::numeric = 800000
  and (:'r'::jsonb -> 'other' -> 'payout' ->> 'fund_cents')::numeric = 550000
  and :'r'::jsonb -> 'status' ->> 'payout' = 'red');
-- a supplier payment for that batch, after the payout: the line goes
begin;
set local session_replication_role = replica;
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values (md5('b2')::uuid, 100000, pg_temp.opp_day(:'d0', '7'), 'company', pg_temp.opp_at(:'d0', 7));
commit;
select public.opportunity_at(pg_temp.opp_at(:'d0', 20), 'month', 0) as r \gset
select pg_temp.check('opportunity payout: gone once a supplier payment for the next order follows the payout',
  :'r'::jsonb -> 'other' -> 'payout' = 'null' and :'r'::jsonb -> 'status' -> 'payout' = 'null');

-- ───────── The app's own forms (real RPCs, each its own statement), read an instant later ─────────
-- C = today-10 10:00 (₱9,000 capital; Batch 1, 1 piece, owners' money), T = today-8 10:00 (that piece sold on credit),
-- O = today-9 09:00 (Batch 2 ordered and entered, 1 piece at ₱1,000, or ₱10,000 for the "big" order). Usual delivery 7
-- days (no measured order). Expectations from the harness's rules (analysis/scorecard/tests/harness_v4d.py).
create function pg_temp.opp_flow_base(p_setup text) returns void language plpgsql as $$
declare
  c  timestamptz := (public.manila_today() - 10 + time '10:00') at time zone 'Asia/Manila';
  o  timestamptz := (public.manila_today() - 9 + time '09:00') at time zone 'Asia/Manila';
  t  timestamptz := (public.manila_today() - 8 + time '10:00') at time zone 'Asia/Manila';
  p  uuid := md5('pP1')::uuid;
  b1 uuid := md5('b1')::uuid;
  b2 uuid := md5('b2')::uuid;
  s1 uuid := md5('sS1')::uuid;
begin
  perform pg_temp.clean_shop();
  perform set_config('session_replication_role', 'replica', true);
  insert into public.products (id, name, price_cents, active, on_hand) values (p, 'P1', 20000, true, 0);
  insert into public.stock_batches (id, batch_no, received_on, created_at) values (b1, 1, (c at time zone 'Asia/Manila')::date, c);
  insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at) values (p, 'opening', 1, 1, 10000, b1, c);
  insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values (b1, 10000, (c at time zone 'Asia/Manila')::date, 'owner', c);
  insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (900000, (c at time zone 'Asia/Manila')::date, c);
  insert into public.sales (id, client_ref, sale_number, business_date, status, subtotal_cents, total_cents, payment_method, age_verified,
                            created_at, customer_name, balance_cents)
  values (s1, gen_random_uuid(), 1, (t at time zone 'Asia/Manila')::date, 'completed', 20000, 20000, 'unpaid', true, t, 'Zed Buyer', 20000);
  insert into public.sale_items (sale_id, product_id, name, unit_price_cents, quantity, line_total_cents) values (s1, p, 'P1', 20000, 1, 20000);
  insert into public.stock_movements (product_id, kind, delta, on_hand_after, sale_id, created_at) values (p, 'sale', -1, 0, s1, t);
  if p_setup in ('order', 'big', 'big owner', 'big investment') then
    insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at) values (b2, 2, (o at time zone 'Asia/Manila')::date, null, o);
    insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents, created_at)
    values (b2, p, 1, case when p_setup = 'order' then 100000 else 1000000 end, o);
  end if;
  if p_setup in ('big owner', 'big investment') then
    insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at)
    values (b2, 1000000, (o at time zone 'Asia/Manila')::date, split_part(p_setup, ' ', 2), o);
  end if;
end $$;
select (public.manila_today() - 10 + time '10:00') at time zone 'Asia/Manila' as c20,
       (public.manila_today() - 9 + time '09:00') at time zone 'Asia/Manila' as o21,
       (public.manila_today() - 9 + time '12:00') at time zone 'Asia/Manila' as noon21,
       (public.manila_today() - 8 + time '10:00') at time zone 'Asia/Manila' as t22,
       (public.manila_today() - 3 + time '10:00') at time zone 'Asia/Manila' as t27,
       public.manila_today() as today \gset
\set when_arrived 'select coalesce(min(created_at), now()) as a from public.stock_movements where batch_id = (select id from public.stock_batches where batch_no = 2) and kind = ''restock'' \\gset'
\set when_ordered 'select created_at as o from public.stock_batches where batch_no = 2 \\gset'
\set rest '{"amount_cents": "rest", "source": "company"}'

-- AF-1: Arrived today, paid on pick-up ("rest", company)
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today(), 'payment', :'rest'::jsonb));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-1: Arrived, paid on pick-up: ordered late to its due day, then supplier',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'is_open', false, 'ended_by', 'batch', 'money', 0, 'unknown', 0,
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'o21'::timestamptz - :'t22'::timestamptz + interval '7 days'), 'counted_from', null,
    'order_time_known', true, 'money_enough_at', null, 'due_at', :'o21'::timestamptz + interval '7 days', 'counted_from_time_known', null));

-- AF-2: the same, received yesterday
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today() - 1, 'payment', :'rest'::jsonb));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-2: Arrived with yesterday as the received day, paid on pick-up: as AF-1',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'money', 0,
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'o21'::timestamptz - :'t22'::timestamptz + interval '7 days'), 'order_time_known', true,
    'due_at', :'o21'::timestamptz + interval '7 days'));

-- OL-1: the order form entered today for an order of today-9, paid at order, then Arrived: waiting for money T to T+5,
-- then ordered late to its due day (noon of the order day + 7), then supplier
select pg_temp.opp_flow_base('');
:as_owner
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 9,
  'items', jsonb_build_array(jsonb_build_object('product_id', md5('pP1')::uuid, 'qty', 1, 'unit_cost_cents', 100000)),
  'payment', jsonb_build_object('amount_cents', 100000, 'source', 'company')));
select public.arrive_batch((select id from public.stock_batches where batch_no = 2), jsonb_build_object('received_on', public.manila_today()));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity OL-1: order entered after its day, paid at order, then Arrived: money, ordered late, supplier',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'unknown', 0,
    'money', pg_temp.opp_days(:'t27'::timestamptz - :'t22'::timestamptz),
    'late', pg_temp.opp_days(:'noon21'::timestamptz + interval '7 days' - :'t27'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'noon21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'noon21'::timestamptz - :'c20'::timestamptz), 'counted_from', null, 'order_time_known', false,
    'money_enough_at', :'c20'::timestamptz, 'due_at', :'noon21'::timestamptz + interval '7 days'));

-- AF-3a: one-step Receive today (no order day; paid in full by default): all "no order day", no due day
select pg_temp.opp_flow_base('');
:as_owner
select public.receive_batch(jsonb_build_object('received_on', public.manila_today(),
  'items', jsonb_build_array(jsonb_build_object('product_id', md5('pP1')::uuid, 'qty', 1, 'unit_cost_cents', 100000))));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-3a: Receive form today: all no order day, no due day',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'late', 0, 'money', 0, 'supplier', 0,
    'unknown', pg_temp.opp_days(:'a'::timestamptz - :'t22'::timestamptz), 'days_late', null, 'counted_from', null,
    'order_time_known', null, 'money_enough_at', null, 'ordered_on', null, 'due_at', null));

-- AF-4a: Arrived with no payment, then a payment dated the order day (entered later): at the order moment
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today()));
select public.add_batch_payment(md5('b2')::uuid, jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', public.manila_today() - 9));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-4a: a payment dated the order day, added after Arrived: paid at the order',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2,
    'money', pg_temp.opp_days(:'t27'::timestamptz - :'t22'::timestamptz),
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t27'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'o21'::timestamptz - :'c20'::timestamptz), 'counted_from', null, 'order_time_known', true,
    'money_enough_at', :'c20'::timestamptz, 'due_at', :'o21'::timestamptz + interval '7 days'));

-- AF-4b: the same with the payment dated today-5: paid ahead at the end of that day; the clock counts from it
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today()));
select public.add_batch_payment(md5('b2')::uuid, jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', public.manila_today() - 5));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-4b: a payment dated another day before it came: counted from the end of that day',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'supplier', 0,
    'money', pg_temp.opp_days(:'t27'::timestamptz - :'t22'::timestamptz), 'late', pg_temp.opp_days(:'a'::timestamptz - :'t27'::timestamptz),
    'days_late', pg_temp.opp_days(((public.manila_today() - 4)::timestamp at time zone 'Asia/Manila') - interval '1 second' - :'c20'::timestamptz),
    'counted_from', ((public.manila_today() - 4)::timestamp at time zone 'Asia/Manila') - interval '1 second', 'counted_from_time_known', false,
    'order_time_known', true, 'money_enough_at', :'c20'::timestamptz,
    'due_at', ((public.manila_today() - 4)::timestamp at time zone 'Asia/Manila') - interval '1 second' + interval '7 days'));

-- AF-4c: AF-1, then the payment's day edited to yesterday: paid ahead at the end of yesterday
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today(), 'payment', :'rest'::jsonb));
select public.update_batch_payment((select id from public.batch_payments where batch_id = md5('b2')::uuid),
  jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', public.manila_today() - 1));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-4c: a pick-up payment moved to yesterday reads as paid ahead at the end of yesterday',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'supplier', 0,
    'money', pg_temp.opp_days(:'t27'::timestamptz - :'t22'::timestamptz), 'late', pg_temp.opp_days(:'a'::timestamptz - :'t27'::timestamptz),
    'days_late', pg_temp.opp_days((public.manila_today()::timestamp at time zone 'Asia/Manila') - interval '1 second' - :'c20'::timestamptz),
    'counted_from', (public.manila_today()::timestamp at time zone 'Asia/Manila') - interval '1 second', 'counted_from_time_known', false,
    'money_enough_at', :'c20'::timestamptz,
    'due_at', (public.manila_today()::timestamp at time zone 'Asia/Manila') - interval '1 second' + interval '7 days'));

-- AF-4d: Arrived with no payment, then a payment dated the arrival day, entered after it: paid on pick-up (as AF-1)
select pg_temp.opp_flow_base('order');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today()));
select public.add_batch_payment(md5('b2')::uuid, jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', public.manila_today()));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity AF-4d: a payment dated the arrival day, added after it: paid on pick-up',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'money', 0,
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'o21'::timestamptz - :'t22'::timestamptz + interval '7 days'), 'counted_from', null,
    'money_enough_at', null, 'due_at', :'o21'::timestamptz + interval '7 days'));

-- D1-SD: ordered and paid today with the order form, Arrived today: paid ahead at the order (step 0). The fund held ₱0
-- before the capital (C): waiting for money T to T+5, then ordered late to the arrival
select pg_temp.opp_flow_base('');
:as_owner
select public.order_batch(jsonb_build_object('items', jsonb_build_array(jsonb_build_object('product_id', md5('pP1')::uuid, 'qty', 1, 'unit_cost_cents', 100000)),
  'payment', :'rest'::jsonb));
select public.arrive_batch((select id from public.stock_batches where batch_no = 2), jsonb_build_object('received_on', public.manila_today()));
reset role;
:when_arrived
:when_ordered
select now() as n \gset
select pg_temp.opp_check('opportunity D1-SD: ordered and paid today, Arrived today: paid ahead at the order, money then ordered late',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'supplier', 0, 'unknown', 0,
    'money', pg_temp.opp_days(:'t27'::timestamptz - :'t22'::timestamptz), 'late', pg_temp.opp_days(:'a'::timestamptz - :'t27'::timestamptz),
    'days_late', pg_temp.opp_days(:'o'::timestamptz - :'c20'::timestamptz), 'counted_from', null, 'order_time_known', true,
    'money_enough_at', :'c20'::timestamptz, 'due_at', :'o'::timestamptz + interval '7 days', 'counted_from_time_known', null));

-- D3-a: on the way, paid in full by the owners with the order; that payment re-dated to today. The owners' money is never
-- tested against the fund: ordered late to the due day, then supplier, still open
select pg_temp.opp_flow_base('big owner');
:as_owner
select public.update_batch_payment((select id from public.batch_payments where batch_id = md5('b2')::uuid),
  jsonb_build_object('amount_cents', 1000000, 'source', 'owner', 'paid_on', public.manila_today()));
reset role;
select now() as n \gset
select pg_temp.opp_check('opportunity D3-a: the owners'' payment re-dated to today: no money test; ordered late, then supplier, open',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'is_open', true, 'ended_by', null, 'money', 0,
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'n'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'o21'::timestamptz - :'t22'::timestamptz + interval '7 days'), 'order_time_known', true,
    'due_at', :'o21'::timestamptz + interval '7 days', 'expected_arrival', :'n'::timestamptz));

-- D3-b: the order form dated today-9 entered today (₱10,000), Arrived, then an investment payment dated the order day
select pg_temp.opp_flow_base('');
:as_owner
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 9,
  'items', jsonb_build_array(jsonb_build_object('product_id', md5('pP1')::uuid, 'qty', 1, 'unit_cost_cents', 1000000))));
select public.arrive_batch((select id from public.stock_batches where batch_no = 2), jsonb_build_object('received_on', public.manila_today()));
select public.add_batch_payment((select id from public.stock_batches where batch_no = 2),
  jsonb_build_object('amount_cents', 1000000, 'source', 'investment', 'paid_on', public.manila_today() - 9));
reset role;
:when_arrived
select now() as n \gset
select pg_temp.opp_check('opportunity D3-b: an investment pays it all: ordered late (from noon of the order day), then supplier',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'money', 0,
    'late', pg_temp.opp_days(:'noon21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'a'::timestamptz - :'noon21'::timestamptz - interval '7 days'),
    'days_late', pg_temp.opp_days(:'noon21'::timestamptz - :'t22'::timestamptz + interval '7 days'), 'order_time_known', false,
    'due_at', :'noon21'::timestamptz + interval '7 days'));

-- D3-c: as D3-a with an investment payment
select pg_temp.opp_flow_base('big investment');
:as_owner
select public.update_batch_payment((select id from public.batch_payments where batch_id = md5('b2')::uuid),
  jsonb_build_object('amount_cents', 1000000, 'source', 'investment', 'paid_on', public.manila_today()));
reset role;
select now() as n \gset
select pg_temp.opp_check('opportunity D3-c: an investment payment re-dated to today: no money test; open',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'is_open', true, 'money', 0,
    'late', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'n'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'due_at', :'o21'::timestamptz + interval '7 days', 'expected_arrival', :'n'::timestamptz));

-- D5-a/b: Arrived (₱10,000 due on pick-up, the fund holds ₱9,000), then "Put back on the way": waiting for money to the
-- due day, then supplier, open; replayed at noon yesterday (before the lines' new entry time) the same split
select pg_temp.opp_flow_base('big');
:as_owner
select public.arrive_batch(md5('b2')::uuid, jsonb_build_object('received_on', public.manila_today()));
select public.undo_batch_arrival(md5('b2')::uuid);
reset role;
select now() as n \gset
select pg_temp.opp_check('opportunity D5-a: Arrived, then put back on the way: waiting for money to its due day, then supplier, open',
  pg_temp.opp_flow(:'n'), jsonb_build_object('n', 1, 'batch_no', 2, 'is_open', true, 'late', 0,
    'money', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(:'n'::timestamptz - :'o21'::timestamptz - interval '7 days'),
    'due_at', :'o21'::timestamptz + interval '7 days', 'expected_arrival', :'n'::timestamptz));
select pg_temp.opp_check('opportunity D5-b: the same, replayed at noon yesterday (before the order line was entered again)',
  pg_temp.opp_flow((public.manila_today() - 1 + time '12:00') at time zone 'Asia/Manila'), jsonb_build_object('n', 1, 'batch_no', 2, 'is_open', true, 'late', 0,
    'money', pg_temp.opp_days(:'o21'::timestamptz + interval '7 days' - :'t22'::timestamptz),
    'supplier', pg_temp.opp_days(((public.manila_today() - 1 + time '12:00') at time zone 'Asia/Manila') - :'o21'::timestamptz - interval '7 days')));

-- ───────── No names ─────────
:as_owner
select public.opportunity_report('month', 0) as r_now \gset
reset role;
select pg_temp.check('opportunity: no buyer''s name in any output, as typed or as the buyer key (the shop''s buyer is "Zed Buyer")',
  exists (select 1 from public.sales where customer_name = 'Zed Buyer')
  and not pg_temp.has_buyer(:'r_now') and position('customer_name' in :'r_now') = 0
  and not pg_temp.has_buyer(:'r') and not pg_temp.has_buyer(public.opportunity_at(now(), 'quarter', 0)::text)
  and not pg_temp.has_buyer(public.opportunity_at(now(), 'week', 1)::text));

-- ───────── The usual delivery is at least 1 day, as the plan's (review R1-8) ─────────
-- Every measured delivery came the day it was ordered: the 7-day guess counted as one more order gives 7 ÷ (n + 1) days,
-- under 1 from 7 deliveries. Opportunity cost (the shelf's and each stretch's usual delivery) and the plan's L both floor
-- it at 1 day, so "Supplier slower than usual" and the sell-out yardstick use the same usual delivery as Restock and
-- Risk. Eight older same-day batches (each 1 piece in and out at once, 100 days ago), in a transaction rolled back.
begin;
set local session_replication_role = replica;
update public.stock_batches set ordered_on = received_on where received_on is not null and ordered_on is not null;
insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at)
select md5('zero-day ' || g)::uuid, 9000 + g, public.manila_today() - 100 - g, public.manila_today() - 100 - g,
       ((public.manila_today() - 100 - g) + time '12:00') at time zone 'Asia/Manila'
  from generate_series(1, 8) g;
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at)
select p.id, k.kind, k.delta, 0, 1000, md5('zero-day ' || g)::uuid,
       ((public.manila_today() - 100 - g) + time '12:00') at time zone 'Asia/Manila' + k.sec * interval '1 second'
  from generate_series(1, 8) g, (select id from public.products order by name limit 1) p,
       (values ('restock', 1, 0), ('waste', -1, 1)) k(kind, delta, sec);
select (select count(*) from public.stock_batches where received_on is not null) as z_meas,
       public.shelf_rates_at(now(), public.manila_today()) ->> 'lead_days' as z_shelf,
       public.opportunity_at(now(), 'quarter', 0) as z_opp, public.batch_plan_at(now()) -> 'delivery' ->> 'lead_days' as z_plan \gset
rollback;
select pg_temp.check('opportunity: every delivery the same day (7 ÷ (n + 1) under 1): the usual delivery is 1 day on the shelf, on every stretch and in the plan',
  :z_meas >= 9 and :'z_shelf'::numeric = 1 and (:'z_opp'::jsonb -> 'shelf' ->> 'lead_days')::numeric = 1
  and :'z_plan'::numeric = 1 and jsonb_array_length(:'z_opp'::jsonb -> 'stretches') > 0
  and (select bool_and((x ->> 'lead_days')::numeric = 1 or (x ->> 'lead_guess')::boolean)
         from jsonb_array_elements(:'z_opp'::jsonb -> 'stretches') x)
  and (select bool_or((x ->> 'lead_days')::numeric = 1) from jsonb_array_elements(:'z_opp'::jsonb -> 'stretches') x));
