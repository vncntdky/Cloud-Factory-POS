-- Per-batch plan: batch_plan() (M2). Owner: package P1 (see the build design).
--
-- Restock → Next batch. Until Batch 7 has sold out the shop plans one batch at a time (owner, 30 Nov), with the
-- consultant's rule (analysis/risk-and-opportunity.md, Page 3) and its range per batch (analysis/batch-order-range.md,
-- the build's RANGE.md: a Minimum, a Maximum and the suggestion between them):
--  1a Pods' steady pace: μ = pods sold over the earlier batches' lives (arrival → last pod sold before the next batch
--     came) ÷ those lives, each life at least 1 day (as the no-history guess: pods that all sold within minutes of coming
--     in would otherwise make the pace millions a day). Buyers who waited W = least(the empty time just before this
--     batch × μ, pods sold in its first burst: from the first sale after it came while each next sale is under 60
--     minutes later). Pace = (pods sold since it came − W + 7μ) ÷ (days on the shelf + 7), the days ending now or when
--     pods ran out. No earlier batch: pods sold ÷ days (at least 1), a starting guess.
--  1b Devices' steady pace: devices sold after the first burst, leaned on the shop's new buyers a day (first purchase
--     by buyer key) during the previous batch's life ν: (x + 7ν) ÷ (t + 7), t from the burst's end to now or to when
--     devices ran out.
--  2  Delivery L = (Σ order → arrival days of the last 10 batches with both days + 7) ÷ (n + 1), at least 1;
--     spread σ = √((Σ(d − L)² + 2(L/4)²) ÷ (n + 1)), at least 0.25; triangle L − 2 (at least 0.5), L, L + 3.
--  3  Rhythm R = mean days between order days (the arrival day when there is none), kept between 7 and 30 (7 with one).
--  4  The range (batch_range_at, RANGE.md R1-R12), for the batch ordered at t_o = greatest(now, the order-by) that
--     arrives about a = t_o + L, from the plan's own inputs:
--     - left at a: pods' buyers wait (what is short at a is buyers waiting); devices' buyers don't (lost sales: the
--       devices on the shelf and on the way are followed batch by batch to a);
--     - need per kind = pace × R + buyers waiting (pods) + 1.645 × √((L + R) × pace × lump + pace² × σ²) − left at a,
--       lump = Σq² ÷ Σq over sale lines of that kind; the need is a box, each kind rounded up;
--     - Minimum = the bridge to a batch ordered max(7 days, L) later: pace × max(7, L) + waiting − left, rounded up per
--       kind, raised to the fee floor (the fewest pieces whose fees stay within a tenth of their profit) if under it;
--     - Maximum = the need box, at most 30 days of sales, never below the Minimum.
--  5  Money cap = P20 of the fund on pick-up (fund_odds; the shelf now; the pick-up counted from t_o; with a batch on the
--     way, after what the batches on the way still owe).
--  6  The suggestion = the order: the most pieces T along the range's path (up to the Minimum in its shape, then each
--     kind from its Minimum towards its Maximum, one piece at a time) whose goods at the current cost per piece + fees(T)
--     fit the cap (halving), then down from there until the flavour list's own costs fit too. Below the Minimum is
--     "short". fees(T) = the batch fees' line against pieces (2 or more batches), else the last batch's fees.
--  7  Flavours: by speed (sold since the batch came + 7 × the line's average) ÷ (days on the shelf + 7); target =
--     share × (pods + on hand) − on hand, at least 0, scaled to the pods; largest remainder, a tie to the flavour that
--     sold sooner. Devices the same way. Only the current batch's products (other lines are left to the owner).
--  8  Order-by: pods run out at the steady pace (pieces on the way counted from their arrival) − L. With batches on
--     the way the plan is for the batch after them: order-by = now + (pods on hand + on the way) ÷ pace − L.
--     The batch after this one: by the suggestion's next order-by, never before t_o.
--  9  Switch to the pace rule once 7 batches have sold out, 5 deliveries were measured, 4 real order-to-order gaps
--     exist and t95(n − 1) × CV(batch paces) ÷ √n ≤ 25%.

-- Sale lines as they stood at p_at (internal): completed sales entered by then (or voided only later).
create function public.plan_sale_lines_at(p_at timestamptz)
returns table (sale_id uuid, at timestamptz, product_id uuid, kind text, qty int)
language sql stable set search_path = ''
as $$
  select s.id, s.created_at, i.product_id, public.product_kind(p.category_id), i.quantity
    from public.sales s
    join public.sale_items i on i.sale_id = s.id
    join public.products p on p.id = i.product_id
   where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at)
