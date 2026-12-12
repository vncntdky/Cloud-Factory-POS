-- Reseller price (12 Dec 2026, owner's ask: "We are now doing resellers and we give them special prices, Add that to
-- the sales tab"). The owner's answers: a "Reseller price" switch at checkout, each price typed by demand (no reseller
-- list, no price lists, "No need to complicate"), owners and managers only, and the finance report shows that there was
-- a reseller order. Analysis: analysis/resellers.md. Function bodies changed here are copies of their latest versions,
-- with the changes marked "(12 Dec)".
--
-- Rules (every one checked here; the app only hides the switch from staff):
--   - A reseller sale is tagged sales.reseller. Only owners and managers make one (complete_sale, 42501 for staff).
--   - Each item's price is typed: ₱1 up to the product's regular price (products.price_cents at the time of sale), one
--     price per product in a sale. No discount on top (type the lower price instead). The reseller's name is required.
--   - Sales, profit, tax, cash and the balance count reseller sales at what they paid, as before: gross_sales stays
--     what was charged. Reports add the reseller figures as extra keys; no report returns the reseller's name.
--   - Paces leave reseller orders out: the per-batch plan (its pace, the lump, the first burst and the flavour split)
--     and the Restock tab's per-product pace (sales_pace). Their pieces still leave the shelf, so on hand and the
--     order-by react at once (analysis/resellers.md section 3, rule B).

-- ───────── The tag ─────────
alter table public.sales
  add column reseller boolean not null default false,
  add constraint sales_reseller_needs_buyer check (not reseller or customer_name is not null),
  add constraint sales_reseller_no_discount check (not reseller or discount_cents = 0);

