-- The order-by day keeps a spare, and the money odds use a slow, a usual and a fast week (25 Dec 2026). The owner asked for
-- a key dashboard. Home will show these two figures first thing, so they are put right before it
-- (analysis/key-dashboard.md, section 3; Home itself is the next file, 20261225040000_home.sql).
--
-- 1. The order-by day. It aimed at the average: ordered that day, a batch landed as the pods ran out on average, and since
--    pods sell in bursts they ran out first 1 time in 2. Now it is the last moment when the pods on the shelf and on the
--    way outlast the delivery 9 times in 10:
--    * pods wanted by then: the steady pace × the days, swinging as much as the shop's own days do (a negative binomial,
--      variance = swing × average). Swing = variance ÷ average of the pods sold a day, over the full days that began with
--      pods on the shelf (pod_days_at): never under 1.2, and 3 while there are under 10 such days. It grows by
--      1 + days ahead ÷ those days (at least 7), because the pace is an estimate too;
--    * the delivery: the plan's triangle (fastest, usual, slowest days), in 20 slices.
--    The batch's size, range and money follow from that day, as before. The batch after it keeps the same spare (each box's
--    next_order_by). On the shop's own records the spare is worth about ₱664 a month: profit an empty shelf would lose,
--    less more order fees and about ₱700 more money in pods. pods_empty_days is what the same odds cost in empty days, for
--    Risks (the next file).
-- 2. The money odds. "4 times in 5" came true about 6 times in 10, because one speed stood for every buyer and every sale.
--    fund_odds is now the plain average of three runs: a slow, a usual and a fast week (money_weeks: buyers take 1.5, 1 and
--    0.75 times their usual days to pay; the shelf sells at 0.6, 1 and 1.4 times its pace). Each run is the exact sum it
--    was, renamed fund_odds_week. The plan, Risk and fund_on_pickup_at all ask fund_odds, so all of them follow.
-- 3. Pods and devices can come in batches of their own. The current batch is the last one with pods; the devices' pace,
--    cost and list follow the last batch that brought devices (plan_batches). Days with none on the shelf don't slow a pace.
--
-- batch_range_at, batch_plan_at and plan_split_at are copies of their latest versions with the changes marked "(25 Dec)".
-- Everything here is internal and returns no buyer's name.

-- ───────── How much the pods sold a day swing ─────────
-- The full days up to yesterday (Manila) that began with pods on the shelf, and the swing over them. The shelf at midnight
-- is the sum of every move before it. Sales as the plan counts them (plan_sale_lines_at: reseller orders left out).
create function public.pod_days_at(p_at timestamptz, out days int, out swing numeric)
language sql stable set search_path = ''
as $$
  with mv as (select (m.created_at at time zone 'Asia/Manila')::date as d, sum(m.delta) as n
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.created_at <= p_at and public.product_kind(p.category_id) = 'pod' group by 1),
       sl as (select (l.at at time zone 'Asia/Manila')::date as d, sum(l.qty) as n
                from public.plan_sale_lines_at(p_at) l where l.kind = 'pod' group by 1),
       dy as (select sum(coalesce(mv.n, 0)) over (order by g.d) - coalesce(mv.n, 0) as at_midnight, coalesce(sl.n, 0) as sold
                from (select generate_series((select min(mv.d) from mv), (p_at at time zone 'Asia/Manila')::date - 1,
                                             interval '1 day')::date as d) g
                left join mv on mv.d = g.d left join sl on sl.d = g.d)
  select count(*)::int,
         greatest(1.2, case when count(*) >= 10 then var_samp(dy.sold) / nullif(avg(dy.sold), 0) else 3 end)
    from dy where dy.at_midnight > 0
$$;

-- ───────── The pods against the delivery ─────────
-- The chance that p_pods are gone within p_t days: that many or more are wanted. p_pace pods a day; p_swing and p_seen from
-- pod_days_at. The chances of 0, 1, 2 … pods wanted are followed as logarithms, so a very busy shop doesn't underflow.
create function public.pods_gone_by(p_pods numeric, p_t float8, p_pace float8, p_swing float8, p_seen int)
returns float8
language plpgsql immutable set search_path = ''
as $$
declare
  v_n     int := ceil(p_pods)::int;
  v_f     float8;         -- variance ÷ average of the pods wanted by then
  v_r     float8;
  v_ln    float8;         -- ln P(exactly j wanted)
  v_fewer float8 := 0;    -- P(fewer than v_n wanted)
begin
  if v_n <= 0 then
    return 1;
  elsif p_t <= 0 or p_pace <= 0 then
    return 0;
  end if;
  v_f := p_swing * (1 + p_t / greatest(7, coalesce(p_seen, 0)));
  v_r := p_pace * p_t / (v_f - 1);
  v_ln := -v_r * ln(v_f);
  for j in 1 .. v_n loop
    if v_ln > -700 then
      v_fewer := v_fewer + exp(v_ln);
    end if;
    v_ln := v_ln + ln((1 - 1 / v_f) * (v_r + j - 1) / j);
  end loop;
  return greatest(0, 1 - v_fewer);
end;
$$;

-- The chance that p_pods run out before a batch ordered p_days from now comes (below 0: ordered that long ago; a delivery
-- that would be here by now can't be late). The delivery takes p_lo to p_hi days, most often p_usual.
create function public.pods_out_first(p_pods numeric, p_days float8, p_pace float8, p_swing float8, p_seen int,
                                      p_lo float8, p_usual float8, p_hi float8)
returns float8
language plpgsql immutable set search_path = ''
as $$
declare
  c_slices constant int := 20;
  v_u   float8;           -- the delivery's days in this slice, and the slice's weight
  v_w   float8;
  v_all float8 := 0;
  v_out float8 := 0;
begin
  for i in 1 .. c_slices loop
    v_u := p_lo + (p_hi - p_lo) * (i - 0.5) / c_slices;
    v_w := coalesce(case when v_u < p_usual then (v_u - p_lo) / (p_usual - p_lo) else (p_hi - v_u) / nullif(p_hi - p_usual, 0) end, 1);
    v_all := v_all + v_w;
    v_out := v_out + v_w * public.pods_gone_by(p_pods, p_days + v_u, p_pace, p_swing, p_seen);
  end loop;
  return v_out / v_all;
end;
$$;

-- By when to order, in days from now (below 0 = that long ago): the last moment, to within a minute, when p_pods outlast
-- the delivery 9 times in 10. Never later than the day the batch lands as the pods run out on average. With no pods left,
-- or none selling: the slowest delivery ago (only a batch ordered by then would be here for sure).
create function public.pods_order_by(p_pods numeric, p_pace float8, p_swing float8, p_seen int,
                                     p_lo float8, p_usual float8, p_hi float8)
returns float8
language plpgsql immutable set search_path = ''
as $$
declare
  c_out constant float8 := 0.10;      -- they may run out first 1 time in 10 (pods_order_at has the same)
  a     float8 := -p_hi;              -- in time
  b     float8;                       -- too late
  m     float8;
begin
  if p_pods <= 0 or p_pace <= 0 then
    return a;
  end if;
  b := p_pods::float8 / p_pace - p_usual;
  if public.pods_out_first(p_pods, b, p_pace, p_swing, p_seen, p_lo, p_usual, p_hi) <= c_out then
    return b;
  end if;
  while b - a > 0.0005 loop
    m := (a + b) / 2;
    if public.pods_out_first(p_pods, m, p_pace, p_swing, p_seen, p_lo, p_usual, p_hi) > c_out then
      b := m;
    else
      a := m;
    end if;
  end loop;
  return a;
end;
$$;

-- The fewest pods that still outlast a delivery ordered now 9 times in 10: order when this many are left (on the shelf and
-- on the way together). Null while nothing sells.
create function public.pods_order_at(p_pace float8, p_swing float8, p_seen int, p_lo float8, p_usual float8, p_hi float8)
returns int
language plpgsql immutable set search_path = ''
as $$
declare
  c_out constant float8 := 0.10;
  a     int := 0;                     -- too few
  b     int := 1;                     -- enough
  m     int;
begin
  if p_pace is null or p_pace <= 0 then
    return null;
  end if;
  while public.pods_out_first(b, 0, p_pace, p_swing, p_seen, p_lo, p_usual, p_hi) > c_out loop
    a := b;
    b := b * 2;
  end loop;
  while b - a > 1 loop
    m := (a + b) / 2;
    if public.pods_out_first(m, 0, p_pace, p_swing, p_seen, p_lo, p_usual, p_hi) > c_out then
      a := m;
    else
      b := m;
    end if;
  end loop;
  return b;
end;
$$;

-- The days the shelf is empty, on average, before a delivery that comes p_lo to p_hi days from now: with no pods left, the
-- delivery's average; else over the wait, in 40 slices, the chance the pods are gone × the chance it isn't here yet.
create function public.pods_empty_days(p_pods numeric, p_pace float8, p_swing float8, p_seen int,
                                       p_lo float8, p_usual float8, p_hi float8)
returns float8
language sql immutable set search_path = ''
as $$
  select case when p_pods <= 0 then public.risk_tri_excess(0, p_lo, p_usual, p_hi) else (
    select sum(public.pods_gone_by(p_pods, s.t, p_pace, p_swing, p_seen)
               * (1 - public.risk_tri_cdf(s.t, p_lo, p_usual, p_hi))) * p_hi / 40
      from (select p_hi * (i - 0.5) / 40 as t from generate_series(1, 40) i) s) end
$$;

-- ───────── The money odds over a slow, a usual and a fast week ─────────
-- The three weeks, each counting the same: × buyers' days to pay, × the shelf's pace. Set once, on the careful side.
create function public.money_weeks()
returns table (pay_days numeric, sales numeric)
language sql immutable set search_path = ''
as $$
  values (1.5, 0.6), (1.0, 1.0), (0.75, 1.4)
$$;

-- What each week's odds start from: the basis (money_basis_at) with the days to pay stretched, and the shelf's lines
-- ({pieces, pace, price_cents}) with their pace changed.
create function public.fund_weeks(p_basis jsonb, p_lines jsonb)
returns table (basis jsonb, lines jsonb)
language sql stable set search_path = ''
as $$
  select p_basis || jsonb_build_object('pool', to_jsonb(array(
           select ceil(d::numeric * w.pay_days)::int from jsonb_array_elements_text(p_basis -> 'pool') d order by 1))),
         (select coalesce(jsonb_agg(l.e || jsonb_build_object('pace', (l.e ->> 'pace')::numeric * w.sales) order by l.o), '[]'::jsonb)
            from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) with ordinality l(e, o))
    from public.money_weeks() w
