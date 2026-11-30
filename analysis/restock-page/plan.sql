begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where role = 'owner' and active order by created_at limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
-- The Restock tab's reorder plan, worked out the same way as the app (lib/restock.ts planProduct, sales_pace(28)):
--   pace          = pieces sold (completed sales) in the last 28 days / days since the product was first stocked (1 to 28)
--   in stock      = on the shelf - reserved + on the way
--   reorder point = pace x (delivery + spare days), rounded up
--   order up to   = pace x (delivery + spare + cover days), rounded up
--   suggested     = order up to - in stock, when in stock is at the reorder point or will be within 7 days
with st as (select restock_lead_days as lead_days, restock_buffer_days as buffer_days, restock_cover_days as cover_days
              from public.settings where id = 1),
pc as (select * from public.sales_pace(28)),
held as (select product_id, sum(qty) as q from public.reservations where status = 'active' group by product_id),
onord as (select l.product_id, sum(l.qty) as q
            from public.batch_order_lines l join public.stock_batches b on b.id = l.batch_id
           where b.received_on is null group by l.product_id),
fi as (select m.product_id, min(m.created_at) as first_in from public.stock_movements m
        where m.kind in ('opening', 'restock') group by m.product_id),
r as (select coalesce(p.brand, '') as line,
             concat_ws(' · ', p.name, nullif(p.variant, '')) as flavour,
             p.on_hand, coalesce(h.q, 0)::int as reserved, coalesce(o.q, 0)::int as on_the_way,
             coalesce(pc.sold, 0) as sold, coalesce(pc.days, 1)::float8 as pace_days,
             to_char(fi.first_in at time zone 'Asia/Manila', 'YYYY-MM-DD') as first_stocked,
             c.cost_cents, st.lead_days, st.buffer_days, st.cover_days,
             case when coalesce(pc.sold, 0) > 0 then pc.sold::float8 / pc.days::float8 end as per_day
        from public.products p
        left join pc on pc.product_id = p.id
        left join held h on h.product_id = p.id
        left join onord o on o.product_id = p.id
        left join fi on fi.product_id = p.id
        left join public.product_costs c on c.product_id = p.id
        cross join st
       where p.active),
q as (select r.*, greatest(0, on_hand - reserved) + on_the_way as in_stock,
             ceil(per_day * (lead_days + buffer_days))::int as reorder_point,
             ceil(per_day * (lead_days + buffer_days + cover_days))::int as order_up_to
        from r),
s as (select q.*, case when per_day is null then 'No sales'
                       when in_stock <= reorder_point then 'Order now'
                       when in_stock - 7 * per_day <= reorder_point then 'Within a week'
                       else 'Enough' end as status
        from q)
select line, flavour, on_hand, reserved, on_the_way, in_stock, sold, pace_days, first_stocked,
       round(per_day::numeric, 3)::float8 as per_day, reorder_point, order_up_to, status,
       case when status in ('Order now', 'Within a week') then greatest(0, order_up_to - in_stock) else 0 end as suggested,
       round(cost_cents / 100.0, 2)::float8 as unit_cost,
       round(case when status in ('Order now', 'Within a week') then greatest(0, order_up_to - in_stock) else 0 end
             * coalesce(cost_cents, 0) / 100.0, 2)::float8 as suggested_cost,
       -- pieces it would order before rounding up (pace x days - in stock)
       round(case when status in ('Order now', 'Within a week') then greatest(0, per_day * (lead_days + buffer_days + cover_days) - in_stock) else 0 end::numeric, 2)::float8 as before_rounding,
       lead_days, buffer_days, cover_days,
       to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as run_at
  from s
 order by line, flavour;
rollback;
