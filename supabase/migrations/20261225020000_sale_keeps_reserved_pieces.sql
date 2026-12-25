-- A sale can't take pieces reserved for another customer (25 Dec 2026).
-- Before, the database checked a sale only against the shelf. Reserved pieces were guarded by the register alone, from
-- the counts it loaded when Sell was opened. With Sell open on one phone while another phone reserved the pieces, the
-- sale went through: nothing on the shelf, and the reservation still open.
--
-- Now a sale is refused when it would leave fewer pieces on the shelf than are held for other customers, in the
-- register's own words: "Only 1 of … free to sell (3 reserved)", or "None of … free to sell (3 reserved)".
--   * A customer's own reservations are sold through sell_reservations, which says which ones they are. Their pieces are
--     free in that sale: fewer, the same or more than they hold, up to what is held for others.
--   * A sale rung up by hand gets no reserved piece, even with that customer's name on it: two buyers can share a first
--     name, and it wouldn't close their reservation (20261225010000_sell_reservations.sql). Start with Sell next to it.
--   * Owners and managers can sell them anyway (the owner's rule). The register shows whose reservation gives up how many
--     pieces and sends that as p.take_reserved. No more than the sale needs, and no more than was shown, comes off: the rest
--     of a reservation stays open, and one with nothing left is cancelled, so none stays open without its pieces. Anyone,
--     staff too, can still cancel a reservation first.
--   * Also while settings.allow_negative_stock is on (the owner's rule): it skips the count check, not this one. A product
--     with reserved pieces whose stock isn't counted in yet sells to others once its count is in.
--   * Two phones at once: a sale and reserve_product both lock the product's row before they look at its pieces, so the
--     second one waits and then goes by what the first one took or held.
-- Counts, losses and stock fixes are not refused: they say what is really on the shelf. When that leaves fewer pieces than
-- two customers were promised, neither gets the other's without Sell anyway.
--
-- No row changes.

-- ───────── The sale ─────────
-- Internal: the one place a sale is made. complete_sale's body as it was (20261225000000_reseller_pay_at_checkout.sql),
-- with the check on reserved pieces, marked "(reserved)". p_selling: the reservations this sale sells. Only
-- sell_reservations passes any, because it closes them too: the app can't call this one, or it could sell anyone's pieces.
-- p: {client_ref, items: [{product_id, quantity, price_cents}], discount_cents, payment_method,
--     tendered_cents (cash), reference (GCash / Maya / card ref), age_verified, note, customer_name, reseller,
--     take_reserved: {reservation id: pieces that may come off it} (Sell anyway)}
create function public.make_sale(p jsonb, p_selling uuid[])
returns jsonb
language plpgsql set search_path = ''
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
  -- (reserved) Sell anyway: pieces that may come off other customers' reservations, by reservation
  v_anyway    jsonb := case when jsonb_typeof(p -> 'take_reserved') = 'object' then p -> 'take_reserved' else '{}' end;
  v_short     int;
  v_take      int;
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
  v_from      record;
begin
  if not public.is_staff() then
    raise exception 'Your account isn''t active' using errcode = '42501';
  end if;
  -- (12 Dec) Reseller prices: owners and managers only, before anything else (a retried tap too).
  if v_reseller and not public.is_manager() then
    raise exception 'Reseller prices need an owner or manager' using errcode = '42501';
  end if;
  -- (reserved) So does Sell anyway.
  if v_anyway <> '{}' and not public.is_manager() then
    raise exception 'Selling pieces reserved for someone else needs an owner or manager' using errcode = '42501';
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
  -- (25 Dec) and is paid at checkout, never Not paid yet
  if v_reseller and v_method = 'unpaid' then
    raise exception 'A reseller pays at checkout: pick how they paid' using errcode = '22023';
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
           pc.cost_cents,
           -- (reserved) pieces held for other customers: every open reservation but the ones this sale sells. Read after
           -- the lock above, so one made on another phone a moment ago counts.
           (select coalesce(sum(h.qty), 0)::int from public.reservations h
             where h.product_id = c.product_id and h.status = 'active' and not coalesce(h.id = any (p_selling), false)) as held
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
    -- (reserved) They stay on the shelf. Before the count check: what is free is the number to sell.
    v_short := least(r.quantity - (r.on_hand - r.held), r.held);
    if v_short > 0 then
      -- Sell anyway: the pieces short come off the reservations it names, the newest first.
      for v_from in
        select h.id, h.qty, (v_anyway ->> h.id::text)::int as may
          from public.reservations h
         where h.product_id = r.product_id and h.status = 'active' and not coalesce(h.id = any (p_selling), false)
           and v_anyway ->> h.id::text is not null
         order by h.created_at desc, h.id
           for update
      loop
        v_take := least(v_short, v_from.may, v_from.qty);
        continue when v_take <= 0;
        if v_take = v_from.qty then
          update public.reservations set status = 'cancelled', closed_by = auth.uid(), closed_at = now() where id = v_from.id;
        else
          update public.reservations set qty = v_from.qty - v_take where id = v_from.id;
        end if;
        v_short := v_short - v_take;
      end loop;
      -- Still short: refused, and nothing came off any reservation.
      if v_short > 0 then
        raise exception '% of % free to sell (% reserved)',
          case when r.on_hand > r.held then 'Only ' || (r.on_hand - r.held) else 'None' end, r.label, r.held
          using errcode = '22023';
      end if;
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
revoke execute on function public.make_sale(jsonb, uuid[]) from public, anon, authenticated;

-- Checkout: a sale that sells no reservation.
create or replace function public.complete_sale(p jsonb)
returns jsonb
language sql security definer set search_path = ''
as $$
  select public.make_sale(p, '{}')
$$;

-- ───────── Selling reservations ─────────
-- As it was (20261225010000_sell_reservations.sql): only the sale it makes changed, so it knows which reservations are
-- being sold. A reservation of another customer sent here is still refused below, with the sale.
create or replace function public.sell_reservations(p jsonb, p_reservations uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  -- The buyer on the sale by the app's buyer key (lib/format.ts): lower case, spaces collapsed
  v_buyer  text := nullif(lower(btrim(regexp_replace(coalesce(p ->> 'customer_name', ''), '\s+', ' ', 'g'))), '');
  v_sale   jsonb;
  v_pcs    jsonb;  -- {product: pieces in the sale not yet matched to a reservation}
  v_take   int;
  r        record;
begin
  -- Who may sell, stock, prices, payment and the age check: all checked here. If anything below fails, the sale is
  -- undone with it.
  v_sale := public.make_sale(p, p_reservations);  -- (reserved) was complete_sale(p)
  -- The same tap sent twice: the sale already made, which closed its reservations then.
  if v_sale ? 'repeat' then
    return v_sale;
  end if;

  select jsonb_object_agg(i.product_id, i.quantity) into v_pcs
    from (select product_id, sum(quantity) as quantity from public.sale_items
           where sale_id = (v_sale ->> 'id')::uuid group by product_id) i;

  -- One that was sold or cancelled meanwhile (on another phone) is skipped: the sale stands.
  for r in
    select h.id, h.product_id, h.qty, h.customer_name,
           lower(btrim(regexp_replace(h.customer_name, '\s+', ' ', 'g'))) as buyer
      from public.reservations h
     where h.id = any (p_reservations) and h.status = 'active'
     order by array_position(p_reservations, h.id)
       for update
  loop
    -- One customer a sale: the buyer on it or, with no name typed, the first reservation's customer.
    v_buyer := coalesce(v_buyer, r.buyer);
    if r.buyer <> v_buyer then
      raise exception 'Those pieces are reserved for %. Put that name on the sale, or take them out of the cart', r.customer_name
        using errcode = '22023';
    end if;
    v_take := least(r.qty, coalesce((v_pcs ->> r.product_id::text)::int, 0));
    if v_take = r.qty then
      update public.reservations
         set status = 'sold', sale_id = (v_sale ->> 'id')::uuid, closed_by = auth.uid(), closed_at = now()
       where id = r.id;
    elsif v_take > 0 then
      update public.reservations set qty = r.qty - v_take where id = r.id;
    end if;
    if v_take > 0 then
      v_pcs := jsonb_set(v_pcs, array[r.product_id::text], to_jsonb((v_pcs ->> r.product_id::text)::int - v_take));
    end if;
  end loop;

  return v_sale;
end;
$$;