$$;

-- One week's odds: the exact sum as it was (20261130000000_collections_and_odds.sql).
alter function public.fund_odds(jsonb, jsonb) rename to fund_odds_week;

-- The odds the plan and Risk use: the three weeks together, a third each. The same question p and the same answer as one
-- week's, without cover_cents (fund_cover_day answers that).
create function public.fund_odds(p_basis jsonb, p jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  with k as materialized (
         select public.fund_odds_week(w.basis, p || jsonb_build_object('lines', w.lines, 'mixture', true)) as r
           from public.fund_weeks(p_basis, p -> 'lines') w),
       m as materialized (       -- what the fund may hold on pick-up, and how likely each amount is
         select x.v::float8 as v, x.w::float8 as w
           from k, lateral rows from (jsonb_array_elements_text(k.r -> 'mix_v'), jsonb_array_elements_text(k.r -> 'mix_w')) x(v, w)),
       c as (select m.v, sum(m.w) over (order by m.v rows unbounded preceding) as cw from m),
       t as (select sum(m.w) as w, sum(m.v * m.w) as mean, coalesce(sum(m.w) filter (where m.v < q.cost), 0) as short,
                    sum(greatest(0, q.cost - m.v) * m.w) as gap
               from m, (select coalesce((p ->> 'cost_cents')::float8, 0) as cost) q)
  select jsonb_build_object(
           'mean_cents', round((t.mean / t.w)::numeric)::bigint,
           'p5_cents', (select round(min(c.v)::numeric)::bigint from c where c.cw >= 0.05 * t.w - 1e-12),
           'p20_cents', (select round(min(c.v)::numeric)::bigint from c where c.cw >= 0.20 * t.w - 1e-12),
           'p50_cents', (select round(min(c.v)::numeric)::bigint from c where c.cw >= 0.50 * t.w - 1e-12),
           'p_short', round((t.short / t.w)::numeric, 4),
           'e_short_cents', round((t.gap / t.w)::numeric)::bigint)
         || (select jsonb_build_object('wait_days', round(avg((k.r ->> 'wait_exact')::numeric), 2),
                                       'wait_exact', avg((k.r ->> 'wait_exact')::numeric),
                                       'pickup_from', min(k.r ->> 'pickup_from'), 'pickup_to', max(k.r ->> 'pickup_to')) from k)
         || case when coalesce((p ->> 'mixture')::boolean, false)
                 then (select jsonb_build_object('mix_v', jsonb_agg(m.v order by m.v, m.w), 'mix_w', jsonb_agg(m.w order by m.v, m.w)) from m)
                 else '{}'::jsonb end
    from t
$$;

-- The same question asked by hand (as before, over the three weeks now). (25 Dec) The odds are worked out once: the old
-- form worked them out again for each of its nine figures.
create or replace function public.fund_on_pickup_at(p_at timestamptz, p jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  select public.fund_odds(public.money_basis_at(p_at, coalesce((p ->> 'scale')::numeric, 1)),
                          coalesce(p, '{}'::jsonb) - 'wait' - 'mixture' - 'cover_cents') - 'wait_exact'
$$;

-- The first day from today (60 days on at most) whose end sees the fund cover p_cents 9 times in 10, over the three weeks:
-- {cover_by, cover_p}, both null when no day does.
create function public.fund_cover_day(p_basis jsonb, p_lines jsonb, p_cents numeric)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_weeks jsonb[] := array(select jsonb_build_object('basis', w.basis, 'lines', w.lines) from public.fund_weeks(p_basis, p_lines) w);
  v_short numeric;
  v_k     jsonb;
begin
  for v_d in 0 .. 60 loop
    v_short := 0;
    foreach v_k in array v_weeks loop
      -- a pick-up just after midnight sees all the money of the day before, day v_d
      v_short := v_short + (public.fund_odds_week(v_k -> 'basis', jsonb_build_object(
                   'cost_cents', p_cents, 'lines', v_k -> 'lines', 'wait', false,
                   'lead', v_d + 1 - (p_basis ->> 'frac')::numeric + 0.000000001)) ->> 'p_short')::numeric / array_length(v_weeks, 1);
      exit when v_short > 0.1;      -- the slow week comes first and settles most days alone
    end loop;
    if v_short <= 0.1 then
      return jsonb_build_object('cover_by', (p_basis ->> 'today')::date + v_d, 'cover_p', round(1 - v_short, 4));
    end if;
  end loop;
  return '{"cover_by": null, "cover_p": null}'::jsonb;
end;
$$;

-- ───────── The range of one batch ─────────
-- As before (20261130010000_batch_plan.sql), except when the batch after is due. Extra inputs in p: swing and days_seen
-- (pod_days_at), lead_lo and lead_hi (the fastest and slowest delivery). Without swing the batch after keeps no spare.
create or replace function public.batch_range_at(p jsonb)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c_eps    constant numeric := 0.000000001;
  c_day    constant interval := interval '1 second' * 86400;
  v_b      jsonb := public.batch_range_bounds(p);
  v_at     timestamptz := (p ->> 'at')::timestamptz;
  v_to     timestamptz;
  v_lp     numeric := greatest(0, coalesce((p ->> 'pace_pods')::numeric, 0));
  v_L      numeric := greatest(0, coalesce((p ->> 'lead_days')::numeric, 7));
  v_up     numeric := coalesce((p ->> 'unit_pod_cents')::numeric, 0);
  v_ud     numeric := coalesce((p ->> 'unit_device_cents')::numeric, 0);
  v_fa     numeric := coalesce((p ->> 'fee_fixed_cents')::numeric, 0);
  v_fb     numeric := coalesce((p ->> 'fee_per_piece_cents')::numeric, 0);
  v_cap    numeric := (p ->> 'cap_cents')::numeric;
  v_p20    numeric := (p ->> 'p20_cents')::numeric;
  v_p5     numeric := (p ->> 'p5_cents')::numeric;
  v_o      numeric := (v_b ->> 'order_days')::numeric;
  v_net_p  numeric := (v_b ->> 'net_pods')::numeric;
  v_n_p    bigint := (v_b ->> 'box_pods')::bigint;
  v_n_d    bigint := (v_b ->> 'box_devices')::bigint;
  v_min_p  bigint := (v_b ->> 'min_pods')::bigint;
  v_min_d  bigint := (v_b ->> 'min_devices')::bigint;
  v_max_p  bigint := (v_b ->> 'max_pods')::bigint;
  v_max_d  bigint := (v_b ->> 'max_devices')::bigint;
  v_tmin   bigint;
  v_tmax   bigint;
  v_tlo    bigint := 0;
  v_thi    bigint;
  v_tmid   bigint;
  v_tf     bigint;
  v_q      bigint;
  v_k      int;
  v_bp     bigint;
  v_bd     bigint;
  v_g      numeric;
  v_f      numeric;
  v_last   numeric;
  v_swing  float8 := (p ->> 'swing')::float8;   -- (25 Dec) null keeps no spare, as before
  v_next   numeric;                             -- (25 Dec) days from this order to the batch after's order-by
  v_box    jsonb[] := '{}';
  v_cmin   numeric;
  v_sg_next numeric;
  v_status text;
  v_reasons jsonb := '[]';
  v_pn     numeric;
  v_es     numeric;
begin
  v_to := greatest(v_at, coalesce((p ->> 'order_at')::timestamptz, v_at));
  v_tmin := v_min_p + v_min_d;
  v_tmax := v_max_p + v_max_d;

  -- R10: the suggestion: the most pieces T along the path whose cost(T) fits the cap (0 when none does)
  v_thi := greatest(0, least(v_tmax, coalesce((p ->> 't_limit')::bigint, v_tmax)));
  while v_tlo < v_thi loop
    v_tmid := (v_tlo + v_thi + 1) / 2;
    v_q := public.batch_range_pods(v_tmid, v_min_p, v_min_d, v_max_p, v_max_d);
    if round(v_q * v_up + (v_tmid - v_q) * v_ud) + round(greatest(0, v_fa + v_fb * v_tmid)) <= v_cap then
      v_tlo := v_tmid;
    else
      v_thi := v_tmid - 1;
    end if;
  end loop;
  v_tf := v_tlo;
  v_status := case when v_tf < v_tmin then 'short' when v_tf = v_tmax then 'at_max' when v_tf = v_tmin then 'at_min'
                   else 'between' end;

  -- R9, R12: the three boxes: Minimum, Maximum, suggested. The pods last (P + net) ÷ pace days after the arrival, and
  -- the batch after is ordered by then less the delivery: t_o + (P + net) ÷ pace, never before t_o.
  -- (25 Dec) With the swing given, the batch after keeps the same spare as this one: ordered while the P + net pods
  -- there at the arrival still outlast its delivery 9 times in 10 (pods_order_by, counted from the arrival).
  for v_k in 1 .. 3 loop
    v_bp := case v_k when 1 then v_min_p when 2 then v_max_p
                     else public.batch_range_pods(v_tf, v_min_p, v_min_d, v_max_p, v_max_d) end;
    v_bd := case v_k when 1 then v_min_d when 2 then v_max_d else v_tf - v_bp end;
    v_g := round(v_bp * v_up + v_bd * v_ud);
    v_f := case when v_bp + v_bd > 0 then round(greatest(0, v_fa + v_fb * (v_bp + v_bd))) else 0 end;
    v_last := case when v_lp > 0 then greatest(0, (v_bp + v_net_p) / v_lp) end;
    v_next := case when v_last is not null and v_swing is not null then
                     greatest(0, v_L + public.pods_order_by(v_bp + v_net_p, v_lp::float8, v_swing, (p ->> 'days_seen')::int,
                                                            (p ->> 'lead_lo')::float8, v_L::float8, (p ->> 'lead_hi')::float8)::numeric)
                   else v_last end;
    if v_k = 1 then
      v_cmin := v_g + v_f;
    elsif v_k = 3 then
      v_sg_next := v_next;
    end if;
    v_box := v_box || jsonb_build_object(
      'pods', v_bp, 'devices', v_bd, 'pieces', v_bp + v_bd, 'goods_cents', v_g::bigint, 'fees_cents', v_f::bigint,
      'cost_cents', (v_g + v_f)::bigint, 'pods_last_days', round(v_last, 1),
      'next_order_by', v_to + v_next::float8 * c_day);   -- (25 Dec)
  end loop;

  -- R11: owner money for the Minimum, as odds of the same fund on pick-up
  select coalesce(sum(m.w) filter (where m.v < v_cmin), 0) / nullif(sum(m.w), 0),
         sum(m.w * greatest(0, v_cmin - m.v)) / nullif(sum(m.w), 0)
    into v_pn, v_es
    from (select a.v::numeric as v, b.w::numeric as w
            from jsonb_array_elements_text(coalesce(p -> 'mix_v', '[]'::jsonb)) with ordinality a(v, i)
            join jsonb_array_elements_text(coalesce(p -> 'mix_w', '[]'::jsonb)) with ordinality b(w, i) on b.i = a.i) m;
  v_pn := coalesce(v_pn, 0);

  -- the reasons, in this order
  if v_status = 'short' then
    v_reasons := v_reasons || '"fund_below_min"'::jsonb;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'on_the_way', '[]'::jsonb)) e
              where greatest(0, extract(epoch from coalesce((e ->> 'due_at')::timestamptz, v_at + v_L::float8 * c_day) - v_at)
                                / 86400) > v_o + c_eps) then
    v_reasons := v_reasons || '"two_on_the_way"'::jsonb;
  end if;
  if v_tf > 0 and v_sg_next < v_L - c_eps then   -- (25 Dec)
    v_reasons := v_reasons || '"next_before_arrival"'::jsonb;
  end if;
  if (ceil((v_b ->> 'shelf_pods')::numeric - c_eps) < v_n_p and v_max_p < v_n_p)
     or (ceil((v_b ->> 'shelf_devices')::numeric - c_eps) < v_n_d and v_max_d < v_n_d) then
    v_reasons := v_reasons || '"max_30_days"'::jsonb;
  end if;
  if coalesce((v_b ->> 'fee_floor')::bigint, 0) > v_n_p + v_n_d then
    v_reasons := v_reasons || '"floor_over_need"'::jsonb;
  end if;
  if coalesce((p ->> 'on_devices')::numeric, 0) <= 0 then
    v_reasons := v_reasons || '"devices_out"'::jsonb;
  end if;

  return jsonb_build_object(
    'status', v_status,
    'rag', case v_status when 'short' then 'red' when 'at_min' then 'amber' else 'green' end,
    'reasons', v_reasons,
    'order_at', v_to, 'arrives_about', v_to + v_L::float8 * c_day,
    'gap_days', round((v_b ->> 'gap_days')::numeric, 2),
    'min', v_box[1], 'max', v_box[2], 'suggested', v_box[3],
    'top_up', jsonb_build_object(
      'p_needed', round(v_pn, 4),
      'cover_80_cents', greatest(0, v_cmin - v_p20)::bigint,
      'cover_95_cents', greatest(0, v_cmin - v_p5)::bigint,
      'mean_if_needed_cents', case when v_pn > 0 then round(v_es / v_pn)::bigint end),
    'exact', jsonb_build_object(
      'waiting_pods', round((v_b ->> 'waiting_pods')::numeric, 2), 'left_pods', round((v_b ->> 'left_pods')::numeric, 2),
      'left_devices', round((v_b ->> 'left_devices')::numeric, 2),
      'bridge_pods', round((v_b ->> 'bridge_pods')::numeric, 2), 'bridge_devices', round((v_b ->> 'bridge_devices')::numeric, 2),
      'need_pods', round((v_b ->> 'need_pods')::numeric, 2), 'need_devices', round((v_b ->> 'need_devices')::numeric, 2)),
    'fee_floor_pieces', (v_b ->> 'fee_floor')::bigint,
    'devices_out_since', case when coalesce((p ->> 'on_devices')::numeric, 0) <= 0
                              then (p ->> 'devices_out_since')::timestamptz end);