-- ───────── Checkout ─────────
-- p: {client_ref, items: [{product_id, quantity, price_cents}], discount_cents, payment_method,
--     tendered_cents (cash), reference (GCash / Maya / card ref), age_verified, note, customer_name, reseller}
-- payment_method 'unpaid' needs customer_name; the whole total is owed (balance_cents).
-- (12 Dec) reseller true (owners and managers): each item's price_cents (whole centavos, ₱1 up to its regular price,
-- one per product) prices the sale, with no discount and the buyer's name required. Without it, price_cents is ignored
-- and the database prices the cart, as before.
-- Returns {id, sale_number, total_cents, change_cents, balance_cents, reseller}; a retried tap returns the sale already
-- made, as it was made (its own prices and tag, whatever the retry sends), with repeat true.
create or replace function public.complete_sale(p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref       uuid := nullif(p ->> 'client_ref', '')::uuid;
  v_method    public.payment_method;
  v_discount  int := coalesce(nullif(p ->> 'discount_cents', '')::int, 0);
  v_tendered  int := nullif(p ->> 'tendered_cents', '')::int;
  v_buyer     text := nullif(btrim(p ->> 'customer_name'), '');
  -- (12 Dec) the Reseller price switch (true only as a JSON true), and each line's price
  v_reseller  boolean := coalesce(p -> 'reseller' = 'true'::jsonb, false);
  v_price     int;
  v_settings  public.settings;
  v_existing  public.sales;
  v_sale      uuid;
  v_number    int;
  v_subtotal  int := 0;
  v_total     int;
  v_change    int;
  v_balance   int := 0;
  v_lines     jsonb := '[]'::jsonb;
  r           record;
begin
  if not public.is_staff() then
    raise exception 'Your account isn''t active' using errcode = '42501';
  end if;
  -- (12 Dec) Reseller prices: owners and managers only, before anything else (a retried tap too).
  if v_reseller and not public.is_manager() then
    raise exception 'Reseller prices need an owner or manager' using errcode = '42501';
  end if;
  if v_ref is null then
    raise exception 'Missing sale reference' using errcode = '22023';
  end if;

  -- Same tap sent twice (slow connection): return the sale already made.
  select * into v_existing from public.sales where client_ref = v_ref;
  if found then
    return jsonb_build_object('id', v_existing.id, 'sale_number', v_existing.sale_number,
                              'total_cents', v_existing.total_cents, 'change_cents', v_existing.change_cents,
                              'balance_cents', v_existing.balance_cents, 'reseller', v_existing.reseller,  -- (12 Dec)
                              'repeat', true);
  end if;

  if coalesce((p ->> 'age_verified')::boolean, false) is not true then
    raise exception 'Check the customer''s ID before completing the sale' using errcode = '22023';
  end if;
  begin
    v_method := (p ->> 'payment_method')::public.payment_method;
  exception when others then
    raise exception 'Pick how the customer paid' using errcode = '22023';
  end;
  if v_method is null then
    raise exception 'Pick how the customer paid' using errcode = '22023';
  end if;
  if char_length(v_buyer) > 80 then
    raise exception 'Keep the buyer''s name to 80 characters' using errcode = '22023';
  end if;
  if v_method = 'unpaid' and v_buyer is null then
    raise exception 'Add the buyer''s name so you know who to collect from' using errcode = '22023';
  end if;
  -- (12 Dec) a reseller sale names the reseller and takes no discount
  if v_reseller and v_buyer is null then
    raise exception 'Add the reseller''s name' using errcode = '22023';
  end if;
  if v_reseller and v_discount <> 0 then
    raise exception 'No discount on a reseller sale: type the lower price instead' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'Add at least one item' using errcode = '22023';
  end if;
  if v_discount < 0 then
    raise exception 'The discount can''t be negative' using errcode = '22023';
  end if;

  select * into v_settings from public.settings where id = 1;

  -- Merge repeated products, lock them in a fixed order (so two registers can't deadlock), then
  -- price the cart from the database.
  perform 1 from public.products
   where id in (select (i ->> 'product_id')::uuid from jsonb_array_elements(p -> 'items') i)
   order by id
     for update;

  for r in
    select c.product_id, c.quantity, c.items, c.priced, c.lo, c.hi,  -- (12 Dec) the typed prices
           pr.id is not null as found, pr.on_hand, pr.price_cents, pr.active,
           concat_ws(' ', pr.brand, pr.name) || coalesce(' · ' || pr.variant, '') as label,
           pc.cost_cents
      from (select (i ->> 'product_id')::uuid as product_id, sum((i ->> 'quantity')::int)::int as quantity,
                   -- (12 Dec) each item's price_cents when it is a whole number of centavos (else null): how many
                   -- items the product has, how many carry a price, the lowest and the highest
                   count(*) as items, count(x.price) as priced, min(x.price) as lo, max(x.price) as hi
              from jsonb_array_elements(p -> 'items') i
             -- (12 Dec) nested so the cast only runs on a JSON number
             cross join lateral (
                   select case when jsonb_typeof(i -> 'price_cents') = 'number' then (i ->> 'price_cents')::numeric end as n) y
             cross join lateral (
                   select case when y.n between 0 and 100000000 and y.n = trunc(y.n) then y.n::int end as price) x
             group by 1) c
      left join public.products pr on pr.id = c.product_id
      left join public.product_costs pc on pc.product_id = c.product_id
     order by c.product_id
  loop
    if r.quantity is null or r.quantity <= 0 or r.quantity > 1000 then
      raise exception 'Each quantity must be between 1 and 1,000' using errcode = '22023';
    end if;
    if not r.found then
      raise exception 'An item in the cart no longer exists. Remove it and try again' using errcode = 'P0002';
    end if;
    if not r.active then
      raise exception '% is no longer for sale', r.label using errcode = '22023';
    end if;
    if r.quantity > r.on_hand and not v_settings.allow_negative_stock then
      raise exception 'Only % left of %. Count it in Inventory if the shelf has more', greatest(r.on_hand, 0), r.label
        using errcode = '22023';
    end if;
    -- (12 Dec) The line's price: the reseller price typed for it, or the product's price.
    if v_reseller then
      if r.priced < r.items then
        raise exception 'Type the reseller price for %', r.label using errcode = '22023';
      end if;
      if r.lo <> r.hi then
        raise exception 'Give % one reseller price in this sale', r.label using errcode = '22023';
      end if;
      if r.lo < 100 then
        raise exception 'A reseller price is at least ₱1 (%)', r.label using errcode = '22023';
      end if;
      if r.lo > r.price_cents then
        raise exception 'The reseller price for % can''t be more than its regular price (₱%)', r.label,
          (r.price_cents / 100.0)::numeric(12, 2) using errcode = '22023';
      end if;
      v_price := r.lo;
    else
      v_price := r.price_cents;
    end if;
    v_lines := v_lines || jsonb_build_object('product_id', r.product_id, 'quantity', r.quantity, 'name', r.label,
                                             'price', v_price, 'cost', r.cost_cents);  -- (12 Dec) v_price
    v_subtotal := v_subtotal + v_price * r.quantity;  -- (12 Dec) v_price, was r.price_cents
  end loop;

  if v_discount > v_subtotal then
    raise exception 'The discount can''t be more than the subtotal' using errcode = '22023';
  end if;
  if v_discount > v_settings.staff_discount_limit_cents and not public.is_manager() then
    raise exception 'Discounts over ₱% need an owner or manager', (v_settings.staff_discount_limit_cents / 100.0)::numeric(12, 2)
      using errcode = '42501';
  end if;
  v_total := v_subtotal - v_discount;

  if v_method = 'cash' then
    v_tendered := coalesce(v_tendered, v_total);
    if v_tendered < v_total then
      raise exception 'Cash received is less than the total' using errcode = '22023';
    end if;
    v_change := v_tendered - v_total;
  else
    v_tendered := null;
    v_change := null;
  end if;
  if v_method = 'unpaid' then
    v_balance := v_total;
  end if;

  insert into public.sales (client_ref, subtotal_cents, discount_cents, total_cents, payment_method,
                            tendered_cents, change_cents, reference, age_verified, note, customer_name, balance_cents,
                            reseller)  -- (12 Dec)
  values (v_ref, v_subtotal, v_discount, v_total, v_method, v_tendered, v_change,
          case when v_method = 'unpaid' then null else left(nullif(btrim(p ->> 'reference'), ''), 60) end,
          true, left(nullif(btrim(p ->> 'note'), ''), 300), v_buyer, v_balance, v_reseller)
  returning id, sale_number into v_sale, v_number;

  insert into public.sale_items (sale_id, product_id, name, unit_price_cents, unit_cost_cents, quantity, line_total_cents)
  select v_sale, l.product_id, l.name, l.price, l.cost, l.quantity, l.price * l.quantity
    from jsonb_to_recordset(v_lines) as l(product_id uuid, quantity int, name text, price int, cost int)
   order by l.name;

  for r in select l.product_id, l.quantity
             from jsonb_to_recordset(v_lines) as l(product_id uuid, quantity int)
            order by l.product_id loop
    perform public.move_stock(r.product_id, 'sale', -r.quantity, v_sale, null, null);
  end loop;

  return jsonb_build_object('id', v_sale, 'sale_number', v_number, 'total_cents', v_total,
                            'change_cents', v_change, 'balance_cents', v_balance, 'reseller', v_reseller);  -- (12 Dec)
end;
$$;

-- ───────── Sales tab: the day's (or range's) reseller orders ─────────
-- As before, plus (12 Dec) 'reseller': {orders, pieces, cents (what they paid)} of the completed sales tagged at
-- reseller prices. No names.
create or replace function public.sales_summary(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_mgr  boolean := public.is_manager();
  v_out  jsonb;
begin
  if not public.is_staff() then
    raise exception 'Your account isn''t active' using errcode = '42501';
  end if;
  if not v_mgr and (p_from <> public.manila_today() or p_to <> public.manila_today()) then
    raise exception 'Past days are for owners and managers' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Pick a range of up to a year' using errcode = '22023';
  end if;

  with s as (
    select * from public.sales where business_date between p_from and p_to
  ), done as (
    select * from s where status = 'completed'
  ), items as (
    select si.* from public.sale_items si join done on done.id = si.sale_id
  ), paid as (
    select * from public.sale_payments where business_date between p_from and p_to
  )
  select jsonb_build_object(
    'sales',          (select count(*) from done),
    'voided',         (select count(*) from s where status = 'voided'),
    'gross_cents',    (select coalesce(sum(subtotal_cents), 0) from done),
    'discount_cents', (select coalesce(sum(discount_cents), 0) from done),
    'net_cents',      (select coalesce(sum(total_cents), 0) from done),
    'pieces',         (select coalesce(sum(quantity), 0) from items),
    'by_method',      (select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('count', n, 'cents', c)), '{}'::jsonb)
                         from (select payment_method, count(*) n, sum(total_cents) c from done group by 1) m),
    'collected',      (select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('count', n, 'cents', c)), '{}'::jsonb)
                         from (select payment_method, count(*) n, sum(amount_cents) c from paid group by 1) m),
    'cogs_cents',     case when v_mgr then (select coalesce(sum(unit_cost_cents * quantity), 0) from items) end,
    'uncosted_lines', case when v_mgr then (select count(*) from items where unit_cost_cents is null) end,
    'top',            (select coalesce(jsonb_agg(t order by t.qty desc, t.cents desc), '[]'::jsonb) from (
                         select name, sum(quantity)::int qty, sum(line_total_cents)::int cents
                           from items group by name order by 2 desc, 3 desc limit 10) t),
    -- (12 Dec) reseller orders: how many, their pieces, what they paid
    'reseller',       (select jsonb_build_object('orders', count(distinct d.id), 'pieces', coalesce(sum(i.quantity), 0),
                                                 'cents', coalesce(sum(i.line_total_cents), 0))
                         from done d join items i on i.sale_id = d.id
                        where d.reseller)
  ) into v_out;
  return v_out;
