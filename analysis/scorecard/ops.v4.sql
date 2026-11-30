begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where role = 'owner' and active order by created_at limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;
with
-- every row is read as of now(): rows entered after it are left out, and a batch counts as arrived only once its
-- first restock is in by now (so a run with a fixed clock leaves out what came later). Edits and removals are not kept,
-- so a replay uses records as they are now: today's order, received and payment days and amounts, a batch's order lines
-- as they are now, no payment that was deleted since, and no arrival that was undone since (undo deletes its restocks).
-- The one exception to as of now() is Finance's profit a piece (gpp below): finance_report() works by business day, so
-- its gross profit, and the pieces it is divided by, both take whole business days, the run's own day included. Days are
-- exact at any moment; pesos are exact at the real now() and consistent in a replay (they include the whole business
-- day's sales)
t as (select public.manila_today() as today),
fd as (select coalesce(least((select min(business_date) from public.sales where (status = 'completed' or voided_at > now()) and created_at <= now()),
                             (select min((created_at at time zone 'Asia/Manila')::date) from public.stock_movements where created_at <= now())),
                       (select today from t)) as first_day),
s as (select t.today, fd.first_day,
             case '{{period}}' when 'week' then date_trunc('week', t.today)::date - 7 * {{back}}
                               when 'month' then (date_trunc('month', t.today) - make_interval(months => {{back}}))::date
                               else (date_trunc('quarter', t.today) - make_interval(months => 3 * {{back}}))::date end as f
        from t, fd),
p as (select today, first_day, f,
             case '{{period}}' when 'week' then f + 6 when 'month' then (f + interval '1 month')::date - 1
                               else (f + interval '3 months')::date - 1 end as l,
             case '{{period}}' when 'week' then f - 7 when 'month' then (f - interval '1 month')::date
                               else (f - interval '3 months')::date end as pf
        from s),
q as (select today, first_day, f, l, least(l, today) as e, pf, f - 1 as pe,
             greatest(0, least(l, today) - greatest(f, first_day) + 1) as days,
             greatest(0, (f - 1) - greatest(pf, first_day) + 1) as prev_days
        from p),
-- the clock times this report looks at, in Manila days and never past now:
-- the 90 days to the period's last day (rs to re), the period (cs to re) and the period before (ps to cs)
w as (select q.*, (greatest(q.e - 89, q.first_day))::timestamp at time zone 'Asia/Manila' as rs,
             least((q.e + 1)::timestamp at time zone 'Asia/Manila', now()) as re,
             (q.f)::timestamp at time zone 'Asia/Manila' as cs, (q.pf)::timestamp at time zone 'Asia/Manila' as ps
        from q),
-- each flavour's stock after each of its movements (sales, restocks, counts, losses); every product counts,
-- active or not, so making a sold-out flavour inactive can't change the shelf's history
lv as (select m.product_id, m.id, m.created_at as at,
              sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as level
         from public.stock_movements m where m.created_at <= now()),
-- +1 when a flavour comes onto the shelf, -1 when its last piece goes
ch as (select at, (level > 0)::int - coalesce(lag((level > 0)::int) over (partition by product_id order by at, id), 0) as d from lv),
-- the shelf by the clock: how many flavours were on it from each change to the next (the last stretch runs to now)
st as (select at as s, coalesce(lead(at) over (order by at), now()) as e_, sum(d) over (order by at) as n
         from (select at, sum(d) as d from ch group by at) x),
-- a full shelf: the most flavours the shop has had out at once in the 90 days to the period's last day
rg as (select greatest(1, coalesce(max(st.n), 0)) as range_ from st, w where st.s < w.re and st.e_ > w.rs),
-- the days of each stretch that fall in those 90 days, in this period and in the period before
tm as (select st.n, st.n * 10 >= rg.range_ * 7 as full_, st.n > 0 and st.n * 10 <= rg.range_ * 3 as thin,
              greatest(0, extract(epoch from least(st.e_, w.re) - greatest(st.s, w.rs))) / 86400 as recent_d,
              greatest(0, extract(epoch from least(st.e_, w.re) - greatest(st.s, w.cs))) / 86400 as cur_d,
              greatest(0, extract(epoch from least(st.e_, w.cs) - greatest(st.s, w.ps))) / 86400 as prev_d
         from st, w, rg),
-- each completed sale at the minute it was rung up, with the flavours on the shelf just before it
sn as (select x.pcs, x.net, st.n * 10 >= rg.range_ * 7 as full_, st.n > 0 and st.n * 10 <= rg.range_ * 3 as thin,
              x.at >= w.rs and x.at < w.re as recent, x.at >= w.cs and x.at < w.re as cur
         from (select s.created_at as at, sum(i.quantity) as pcs, sum(i.line_total_cents) / 100.0 as net
                 from public.sales s join public.sale_items i on i.sale_id = s.id
                where (s.status = 'completed' or s.voided_at > now()) and s.created_at <= now() group by s.id) x
         join st on x.at > st.s and x.at <= st.e_, w, rg),
-- the shop's usual pace over those 90 days: pieces a day while it had anything to sell (a day with stock and
-- no sale counts as 0), and pieces a day while the shelf was full
rate as (select (select sum(pcs) from sn where recent)::numeric / nullif((select sum(recent_d) from tm where n > 0), 0) as open_rate,
                (select sum(pcs) from sn where recent and full_)::numeric / nullif((select sum(recent_d) from tm where full_), 0) as full_rate,
                (select sum(net) from sn where recent)::numeric / nullif((select sum(pcs) from sn where recent), 0) as price),