end;
$$;

-- ───────── Devices that come in a batch of their own ─────────

-- The batches a kind is planned from (internal): their products, costs and prices. The current batch (p_arrived = when it
-- came) and any since. When none of those brought a product of the kind that is still for sale, the last batch that did, and
-- those since: which of two parcels comes first must not decide whether devices are ordered.
create function public.plan_batches(p_at timestamptz, p_arrived timestamptz, p_kind text)
returns setof uuid
language sql stable set search_path = ''
as $$
  with a as (select m.batch_id, min(m.created_at) as at, bool_or(p.active and public.product_kind(p.category_id) = p_kind) as brought
               from public.stock_movements m join public.products p on p.id = m.product_id
              where m.batch_id is not null and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
              group by m.batch_id)
  select a.batch_id from a where a.at >= least(p_arrived, (select max(x.at) from a x where x.brought))
$$;

-- When the first burst after a delivery ends (internal): from the first sale after it came while each next sale is under 60
-- minutes later. Those are buyers who waited for it, so the paces leave them out.
create function public.first_burst_end(p_at timestamptz, p_from timestamptz)
returns timestamptz
language sql stable set search_path = ''
as $$
  with t as (select distinct l.at from public.plan_sale_lines_at(p_at) l where l.at >= p_from),
       g as (select t.at, case when t.at - lag(t.at) over (order by t.at) >= interval '1 hour' then 1 else 0 end as brk from t),
       c as (select g.at, sum(g.brk) over (order by g.at) as grp from g)
  select max(c.at) from c where c.grp = 0