$$;

-- Split p_n pieces of one kind across the current batch's active products of that kind (internal), step 7.
create function public.plan_split_at(p_at timestamptz, p_batch uuid, p_arrived timestamptz, p_kind text, p_n int)
returns table (product_id uuid, product text, line text, qty int, on_hand int, unit_cost_cents int)
language sql stable set search_path = ''
as $$
  with g0 as (
    select p.id, btrim(p.name) || coalesce(' · ' || nullif(btrim(p.variant), ''), '') as product,
           coalesce(c.name, nullif(btrim(p.brand), ''), btrim(p.name)) as line, pc.cost_cents,
           greatest(0, coalesce((select sum(m.delta) from public.stock_movements m
                                  where m.product_id = p.id and m.created_at <= p_at), 0))::int as on_hand
      from public.products p
      left join public.categories c on c.id = p.category_id
      left join public.product_costs pc on pc.product_id = p.id
     where p.active and public.product_kind(p.category_id) = p_kind
       and exists (select 1 from public.stock_movements m
                    where m.batch_id = p_batch and m.product_id = p.id and m.kind in ('opening', 'restock')
                      and m.delta > 0 and m.created_at <= p_at)
  ),
  sold as (select l.product_id, sum(l.qty) as sold, max(l.at) as last_at
             from public.plan_sale_lines_at(p_at) l where l.at >= p_arrived group by l.product_id),
  -- when each product last ran out since the batch came (for those with nothing on the shelf)
  outs as (select z.product_id, max(z.created_at) as out_at
             from (select m.product_id, m.created_at, m.delta,
                          sum(m.delta) over (partition by m.product_id order by m.created_at, m.id) as lvl
                     from public.stock_movements m
                    where m.created_at <= p_at and m.product_id in (select g0.id from g0)) z
            where z.created_at >= p_arrived and z.lvl <= 0 and z.lvl - z.delta > 0
            group by z.product_id),
  g as (select g0.*, coalesce(s.sold, 0)::numeric as sold, s.last_at,
               greatest(0, extract(epoch from (case when g0.on_hand <= 0 then coalesce(o.out_at, s.last_at, p_at)
                                                    else p_at end) - p_arrived) / 86400)::numeric as days_on
          from g0 left join sold s on s.product_id = g0.id left join outs o on o.product_id = g0.id),
  r as (select g.line, sum(g.sold) / nullif(sum(g.days_on), 0) as rbar from g group by g.line),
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

-- Pods in T pieces along the range's path (internal), RANGE.md R9: up to the Minimum in the Minimum's shape (pods
-- first: the buyers who wait are pod buyers), above it from each kind's Minimum towards its Maximum. Each step adds one
-- piece of one kind, so T_min gives the Minimum and T_max the Maximum. Devices = T − pods.
create function public.batch_range_pods(p_t bigint, p_min_p bigint, p_min_d bigint, p_max_p bigint, p_max_d bigint)
returns bigint
language sql immutable set search_path = ''
as $$
  select case when p_t <= p_min_p + p_min_d then
                case when p_min_p + p_min_d > 0 then round(p_t::numeric * p_min_p / (p_min_p + p_min_d))::bigint else 0 end
              when p_max_p + p_max_d = p_min_p + p_min_d then p_min_p
              else p_min_p + round((p_t - p_min_p - p_min_d)::numeric * (p_max_p - p_min_p)
                                   / (p_max_p + p_max_d - p_min_p - p_min_d))::bigint end
$$;

