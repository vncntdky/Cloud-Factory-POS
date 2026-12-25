-- Selling reservations: every reservation a sale fulfils closes with that sale (25 Dec 2026, bug found by the owner).
-- Before, the register made the sale, then closed one reservation in a second call. With two reserved products in the
-- cart only the last one closed: the first stayed active although its pieces were sold, so "free to sell" was too low
-- until someone cancelled it by hand.
--
-- Now the register sends the reservations it is selling, and one function makes the sale and closes them together:
--   * All its pieces are in the sale: the reservation is sold, with that sale's id.
--   * FEWER PIECES THAN HELD (they take 2 of their 3): the reservation goes down to what is left and stays active. The
--     rest is still promised to them (they may have paid a deposit), and pieces let go by mistake show nowhere, while
--     a reservation left over shows on Inventory → Reserved, checked every day, and is one tap (✕) to cancel.
--   * More pieces than held: the reservation is sold, the extra pieces come from what is free to sell.
--   * Several reservations of one product fill in the order sent (the one the cashier tapped Sell on comes first).
--   * Another customer's reservation is never closed: the sale is refused, so its pieces aren't sold either.
-- complete_sale stays the one place that makes a sale; close_reservation stays, for cancelling.

-- p: the sale, as complete_sale takes it. p_reservations: the reservations being sold. Returns complete_sale's answer.
create function public.sell_reservations(p jsonb, p_reservations uuid[])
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
  v_sale := public.complete_sale(p);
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
revoke execute on function public.sell_reservations(jsonb, uuid[]) from public, anon;
grant execute on function public.sell_reservations(jsonb, uuid[]) to authenticated;