$$;

-- As before (20261130010000_batch_plan.sql), but the products come from plan_batches, and a product's speed leaves out all
-- the days it stood empty since the current batch came (before: only those since it last ran out).
create or replace function public.plan_split_at(p_at timestamptz, p_batch uuid, p_arrived timestamptz, p_kind text, p_n int)
returns table (product_id uuid, product text, line text, qty int, on_hand int, unit_cost_cents int)
language sql stable set search_path = ''
as $$
  with src as materialized (select p_batch as batch_id union select b from public.plan_batches(p_at, p_arrived, p_kind) b),
  g0 as (
    select p.id, btrim(p.name) || coalesce(' · ' || nullif(btrim(p.variant), ''), '') as product,
           coalesce(c.name, nullif(btrim(p.brand), ''), btrim(p.name)) as line, pc.cost_cents,
           greatest(0, coalesce((select sum(m.delta) from public.stock_movements m
                                  where m.product_id = p.id and m.created_at <= p_at), 0))::int as on_hand
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.product_costs pc on pc.product_id = p.id
     where p.active and public.product_kind(p.category_id) = p_kind
       and exists (select 1 from public.stock_movements m
                    where m.batch_id in (select src.batch_id from src) and m.product_id = p.id and m.kind in ('opening', 'restock')
                      and m.delta > 0 and m.created_at <= p_at)
  ),
  sold as (select l.product_id, sum(l.qty) as sold, max(l.at) as last_at
             from public.plan_sale_lines_at(p_at) l where l.at >= p_arrived group by l.product_id),
  -- how long each stood empty since the batch came. A batch's own pieces are entered a moment apart: a gap over within the
  -- hour is none, so its flavours start level
  lv as (select x.product_id, x.at as s, coalesce(lead(x.at) over w, p_at) as e, sum(x.delta) over w as lvl
           from (select m.product_id, m.created_at as at, m.id, m.delta from public.stock_movements m
                  where m.created_at <= p_at and m.product_id in (select g0.id from g0)
                 union all select g0.id, p_arrived, null, 0 from g0) x
         window w as (partition by x.product_id order by x.at, x.id nulls first)),
  gone as (select lv.product_id, sum(extract(epoch from lv.e - greatest(lv.s, p_arrived))) as secs
             from lv where lv.lvl <= 0 and lv.e > p_arrived + interval '1 hour' group by lv.product_id),
  g as (select g0.*, coalesce(s.sold, 0)::numeric as sold, s.last_at,
               greatest(0, (extract(epoch from p_at - p_arrived) - coalesce(o.secs, 0)) / 86400)::numeric as days_on
          from g0 left join sold s on s.product_id = g0.id left join gone o on o.product_id = g0.id),
  -- a line that had less than a day on the shelf since then (its only device sold out before the pods came) says nothing of
  -- its own speed: the kind's average
  r as (select g.line, coalesce(case when sum(g.days_on) >= 1 then sum(g.sold) / sum(g.days_on) end,
                                (select sum(x.sold) / nullif(sum(x.days_on), 0) from g x)) as rbar from g group by g.line),
  sp as (select g.*, (g.sold + 7 * coalesce(r.rbar, 0)) / (g.days_on + 7) as speed from g join r on r.line = g.line),
  sh as (select sp.*, case when sum(sp.speed) over () > 0 then sp.speed / sum(sp.speed) over ()
                           else 1.0 / count(*) over () end as share,
                sum(sp.on_hand) over () as tot_on
           from sp),
  w0 as (select sh.*, greatest(0, sh.share * (p_n + sh.tot_on) - sh.on_hand) as want0 from sh),
  w as (select w0.*, case when sum(w0.want0) over () > 0 then w0.want0 * p_n / sum(w0.want0) over () else 0 end as want
          from w0),
  b as (select w.*, floor(w.want) as base,
               row_number() over (order by round(w.want - floor(w.want), 9) desc, coalesce(w.last_at, p_at), w.product, w.id) as rk,
               p_n - sum(floor(w.want)) over () as extra
          from w)
  select b.id, b.product, b.line, (b.base + case when b.rk <= b.extra then 1 else 0 end)::int, b.on_hand, b.cost_cents
    from b
$$;

-- ───────── The plan at a moment ─────────
-- As before (20261130010000_batch_plan.sql), with the order-by day and the money odds of this file. New keys: target's
-- order_at_pods, out_first_now and average_by; pace's swing and days_seen. p_cover false leaves out next.both_paid_by (one
-- money question for every day until the fund pays both batches): only Next batch shows it, so Risk doesn't ask.
drop function public.batch_plan_at(timestamptz);
create function public.batch_plan_at(p_at timestamptz, p_cover boolean default true)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c_k        constant numeric := 7;       -- each pace leans on 7 days of the history
  c_day      constant interval := interval '1 second' * 86400;
  v_today    date := (p_at at time zone 'Asia/Manila')::date;
  v_arr_id   uuid[];
  v_arr_no   int[];
  v_arr_at   timestamptz[];
  v_n        int;
  v_cur      uuid;
  v_cur_no   int;
  v_cur_at   timestamptz;
  v_i        int;
  v_life     numeric;
  v_sum_x    numeric := 0;
  v_sum_life numeric := 0;
  v_sold_out int := 0;
  v_paces    numeric[] := '{}';
  v_life_prev numeric;
  v_nu_from  timestamptz;
  v_mu       numeric;
  v_empty_start timestamptz;
  v_empty_before numeric := 0;
  v_burst_end timestamptz;
  v_burst_pods numeric := 0;
  v_W        numeric := 0;
  v_pods_since numeric := 0;
  v_pods_now numeric := 0;
  v_devs_now numeric := 0;
  v_price_p  numeric;
  v_price_d  numeric;
  v_pods_end timestamptz;
  v_t        numeric := 0;
  v_pace_p   numeric := 0;
  v_pace_d   numeric := 0;
  v_nu       numeric;
  v_dev_x    numeric := 0;
  v_dev_all  numeric := 0;
  v_dev_src  uuid[];
  v_dev_from timestamptz;
  v_dev_out  timestamptz;
  v_tdev     numeric := 0;
  v_has_pod  boolean := false;
  v_has_dev  boolean := false;
  v_guess    boolean := true;
  v_meas     int[];
  v_nmeas    int;
  v_L        numeric;
  v_sig      numeric;
  v_lo       numeric;
  v_hi       numeric;
  v_days     date[];
  v_ordered  boolean[];
  v_R        numeric := 7;
  v_gaps     int := 0;
  v_lump_p   numeric;
  v_lump_d   numeric;
  v_otw      jsonb;
  v_otw_pods numeric := 0;
  v_otw_devs numeric := 0;
  v_due_first numeric := 0;
  v_max_no   int;
  v_level    numeric;
  v_tt       timestamptz;
  r          record;
  v_empty_at timestamptz;
  v_order_by timestamptz;
  -- (25 Dec) the spare: how much the pods sold a day swing, over how many days; the order-by without a spare; the
  -- chance the pods run out first, ordered now; order when this many are left
  v_seen     int;
  v_swing    float8;
  v_avg_by   timestamptz;
  v_out_now  float8;
  v_at_pods  int;
  v_status   text;
  v_t_order  timestamptz;
  v_need_p   bigint := 0;
  v_need_d   bigint := 0;
  v_need_cost bigint := 0;
  v_fee_a    numeric := 0;
  v_fee_b    numeric := 0;
  v_fee_n    int;
  v_unit_p   numeric;
  v_unit_d   numeric;
  v_list_p   numeric;
  v_list_d   numeric;
  v_lines    jsonb;
  v_basis    jsonb;
  v_money    jsonb;
  v_cap      numeric;
  v_in       jsonb;
  v_bounds   jsonb;
  v_range    jsonb;
  v_no_range text;
  v_pcs        int := 0;
  v_op       int := 0;
  v_od       int := 0;
  v_goods    numeric := 0;
  v_fees     numeric := 0;
  v_cost     numeric := 0;
  v_items    jsonb := '[]';
  v_capped   boolean := false;
  v_p_short  numeric;
  v_next_by  timestamptz;
  v_both     numeric;
  v_cover    jsonb;
  v_spread   numeric;
  v_met      boolean;
  v_needed   int;
  v_reason   text;