end;
$$;

-- ───────── Finance: reseller orders in the running totals ─────────
-- As before (20261208000000_owner_pay_back_and_gcash.sql), plus (12 Dec) reseller_orders, reseller_pieces,
-- reseller_net (what they paid; part of net) and reseller_cogs (the landed cost of those pieces; part of cogs).
-- finance_derive passes them through, so finance_report has them in start and end; the period's figures are
-- end − start, like every other key.
create or replace function public.finance_totals(p_to date)
returns jsonb
language sql stable set search_path = ''
as $$
  with
  sales as (
    select coalesce(sum(subtotal_cents), 0) as gross, coalesce(sum(discount_cents), 0) as discounts,
           coalesce(sum(total_cents), 0) as net, count(*) as n
      from public.sales where status = 'completed' and business_date <= p_to
  ),
  -- (12 Dec) Reseller orders: how many, their pieces and what they paid.
  resell as (
    select count(*) as n, coalesce(sum(s.total_cents), 0) as net,
           coalesce(sum((select sum(i.quantity) from public.sale_items i where i.sale_id = s.id)), 0) as pcs
      from public.sales s
     where s.reseller and s.status = 'completed' and s.business_date <= p_to
  ),
  -- Money collected: what was paid at the till, then later payments on what was owed.
  receipts as (
    select s.payment_method::text as method,
           s.total_cents - s.balance_cents - coalesce((select sum(p.amount_cents) from public.sale_payments p where p.sale_id = s.id), 0) as cents
      from public.sales s
     where s.status = 'completed' and s.business_date <= p_to
    union all
    select p.payment_method::text, p.amount_cents
      from public.sale_payments p join public.sales s on s.id = p.sale_id
     where s.status = 'completed' and p.business_date <= p_to
  ),
  -- Stock that came in, with its cost per piece.
  arr as (
    select m.id, m.product_id, m.batch_id, m.delta as qty, coalesce(m.unit_cost_cents, 0) as uc,
           m.unit_cost_cents is null as uncosted, (m.created_at at time zone 'Asia/Manila')::date as d
      from public.stock_movements m
     where m.kind in ('opening', 'restock') and m.delta > 0
  ),
  -- Restocking fees per batch, spread over the pieces it received.
  bfee as (
    select b.id, b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents as fees,
           (b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents)::numeric
             / nullif((select sum(a.qty) from arr a where a.batch_id = b.id), 0) as pp
      from public.stock_batches b
  ),
  cogs as (
    select coalesce(sum(m.pcs * (a.uc + coalesce(f.pp, 0))), 0) as cents,
           coalesce(sum(m.pcs) filter (where a.uncosted), 0) as uncosted,
           -- (12 Dec) the part sold at reseller prices
           coalesce(sum(m.pcs * (a.uc + coalesce(f.pp, 0))) filter (where rs.id is not null), 0) as reseller
      from public.batch_matches() m
      join arr a on a.id = m.arrival_id
      left join bfee f on f.id = m.batch_id
      left join public.sales rs on rs.id = m.sale_id and rs.reseller  -- (12 Dec)
     where m.pcs > 0 and (m.sold_at at time zone 'Asia/Manila')::date <= p_to
  ),
  -- Counts and losses at landed cost (negative = pieces missing).
  diffs as (
    select coalesce(sum(m.delta * (
             coalesce((select avg(a.uc) from arr a where a.batch_id is not distinct from m.batch_id and a.product_id = m.product_id),
                      (select a.uc from arr a where a.product_id = m.product_id order by a.d desc limit 1), 0)
             + coalesce((select f.pp from bfee f where f.id = m.batch_id), 0))), 0) as cents
      from public.stock_movements m
     where m.kind in ('count', 'waste') and (m.created_at at time zone 'Asia/Manila')::date <= p_to
  ),
  -- Stock that came in before batches were recorded: paid from the till the day it came in.
  loose as (
    select coalesce(sum(qty::bigint * uc), 0) as goods from arr where batch_id is null and d <= p_to
  ),
  -- Each batch's cost in full counts from the day it was ordered and moves onto the shelf the day it arrived.
  stock as (
    select coalesce(sum(cost_cents) filter (where ordered_day <= p_to), 0) as ordered,
           coalesce(sum(cost_cents) filter (where arrived_day <= p_to), 0) as arrived
      from public.batch_money()
  ),
  -- What each batch still owes its supplier on that day, and what was paid ahead (more than it cost).
  owe as (
    select coalesce(sum(greatest(0, o.owed)), 0) as owed, coalesce(sum(greatest(0, -o.owed)), 0) as ahead
      from (select case when bm.ordered_day <= p_to then bm.cost_cents else 0 end
                   - coalesce((select sum(y.amount_cents) from public.batch_payments y
                                where y.batch_id = bm.batch_id and y.paid_on <= p_to), 0) as owed
              from public.batch_money() bm) o
  ),
  paid as (
    select coalesce(sum(amount_cents) filter (where source = 'company'), 0) as company,
           coalesce(sum(amount_cents) filter (where source = 'owner'), 0) as owner,
           coalesce(sum(amount_cents) filter (where source = 'investment'), 0) as investment
      from public.batch_payments where paid_on <= p_to
  ),
  ex as (
    select coalesce(sum(amount_cents) filter (where category <> 'tax'), 0) as opex,
           coalesce(sum(amount_cents) filter (where category = 'tax'), 0) as tax_paid
      from public.expenses where spent_on <= p_to
  )
  select jsonb_build_object(
    'gross', s.gross, 'discounts', s.discounts, 'net', s.net, 'sales', s.n,
    'collected', (select coalesce(sum(cents), 0) from receipts),
    'collected_by_method', coalesce((select jsonb_object_agg(method, cents) from
       (select method, sum(cents) as cents from receipts group by method having sum(cents) <> 0) x), '{}'),
    'cogs', round(c.cents), 'cogs_uncosted', c.uncosted, 'count_diffs', round(d.cents),
    'opex', e.opex, 'opex_by_category', coalesce((select jsonb_object_agg(category, cents) from
       (select category, sum(amount_cents) as cents from public.expenses
         where spent_on <= p_to and category <> 'tax' group by category) x), '{}'),
    'tax_paid', e.tax_paid,
    'tax_rate_bp', (select tax_rate_bp from public.settings where id = 1),
    'loose_goods', l.goods, 'ordered', st.ordered, 'arrived', st.arrived,
    'paid_company', p.company, 'paid_owner', p.owner, 'paid_investment', p.investment,
    'suppliers_owed', o.owed, 'suppliers_ahead', o.ahead,
    'capital_cash', (select coalesce(sum(amount_cents), 0) from public.capital_contributions where put_in_on <= p_to),
    'distributions', (select coalesce(sum(amount_cents), 0) from public.fund_releases where released_on <= p_to),
    -- (8 Dec) the owner's money to be paid back (lent), and what was paid back
    'owner_lent', (select coalesce(sum(amount_cents), 0) from public.batch_payments where pay_back and paid_on <= p_to)
                  + (select coalesce(sum(amount_cents), 0) from public.capital_contributions where pay_back and put_in_on <= p_to),
    'owner_repaid', (select coalesce(sum(amount_cents), 0) from public.owner_repayments where paid_on <= p_to),
    -- (12 Dec) reseller orders: already inside sales, net and cogs above
    'reseller_orders', r.n, 'reseller_pieces', r.pcs, 'reseller_net', r.net, 'reseller_cogs', round(c.reseller))
  from sales s, cogs c, diffs d, loose l, stock st, paid p, owe o, ex e, resell r  -- (12 Dec) resell
