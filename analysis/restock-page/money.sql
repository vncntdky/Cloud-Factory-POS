begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where role = 'owner' and active order by created_at limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
-- The company fund now and what buyers still owe, from Finance (finance_report), in pesos.
with f as (select public.finance_report(date_trunc('month', public.manila_today())::date, public.manila_today()) as c)
select round((c->'now'->>'cash')::numeric / 100)::float8 as fund,
       round((c->'end'->>'receivables')::numeric / 100)::float8 as owed_by_buyers,
       round((c->'now'->>'inventory_reserve')::numeric / 100)::float8 as kept_for_next_order,
       round((c->'now'->>'safe_to_distribute')::numeric / 100)::float8 as safe_to_distribute,
       (select count(*) from public.stock_batches where received_on is null)::int as orders_on_the_way,
       to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as run_at
  from f;
rollback;