begin
  -- ── The batches that have come in by p_at, in the order they came (arrival = first restock). (25 Dec) Only those that
  -- brought pods: the pods set the pace, and after a delivery of devices only the pods on the shelf go on selling. All of
  -- them while none has brought any ──
  select coalesce(array_agg(a.batch_id order by a.at, a.batch_no), '{}'), coalesce(array_agg(a.batch_no order by a.at, a.batch_no), '{}'),
         coalesce(array_agg(a.at order by a.at, a.batch_no), '{}')
    into v_arr_id, v_arr_no, v_arr_at
    from (select m.batch_id, b.batch_no, min(m.created_at) as at, bool_or(public.product_kind(p.category_id) = 'pod') as pods,
                 bool_or(bool_or(public.product_kind(p.category_id) = 'pod')) over () as any_pods
            from public.stock_movements m join public.stock_batches b on b.id = m.batch_id join public.products p on p.id = m.product_id
           where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
           group by m.batch_id, b.batch_no) a
   where a.pods or not a.any_pods;
  v_n := coalesce(array_length(v_arr_id, 1), 0);
  if v_n > 0 then
    v_cur := v_arr_id[v_n];
    v_cur_no := v_arr_no[v_n];
    v_cur_at := v_arr_at[v_n];
  end if;

  -- ── On the shelf now, by kind, and the average price of what is there ──
  select coalesce(sum(greatest(0, x.lv)) filter (where x.k = 'pod'), 0),
         coalesce(sum(greatest(0, x.lv)) filter (where x.k = 'device'), 0),
         sum(greatest(0, x.lv) * x.price) filter (where x.k = 'pod') / nullif(sum(greatest(0, x.lv)) filter (where x.k = 'pod'), 0),
         sum(greatest(0, x.lv) * x.price) filter (where x.k = 'device') / nullif(sum(greatest(0, x.lv)) filter (where x.k = 'device'), 0)
    into v_pods_now, v_devs_now, v_price_p, v_price_d
    from (select public.product_kind(p.category_id) as k, p.price_cents as price,
                 coalesce((select sum(m.delta) from public.stock_movements m
                            where m.product_id = p.id and m.created_at <= p_at), 0) as lv
            from public.products p) x;

  -- ── 2. Delivery: the last 10 batches with an order day that have come ──
  select coalesce(array_agg(z.d order by z.rcv desc, z.batch_no desc), '{}') into v_meas
    from (select b.received_on - b.ordered_on as d, b.received_on as rcv, b.batch_no
            from public.stock_batches b
           where b.ordered_on is not null and b.received_on is not null and b.received_on >= b.ordered_on
             and b.received_on <= v_today
             and exists (select 1 from public.stock_movements m where m.batch_id = b.id and m.kind in ('opening', 'restock')
                            and m.delta > 0 and m.created_at <= p_at)) z;
  v_nmeas := coalesce(array_length(v_meas, 1), 0);
  select greatest(1, (coalesce(sum(d), 0) + 7)::numeric / (count(*) + 1)) into v_L from unnest(v_meas[1:10]) d;
  select greatest(0.25, sqrt((coalesce(sum((d - v_L) ^ 2), 0) + 2 * (v_L / 4) ^ 2) / (count(*) + 1))) into v_sig
    from unnest(v_meas[1:10]) d;
  v_lo := greatest(0.5, v_L - 2);
  v_hi := v_L + 3;

  -- ── 3. Rhythm: days between order days (arrival day when none), batches known by p_at ──
  select coalesce(array_agg(z.day order by z.day, z.batch_no), '{}'), coalesce(array_agg(z.has_order order by z.day, z.batch_no), '{}')
    into v_days, v_ordered
    from (select coalesce(b.ordered_on, b.received_on) as day, b.ordered_on is not null as has_order, b.batch_no
            from public.stock_batches b
           where coalesce(b.ordered_on, b.received_on) <= v_today
             and (b.created_at <= p_at
                  or exists (select 1 from public.stock_movements m where m.batch_id = b.id and m.kind in ('opening', 'restock')
                                and m.delta > 0 and m.created_at <= p_at))) z;
  if coalesce(array_length(v_days, 1), 0) >= 2 then
    v_R := least(30, greatest(7, (v_days[array_length(v_days, 1)] - v_days[1])::numeric / (array_length(v_days, 1) - 1)));
    for v_i in 2 .. array_length(v_days, 1) loop
      if v_ordered[v_i] and v_ordered[v_i - 1] then
        v_gaps := v_gaps + 1;
      end if;
    end loop;
  end if;

  -- ── Lump: Σq² ÷ Σq of the pieces per sale line, by kind ──
  select coalesce(sum(q * q) filter (where k = 'pod')::numeric / nullif(sum(q) filter (where k = 'pod'), 0), 1),
         coalesce(sum(q * q) filter (where k = 'device')::numeric / nullif(sum(q) filter (where k = 'device'), 0), 1)
    into v_lump_p, v_lump_d
    from (select l.kind as k, sum(l.qty) as q from public.plan_sale_lines_at(p_at) l group by l.sale_id, l.product_id, l.kind) x;

  -- ── Batches on the way at p_at: ordered by then, nothing of them on the shelf yet ──
  select coalesce(jsonb_agg(jsonb_build_object(
           'batch_id', o.id, 'batch_no', o.batch_no, 'pods', o.pods, 'devices', o.devs, 'cost_cents', o.cost,
           'owed_cents', o.owed, 'ordered_on', o.ordered_on, 'due_at', o.due_at,
           'days_past_due', case when o.due_at is null then 0
                                 else round(greatest(0, extract(epoch from p_at - o.due_at) / 86400), 2) end)
           order by o.due_at nulls last, o.batch_no), '[]'::jsonb),
         coalesce(sum(o.pods), 0), coalesce(sum(o.devs), 0), coalesce(sum(o.owed), 0)
    into v_otw, v_otw_pods, v_otw_devs, v_due_first
    from (select b.id, b.batch_no, b.ordered_on, bm.cost_cents as cost, greatest(0, bm.owed_cents) as owed,
                 coalesce(l.pods, 0) as pods, coalesce(l.devs, 0) as devs,
                 -- due = the order moment (its entry time if entered on its order day, else noon) + the usual delivery
                 case when b.ordered_on is not null then
                   case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                        else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end
                   + v_L::float8 * c_day end as due_at
            from public.stock_batches b
           cross join lateral public.batch_money(b.id) bm
            left join lateral (select sum(ol.qty) filter (where public.product_kind(p.category_id) = 'pod') as pods,
                                      sum(ol.qty) filter (where public.product_kind(p.category_id) = 'device') as devs
                                 from public.batch_order_lines ol join public.products p on p.id = ol.product_id
                                where ol.batch_id = b.id) l on true
           where b.created_at <= p_at and b.ordered_on is not null
             and not exists (select 1 from public.stock_movements m where m.batch_id = b.id and m.kind in ('opening', 'restock')
                               and m.delta > 0 and m.created_at <= p_at)) o;
  select coalesce(max(b.batch_no), 0) into v_max_no
    from public.stock_batches b
   where b.created_at <= p_at or b.id = any (v_arr_id);

  -- ── Fees: the line of batch fees against pieces received ──
  select regr_intercept(z.f, z.n), regr_slope(z.f, z.n), count(*) into v_fee_a, v_fee_b, v_fee_n
    from (select b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents as f, sum(m.delta) as n
            from public.stock_batches b join public.stock_movements m on m.batch_id = b.id
           where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
           group by b.id) z;
  if v_fee_n < 2 or v_fee_b is null then
    v_fee_a := coalesce((select b.shipping_cents + b.tax_cents + b.mooe_cents + b.other_cents
                           from public.stock_batches b where b.id = v_cur), 0);
    v_fee_b := 0;
  end if;

  if v_cur is not null then
    -- ── 1a. Pods: the earlier batches' lives, each at least 1 day, the last one first ──
    for r in select x.i, sum(x.qty) as qty, max(x.at) as last_at
               from (select width_bucket(l.at, v_arr_at) as i, l.qty, l.at
                       from public.plan_sale_lines_at(p_at) l where l.kind = 'pod') x
              where x.i between 1 and v_n - 1 group by x.i order by x.i desc loop
      v_life := greatest(1, extract(epoch from r.last_at - v_arr_at[r.i]) / 86400);
      v_sum_x := v_sum_x + r.qty;
      v_sum_life := v_sum_life + v_life;
      v_sold_out := v_sold_out + 1;
      v_paces := v_paces || (r.qty / v_life);
      -- (25 Dec) the new buyers a day (1b) come from the last batch, and from the ones before it until they lasted 5 days
      -- together: after two parcels a day apart, one busy day or an empty hour is not the pace
      if coalesce(v_life_prev, 0) < 5 then
        v_life_prev := coalesce(v_life_prev, 0) + v_life;
        v_nu_from := v_arr_at[r.i];
      end if;
    end loop;
    v_mu := v_sum_x / nullif(v_sum_life, 0);
    v_guess := v_mu is null;

    -- the time the whole shelf was empty just before this batch came
    with z as (select m.product_id, m.created_at, m.id, m.delta,
                      sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as lvl
                 from public.stock_movements m where m.created_at < v_cur_at),
         l as (select distinct on (z.product_id) z.lvl from z order by z.product_id, z.created_at desc, z.id desc)
    select case when coalesce(bool_and(l.lvl <= 0), false)
                then (select max(z.created_at) from z where z.lvl <= 0 and z.lvl - z.delta > 0) end
      into v_empty_start from l;
    v_empty_before := coalesce(extract(epoch from v_cur_at - v_empty_start) / 86400, 0);

    v_burst_end := public.first_burst_end(p_at, v_cur_at);
    select coalesce(sum(l.qty) filter (where l.kind = 'pod' and l.at <= v_burst_end), 0),
           coalesce(sum(l.qty) filter (where l.kind = 'pod'), 0),
           coalesce(sum(l.qty) filter (where l.kind = 'device' and l.at > coalesce(v_burst_end, v_cur_at - interval '1 microsecond')), 0),
           coalesce(sum(l.qty) filter (where l.kind = 'device'), 0)
      into v_burst_pods, v_pods_since, v_dev_x, v_dev_all
      from public.plan_sale_lines_at(p_at) l where l.at >= v_cur_at;
    v_W := case when v_mu is null then 0 else least(v_empty_before * v_mu, v_burst_pods) end;

    -- days on the shelf: to now, or to the moment pods ran out
    if v_pods_now <= 0 then
      select max(z.created_at) into v_pods_end
        from (select m.created_at, m.delta, sum(m.delta) over (order by m.created_at, m.id) as lvl
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.created_at <= p_at and public.product_kind(p.category_id) = 'pod') z
       where z.created_at >= v_cur_at and z.lvl <= 0 and z.lvl - z.delta > 0;
    end if;
    v_t := greatest(0, extract(epoch from coalesce(v_pods_end, p_at) - v_cur_at) / 86400);
    v_pace_p := case when v_mu is null then v_pods_since / greatest(v_t, 1)
                     else (v_pods_since - v_W + c_k * v_mu) / (v_t + c_k) end;

    -- ── 1b. Devices ──
    if v_devs_now <= 0 then
      -- since when the shelf has had no device at all (the range's devices_out_since)
      select max(z.created_at) into v_dev_out
        from (select m.created_at, m.delta, sum(m.delta) over (order by m.created_at, m.id) as lvl
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.created_at <= p_at and public.product_kind(p.category_id) = 'device') z
       where z.lvl <= 0 and z.lvl - z.delta > 0;
    end if;
    if v_life_prev is not null then
      select count(*) into v_i
        from (select min(s.created_at) as first_at
                from public.sales s
               where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at)
                 and nullif(btrim(s.customer_name), '') is not null
               group by lower(regexp_replace(btrim(s.customer_name), '\s+', ' ', 'g'))) f
       where f.first_at >= v_nu_from and f.first_at < v_cur_at;
      v_nu := v_i / v_life_prev;
    end if;
    -- the days with a device on the shelf, after the first burst. (25 Dec) Before: to now, or to when they last ran out, so
    -- the days without any counted too once devices came in a batch of their own, and the pace fell that minute
    v_dev_from := case when v_nu is null then v_cur_at else coalesce(v_burst_end, v_cur_at) end;
    select coalesce(sum(extract(epoch from x.e - greatest(x.s, v_dev_from))) / 86400, 0) into v_tdev
      from (select m.created_at as s, coalesce(lead(m.created_at) over w, p_at) as e, sum(m.delta) over w as lvl
              from public.stock_movements m join public.products p on p.id = m.product_id
             where m.created_at <= p_at and public.product_kind(p.category_id) = 'device'
            window w as (order by m.created_at, m.id)) x
     where x.lvl > 0 and x.e > v_dev_from;

    -- (25 Dec) devices are planned from the last batches that brought them, which may not be the pods' current batch
    v_dev_src := array(select public.plan_batches(p_at, v_cur_at, 'device'));
    -- and devices that came after the pods had a first burst of their own: out of their pace as well
    with d as materialized (
      select x.at, public.first_burst_end(p_at, x.at) as upto
        from (select min(m.created_at) as at
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.batch_id = any (v_dev_src) and public.product_kind(p.category_id) = 'device'
                 and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
               group by m.batch_id) x
       where x.at > v_cur_at)
    select v_dev_x - coalesce(sum(l.qty), 0) into v_dev_x
      from public.plan_sale_lines_at(p_at) l
     where l.kind = 'device' and l.at > coalesce(v_burst_end, v_cur_at)
       and exists (select 1 from d where l.at between d.at and d.upto);
    select bool_or(public.product_kind(p.category_id) = 'pod'), bool_or(public.product_kind(p.category_id) = 'device')
      into v_has_pod, v_has_dev
      from public.products p
     where p.active and exists (select 1 from public.stock_movements m where m.product_id = p.id
                                   and (m.batch_id = v_cur or m.batch_id = any (v_dev_src) and public.product_kind(p.category_id) = 'device')
                                   and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at);
    v_has_pod := coalesce(v_has_pod, false);
    v_has_dev := coalesce(v_has_dev, false);
    v_pace_d := case when not v_has_dev then 0
                     when v_nu is null then v_dev_all / greatest(v_tdev, 1)
                     else (v_dev_x + c_k * v_nu) / (v_tdev + c_k) end;
    if not v_has_pod then
      v_pace_p := 0;
    end if;

    -- cost a piece and list price now, by kind (the products of the batches it is planned from, weighted by the pieces they
    -- brought)
    select sum(m.delta * coalesce(pc.cost_cents, m.unit_cost_cents, 0)) filter (where public.product_kind(p.category_id) = 'pod')::numeric
             / nullif(sum(m.delta) filter (where public.product_kind(p.category_id) = 'pod'), 0),
           sum(m.delta * coalesce(pc.cost_cents, m.unit_cost_cents, 0)) filter (where public.product_kind(p.category_id) = 'device')::numeric
             / nullif(sum(m.delta) filter (where public.product_kind(p.category_id) = 'device'), 0),
           sum(m.delta * p.price_cents) filter (where public.product_kind(p.category_id) = 'pod')::numeric
             / nullif(sum(m.delta) filter (where public.product_kind(p.category_id) = 'pod'), 0),
           sum(m.delta * p.price_cents) filter (where public.product_kind(p.category_id) = 'device')::numeric
             / nullif(sum(m.delta) filter (where public.product_kind(p.category_id) = 'device'), 0)
      into v_unit_p, v_unit_d, v_list_p, v_list_d
      from public.stock_movements m join public.products p on p.id = m.product_id
      left join public.product_costs pc on pc.product_id = p.id
     where (m.batch_id = v_cur or m.batch_id = any (v_dev_src) and public.product_kind(p.category_id) = 'device')
       and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at and p.active;

    -- ── 8. When the pods run out, and the order-by for the batch after those on the way ──
    if v_pace_p > 0 then
      v_level := v_pods_now;
      v_tt := p_at;
      for r in select (e ->> 'pods')::numeric as pods,
                      greatest(p_at, coalesce((e ->> 'due_at')::timestamptz, p_at + v_L::float8 * c_day)) as arr
                 from jsonb_array_elements(v_otw) e order by 2 loop
        if v_level - v_pace_p * extract(epoch from r.arr - v_tt) / 86400 <= 0 then
          v_empty_at := v_tt + (v_level / v_pace_p)::float8 * c_day;
          exit;
        end if;
        v_level := v_level - v_pace_p * extract(epoch from r.arr - v_tt) / 86400 + r.pods;
        v_tt := r.arr;
      end loop;
      v_empty_at := coalesce(v_empty_at, v_tt + (v_level / v_pace_p)::float8 * c_day);
      -- (25 Dec) the last moment when the pods on the shelf and on the way outlast the delivery 9 times in 10. Until
      -- now it was average_by: ordered then, the batch lands as the pods run out on average (first, 1 time in 2).
      select d.days, d.swing into v_seen, v_swing from public.pod_days_at(p_at) d;
      v_avg_by := p_at + ((v_pods_now + v_otw_pods) / v_pace_p - v_L)::float8 * c_day;
      v_order_by := p_at + public.pods_order_by(v_pods_now + v_otw_pods, v_pace_p::float8, v_swing, v_seen,
                                                v_lo::float8, v_L::float8, v_hi::float8) * c_day;
      v_out_now := public.pods_out_first(v_pods_now + v_otw_pods, 0, v_pace_p::float8, v_swing, v_seen,
                                         v_lo::float8, v_L::float8, v_hi::float8);
      v_at_pods := public.pods_order_at(v_pace_p::float8, v_swing, v_seen, v_lo::float8, v_L::float8, v_hi::float8);
      v_status := case when v_order_by < p_at then 'red' when v_order_by <= p_at + interval '3 days' then 'amber'
                       else 'green' end;
    end if;
    -- the planned batch is ordered on its order-by, or now once that has passed
    v_t_order := greatest(p_at, coalesce(v_order_by, p_at));

    -- ── 5. The money cap: what the fund has on pick-up 4 times in 5, the pick-up counted from the planned order ──
    v_lines := jsonb_build_array(
      jsonb_build_object('pieces', v_pods_now, 'pace', v_pace_p, 'price_cents', coalesce(v_price_p, 0)),
      jsonb_build_object('pieces', v_devs_now, 'pace', v_pace_d, 'price_cents', coalesce(v_price_d, 0)));
    v_basis := public.money_basis_at(p_at, 1);
    v_money := public.fund_odds(v_basis, jsonb_build_object(
      'cost_cents', 0, 'due_first_cents', v_due_first, 'lead_lo', v_lo, 'lead', v_L, 'lead_hi', v_hi,
      'start', v_t_order, 'lines', v_lines, 'wait', false, 'mixture', true));
    -- (null while P20 can't be worked out: greatest() would turn that into 0 and hide why there is no range)
    v_cap := case when v_money ->> 'p20_cents' is not null then greatest(0, (v_money ->> 'p20_cents')::numeric) end;

    -- ── 4. The range: what one batch needs (the box), its Minimum and Maximum, and the suggestion ──
    v_in := jsonb_build_object(
      'at', p_at, 'order_at', v_t_order, 'pace_pods', v_pace_p, 'pace_devices', v_pace_d,
      'lead_days', v_L, 'lead_sd', v_sig, 'rhythm_days', v_R, 'lump_pods', v_lump_p, 'lump_devices', v_lump_d,
      'on_pods', v_pods_now, 'on_devices', v_devs_now, 'on_the_way', v_otw,
      'unit_pod_cents', v_unit_p, 'unit_device_cents', v_unit_d, 'price_pod_cents', v_list_p, 'price_device_cents', v_list_d,
      'fee_fixed_cents', v_fee_a, 'fee_per_piece_cents', v_fee_b,
      'swing', v_swing, 'days_seen', v_seen, 'lead_lo', v_lo, 'lead_hi', v_hi,   -- (25 Dec) the batch after's spare
      'cap_cents', v_cap, 'p20_cents', v_money -> 'p20_cents', 'p5_cents', v_money -> 'p5_cents',
      'mix_v', v_money -> 'mix_v', 'mix_w', v_money -> 'mix_w', 'devices_out_since', v_dev_out);
    v_bounds := public.batch_range_bounds(v_in);
    v_need_p := (v_bounds ->> 'box_pods')::bigint;
    v_need_d := (v_bounds ->> 'box_devices')::bigint;
    v_need_cost := (v_bounds ->> 'box_cost_cents')::bigint;
    v_no_range := case
      when v_guess and extract(epoch from p_at - v_cur_at) / 86400 < 1
        then 'Too early: the first batch has been on the shelf less than a day.'
      when v_pace_p + v_pace_d = 0 then 'Nothing has sold from this batch yet, so there is no pace to plan from.'
      when v_cap is null then 'The money on pick-up can''t be worked out yet.' end;

    if v_no_range is null then
      v_range := public.batch_range_at(v_in);
      -- ── 6. The order = the suggestion; down from it until the flavour list's own costs fit the cap too ──
      v_pcs := (v_range -> 'suggested' ->> 'pieces')::int;
      while v_pcs >= 1 loop
        v_op := public.batch_range_pods(v_pcs, (v_range -> 'min' ->> 'pods')::bigint, (v_range -> 'min' ->> 'devices')::bigint,
                                        (v_range -> 'max' ->> 'pods')::bigint, (v_range -> 'max' ->> 'devices')::bigint)::int;
        v_od := v_pcs - v_op;
        v_fees := round(greatest(0, v_fee_a + v_fee_b * v_pcs));
        select coalesce(sum(s.qty * coalesce(s.unit_cost_cents, case s.kind when 'pod' then v_unit_p else v_unit_d end, 0)), 0)
          into v_goods
          from (select x.qty, x.unit_cost_cents, 'pod' as kind from public.plan_split_at(p_at, v_cur, v_cur_at, 'pod', v_op) x
                union all
                select x.qty, x.unit_cost_cents, 'device' from public.plan_split_at(p_at, v_cur, v_cur_at, 'device', v_od) x) s;
        exit when round(v_goods) + v_fees <= v_cap;
        v_pcs := v_pcs - 1;
      end loop;
      if v_pcs < 1 then
        v_pcs := 0; v_op := 0; v_od := 0; v_goods := 0; v_fees := 0;
      end if;
      if v_pcs < (v_range -> 'suggested' ->> 'pieces')::int then
        v_range := public.batch_range_at(v_in || jsonb_build_object('t_limit', v_pcs));
      end if;
      if round(v_goods) <> (v_range -> 'suggested' ->> 'goods_cents')::numeric then
        -- flavours that cost differently from the average: the suggestion is the order at the flavour list's own costs
        v_range := jsonb_set(jsonb_set(v_range, '{suggested,goods_cents}', to_jsonb(round(v_goods)::bigint)),
                             '{suggested,cost_cents}', to_jsonb((round(v_goods) + v_fees)::bigint));
      end if;
      v_capped := v_pcs < (v_range -> 'max' ->> 'pieces')::int;
      v_next_by := (v_range -> 'suggested' ->> 'next_order_by')::timestamptz;
    end if;
    v_cost := round(v_goods) + v_fees;

    -- ── 7. The list by flavour ──
    select coalesce(jsonb_agg(jsonb_build_object('product_id', s.product_id, 'product', s.product, 'line', s.line,
             'kind', s.kind, 'qty', s.qty, 'on_hand', s.on_hand, 'unit_cost_cents', s.unit_cost_cents)
             order by s.kind desc, s.qty desc, s.line, s.product), '[]'::jsonb)
      into v_items
      from (select x.*, 'pod' as kind from public.plan_split_at(p_at, v_cur, v_cur_at, 'pod', v_op) x
            union all
            select x.*, 'device' from public.plan_split_at(p_at, v_cur, v_cur_at, 'device', v_od) x) s;

    -- P(short) at this order's cost, from the same odds
    select round((sum(b.w::float8) filter (where a.v::float8 < v_cost) / nullif(sum(b.w::float8), 0))::numeric, 4)
      into v_p_short
      from jsonb_array_elements_text(v_money -> 'mix_v') with ordinality a(v, i)
      join jsonb_array_elements_text(v_money -> 'mix_w') with ordinality b(w, i) on a.i = b.i;
    v_p_short := coalesce(v_p_short, 0);

    -- ── The batch after: the first day the fund pays both batches still to pay (9 times in 10) ──
    select sum(z.a) into v_both
      from (select y.a from (select (e ->> 'owed_cents')::numeric as a, o from jsonb_array_elements(v_otw) with ordinality t(e, o)
                             where (e ->> 'owed_cents')::numeric > 0
                             union all select v_cost, 100001 union all select v_cost, 100002) y
             order by y.o limit 2) z;
    if v_both > 0 and p_cover then
      v_cover := public.fund_cover_day(v_basis, v_lines, v_both);   -- (25 Dec) over the three weeks
    end if;
  end if;

  -- ── 9. When to switch to the pace rule ──
  if coalesce(array_length(v_paces, 1), 0) >= 2 then
    select (case count(*) - 1 when 1 then 6.314 when 2 then 2.920 when 3 then 2.353 when 4 then 2.132 when 5 then 2.015
                 when 6 then 1.943 when 7 then 1.895 when 8 then 1.860 when 9 then 1.833 when 10 then 1.812
                 when 11 then 1.796 when 12 then 1.782 when 13 then 1.771 else 1.761 end)
           * stddev_samp(x) / nullif(avg(x), 0) / sqrt(count(*)) * 100
      into v_spread from unnest(v_paces) x;
  end if;
  v_met := v_sold_out >= 7 and v_nmeas >= 5 and v_gaps >= 4 and coalesce(v_spread <= 25, false);
  v_needed := greatest(7 - v_sold_out, 5 - v_nmeas, 4 - v_gaps, 0);
  v_reason := case when v_cur is null then 'No batch has come in yet, so there is nothing to plan from.'
                   when v_no_range is not null then v_no_range
                   when v_met then 'Enough batches have sold out: plan by the pace from here.'
                   when v_sold_out < 7 then format('Plan one batch at a time until Batch %s has sold out.', v_cur_no + 6 - v_sold_out)
                   else 'Plan one batch at a time until the deliveries and order days are steady.' end;

  return jsonb_build_object(
    'run_at', p_at, 'today', v_today,
    'rule', jsonb_build_object('kind', case when v_met then 'pace' else 'per_batch' end, 'reason', v_reason,
      'switch', jsonb_build_object('sold_out_batches', v_sold_out, 'need_sold_out', 7, 'measured_deliveries', v_nmeas,
        'need_deliveries', 5, 'order_gaps', v_gaps, 'need_gaps', 4, 'spread_pct', round(v_spread, 1), 'need_spread_pct', 25,
        'met', v_met, 'about', case when v_needed > 0 then to_char(v_today + ceil(v_needed * v_R)::int, 'YYYY-MM-DD') end)),
    'current_batch', case when v_cur is not null then jsonb_build_object('batch_id', v_cur, 'batch_no', v_cur_no,
      'arrived_at', v_cur_at, 'days_on_shelf', round(v_t, 2)) end,
    'pace', jsonb_build_object('pods', round(v_pace_p, 3), 'devices', round(v_pace_d, 3), 'pods_history', round(v_mu, 3),
      'waiting_buyers', round(v_W, 2), 'new_buyers_a_day', round(v_nu, 3), 'guess', v_guess,
      'swing', round(v_swing::numeric, 2), 'days_seen', v_seen),   -- (25 Dec)
    'delivery', jsonb_build_object('lead_days', round(v_L, 2), 'lead_sd', round(v_sig, 2), 'lo_days', round(v_lo, 2),
      'hi_days', round(v_hi, 2), 'measured', v_nmeas, 'guess', v_nmeas = 0, 'rhythm_days', round(v_R, 2)),
    'on_hand', jsonb_build_object('pods', v_pods_now::int, 'devices', v_devs_now::int),
    'on_the_way', v_otw,
    'empty_at', v_empty_at,
    'target', jsonb_build_object('batch_no', v_max_no + 1, 'order_by', v_order_by, 'order_by_status', v_status,
      'arrives_about', case when v_order_by is not null then greatest(v_order_by, p_at) + v_L::float8 * c_day end,
      -- (25 Dec) order sooner when this many are left (on the shelf and on the way together); the chance the pods run
      -- out first, ordered now; the order-by without a spare
      'order_at_pods', v_at_pods, 'out_first_now', round(v_out_now::numeric, 4), 'average_by', v_avg_by),
    'need', jsonb_build_object('pods', v_need_p, 'devices', v_need_d, 'pieces', v_need_p + v_need_d, 'cost_cents', v_need_cost),
    'money', jsonb_build_object('cap_cents', v_cap::bigint, 'mean_cents', v_money -> 'mean_cents', 'p5_cents', v_money -> 'p5_cents',
      'p20_cents', v_money -> 'p20_cents', 'p_short', v_p_short, 'due_first_cents', v_due_first::bigint,
      'pickup_from', v_money -> 'pickup_from', 'pickup_to', v_money -> 'pickup_to'),
    'order', jsonb_build_object('pods', v_op, 'devices', v_od, 'pieces', v_pcs, 'goods_cents', round(v_goods)::bigint,
      'fees_cents', v_fees::bigint, 'cost_cents', v_cost::bigint, 'capped', v_capped,
      'fee_fixed_cents', round(v_fee_a)::bigint, 'fee_per_piece_cents', round(v_fee_b)::bigint),
    'range', v_range,
    'items', v_items,
    'next', jsonb_build_object('order_by', v_next_by, 'both_paid_by', v_cover -> 'cover_by', 'both_paid_p', v_cover -> 'cover_p'));
end;
$$;

-- ───────── Grants ─────────
-- Internal: the reports call these as their owner. (fund_odds_week keeps what fund_odds had: no one signed in.)
revoke all on function public.pod_days_at(timestamptz) from public, anon, authenticated;
revoke all on function public.pods_gone_by(numeric, float8, float8, float8, int) from public, anon, authenticated;
revoke all on function public.pods_out_first(numeric, float8, float8, float8, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.pods_empty_days(numeric, float8, float8, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.pods_order_by(numeric, float8, float8, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.pods_order_at(float8, float8, int, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.money_weeks() from public, anon, authenticated;
revoke all on function public.fund_weeks(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fund_odds_week(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fund_odds(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fund_cover_day(jsonb, jsonb, numeric) from public, anon, authenticated;
revoke all on function public.batch_range_at(jsonb) from public, anon, authenticated;
revoke all on function public.plan_batches(timestamptz, timestamptz, text) from public, anon, authenticated;
revoke all on function public.first_burst_end(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.batch_plan_at(timestamptz, boolean) from public, anon, authenticated;