-- The range's bounds (internal, pure: every input in p), RANGE.md R1-R8. Days count from p.at. p:
--   at                       the plan's moment (now)
--   order_at                 t_o: when this batch is ordered (greatest(now, the order-by); default at)
--   pace_pods, pace_devices  the steady paces a day (λ)
--   lead_days, lead_sd       the delivery L and its spread σ; rhythm_days R
--   lump_pods, lump_devices  Σq² ÷ Σq of the sale lines (default 1)
--   on_pods, on_devices      on the shelf now
--   on_the_way               [{pods, devices, due_at}] (a missing due_at counts as at + L)
--   unit_pod_cents, unit_device_cents    the cost a piece now; price_pod_cents, price_device_cents  the list price (both
--                            weighted by the pieces the current batch brought)
--   fee_fixed_cents, fee_per_piece_cents the batch fees' line
-- Returns the unrounded parts: the arrival, buyers waiting and what is left there, the spares, the need and its box (and
-- the box's cost), the bridge, 30 days of sales, the fee floor, and the Minimum and Maximum per kind.
create function public.batch_range_bounds(p jsonb)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c_z      constant numeric := 1.645;      -- spare stock: enough 19 times in 20
  c_gap    constant numeric := 7;          -- [A1] the next batch no sooner than a week after this one, nor before it arrives
  c_shelf  constant numeric := 30;         -- [A2] no kind holds more than 30 days of its steady pace
  c_share  constant numeric := 0.10;       -- [A3] fees at most a tenth of the profit of the pieces they bring
  c_eps    constant numeric := 0.000000001;
  c_day    constant interval := interval '1 second' * 86400;
  v_at     timestamptz := (p ->> 'at')::timestamptz;
  v_lp     numeric := greatest(0, coalesce((p ->> 'pace_pods')::numeric, 0));
  v_ld     numeric := greatest(0, coalesce((p ->> 'pace_devices')::numeric, 0));
  v_L      numeric := greatest(0, coalesce((p ->> 'lead_days')::numeric, 7));
  v_sig    numeric := greatest(0, coalesce((p ->> 'lead_sd')::numeric, 0));
  v_R      numeric := greatest(0, coalesce((p ->> 'rhythm_days')::numeric, 7));
  v_lump_p numeric := coalesce((p ->> 'lump_pods')::numeric, 1);
  v_lump_d numeric := coalesce((p ->> 'lump_devices')::numeric, 1);
  v_on_p   numeric := greatest(0, coalesce((p ->> 'on_pods')::numeric, 0));
  v_on_d   numeric := greatest(0, coalesce((p ->> 'on_devices')::numeric, 0));
  v_up     numeric := coalesce((p ->> 'unit_pod_cents')::numeric, 0);
  v_ud     numeric := coalesce((p ->> 'unit_device_cents')::numeric, 0);
  v_pp     numeric := coalesce((p ->> 'price_pod_cents')::numeric, 0);
  v_pd     numeric := coalesce((p ->> 'price_device_cents')::numeric, 0);
  v_fa     numeric := coalesce((p ->> 'fee_fixed_cents')::numeric, 0);
  v_fb     numeric := coalesce((p ->> 'fee_per_piece_cents')::numeric, 0);
  v_o      numeric;
  v_a      numeric;
  v_otw_p  numeric;
  v_net_p  numeric;
  v_wait_p numeric;
  v_left_p numeric;
  v_lvl    numeric;
  v_prev   numeric := 0;
  v_left_d numeric;
  v_sp_p   numeric;
  v_sp_d   numeric;
  v_need_p numeric;
  v_need_d numeric;
  v_n_p    bigint;
  v_n_d    bigint;
  v_gap    numeric;
  v_br_p   numeric;
  v_br_d   numeric;
  v_min_p  bigint;
  v_min_d  bigint;
  v_margin numeric;
  v_floor  bigint;
  v_e      bigint;
  v_add    bigint;
  v_sh_p   numeric;
  v_sh_d   numeric;
  v_max_p  bigint;
  v_max_d  bigint;
  v_goods  numeric;
  v_fees   numeric;
  r        record;
begin
  if v_at is null then
    raise exception 'The range needs the moment it is worked out at (at).' using errcode = '22023';
  end if;
  -- R1: the order moment and the expected arrival, in days from now
  v_o := greatest(0, extract(epoch from coalesce((p ->> 'order_at')::timestamptz, v_at) - v_at) / 86400);
  v_a := v_o + v_L;

  -- R2: pods at the arrival; their buyers wait [A4], so what is short there is buyers waiting
  select coalesce(sum(coalesce((e ->> 'pods')::numeric, 0)), 0) into v_otw_p
    from jsonb_array_elements(coalesce(p -> 'on_the_way', '[]'::jsonb)) e
   where greatest(0, extract(epoch from coalesce((e ->> 'due_at')::timestamptz, v_at + v_L::float8 * c_day) - v_at) / 86400) <= v_a;
  v_net_p := v_on_p + v_otw_p - v_lp * v_a;
  v_wait_p := greatest(0, -v_net_p);
  v_left_p := greatest(0, v_net_p);

  -- R3: devices at the arrival; their buyers don't wait (lost sales), so the shelf is followed batch by batch
  v_lvl := v_on_d;
  for r in select greatest(0, extract(epoch from coalesce((e ->> 'due_at')::timestamptz, v_at + v_L::float8 * c_day) - v_at) / 86400) as due,
                  coalesce((e ->> 'devices')::numeric, 0) as devs
             from jsonb_array_elements(coalesce(p -> 'on_the_way', '[]'::jsonb)) e
            order by 1 loop
    exit when r.due > v_a;
    v_lvl := greatest(0, v_lvl - v_ld * (r.due - v_prev)) + r.devs;
    v_prev := r.due;
  end loop;
  v_left_d := greatest(0, v_lvl - v_ld * (v_a - v_prev));

  -- R4, R5: the need, and its box (each kind rounded up)
  v_sp_p := c_z * sqrt((v_L + v_R) * v_lp * v_lump_p + v_lp * v_lp * v_sig * v_sig);
  v_sp_d := c_z * sqrt((v_L + v_R) * v_ld * v_lump_d + v_ld * v_ld * v_sig * v_sig);
  v_need_p := greatest(0, v_lp * v_R + v_wait_p + v_sp_p - v_left_p);
  v_need_d := greatest(0, v_ld * v_R + v_sp_d - v_left_d);
  v_n_p := ceil(v_need_p - c_eps)::bigint;
  v_n_d := ceil(v_need_d - c_eps)::bigint;

  -- R6: the Minimum: the bridge to a batch ordered max(7 days, L) later, no spare
  v_gap := greatest(c_gap, v_L);
  v_br_p := greatest(0, v_lp * v_gap + v_wait_p - v_left_p);
  v_br_d := greatest(0, v_ld * v_gap - v_left_d);
  v_min_p := ceil(v_br_p - c_eps)::bigint;
  v_min_d := ceil(v_br_d - c_eps)::bigint;

  -- R7: the fee floor (no floor when the profit a piece can't pay the fees a piece, or there are no fixed fees); a
  -- floor above the bridge is added in the need's shape
  v_margin := (v_lp * (v_pp - v_up) + v_ld * (v_pd - v_ud)) / nullif(v_lp + v_ld, 0);
  v_floor := case when c_share * v_margin > v_fb and v_fa > 0 then ceil(v_fa / (c_share * v_margin - v_fb) - c_eps)::bigint end;
  if coalesce(v_floor, 0) > v_min_p + v_min_d then
    v_e := v_floor - (v_min_p + v_min_d);
    v_add := coalesce(round(v_e * v_need_p / nullif(v_need_p + v_need_d, 0))::bigint, v_e);
    v_min_p := v_min_p + v_add;
    v_min_d := v_min_d + v_e - v_add;
  end if;

  -- R8: the Maximum: the need box, at most 30 days of sales, never below the Minimum
  v_sh_p := c_shelf * v_lp + v_wait_p - v_left_p;
  v_sh_d := c_shelf * v_ld - v_left_d;
  v_max_p := greatest(v_min_p, least(v_n_p, ceil(v_sh_p - c_eps)::bigint));
  v_max_d := greatest(v_min_d, least(v_n_d, ceil(v_sh_d - c_eps)::bigint));

  -- the need box's cost (batch_plan's need)
  v_goods := round(v_n_p * v_up + v_n_d * v_ud);
  v_fees := case when v_n_p + v_n_d > 0 then round(greatest(0, v_fa + v_fb * (v_n_p + v_n_d))) else 0 end;

  return jsonb_build_object(
    'order_days', v_o, 'arrive_days', v_a, 'gap_days', v_gap, 'net_pods', v_net_p, 'waiting_pods', v_wait_p,
    'left_pods', v_left_p, 'left_devices', v_left_d, 'spare_pods', v_sp_p, 'spare_devices', v_sp_d,
    'need_pods', v_need_p, 'need_devices', v_need_d, 'box_pods', v_n_p, 'box_devices', v_n_d,
    'box_goods_cents', v_goods, 'box_fees_cents', v_fees, 'box_cost_cents', v_goods + v_fees,
    'bridge_pods', v_br_p, 'bridge_devices', v_br_d, 'shelf_pods', v_sh_p, 'shelf_devices', v_sh_d,
    'margin_cents', v_margin, 'fee_floor', v_floor,
    'min_pods', v_min_p, 'min_devices', v_min_d, 'max_pods', v_max_p, 'max_devices', v_max_d);
end;
$$;

-- The range of one per-batch restock (internal, pure: every input in p), RANGE.md R1-R12. Returns BatchRange
-- (lib/batch-plan.ts). p: the inputs of batch_range_bounds, and
--   cap_cents                what the fund pays on pick-up 4 times in 5 (greatest(0, P20)); p20_cents, p5_cents
--   mix_v, mix_w             the fund on pick-up as weighted values (fund_odds' mixture), for the owner money's odds
--   devices_out_since        when the devices ran out (shown while none are on the shelf)
--   t_limit                  optional: the most pieces the plan's flavour list allows (its own costs)
-- Minimum = the bridge (and the fee floor); Maximum = the need box (at most 30 days of sales); suggested = the most
-- pieces along the range's path the cap pays (halving: the cost grows with the pieces), never above the Maximum.
create function public.batch_range_at(p jsonb)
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
  v_box    jsonb[] := '{}';
  v_cmin   numeric;
  v_sg_last numeric;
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
  for v_k in 1 .. 3 loop
    v_bp := case v_k when 1 then v_min_p when 2 then v_max_p
                     else public.batch_range_pods(v_tf, v_min_p, v_min_d, v_max_p, v_max_d) end;
    v_bd := case v_k when 1 then v_min_d when 2 then v_max_d else v_tf - v_bp end;
    v_g := round(v_bp * v_up + v_bd * v_ud);
    v_f := case when v_bp + v_bd > 0 then round(greatest(0, v_fa + v_fb * (v_bp + v_bd))) else 0 end;
    v_last := case when v_lp > 0 then greatest(0, (v_bp + v_net_p) / v_lp) end;
    if v_k = 1 then
      v_cmin := v_g + v_f;
    elsif v_k = 3 then
      v_sg_last := v_last;
    end if;
    v_box := v_box || jsonb_build_object(
      'pods', v_bp, 'devices', v_bd, 'pieces', v_bp + v_bd, 'goods_cents', v_g::bigint, 'fees_cents', v_f::bigint,
      'cost_cents', (v_g + v_f)::bigint, 'pods_last_days', round(v_last, 1),
      'next_order_by', v_to + v_last::float8 * c_day);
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
  if v_tf > 0 and v_sg_last < v_L - c_eps then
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

-- The plan at a moment (internal). Returns the BatchPlan of lib/batch-plan.ts.
create function public.batch_plan_at(p_at timestamptz)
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
  v_x        numeric;
  v_last     timestamptz;
  v_life     numeric;
  v_sum_x    numeric := 0;
  v_sum_life numeric := 0;
  v_sold_out int := 0;
  v_paces    numeric[] := '{}';
  v_life_prev numeric;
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
  v_dev_end  timestamptz;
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
  -- ── The batches that have come in by p_at, in the order they came (arrival = first restock) ──
  select coalesce(array_agg(a.batch_id order by a.at, a.batch_no), '{}'), coalesce(array_agg(a.batch_no order by a.at, a.batch_no), '{}'),
         coalesce(array_agg(a.at order by a.at, a.batch_no), '{}')
    into v_arr_id, v_arr_no, v_arr_at
    from (select m.batch_id, b.batch_no, min(m.created_at) as at
            from public.stock_movements m join public.stock_batches b on b.id = m.batch_id
           where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
           group by m.batch_id, b.batch_no) a;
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
    -- ── 1a. Pods: the earlier batches' lives, each at least 1 day ──
    for v_i in 1 .. v_n - 1 loop
      select coalesce(sum(l.qty), 0), max(l.at) into v_x, v_last
        from public.plan_sale_lines_at(p_at) l
       where l.kind = 'pod' and l.at >= v_arr_at[v_i] and l.at < v_arr_at[v_i + 1];
      v_life := greatest(1, extract(epoch from v_last - v_arr_at[v_i]) / 86400);
      if v_x > 0 then
        v_sum_x := v_sum_x + v_x;
        v_sum_life := v_sum_life + v_life;
        v_sold_out := v_sold_out + 1;
        v_paces := v_paces || (v_x / v_life);
        if v_i = v_n - 1 then
          v_life_prev := v_life;
        end if;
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

    -- the first burst: from the first sale after the batch came while each next sale is under 60 minutes later
    with t as (select distinct l.at from public.plan_sale_lines_at(p_at) l where l.at >= v_cur_at),
         g as (select t.at, case when t.at - lag(t.at) over (order by t.at) >= interval '1 hour' then 1 else 0 end as brk from t),
         c as (select g.at, sum(g.brk) over (order by g.at) as grp from g)
    select max(c.at) into v_burst_end from c where c.grp = 0;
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
      select max(z.created_at) into v_dev_end
        from (select m.created_at, m.delta, sum(m.delta) over (order by m.created_at, m.id) as lvl
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.created_at <= p_at and public.product_kind(p.category_id) = 'device') z
       where z.created_at >= v_cur_at and z.lvl <= 0 and z.lvl - z.delta > 0;
      -- since when the shelf has had no device at all (the range's devices_out_since)
      select max(z.created_at) into v_dev_out
        from (select m.created_at, m.delta, sum(m.delta) over (order by m.created_at, m.id) as lvl
                from public.stock_movements m join public.products p on p.id = m.product_id
               where m.created_at <= p_at and public.product_kind(p.category_id) = 'device') z
       where z.lvl <= 0 and z.lvl - z.delta > 0;
    end if;
    v_tdev := greatest(0, extract(epoch from coalesce(v_dev_end, p_at) - coalesce(v_burst_end, v_cur_at)) / 86400);
    if v_life_prev is not null then
      select count(*) into v_i
        from (select min(s.created_at) as first_at
                from public.sales s
               where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at)
                 and nullif(btrim(s.customer_name), '') is not null
               group by lower(regexp_replace(btrim(s.customer_name), '\s+', ' ', 'g'))) f
       where f.first_at >= v_arr_at[v_n - 1] and f.first_at < v_cur_at;
      v_nu := v_i / v_life_prev;
    end if;

    select bool_or(public.product_kind(p.category_id) = 'pod'), bool_or(public.product_kind(p.category_id) = 'device')
      into v_has_pod, v_has_dev
      from public.products p
     where p.active and exists (select 1 from public.stock_movements m where m.batch_id = v_cur and m.product_id = p.id
                                   and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at);
    v_has_pod := coalesce(v_has_pod, false);
    v_has_dev := coalesce(v_has_dev, false);
    v_pace_d := case when not v_has_dev then 0
                     when v_nu is null then v_dev_all / greatest(extract(epoch from coalesce(v_dev_end, p_at) - v_cur_at) / 86400, 1)
                     else (v_dev_x + c_k * v_nu) / (v_tdev + c_k) end;
    if not v_has_pod then
      v_pace_p := 0;
    end if;

    -- cost a piece and list price now, by kind (the current batch's products, weighted by the pieces it brought)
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
     where m.batch_id = v_cur and m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at and p.active;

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
      v_order_by := p_at + ((v_pods_now + v_otw_pods) / v_pace_p - v_L)::float8 * c_day;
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
    if v_both > 0 then
      v_cover := public.fund_odds(v_basis, jsonb_build_object('cost_cents', 0, 'lead', 0, 'lines', v_lines,
                                                              'wait', false, 'cover_cents', v_both));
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
      'waiting_buyers', round(v_W, 2), 'new_buyers_a_day', round(v_nu, 3), 'guess', v_guess),
    'delivery', jsonb_build_object('lead_days', round(v_L, 2), 'lead_sd', round(v_sig, 2), 'lo_days', round(v_lo, 2),
      'hi_days', round(v_hi, 2), 'measured', v_nmeas, 'guess', v_nmeas = 0, 'rhythm_days', round(v_R, 2)),
    'on_hand', jsonb_build_object('pods', v_pods_now::int, 'devices', v_devs_now::int),
    'on_the_way', v_otw,
    'empty_at', v_empty_at,
    'target', jsonb_build_object('batch_no', v_max_no + 1, 'order_by', v_order_by, 'order_by_status', v_status,
      'arrives_about', case when v_order_by is not null then greatest(v_order_by, p_at) + v_L::float8 * c_day end),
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

-- The plan now (owners and managers).
create function public.batch_plan()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.batch_plan_at(now());
end;
$$;

revoke all on function public.plan_sale_lines_at(timestamptz) from public, anon, authenticated;
revoke all on function public.plan_split_at(timestamptz, uuid, timestamptz, text, int) from public, anon, authenticated;
revoke all on function public.batch_range_pods(bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated;
revoke all on function public.batch_range_bounds(jsonb) from public, anon, authenticated;
revoke all on function public.batch_range_at(jsonb) from public, anon, authenticated;
revoke all on function public.batch_plan_at(timestamptz) from public, anon, authenticated;
revoke all on function public.batch_plan() from public, anon;
grant execute on function public.batch_plan() to authenticated;