-- this period and the one before, by the clock
sh as (select sum(cur_d) as cur_t, sum(cur_d * n) as cur_nt, sum(prev_d) as prev_t, sum(prev_d * n) as prev_nt,
              coalesce(sum(cur_d) filter (where n = 0), 0) as empty_t, coalesce(sum(cur_d) filter (where thin), 0) as thin_t,
              coalesce(sum(cur_d) filter (where full_), 0) as full_t, coalesce(sum(cur_d) filter (where not full_), 0) as short_t
         from tm),
cp as (select coalesce(sum(pcs) filter (where full_), 0) as full_pcs, coalesce(sum(pcs) filter (where thin), 0) as thin_pcs,
              coalesce(sum(pcs) filter (where not full_), 0) as short_pcs
         from sn where cur),
-- landed gross profit a piece over the same 90 days (Finance's own report: cost plus restocking fees). Finance works by
-- business day, so it is divided by the pieces of the same business days (completed sales, or voided after now): both
-- take whole days, the run's own day included. Worked out once (materialized), or Postgres runs Finance's report again
-- for every figure that uses it
fin as (select public.finance_report(greatest(q.e - 89, q.first_day), q.e) as r from q),
gpp as materialized (select ((r->'end'->>'net')::numeric - (r->'start'->>'net')::numeric
                - (r->'end'->>'cogs')::numeric + (r->'start'->>'cogs')::numeric) / 100
               / nullif((select sum(i.quantity) from public.sales s join public.sale_items i on i.sale_id = s.id
                          where (s.status = 'completed' or s.voided_at > now())
                            and s.business_date between greatest(q.e - 89, q.first_day) and q.e), 0) as gp_per_pc
          from fin, q),
-- pieces sold in the period (completed sales, by business day, as on the money side)
pd as (select coalesce(sum(i.quantity), 0) as pcs from public.sales s join public.sale_items i on i.sale_id = s.id, q
        where (s.status = 'completed' or s.voided_at > now()) and s.created_at <= now() and s.business_date between q.f and q.e),
-- the shelf right now, and since when it has had nothing on it
nowshelf as (select (select n from st order by s desc limit 1) as n_now, (select max(e_) from st where n > 0 and e_ < now()) as empty_since),
-- how long an order takes to arrive: the order-to-arrival days of the last 10 orders that have both days, with the
-- 7-day starting guess counted as one more order (so 7 days until an order is recorded with both days)
lt as (select (coalesce(sum(received_on - ordered_on), 0) + 7)::numeric / (count(*) + 1) as days, count(*) = 0 as guess
           from (select received_on, ordered_on from public.stock_batches, t
                  where ordered_on is not null and received_on is not null and received_on >= ordered_on and received_on <= t.today
                    and exists (select 1 from public.stock_movements m where m.batch_id = stock_batches.id and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= now())
                  order by received_on desc, batch_no desc limit 10) b),
cr as (select coalesce(sum(s.total_cents) filter (where s.payment_method = 'unpaid'), 0)::numeric as credit,
              coalesce(sum(s.total_cents), 0)::numeric as total
         from public.sales s, q where (s.status = 'completed' or s.voided_at > now()) and s.created_at <= now() and s.business_date between q.f and q.e),
-- pieces not sold for want of stock: at least the time with nothing on the shelf at the usual pace when it has stock;
-- at most what a full shelf usually sells in the time the shelf wasn't full, less what sold in that time
lo as (select sh.empty_t * rate.open_rate as low_pcs,
              greatest(sh.short_t * rate.full_rate - cp.short_pcs, sh.empty_t * rate.open_rate) as high_pcs
         from sh, rate, cp),
-- ═══ Why the shelf was empty ═══ Each minute with nothing on the shelf gets the first reason that fits:
-- supplier slower than usual, waiting for money, no order day, ordered late.
-- when each batch first came onto the shelf
arrival as (select m.batch_id, min(m.created_at) as at from public.stock_movements m
             where m.batch_id is not null and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= now() group by m.batch_id),
-- each supplier payment entered by now, and the moment it leaves the fund, the first step that fits:
-- 0. dated the batch's order day and entered with the order (the order form saves both at once, so the same entry
--    time): at the order moment, even if the batch came that same day;
-- 1. dated the batch's arrival day (its received day or the day of its first restock) once it has come: at the arrival
--    (paid on pick-up, never ahead; the Arrived form enters its payment a few ms before the restocks);
-- 2. dated its order day and entered on another day: at the order moment;
-- 3. entered on the day it is dated: when entered;
-- 4. else at the end of that day.
-- The order moment is bo's o_at: the order's entry time if entered on its order day, else noon of the order day.
-- known: whether that moment's time is recorded (false at the end of a day, and at noon of an order day)
pm as (select z.batch_id, z.cents, z.source,
              case z.step when 1 then z.arrived_at when 3 then z.created_at
                          when 4 then ((z.paid_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'
                          else z.o_at end as at,
              case when z.step in (0, 2) then z.o_known else z.step <> 4 end as known
         from (select y.batch_id, y.amount_cents::numeric as cents, y.source, y.paid_on, y.created_at, a.at as arrived_at,
                      case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                           else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end as o_at,
                      (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on as o_known,
                      case when y.paid_on = b.ordered_on and y.created_at = b.created_at then 0
                           when a.at is not null and y.paid_on in ((a.at at time zone 'Asia/Manila')::date, b.received_on) then 1
                           when y.paid_on = b.ordered_on and (y.created_at at time zone 'Asia/Manila')::date <> y.paid_on then 2
                           when (y.created_at at time zone 'Asia/Manila')::date = y.paid_on then 3
                           else 4 end as step
                 from public.batch_payments y join public.stock_batches b on b.id = y.batch_id
                      left join arrival a on a.batch_id = y.batch_id
                where y.created_at <= now()) z),
-- the payments made by now: a payment whose moment is after now isn't paid yet
pe as (select pm.* from pm where pm.at <= now()),
-- each batch: when it was ordered (its entry time if entered on its order day, else noon of the order day), when it came,
-- its full cost (restocking fees + the pieces at cost: those received once it came, else the order lines it has now, for
-- a batch entered by now; not by the lines' entry time, as "Put back on the way" enters them again with the restock time)
bo as (select b.id as batch_id, b.batch_no, b.ordered_on, case when a.at is not null then b.received_on end as received_on, a.at as arrived_at,
              case when b.ordered_on is null then null
                   when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                   else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end as o_at,
              -- whether the order's time is recorded (entered on its order day); null with no order day
              (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on as o_known,
              (b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents)::numeric
                + coalesce(case when a.at is not null
                     then (select sum(m.delta::bigint * coalesce(m.unit_cost_cents, 0)) from public.stock_movements m
                            where m.batch_id = b.id and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= now())
                     else (select sum(l.qty::bigint * coalesce(l.unit_cost_cents, 0)) from public.batch_order_lines l
                            where l.batch_id = b.id and b.created_at <= now()) end, 0) as cost
         from public.stock_batches b left join arrival a on a.batch_id = b.id
        where b.created_at <= now() or a.at is not null),
-- the part the company fund pays: the full cost less every owners' and investors' payment entered by now, whatever its
-- moment (their money is never tested against the fund); when Finance books it (ordered, else arrived); and what the
-- fund paid before it came (ahead, first paid at ahead_at, ahead_known = whether that moment's time is recorded; before
-- now while on the way)
bt as (select bo.*, bo.cost - coalesce((select sum(p.cents) from pm p where p.batch_id = bo.batch_id and p.source <> 'company'), 0) as company_due,
              coalesce(bo.o_at, bo.arrived_at) as booked_at, coalesce(ah.cents, 0) as ahead, ah.at as ahead_at, ah.known as ahead_known
         from bo left join lateral (select sum(pe.cents) as cents, min(pe.at) as at, (array_agg(pe.known order by pe.at, pe.known desc))[1] as known
                                      from pe
                                     where pe.batch_id = bo.batch_id and pe.source = 'company'
                                       and pe.at < coalesce(bo.arrived_at, now())) ah on true),
-- the rest, due on pick-up, and when the delivery clock starts: the order moment, or the first payment if later (paid at
-- order); with no order day, a payment before it came shows it was ordered by then
bx as (select bt.*, greatest(0, bt.company_due - bt.ahead) as pickup,
              case when bt.ahead > 0 then greatest(bt.o_at, bt.ahead_at) else bt.o_at end as oe_at
         from bt),
-- the company fund moment by moment (Finance's cash): cash sales and buyers' payments in, owners' capital in, company
-- payments to suppliers, expenses, payouts and stock from before batches out; each when entered, no later than its own day
fe as (select least(s.created_at, ((s.business_date + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second') as at, s.total_cents::numeric as cents
         from public.sales s where (s.status = 'completed' or s.voided_at > now()) and s.payment_method::text <> 'unpaid' and s.created_at <= now()
       union all
       select least(p.created_at, ((p.business_date + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), p.amount_cents
         from public.sale_payments p join public.sales s on s.id = p.sale_id where (s.status = 'completed' or s.voided_at > now()) and p.created_at <= now()
       union all
       select least(c.created_at, ((c.put_in_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), c.amount_cents
         from public.capital_contributions c where c.created_at <= now()
       union all
       select pe.at, -pe.cents from pe where pe.source = 'company'
       union all
       select least(x.created_at, ((x.spent_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), -x.amount_cents
         from public.expenses x where x.created_at <= now()
       union all
       select least(r.created_at, ((r.released_on + 1)::timestamp at time zone 'Asia/Manila') - interval '1 second'), -r.amount_cents
         from public.fund_releases r where r.created_at <= now()
       union all
       select m.created_at, -(m.delta::bigint * coalesce(m.unit_cost_cents, 0)) from public.stock_movements m
        where m.batch_id is null and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= now()),
-- what each batch owed its supplier at each moment that can change (booked, or a payment): its full cost once booked
-- (ordered, else arrived), less what had been paid by then
ow as (select bx.batch_id, c.at,
              case when bx.booked_at <= c.at
                   then greatest(0, bx.cost - coalesce((select sum(p.cents) from pe p where p.batch_id = bx.batch_id and p.at <= c.at), 0))
                   else 0 end as owed
         from bx cross join lateral (select bx.booked_at as at union select p.at from pe p where p.batch_id = bx.batch_id) c
        where c.at is not null),
-- what the fund could put toward an order, worked out once at every moment it can change (fund entries, completed sales,
-- tax paid, batches booked, supplier payments): cash, less tax still owed, less what is owed to suppliers on every batch
-- (each stretch adds its own batch back below); the money kept for the next order counts as available
avb as (select at, (sum(fund_d) over w) - (sum(owed_d) over w)
                   - greatest(0, round((sum(sold_d) over w) * (select tax_rate_bp from public.settings where id = 1) / 10000.0)
                                 - (sum(taxp_d) over w)) as v
          from (select at, sum(fund_d) as fund_d, sum(sold_d) as sold_d, sum(taxp_d) as taxp_d, sum(owed_d) as owed_d
                  from (select at, cents as fund_d, 0::numeric as sold_d, 0::numeric as taxp_d, 0::numeric as owed_d from fe
                        union all select s.created_at, 0, s.total_cents, 0, 0 from public.sales s where (s.status = 'completed' or s.voided_at > now()) and s.created_at <= now()
                        union all select x.created_at, 0, 0, x.amount_cents, 0 from public.expenses x where x.category = 'tax' and x.created_at <= now()
                        union all select o.at, 0, 0, 0, o.owed - coalesce(lag(o.owed) over (partition by o.batch_id order by o.at), 0) from ow o) e
                 group by at) z
        window w as (order by at)),
avm as (select at from avb),
-- the stretches with nothing on the shelf; one that follows another with no batch restock in between (a void or a count
-- put a piece back, and the shelf emptied again before the next batch restock) belongs to the same group. A group ends
-- where its last stretch ends (at a batch restock, or at stock not from a batch when the next batch restock comes before
-- the shelf empties again), or is still open (empty now)
br as (select m.id, m.created_at as at, m.batch_id from public.stock_movements m
        where m.kind in ('opening', 'restock') and m.delta > 0 and m.batch_id is not null and m.created_at <= now()),
es as (select st.s, st.e_ as e, lag(st.e_) over (order by st.s) as prev_e from st where st.n = 0 and st.e_ > st.s),
eg as (select es.s, es.e,
              sum(case when es.prev_e is null or exists (select 1 from br where br.at >= es.prev_e and br.at <= es.s) then 1 else 0 end)
                over (order by es.s) as g_no
         from es),
-- each group's batch: the one whose restock ended it; else (the group is open, or stock not from a batch ended it: a void
-- or a count) the earliest by order moment of the batches on the way when it ended (ordered by then, not come by then;
-- an open group ends at now); else none. A batch ordered after the group ended is never its batch
gr0 as (select g_no, min(s) as g_s, max(e) as g_e, max(e) >= now() as g_open from eg group by g_no),
gr1 as (select g.*, coalesce((select br.batch_id from br where br.at = g.g_e order by br.id limit 1),
                             (select x.batch_id from bx x where x.o_at <= g.g_e and (x.arrived_at is null or x.arrived_at > g.g_e)
                               order by x.o_at, x.batch_no limit 1)) as batch_id
          from gr0 g),
-- the usual delivery for each group: the order-to-arrival days of the last 10 orders that came by the day it began
-- (not its own batch), with the 7-day starting guess counted as one more order
gr as (select g.*, ld.lead_d, ld.lead_guess, make_interval(secs => ld.lead_d * 86400) as lead_iv
         from gr1 g cross join lateral (
           select (coalesce(sum(z.d), 0) + 7)::float8 / (count(z.d) + 1) as lead_d, count(z.d) = 0 as lead_guess
             from (select b.received_on - b.ordered_on as d from public.stock_batches b
                    where b.ordered_on is not null and b.received_on is not null and b.received_on >= b.ordered_on
                      and b.id is distinct from g.batch_id and b.received_on <= (g.g_s at time zone 'Asia/Manila')::date and exists (select 1 from arrival a where a.batch_id = b.id)
                    order by b.received_on desc, b.batch_no desc limit 10) z) ld),
-- the group with its batch's terms; latest on time = when the shelf emptied, less the usual delivery; last_cost = the full
-- cost of the latest batch the company fund paid for (the yardstick when nothing is on order)
gx as (select gr.*, x.batch_no, x.ordered_on, x.o_at, x.o_known, x.oe_at, x.arrived_at, x.company_due, x.ahead, x.ahead_at, x.ahead_known, x.pickup,
              gr.g_s - gr.lead_iv as t_on_time,
              (select l.cost from bx l where l.company_due > 0 order by l.booked_at desc nulls last, l.batch_no desc limit 1) as last_cost
         from gr left join bx x on x.batch_id = gr.batch_id),
-- that money for each group's own order (its batch not counted as owed), at every moment from the last change at or
-- before its latest on-time moment to the end of the stretch (or its order, if later): all the moments its tests look at
gw as materialized (select gx.g_no, gx.batch_id, coalesce((select max(b.at) from avb b where b.at <= gx.t_on_time), '-infinity'::timestamptz) as w0,
              greatest(gx.g_e, coalesce(gx.oe_at, gx.g_e)) as w1
         from gx),
av as (select gw.g_no, b.at,
              b.v + coalesce((select o.owed from ow o where o.batch_id = gw.batch_id and o.at <= b.at order by o.at desc limit 1), 0) as v
         from gw join avb b on b.at >= gw.w0 and b.at <= gw.w1),
-- money enough: after the last moment from the latest on-time moment to the order with too little to pay what was paid
-- ahead, the next moment the money changed (no later than the order); days late = the order, less the later of the two;
-- due_at = when its batch was due: the start of the delivery clock + the usual delivery (not capped at now)
me as (select gx.g_no,
              case when ls.at is not null
                   then greatest(gx.t_on_time, least(gx.oe_at, (select min(a.at) from avm a where a.at > ls.at))) end as money_enough_at
         from gx cross join lateral (
           select max(p.at) as at
             from (select gx.t_on_time as at union all select a.at from avm a where a.at > gx.t_on_time and a.at < gx.oe_at) p
            where gx.ahead > 0 and gx.oe_at > gx.t_on_time
              and coalesce((select v.v from av v where v.g_no = gx.g_no and v.at <= p.at order by v.at desc limit 1), 0) < gx.ahead) ls),
mx as (select gx.*, me.money_enough_at,
              case when gx.oe_at is not null
                   then greatest(0, extract(epoch from gx.oe_at - greatest(gx.t_on_time, coalesce(me.money_enough_at, gx.t_on_time))) / 86400) end as days_late,
              case when gx.g_open and gx.oe_at is not null then greatest(now(), gx.oe_at + gx.lead_iv) end as expected_at,
              gx.oe_at + gx.lead_iv as due_at
         from gx join me using (g_no)),
-- the time to split: each empty stretch, and for the open group the time from now to when its batch is expected
gs as (select eg.g_no, eg.s, eg.e, false as proj from eg
       union all
       select mx.g_no, now(), mx.expected_at, true from mx where mx.expected_at > now()),
-- the reason can change only at these moments, so each piece between two of them takes the reason at its middle
bp as (select distinct gs.g_no, gs.proj, gs.s, c.t
         from gs join mx using (g_no)
         cross join lateral (
           select gs.s as t union all select gs.e union all select now()
           union all select a.at from avm a union all select a.at + mx.lead_iv from avm a
           union all select x.oe_at + mx.lead_iv from bx x where x.oe_at is not null
           union all select x.arrived_at from bx x where x.arrived_at is not null
           union all select mx.ahead_at union all select mx.ahead_at + mx.lead_iv) c
        where c.t >= gs.s and c.t <= gs.e),
pc as (select bp.g_no, bp.proj, bp.t as a, lead(bp.t) over (partition by bp.g_no, bp.proj, bp.s order by bp.t) as b from bp),
cz as (select pc.g_no, pc.proj, pc.a, pc.b, pc.a + (pc.b - pc.a) / 2 as m, pc.a + (pc.b - pc.a) / 2 - mx.lead_iv as tau,
              mx.batch_id, mx.o_at, mx.company_due, mx.ahead, mx.ahead_at, mx.pickup, mx.last_cost
         from pc join mx using (g_no) where pc.b > pc.a),
-- tau = the latest moment an order could go in and still arrive by this minute on a usual delivery; after now the money
-- stays as it is now
cause as (
  select cz.g_no, cz.proj, cz.a, cz.b,
         case when exists (select 1 from bx x where x.oe_at <= cz.tau and (x.arrived_at is null or x.arrived_at > cz.m)) then 'supplier'
              when (cz.batch_id is not null and cz.company_due > 0
                     and ((cz.ahead > 0 and cz.tau < cz.ahead_at and av1.v < cz.ahead)
                       or (cz.pickup > 0 and av2.v - case when cz.ahead_at > cz.m then cz.ahead else 0 end < cz.pickup)))
                or (cz.batch_id is null and av1.v < cz.last_cost) then 'money'
              when cz.batch_id is not null and cz.o_at is null then 'unknown'
              else 'late' end as cause
    from cz
    cross join lateral (select coalesce((select v.v from av v where v.g_no = cz.g_no and v.at <= least(cz.tau, now()) order by v.at desc limit 1), 0) as v) av1
    cross join lateral (select coalesce((select v.v from av v where v.g_no = cz.g_no and v.at <= least(cz.m, now()) order by v.at desc limit 1), 0) as v) av2),
-- the period's empty time by reason
cd as (select c.cause, sum(greatest(0, extract(epoch from least(c.b, w.re) - greatest(c.a, w.cs)))) / 86400 as d
         from cause c, w where not c.proj group by c.cause),
cp2 as (select sum(d) filter (where cause = 'late') as late, sum(d) filter (where cause = 'money') as money,
               sum(d) filter (where cause = 'unknown') as unknown, sum(d) filter (where cause = 'supplier') as supplier from cd),
-- the open group (empty now): so far, and to when its batch is expected
nw as (select o.g_no, o.g_s, o.batch_no, o.ordered_on, o.o_at, o.o_known, o.oe_at, o.ahead, o.ahead_at, o.ahead_known, o.t_on_time, o.money_enough_at, o.days_late, o.lead_d, o.lead_guess, o.expected_at, o.due_at,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj) as so_far,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj and c.cause = 'late') as n_late,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj and c.cause = 'money') as n_money,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj and c.cause = 'unknown') as n_unknown,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and not c.proj and c.cause = 'supplier') as n_supplier,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no) as e_all,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and c.cause = 'late') as e_late,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and c.cause = 'money') as e_money,
              (select sum(extract(epoch from c.b - c.a)) / 86400 from cause c where c.g_no = o.g_no and c.cause = 'supplier') as e_supplier
         from (select 1) one left join mx o on o.g_open, nowshelf
        where nowshelf.n_now = 0 and nowshelf.empty_since is not null)
select q.f::text as period_from, q.e::text as period_to, q.days::int as days,
       rg.range_::int as full_shelf,
       round((sh.cur_nt / nullif(sh.cur_t, 0))::numeric, 1)::float8 as on_shelf_avg,
       round((100 * sh.cur_nt / nullif(sh.cur_t * rg.range_, 0))::numeric)::float8 as shelf_pct,
       round((100 * sh.prev_nt / nullif(sh.prev_t * rg.range_, 0))::numeric)::float8 as prev_shelf_pct,
       abs(round((100 * sh.cur_nt / nullif(sh.cur_t * rg.range_, 0))::numeric) - round((100 * sh.prev_nt / nullif(sh.prev_t * rg.range_, 0))::numeric))::float8 as shelf_change_abs,
       (round((100 * sh.cur_nt / nullif(sh.cur_t * rg.range_, 0))::numeric) - round((100 * sh.prev_nt / nullif(sh.prev_t * rg.range_, 0))::numeric))::float8 as shelf_change_pts,
       round(sh.empty_t::numeric, 1)::float8 as empty_days, round(sh.thin_t::numeric, 1)::float8 as thin_days,
       round(sh.full_t::numeric, 1)::float8 as full_days,
       round((cp.full_pcs / nullif(sh.full_t, 0))::numeric, 1)::float8 as full_pcs_per_day,
       round((cp.thin_pcs / nullif(sh.thin_t, 0))::numeric, 1)::float8 as thin_pcs_per_day,
       round(rate.full_rate, 1)::float8 as usual_full_pcs_per_day,
       round(rate.open_rate, 1)::float8 as usual_open_pcs_per_day,
       pd.pcs::int as pcs,
       round(lo.low_pcs)::int as lost_pcs_low, round(lo.high_pcs)::int as lost_pcs_high,
       round(lo.low_pcs * rate.price)::float8 as lost_sales_low, round(lo.high_pcs * rate.price)::float8 as lost_sales_high,
       round(100 * cr.credit / nullif(cr.total, 0))::float8 as credit_pct,
       -- opportunity cost of an empty shelf: the gross profit the shop would have made with stock, at its usual pace
       round(gpp.gp_per_pc)::float8 as gp_per_pc,
       round(rate.open_rate * gpp.gp_per_pc)::float8 as cost_per_empty_day,
       round(rate.full_rate * gpp.gp_per_pc)::float8 as profit_per_full_day,
       round(lo.low_pcs * gpp.gp_per_pc)::float8 as lost_profit_low,
       round(lo.high_pcs * gpp.gp_per_pc)::float8 as lost_profit_high,
       round(lt.days, 1)::float8 as lead_days, lt.guess as lead_guess,
       round(lt.days * rate.open_rate * gpp.gp_per_pc)::float8 as cost_of_ordering_at_sellout,
       (nowshelf.n_now = 0 and nowshelf.empty_since is not null) as empty_now,
       -- the shelf right now follows the open group: its start, and its empty time so far
       case when nowshelf.n_now = 0 and nowshelf.empty_since is not null then to_char(nw.g_s at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') end as empty_since,
       case when nowshelf.n_now = 0 and nowshelf.empty_since is not null
            then round((nw.so_far * rate.open_rate * gpp.gp_per_pc)::numeric) end::float8 as empty_now_cost,
       case when nowshelf.n_now = 0 and nowshelf.empty_since is not null
            then round(nw.so_far::numeric, 1) end::float8 as empty_now_days,
       -- why the shelf was empty in the period: days (2 decimals) and lost profit (whole pesos), each rounded on its own
       round(coalesce(cp2.late, 0)::numeric, 2)::float8 as empty_late_days, round(coalesce(cp2.money, 0)::numeric, 2)::float8 as empty_money_days,
       round(coalesce(cp2.unknown, 0)::numeric, 2)::float8 as empty_unknown_days, round(coalesce(cp2.supplier, 0)::numeric, 2)::float8 as empty_supplier_days,
       (case when coalesce(cp2.late, 0) = 0 then 0 else round((cp2.late * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as lost_profit_late, (case when coalesce(cp2.money, 0) = 0 then 0 else round((cp2.money * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as lost_profit_money,
       (case when coalesce(cp2.unknown, 0) = 0 then 0 else round((cp2.unknown * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as lost_profit_unknown, (case when coalesce(cp2.supplier, 0) = 0 then 0 else round((cp2.supplier * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as lost_profit_supplier,
       -- ordering on time would have saved: the ordered-late part, and at most that plus the part with no order day
       (case when coalesce(cp2.late, 0) = 0 then 0 else round((cp2.late * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as plan_saved_low, (case when coalesce((coalesce(cp2.late, 0) + coalesce(cp2.unknown, 0)), 0) = 0 then 0 else round(((coalesce(cp2.late, 0) + coalesce(cp2.unknown, 0)) * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 as plan_saved_high,
       -- the open group (null when the shelf isn't empty now)
       nw.batch_no::int as now_batch_no, nw.ordered_on::text as now_ordered_on,
       case when nw.ahead > 0 and (nw.o_at is null or nw.ahead_at > nw.o_at)
            then to_char(nw.oe_at at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') end as now_counted_from,
       -- whether that payment's time is recorded (false at the end of its day, or at noon of an order day); null without it
       case when nw.ahead > 0 and (nw.o_at is null or nw.ahead_at > nw.o_at) then nw.ahead_known end as now_counted_from_time_known,
       nw.o_known as now_order_time_known,
       to_char(nw.t_on_time at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as now_latest_on_time, to_char(nw.money_enough_at at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as now_money_enough_at,
       round(nw.days_late::numeric, 1)::float8 as now_days_late,
       round(nw.lead_d::numeric, 1)::float8 as now_lead_days, nw.lead_guess as now_lead_guess,
       case when nw.g_no is not null then (case when coalesce(nw.n_late, 0) = 0 then 0 else round((nw.n_late * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as now_late_cost,
       case when nw.g_no is not null then (case when coalesce(nw.n_money, 0) = 0 then 0 else round((nw.n_money * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as now_money_cost,
       case when nw.g_no is not null then (case when coalesce(nw.n_unknown, 0) = 0 then 0 else round((nw.n_unknown * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as now_unknown_cost,
       case when nw.g_no is not null then (case when coalesce(nw.n_supplier, 0) = 0 then 0 else round((nw.n_supplier * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as now_supplier_cost,
       to_char(nw.expected_at at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as expected_arrival,
       -- when the batch was due (the delivery clock's start + the usual delivery, not capped at now)
       to_char(nw.due_at at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as now_due_at,
       case when nw.expected_at is not null then (case when coalesce(nw.e_all, 0) = 0 then 0 else round((nw.e_all * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as to_arrival_cost,
       case when nw.expected_at is not null then (case when coalesce(nw.e_late, 0) = 0 then 0 else round((nw.e_late * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as to_arrival_late_cost,
       case when nw.expected_at is not null then (case when coalesce(nw.e_money, 0) = 0 then 0 else round((nw.e_money * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as to_arrival_money_cost,
       case when nw.expected_at is not null then (case when coalesce(nw.e_supplier, 0) = 0 then 0 else round((nw.e_supplier * rate.open_rate * gpp.gp_per_pc)::numeric) end)::float8 end as to_arrival_supplier_cost,
       -- the moment of this run
       to_char(now() at time zone 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI') as run_at
  from q, rg, sh, cp, rate, gpp, pd, nowshelf, lt, cr, lo, cp2 left join nw on true;
rollback;