$$;

-- ───────── Paces leave reseller orders out ─────────
-- Sale lines as they stood at p_at (internal): completed sales entered by then (or voided only later).
-- (12 Dec) Without reseller orders: their pieces still leave the shelf (on hand, when the pods run out, the order-by),
-- but one bulk order would lift the steady pace, the lump (the spare), the first burst and the flavour split for a buyer
-- who may not come back. Risk takes its pace from the plan, so it follows.
create or replace function public.plan_sale_lines_at(p_at timestamptz)
returns table (sale_id uuid, at timestamptz, product_id uuid, kind text, qty int)
language sql stable set search_path = ''
as $$
  select s.id, s.created_at, i.product_id, public.product_kind(p.category_id), i.quantity
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    join public.products p on p.id = i.product_id
   where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at)
     and not s.reseller  -- (12 Dec)
$$;

-- The Restock tab's per-product pace (Stock by product: Order now, Within a week, the low-stock alert levels), as before
-- (20261106000000_restock_and_batches.sql). (12 Dec) sold leaves reseller orders out, as the plan does; last_sold_at is
-- still the last time a piece left by a sale.
create or replace function public.sales_pace(p_days int default 28)
returns table (product_id uuid, sold int, days numeric, last_sold_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select p.id,
         coalesce(s.sold, 0)::int,
         round(greatest(1, least(p_days, extract(epoch from now() - coalesce(f.first_in, now())) / 86400))::numeric, 1),
         s.last_sold_at
    from public.products p
    left join (select m.product_id, min(m.created_at) as first_in
                 from public.stock_movements m
                where m.kind in ('opening', 'restock')
                group by m.product_id) f on f.product_id = p.id
    left join (select i.product_id, sum(i.quantity) filter (where not s.reseller) as sold,  -- (12 Dec)
                      max(s.created_at) as last_sold_at
                 from public.sale_items i
                 join public.sales s on s.id = i.sale_id
                where s.status = 'completed' and s.created_at > now() - make_interval(days => p_days)
                group by i.product_id) s on s.product_id = p.id
   where public.is_manager()
$$;
