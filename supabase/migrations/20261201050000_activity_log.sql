-- Activity log (owner only): every action people take in the app, who did it and when, from day one.
-- A trigger on each table where people act writes one row per insert, edit or delete. An edit keeps only the fields
-- that changed (old values in old, new values in new); an edit that changes nothing writes nothing. Rows already there
-- when the log started are copied in as 'before', at the moment they were entered and by whom.
-- Left out, because another row already shows the action: sale lines and order lines (their sale / batch row), a sale's
-- and a void's own stock changes (the sale row), and the running counts other actions keep (a product's stock on hand,
-- the stock after each change, what a buyer still owes, updated_at).
-- The owner reads it with audit_feed(); nobody can read or change the table itself.

create table public.audit_log (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  actor   uuid,
  tbl     text not null,
  op      text not null check (op in ('insert', 'update', 'delete', 'before')),
  row_id  text,
  old     jsonb,
  new     jsonb
);
create index audit_log_at_idx on public.audit_log (at desc, id desc);
create index audit_log_tbl_idx on public.audit_log (tbl, at desc);
create index audit_log_actor_idx on public.audit_log (actor, at desc);
create index audit_log_row_idx on public.audit_log (tbl, row_id);  -- an edit's first row, for what it was about
alter table public.audit_log enable row level security;
revoke all on public.audit_log from public, anon, authenticated;
revoke all on sequence public.audit_log_id_seq from public, anon, authenticated;

create function public.audit_row()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r text := coalesce(coalesce(n, o) ->> 'id', coalesce(n, o) ->> 'product_id');
begin
  if tg_table_name = 'stock_movements' and coalesce(n, o) ->> 'kind' in ('sale', 'void') then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into o, n
      from jsonb_object_keys(n) k
     where k not in ('on_hand', 'on_hand_after', 'balance_cents', 'updated_at') and o -> k is distinct from n -> k;
    if n is null then
      return null;
    end if;
  end if;
  insert into public.audit_log (actor, tbl, op, row_id, old, new) values (auth.uid(), tg_table_name, lower(tg_op), r, o, n);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['sales', 'sale_payments', 'stock_movements', 'stock_batches', 'batch_payments', 'expenses',
                           'fund_releases', 'fund_set_asides', 'capital_contributions', 'products', 'product_costs',
                           'categories', 'reservations', 'settings', 'profiles', 'risk_reviews'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- 'before' rows: what each audited table held when the log started (tables with no created_at are skipped).
create function public.audit_backfill()
returns void
language plpgsql set search_path = ''
as $$
declare t text;
begin
  for t in select g.event_object_table from information_schema.triggers g
             join information_schema.columns c on c.table_schema = 'public' and c.table_name = g.event_object_table
                                              and c.column_name = 'created_at'
            where g.trigger_schema = 'public' and g.trigger_name = 'audit' and g.event_manipulation = 'INSERT'
  loop
    execute format($q$insert into public.audit_log (at, actor, tbl, op, row_id, new)
                      select r.created_at, (to_jsonb(r) ->> 'created_by')::uuid, %L, 'before',
                             coalesce(to_jsonb(r) ->> 'id', to_jsonb(r) ->> 'product_id'), to_jsonb(r)
                        from public.%I r where %s order by r.created_at$q$,
                   t, t, case when t = 'stock_movements' then $w$r.kind not in ('sale', 'void')$w$ else 'true' end);
  end loop;
end;
$$;
do $$ begin perform public.audit_backfill(); end $$;

-- The owner's feed: Manila days p_from..p_to, newest first, at most 500 rows (more = true when there are others),
-- optionally one table (p_tbl) or one person (p_actor). Each row has the person's name and what it was about: the
-- sale (number, buyer), product, batch number or staff member. With the people, for the filter.
create function public.audit_feed(p_from date, p_to date, p_tbl text default null, p_actor uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can see the activity log' using errcode = '42501';
  end if;
  return (
    with f as (
      select * from public.audit_log l
       where l.at >= p_from::timestamp at time zone 'Asia/Manila' and l.at < (p_to + 1)::timestamp at time zone 'Asia/Manila'
         and (p_tbl is null or l.tbl = p_tbl) and (p_actor is null or l.actor = p_actor)
       order by l.at desc, l.id desc
       limit 501
    ), top as (
      select f.*, coalesce(i.new, '{}') || coalesce(f.old, '{}') || coalesce(f.new, '{}') as k,
             case when f.tbl <> 'settings' then f.row_id::uuid end as rid
        from (select * from f order by at desc, id desc limit 500) f
        left join lateral (select l.new from public.audit_log l
                            where l.tbl = f.tbl and l.row_id = f.row_id and l.op in ('insert', 'before')
                            order by l.id limit 1) i on f.op = 'update'
    )
    select jsonb_build_object(
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', t.id, 'at', t.at, 'actor', t.actor, 'name', a.full_name, 'tbl', t.tbl, 'op', t.op, 'row_id', t.row_id,
                 'old', t.old, 'new', t.new,
                 'sale_no', coalesce(s.sale_number, (t.k ->> 'sale_number')::int),
                 'buyer', coalesce(s.customer_name, t.k ->> 'customer_name'),
                 'product', case when pr.id is not null then concat_ws(' · ', concat_ws(' ', pr.brand, pr.name), pr.variant)
                                 when t.tbl = 'products' then nullif(concat_ws(' · ', nullif(concat_ws(' ', t.k ->> 'brand', t.k ->> 'name'), ''), t.k ->> 'variant'), '') end,
                 'batch_no', coalesce(b.batch_no, (t.k ->> 'batch_no')::int),
                 'staff', st.full_name) order by t.at desc, t.id desc)
          from top t
          left join public.profiles a on a.id = t.actor
          left join public.sales s on s.id = case when t.tbl = 'sales' then t.rid else (t.k ->> 'sale_id')::uuid end
          left join public.products pr on pr.id = case when t.tbl in ('products', 'product_costs') then t.rid else (t.k ->> 'product_id')::uuid end
          left join public.stock_batches b on b.id = case when t.tbl = 'stock_batches' then t.rid else (t.k ->> 'batch_id')::uuid end
          left join public.profiles st on st.id = case when t.tbl = 'profiles' then t.rid end), '[]'::jsonb),
      'more', (select count(*) > 500 from f),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb)
                   from public.profiles p))
  );
end;
$$;

revoke execute on function public.audit_row() from public, anon, authenticated;
revoke execute on function public.audit_backfill() from public, anon, authenticated;
revoke execute on function public.audit_feed(date, date, text, uuid) from public, anon;
grant execute on function public.audit_feed(date, date, text, uuid) to authenticated;
