-- Home (25 Dec 2026): one payout figure, the to-do lines and the first page's own numbers. The owner asked for a key
-- dashboard; Home opens on what to do, the money, the next batch, this batch and the month (analysis/key-dashboard.md).
-- Builds on 20261225030000_order_by_spare.sql (the order-by day with its spare, the money odds over three weeks).
--
-- * risk_at (Risks, Home and the Weekly review read risk_report):
--   - payout: "Can we take money out?" had three answers (Safe to distribute, the suggested payout, "Hold payouts"). Now one,
--     Can pay out (can_pay_out_cents) = the lower of profit kept and cash − tax not paid yet − owed to suppliers − the next
--     batch; 0 while the owner is owed. The next batch (kept_for_batch_cents) = the most of what the owners set aside, its
--     Suggested and its Minimum (the batch reserve_for names). It is the order of money of 8 Dec with the reserve filled in
--     as SOP 14 says. Whole pesos (the batch rounded up, the figure down), so every page shows the same one. owner_cents and
--     manager_cents split it by the setting, as a payout does; why says what makes it 0: owner_owed, no_profit, no_cash,
--     bills (tax_cents and suppliers_cents take it all) or next_batch. suggested_cents and hold_cents repeat the two
--     figures and status.suggested is empty. safe_cents, what release_profits allows, does not change.
--   - next_batch: pods and devices, the order-by day with its status, the pods to order at and the pods left, or the day a
--     batch on the way is due and the days it is late. The plan's cost in whole pesos, rounded up, as its card shows it.
--   - to_do: Home's lines, already in order. Each takes a status worked out above it; no second rule.
--   - the empty shelf (R1 and "If ordered today") takes the order-by day's odds: the pods may sell faster and the batch may
--     come later than usual. It counted the average pace, so with 20 pods left Home said to order today and Risks said
--     On track, ₱0. if_ordered_now's empty_days and cents stay the average case (target.average_by).
--   It takes in risk_at_base, its body until now (30 Nov) under the wrapper of 8 Dec; risk_at_base goes.
-- * home_today(): the part of Risk that Home opens on (to do, payout, the next batch), without what only Risks shows. The same
--   function (risk_at) and the same answers in about half the time, because Home opens many times a day.
-- * home_report(): what no other report returns (sold today and yesterday, what buyers should pay within 7 days, this batch
--   against the earlier ones at the same age), with the cash by place and the month's six figures as the Weekly review and
--   Empty shelves give them. Owners and managers; no buyer's name.
-- * collectibles(): each sale's days and whether it is late or very late, by the rule Risk uses. All staff, as before.
-- * set_tax_rate(): 0% is an answer too. Saving it settles the tax risk (R3), so Home stops asking to confirm the rate.
-- * five messages name the pages as they are called now (Words only, at the end).
-- risk_at and collectibles are copies of their latest versions with the changes marked "(25 Dec)" ("(8 Dec)" where the
-- wrapper's came in).

-- ───────── Risk as of a moment ─────────
-- Returns the RiskReport of lib/risk.ts. p_home: only what Home shows from it (to do, payout, the next batch, and the
-- credit, stock and tax they come from), without the money questions only Risks and the Weekly review ask (days to wait,
-- the what-ifs) and the register: Home opens in about half the time. What it returns is the same as the whole report's.
drop function public.risk_at(timestamptz);
create function public.risk_at(p_at timestamptz, p_home boolean default false)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c_day      constant interval := interval '1 second' * 86400;
  c_tax_bp   constant numeric := 300;     -- the percentage tax the accountant may confirm (3%)
  v_today    date := (p_at at time zone 'Asia/Manila')::date;
  v_plan     jsonb;
  v_ranged   boolean;                     -- (25 Dec) the plan has a range: there is something to order
  v_credit   jsonb;
  v_edx      numeric;                     -- ₱ an empty day (centavos, unrounded), null while it can't be told
  v_eday     numeric;                     -- the same to the centavo
  v_ed       numeric;                     -- the same, 0 while unknown
  v_L        float8;
  v_lo       float8;
  v_hi       float8;
  v_pace_p   numeric;
  v_pace_d   numeric;
  v_pods     numeric;
  v_devs     numeric;
  v_price_p  numeric;
  v_price_d  numeric;
  v_lines    jsonb;
  v_basis    jsonb;
  v_slow     jsonb;
  v_fund0    numeric;
  v_run      numeric;
  v_tot      jsonb;
  v_first    date;
  v_open     int;
  -- the next batch to pay for
  v_owing    jsonb;
  v_src      text;
  v_nb_no    int;
  v_cost     numeric;
  v_start    timestamptz := p_at;
  v_s        float8;
  v_nlo      float8;
  v_nL       float8;
  v_nhi      float8;
  v_q        jsonb;
  v_pick     jsonb;
  v_ord      jsonb;
  v_fast     jsonb;
  v_slowr    jsonb;
  v_short    numeric := 0;
  v_wait_o   numeric;
  v_wait_oc  numeric;
  v_wait_c   numeric := 0;
  v_nb       jsonb := 'null';
  -- stock
  v_first_otw jsonb;
  v_om       timestamptz;
  v_e        timestamptz;
  v_arr_at   timestamptz;
  v_alo      float8;
  v_aL       float8;
  v_ahi      float8;
  v_swing    float8;                      -- (25 Dec) the plan's swing and the days behind it
  v_seen     int;
  v_r1_p     numeric := 0;                -- (25 Dec) the pods run out first; the empty days, on average
  v_r1_days  numeric := 0;
  v_order_by timestamptz;
  v_avg_by   timestamptz;                 -- (25 Dec) the order-by without a spare
  v_ion      jsonb := 'null';
  v_stock    jsonb;
  -- payout
  v_lim      jsonb;                       -- (8 Dec) the order of money (payout_limits)
  v_kept     numeric;
  v_month    numeric;
  v_hold     numeric;                     -- (25 Dec) kept for the next batch, what can be paid out, the manager's part of it
  v_can      numeric;
  v_manager  numeric;
  v_rel_c    numeric;
  v_rel_on   date;
  v_d1       numeric;
  v_last_rel jsonb := 'null';
  v_rfor     jsonb;                       -- the batch the reserve is for (the plan's), null while the plan has no range
  v_payout   jsonb;
  -- concentration and tax
  v_conc     jsonb;
  v_rate     int;
  v_net      numeric;
  v_net30    numeric;
  v_tax3     numeric;
  v_tax3m    numeric;
  v_r3       record;
  v_r5       record;
  v_r6       record;
  v_confirm  boolean;
  v_taxj     jsonb;
  -- the register
  v_r4_p     float8 := 0;
  v_r4_days  float8 := 0;
  v_owed     numeric;
  v_bad      numeric;
  v_reg      jsonb;
  v_total    numeric;
  v_review   jsonb;
  v_to_do    jsonb;                       -- (25 Dec)
begin
  v_plan := public.batch_plan_at(p_at, false);
  v_ranged := jsonb_typeof(v_plan -> 'range') = 'object';
  v_credit := public.collection_stats_at(p_at);
  select r.open_rate * r.gp_per_pc_cents into v_edx from public.shelf_rates_core(p_at, v_today) r;
  v_eday := round(v_edx);
  v_ed := coalesce(greatest(v_eday, 0), 0);

  v_L := (v_plan -> 'delivery' ->> 'lead_days')::float8;
  v_lo := (v_plan -> 'delivery' ->> 'lo_days')::float8;
  v_hi := (v_plan -> 'delivery' ->> 'hi_days')::float8;
  v_pace_p := coalesce((v_plan -> 'pace' ->> 'pods')::numeric, 0);
  v_pace_d := coalesce((v_plan -> 'pace' ->> 'devices')::numeric, 0);
  v_pods := coalesce((v_plan -> 'on_hand' ->> 'pods')::numeric, 0);
  v_devs := coalesce((v_plan -> 'on_hand' ->> 'devices')::numeric, 0);

  -- The shelf's own sales by pick-up: the pods and devices on the shelf at their steady pace and average price (as the plan)
  select sum(greatest(0, x.lv) * x.price) filter (where x.k = 'pod') / nullif(sum(greatest(0, x.lv)) filter (where x.k = 'pod'), 0),
         sum(greatest(0, x.lv) * x.price) filter (where x.k = 'device') / nullif(sum(greatest(0, x.lv)) filter (where x.k = 'device'), 0)
    into v_price_p, v_price_d
    from (select public.product_kind(p.category_id) as k, p.price_cents as price,
                 coalesce((select sum(m.delta) from public.stock_movements m
                            where m.product_id = p.id and m.created_at <= p_at), 0) as lv
            from public.products p) x;
  v_lines := jsonb_build_array(
    jsonb_build_object('pieces', v_pods, 'pace', v_pace_p, 'price_cents', coalesce(v_price_p, 0)),
    jsonb_build_object('pieces', v_devs, 'pace', v_pace_d, 'price_cents', coalesce(v_price_d, 0)));

  -- One Finance run for every money question; the slow-collections basis stretches its days to collect by 1.5
  v_basis := public.money_basis_at(p_at, 1);
  v_slow := v_basis || jsonb_build_object('pool', to_jsonb(array(
              select ceil(x::numeric * 1.5)::int from jsonb_array_elements_text(v_basis -> 'pool') x order by 1)));
  v_fund0 := round((v_basis ->> 'fund0')::numeric);
  v_run := coalesce((v_basis ->> 'run_day')::numeric, 0);
  v_tot := public.finance_derive(public.finance_totals(v_today));
  select min(s.business_date) into v_first from public.sales s where s.created_at <= p_at;
  v_open := greatest(1, v_today - coalesce(least(v_first, v_today), v_today) + 1);

  -- ───────── B. The next batch to pay for ─────────
  -- The oldest batch on the way that still owes (its pick-up counts from its order moment); else the plan's next order,
  -- its pick-up counted from the plan's order moment (its order-by, or now once that has passed), as batch_plan_at sizes
  -- it, whether or not a batch is on the way. A plan the fund can't pay any piece of still has a next batch: the one the
  -- shop needs.
  select e into v_owing
    from jsonb_array_elements(v_plan -> 'on_the_way') e
   where (e ->> 'owed_cents')::numeric > 0
   order by (e ->> 'ordered_on')::date, (e ->> 'batch_no')::int limit 1;
  if v_owing is not null then
    v_src := 'on_the_way';
    v_nb_no := (v_owing ->> 'batch_no')::int;
    v_cost := (v_owing ->> 'owed_cents')::numeric;
    select case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end
      into v_om from public.stock_batches b where b.id = (v_owing ->> 'batch_id')::uuid;
    v_s := greatest(0, extract(epoch from p_at - coalesce(v_om, p_at)) / 86400);
    v_nlo := greatest(0, v_lo - v_s);
    v_nL := greatest(0, v_L - v_s);
    v_nhi := v_hi - least(v_s, v_L);   -- (25 Dec) past its usual delivery, up to 3 more days, as for the shelf (R1)
  elsif v_plan -> 'current_batch' <> 'null'::jsonb then
    v_src := 'plan';
    v_nb_no := (v_plan -> 'target' ->> 'batch_no')::int;
    -- (25 Dec) in whole pesos, rounded up: the amount Next batch and Money show for it
    v_cost := ceil(case when (v_plan -> 'order' ->> 'pieces')::int > 0 then (v_plan -> 'order' ->> 'cost_cents')::numeric
                        when (v_plan -> 'need' ->> 'pieces')::numeric > 0 then (v_plan -> 'need' ->> 'cost_cents')::numeric end / 100) * 100;
    v_start := greatest(p_at, coalesce((v_plan -> 'target' ->> 'order_by')::timestamptz, p_at));
    v_nlo := v_lo;
    v_nL := v_L;
    v_nhi := v_hi;
  end if;

  if v_src is not null and v_cost is not null then
    v_short := greatest(0, v_cost - v_fund0);
    v_q := jsonb_build_object('cost_cents', v_cost, 'due_first_cents', 0, 'lead_lo', v_nlo, 'lead', v_nL, 'lead_hi', v_nhi,
                              'start', v_start, 'lines', v_lines);
    -- B2-B4: paid on pick-up
    v_pick := public.fund_odds(v_basis, v_q || jsonb_build_object('wait', not p_home));
    -- pesos from the unrounded days (wait_exact); the report shows the days to 2 decimals
    v_wait_c := round(coalesce((v_pick ->> 'wait_exact')::numeric, 0) * v_ed);
    -- B1: paid at order, how long until the fund has it without a top-up (the till sales of the shelf left out)
    if v_short > 0 and not p_home then
      v_ord := public.fund_odds(v_basis, jsonb_build_object('cost_cents', v_cost, 'lead_lo', 0, 'lead', 0, 'lead_hi', 0,
                                                            'lines', v_lines, 'with_new_sales', false, 'wait', true));
      v_wait_o := (v_ord ->> 'wait_days')::numeric;
      v_wait_oc := round(coalesce((v_ord ->> 'wait_exact')::numeric, 0) * v_ed);
    else
      v_wait_o := 0;
      v_wait_oc := 0;
    end if;
    -- B5: a fixed delivery at the fastest days; buyers paying 1.5 times slower
    if not p_home then
      v_fast := public.fund_odds(v_basis, v_q || jsonb_build_object('lead_lo', v_nlo, 'lead', v_nlo, 'lead_hi', v_nlo, 'wait', false));
      v_slowr := public.fund_odds(v_slow, v_q || jsonb_build_object('wait', false));
    end if;
    v_nb := jsonb_build_object(
      'source', v_src, 'batch_no', v_nb_no, 'cost_cents', v_cost::bigint, 'fund_now_cents', v_fund0::bigint,
      'short_at_order_cents', v_short::bigint, 'wait_days_at_order', v_wait_o, 'wait_cost_at_order_cents', v_wait_oc::bigint,
      'terms', 'unknown',
      -- (25 Dec) the pieces cost_cents is for. The plan's batch: by when to order it, and the pods to order at against the
      -- pods left (only while nothing is on the way: those pods count too). A batch on the way: when it is due, and how
      -- many whole days late it is
      'pods', case when v_owing is not null then v_owing -> 'pods'
                   when (v_plan -> 'order' ->> 'pieces')::int > 0 then v_plan -> 'order' -> 'pods' else v_plan -> 'need' -> 'pods' end,
      'devices', case when v_owing is not null then v_owing -> 'devices'
                      when (v_plan -> 'order' ->> 'pieces')::int > 0 then v_plan -> 'order' -> 'devices' else v_plan -> 'need' -> 'devices' end,
      'order_by', case when v_src = 'plan' and v_ranged then v_plan -> 'target' -> 'order_by' end,
      'order_by_status', case when v_src = 'plan' and v_ranged then v_plan -> 'target' -> 'order_by_status' end,
      'order_at_pods', case when v_ranged and v_plan -> 'on_the_way' = '[]'::jsonb then v_plan -> 'target' -> 'order_at_pods' end,
      'pods_left', case when v_ranged and v_plan -> 'on_the_way' = '[]'::jsonb then v_pods::int end,
      'expected_on', ((v_owing ->> 'due_at')::timestamptz at time zone 'Asia/Manila')::date,
      'days_late', floor((v_owing ->> 'days_past_due')::numeric)::int,
      -- every batch on the way still to pay: a payout waits for them all
      'to_pay', (select jsonb_agg((e ->> 'batch_no')::int order by (e ->> 'batch_no')::int)
                   from jsonb_array_elements(v_plan -> 'on_the_way') e where (e ->> 'owed_cents')::numeric > 0),
      'pickup', jsonb_build_object('from', v_pick -> 'pickup_from', 'to', v_pick -> 'pickup_to',
        'mean_cents', v_pick -> 'mean_cents', 'p5_cents', v_pick -> 'p5_cents', 'p20_cents', v_pick -> 'p20_cents',
        'p50_cents', v_pick -> 'p50_cents', 'p_short', v_pick -> 'p_short', 'e_short_cents', v_pick -> 'e_short_cents',
        'wait_days', coalesce((v_pick ->> 'wait_days')::numeric, 0), 'wait_cost_cents', v_wait_c::bigint),
      'what_if', jsonb_build_object('fast_delivery_p_short', v_fast -> 'p_short', 'slow_collections_p_short', v_slowr -> 'p_short'),
      -- B1 amber while the supplier's terms are unknown (red once they are known to be at order); B2 green under 10%,
      -- amber to 30%, red over; B4 amber from ₱100, red from ₱ an empty day
      'status', jsonb_build_object(
        'at_order', case when v_short > 0 then 'amber' else 'green' end,
        'pickup', case when (v_pick ->> 'p_short')::numeric > 0.30 then 'red'
                       when (v_pick ->> 'p_short')::numeric >= 0.10 then 'amber' else 'green' end,
        'wait', case when v_eday > 0 and v_wait_c >= v_eday then 'red' when v_wait_c >= 10000 then 'amber' else 'green' end));
  else
    v_cost := null;
  end if;

  -- ───────── D. Stock ─────────
  -- R1's arrival: the first batch on the way that brings pods (its delivery triangle counted from its order moment, less
  -- the days already gone), else a batch ordered now. The shelf empties when the pods on it run out at the steady pace.
  -- (25 Dec) with pods: one that brings only devices doesn't fill the shelf the pods leave empty
  select e into v_first_otw from jsonb_array_elements(v_plan -> 'on_the_way') with ordinality t(e, o)
   where (e ->> 'pods')::numeric > 0 order by o limit 1;
  if v_first_otw is not null then
    select case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end
      into v_om from public.stock_batches b where b.id = (v_first_otw ->> 'batch_id')::uuid;
    v_s := greatest(0, extract(epoch from p_at - coalesce(v_om, p_at)) / 86400);
    v_alo := greatest(0, v_lo - v_s);
    v_aL := greatest(0, v_L - v_s);
    -- (25 Dec) past its usual delivery the days still to wait stay as on that day (up to 3 more, 1 on average); before, they
    -- went to none, so with no pods left the later the batch got the safer it read
    v_ahi := v_hi - least(v_s, v_L);
    v_arr_at := greatest(p_at, coalesce((v_first_otw ->> 'due_at')::timestamptz, p_at + v_aL * c_day));
    -- the plan's empty moment when the shelf runs out before that batch is due, else when the pods on it would
    if v_pace_p > 0 then
      v_e := case when (v_plan ->> 'empty_at')::timestamptz <= v_arr_at then (v_plan ->> 'empty_at')::timestamptz
                  else p_at + (v_pods / v_pace_p)::float8 * c_day end;
    end if;
  else
    v_alo := v_lo;
    v_aL := v_L;
    v_ahi := v_hi;
    v_arr_at := p_at + v_L * c_day;
    v_e := (v_plan ->> 'empty_at')::timestamptz;
  end if;
  v_swing := (v_plan -> 'pace' ->> 'swing')::float8;
  v_seen := (v_plan -> 'pace' ->> 'days_seen')::int;
  if v_e is not null and v_pace_p > 0 and not p_home then
    -- (25 Dec) the odds of the order-by day; with nothing on the way, the plan's own out_first_now
    v_r1_p := case when v_first_otw is null then coalesce((v_plan -> 'target' ->> 'out_first_now')::numeric, 0)
                   else public.pods_out_first(v_pods, 0, v_pace_p::float8, v_swing, v_seen, v_alo, v_aL, v_ahi) end;
    v_r1_days := public.pods_empty_days(v_pods, v_pace_p::float8, v_swing, v_seen, v_alo, v_aL, v_ahi);
  end if;

  v_order_by := (v_plan -> 'target' ->> 'order_by')::timestamptz;
  v_avg_by := (v_plan -> 'target' ->> 'average_by')::timestamptz;
  if v_avg_by is not null then
    -- ordered now, the next batch comes after L, and the pods on the shelf and on the way run out at average_by + L on
    -- average. spread_*: over the order-by day's odds (25 Dec; before, only over the delivery's)
    v_ion := jsonb_build_object(
      'empty_days', round(greatest(0, extract(epoch from p_at - v_avg_by) / 86400)::numeric, 2),
      'cents', round(greatest(0, extract(epoch from p_at - v_avg_by) / 86400)::numeric * v_ed)::bigint)
      || (select jsonb_build_object('spread_empty_days', round(x.d, 2), 'spread_cents', round(x.d * v_ed)::bigint)
            from (select public.pods_empty_days(
                           v_pods + (select coalesce(sum((e ->> 'pods')::numeric), 0) from jsonb_array_elements(v_plan -> 'on_the_way') e),
                           v_pace_p::float8, v_swing, v_seen, v_lo, v_L, v_hi)::numeric as d) x);
  end if;
  v_stock := jsonb_build_object(
    'pods_on_hand', v_pods::int,
    'pace', case when v_pace_p > 0 then v_pace_p end,
    'days_left', case when v_pace_p > 0 then round(v_pods / v_pace_p, 2) end,
    'empty_at', v_plan -> 'empty_at',
    'order_by', v_plan -> 'target' -> 'order_by',
    'order_by_status', v_plan -> 'target' -> 'order_by_status',
    'if_ordered_now', v_ion,
    'delay_day_cents', case when v_order_by is null or v_eday is null then null
                            when v_order_by <= p_at then v_eday::bigint else 0 end,
    -- D4: a batch on the way past its due moment: amber 1 to 2 days past, red over 2
    'late_batches', coalesce((select jsonb_agg(jsonb_build_object('batch_no', (e ->> 'batch_no')::int, 'due_at', e -> 'due_at',
                                 'days_past_due', (e ->> 'days_past_due')::numeric,
                                 'status', case when (e ->> 'days_past_due')::numeric > 2 then 'red'
                                                when (e ->> 'days_past_due')::numeric >= 1 then 'amber' else 'green' end)
                                 order by (e ->> 'due_at')::timestamptz, (e ->> 'batch_no')::int)
                                from jsonb_array_elements(v_plan -> 'on_the_way') e
                               where e ->> 'due_at' is not null and (e ->> 'days_past_due')::numeric > 0), '[]'::jsonb));

  -- ───────── E. Payout ─────────
  -- (8 Dec) The order of money as of p_at, from the one helper: tax → suppliers → the inventory reserve → owed to the
  -- owner → payouts. safe = Safe to distribute, what release_profits allows.
  v_lim := public.payout_limits_at(p_at);
  v_kept := (v_lim ->> 'inventory_reserve')::numeric;
  v_month := round(v_run * 30);
  select rl.amount_cents, rl.released_on into v_rel_c, v_rel_on
    from public.fund_releases rl where rl.created_at <= p_at and rl.released_on <= v_today
   order by rl.released_on desc, rl.created_at desc limit 1;
  if v_rel_c is not null then
    v_last_rel := jsonb_build_object('cents', v_rel_c, 'on', v_rel_on);
    -- D1 (Opportunity cost): the payout's part the next order isn't covered for, while no supplier payment was made
    -- since for a batch ordered since it
    if v_cost is not null and not exists (
         select 1 from public.batch_payments y join public.stock_batches b on b.id = y.batch_id
          where y.created_at <= p_at and y.paid_on >= v_rel_on
            and coalesce(b.ordered_on, b.received_on, (b.created_at at time zone 'Asia/Manila')::date) >= v_rel_on) then
      v_d1 := least(v_rel_c, v_short);
    end if;
  end if;
  -- E4: the reserve is for the batch the plan sizes (its target: with a batch on the way, the batch after it). What a
  -- batch on the way still owes is held back in Safe to distribute already (owed to suppliers), so it is not this.
  if v_ranged then
    v_rfor := jsonb_build_object('batch_no', (v_plan -> 'target' ->> 'batch_no')::int,
                                 'suggested_cents', (v_plan -> 'range' -> 'suggested' ->> 'cost_cents')::bigint,
                                 'min_cents', (v_plan -> 'range' -> 'min' ->> 'cost_cents')::bigint);
  end if;
  -- (25 Dec) E2, E3: Can pay out: the same order of money, with the next batch in full where the reserve is. The next batch
  -- takes the most of what is set aside for it, its Suggested and its Minimum, so this is never above safe. In whole
  -- pesos: the batch up, as its card shows it, the payout down. Split as a payout is (release_profits).
  v_hold := ceil(greatest(v_kept, (v_rfor ->> 'suggested_cents')::numeric, (v_rfor ->> 'min_cents')::numeric) / 100) * 100;
  v_can := case when (v_lim ->> 'owed_owner')::numeric > 0 then 0
                else floor(greatest(0, least((v_tot ->> 'retained')::numeric, (v_lim ->> 'after_reserves')::numeric + v_kept - v_hold)) / 100) * 100 end;
  select round(v_can * st.split_manager_parts / (st.split_owner_parts + st.split_manager_parts)) into v_manager
    from public.settings st where st.id = 1;
  v_payout := jsonb_build_object(
    'can_pay_out_cents', v_can::bigint, 'kept_for_batch_cents', v_hold::bigint,
    'owner_cents', (v_can - v_manager)::bigint, 'manager_cents', v_manager::bigint,
    'why', case when v_can > 0 then null when (v_lim ->> 'owed_owner')::numeric > 0 then 'owner_owed'
                when (v_tot ->> 'retained')::numeric <= 0 then 'no_profit' when (v_tot ->> 'cash')::numeric <= 0 then 'no_cash'
                when (v_lim ->> 'after_reserves')::numeric + v_kept <= 0 then 'bills' else 'next_batch' end,
    'tax_cents', (v_lim ->> 'tax_reserve')::numeric::bigint, 'suppliers_cents', (v_lim ->> 'supplier_reserve')::numeric::bigint,
    'suggested_cents', v_can::bigint, 'hold_cents', v_hold::bigint,      -- the names from before 25 Dec
    'safe_cents', (v_lim ->> 'safe')::numeric::bigint,
    'owed_owner_cents', (v_lim ->> 'owed_owner')::numeric::bigint,       -- (8 Dec) with the next two
    'can_pay_back_cents', (v_lim ->> 'can_pay_back')::numeric::bigint, 'reserve_due', (v_lim ->> 'reserve_due')::boolean,
    'running_costs_month_cents', v_month::bigint, 'running_costs_guess', v_open < 30,
    'reserve_cents', v_kept::bigint, 'next_batch_cents', v_cost::bigint, 'reserve_for', v_rfor, 'last_release', v_last_rel,
    'status', jsonb_build_object(
      'suggested', null,      -- (25 Dec) the figure is the answer
      -- red below the Minimum; amber below the Suggested (when the Suggested is below the Minimum, "short", the
      -- Minimum is the mark: never amber); green from there, and while the plan has no range
      'reserve', case when v_rfor is null then 'green'
                      when v_kept < (v_rfor ->> 'min_cents')::numeric then 'red'
                      when v_kept < greatest((v_rfor ->> 'suggested_cents')::numeric, (v_rfor ->> 'min_cents')::numeric)
                        then 'amber'
                      else 'green' end));

  -- ───────── F. Supplier and lines ─────────
  with b as (select lower(btrim(sb.supplier)) as sup, bm.cost_cents
               from public.stock_batches sb join public.batch_money() bm on bm.batch_id = sb.id
              where sb.created_at <= p_at and coalesce(sb.ordered_on, sb.received_on) between v_today - 89 and v_today),
       s as (select b.sup, sum(b.cost_cents)::numeric as cents from b where coalesce(b.sup, '') <> '' group by b.sup),
       ln as (select distinct coalesce(c.name, nullif(btrim(p.brand), ''), btrim(p.name)) as line
                from public.products p left join public.categories c on c.id = p.category_id
               where coalesce((select sum(m.delta) from public.stock_movements m
                                where m.product_id = p.id and m.created_at <= p_at), 0) > 0)
  select jsonb_build_object(
    'suppliers', (select count(*) from s),
    'top_supplier_share', (select round(max(s.cents) / nullif(sum(s.cents), 0), 4) from s),
    'lines_on_shelf', (select count(*) from ln),
    'lines', coalesce((select jsonb_agg(ln.line order by ln.line) from ln), '[]'::jsonb),
    'week_without_delivery_cents', round(7 * v_edx)::bigint,
    -- F1 amber with one supplier (or none on record) or one over 80% of goods bought; F2 amber with one line on the shelf
    'status', jsonb_build_object(
      'supplier', case when not exists (select 1 from b) then null
                       when (select count(*) from s) <= 1 or (select max(s.cents) / nullif(sum(s.cents), 0) from s) > 0.8 then 'amber'
                       else 'green' end,
      'lines', case when (select count(*) from ln) >= 2 then 'green'
                    when exists (select 1 from public.stock_batches sb where sb.created_at <= p_at) then 'amber' end))
    into v_conc;

  -- ───────── G. Tax ─────────
  select st.tax_rate_bp into v_rate from public.settings st where st.id = 1;
  v_rate := coalesce(v_rate, 0);
  v_net := coalesce((v_tot ->> 'net')::numeric, 0);
  select coalesce(sum(s.total_cents), 0) into v_net30
    from public.sales s where s.status = 'completed' and s.business_date between v_today - 29 and v_today;
  v_tax3 := round(v_net * c_tax_bp / 10000);
  v_tax3m := round(v_net30 * 30 / least(30, v_open) * c_tax_bp / 10000);
  select r.likelihood_pct, r.note, r.reviewed_at into v_r3 from public.risk_reviews r
   where r.risk_id = 'R3' and r.reviewed_at <= p_at order by r.reviewed_at desc, r.id limit 1;
  select r.likelihood_pct, r.note, r.reviewed_at into v_r5 from public.risk_reviews r
   where r.risk_id = 'R5' and r.reviewed_at <= p_at order by r.reviewed_at desc, r.id limit 1;
  select r.likelihood_pct, r.note, r.reviewed_at into v_r6 from public.risk_reviews r
   where r.risk_id = 'R6' and r.reviewed_at <= p_at order by r.reviewed_at desc, r.id limit 1;
  -- G1 amber while the rate is 0% and the owner hasn't settled R3 at 0% or 100%
  v_confirm := v_rate > 0 or coalesce(v_r3.likelihood_pct in (0, 100), false);
  v_taxj := jsonb_build_object('rate_bp', v_rate, 'confirmed', v_confirm, 'at_3pct_to_date_cents', v_tax3::bigint,
                               'at_3pct_month_cents', v_tax3m::bigint, 'status', case when v_confirm then 'green' else 'amber' end);

  -- ───────── Home's To do (25 Dec) ─────────
  -- Act now first, then in this order. Order lines wait until the plan has something to order. order_now names a batch that
  -- is still on the way: its pods and the shelf's won't last until the one after. The app shows pay_owner to the owner only.
  with l (o, id, status, more) as (
    select 1, 'order_now', 'red', jsonb_build_object('batch_no', v_rfor -> 'batch_no', 'order_by', v_order_by,
                                                     'on_the_way', v_first_otw -> 'batch_no')
     where v_ranged and v_plan -> 'target' ->> 'order_by_status' = 'red'
    union all
    select 2, 'batch_late', b ->> 'status', jsonb_build_object('batch_no', b -> 'batch_no', 'batch_id', e -> 'batch_id',
                                                               'days', floor((b ->> 'days_past_due')::numeric)::int)
      from jsonb_array_elements(v_stock -> 'late_batches') b
      join jsonb_array_elements(v_plan -> 'on_the_way') e on e -> 'batch_no' = b -> 'batch_no'
    union all
    select 3, 'pickup_short', v_nb -> 'status' ->> 'pickup', jsonb_build_object('batch_no', v_nb -> 'batch_no',
                                                                                'p_short', v_nb -> 'pickup' -> 'p_short')
     where v_ranged or v_owing is not null
    union all
    select 4, 'set_aside', v_payout -> 'status' ->> 'reserve', v_rfor || jsonb_build_object('kept_cents', v_kept::bigint)
     where v_ranged
    union all
    select 5, 'collect', v_credit -> 'status' ->> 'buckets',
           case when v_credit -> 'status' ->> 'buckets' = 'red'
                then jsonb_build_object('cents', v_credit -> 'very_late_cents', 'sales', v_credit -> 'very_late_sales', 'late', 'very_late')
                else jsonb_build_object('cents', v_credit -> 'late_cents', 'sales', v_credit -> 'late_sales', 'late', 'late') end
    union all
    select 6, 'order_by', 'amber', jsonb_build_object('batch_no', v_rfor -> 'batch_no', 'order_by', v_order_by)
     where v_ranged and v_plan -> 'target' ->> 'order_by_status' = 'amber'
    union all
    select 7, 'pay_owner', 'amber', jsonb_build_object('cents', v_payout -> 'can_pay_back_cents')
     where (v_payout ->> 'can_pay_back_cents')::numeric > 0
    union all
    select 8, 'tax_rate', v_taxj ->> 'status', '{}'::jsonb)
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'status', l.status) || l.more
                            order by l.status <> 'red', l.o, (l.more ->> 'batch_no')::int), '[]'::jsonb)
    into v_to_do
    from l where l.status in ('amber', 'red');
  if p_home then
    return jsonb_build_object('run_at', p_at, 'today', v_today,
      'next_batch', case when jsonb_typeof(v_nb) = 'object'      -- none before the first batch
                         then v_nb - 'wait_days_at_order' - 'wait_cost_at_order_cents' - 'what_if'
                              #- '{pickup,wait_days}' #- '{pickup,wait_cost_cents}' #- '{status,wait}' else v_nb end,
      'credit', v_credit, 'stock', v_stock, 'payout', v_payout, 'tax', v_taxj, 'to_do', v_to_do);
  end if;

  -- ───────── A. The register ─────────
  if v_hi - v_lo > 1e-9 then
    v_r4_p := 1 - public.risk_tri_cdf(v_L, v_lo, v_L, v_hi);
    v_r4_days := case when v_r4_p > 0 then public.risk_tri_excess(v_L, v_lo, v_L, v_hi) / v_r4_p else 0 end;
  end if;
  v_owed := coalesce((v_credit ->> 'owed_cents')::numeric, 0);
  v_bad := coalesce((v_credit ->> 'expected_bad_debt_cents')::numeric, 0);
  with r (id, likelihood, likelihood_from, impact, expected, facts, reviewed) as (
    values
    -- its cost is what the empty days come to when it happens, so likely × cost = the average (v_r1_days × ₱ an empty day)
    ('R1', round(v_r1_p, 4), 'records', round(coalesce(v_r1_days / nullif(v_r1_p, 0), 0) * v_ed), round(v_r1_days * v_ed),
     jsonb_build_object('empty_at', v_e, 'arrival_at', v_arr_at, 'days', round(coalesce(v_r1_days / nullif(v_r1_p, 0), 0), 2),
                        'on_the_way', v_first_otw is not null,
                        -- (25 Dec) the batch it waits for: the first on the way, also once that one is paid in full and
                        -- next_batch is the one after it
                        'batch_no', coalesce(v_first_otw -> 'batch_no', v_plan -> 'target' -> 'batch_no'),
                        'empty_day_cents', v_eday::bigint,
                        'delay_day_cents', case when v_order_by is null or v_eday is null then null
                                                when v_order_by <= p_at then v_eday::bigint else 0 end),
     null::jsonb),
    ('R2', coalesce((v_nb -> 'pickup' ->> 'p_short')::numeric, 0), 'records',
     case when coalesce((v_nb -> 'pickup' ->> 'p_short')::numeric, 0) > 0
          then round(v_wait_c / (v_nb -> 'pickup' ->> 'p_short')::numeric) else 0 end,
     v_wait_c,
     jsonb_build_object('cost_cents', v_cost::bigint, 'p_short', v_nb -> 'pickup' -> 'p_short',
                        'wait_days', v_nb -> 'pickup' -> 'wait_days', 'empty_day_cents', v_eday::bigint),
     null::jsonb),
    ('R3', round(coalesce(v_r3.likelihood_pct / 100.0, 0.5), 4), case when v_r3.likelihood_pct is null then 'assumed' else 'owner' end,
     case when v_rate > 0 then 0 else v_tax3 end,
     round(coalesce(v_r3.likelihood_pct / 100.0, 0.5) * case when v_rate > 0 then 0 else v_tax3 end),
     jsonb_build_object('rate_bp', v_rate, 'net_sales_cents', v_net::bigint, 'at_3pct_month_cents', v_tax3m::bigint),
     case when v_r3.reviewed_at is not null then jsonb_build_object('at', v_r3.reviewed_at, 'likelihood_pct', v_r3.likelihood_pct,
                                                                    'note', v_r3.note) end),
    ('R4', round(v_r4_p::numeric, 4), 'records', round(v_r4_days::numeric * v_ed), round((v_r4_p * v_r4_days)::numeric * v_ed),
     jsonb_build_object('usual_days', round(v_L::numeric, 2), 'fastest_days', round(v_lo::numeric, 2),
                        'slowest_days', round(v_hi::numeric, 2), 'days_late_when_late', round(v_r4_days::numeric, 2),
                        'empty_day_cents', v_eday::bigint),
     null::jsonb),
    ('R5', round(coalesce(v_r5.likelihood_pct / 100.0, 0.05), 4), case when v_r5.likelihood_pct is null then 'assumed' else 'owner' end,
     round(7 * coalesce(greatest(v_edx, 0), 0)), round(coalesce(v_r5.likelihood_pct / 100.0, 0.05) * round(7 * coalesce(greatest(v_edx, 0), 0))),
     jsonb_build_object('suppliers', (v_conc ->> 'suppliers')::int, 'lines_on_shelf', (v_conc ->> 'lines_on_shelf')::int,
                        'empty_day_cents', v_eday::bigint),
     case when v_r5.reviewed_at is not null then jsonb_build_object('at', v_r5.reviewed_at, 'likelihood_pct', v_r5.likelihood_pct,
                                                                    'note', v_r5.note) end),
    ('R6', round(coalesce(v_r6.likelihood_pct / 100.0, 0.10), 4), case when v_r6.likelihood_pct is null then 'assumed' else 'owner' end,
     coalesce(v_d1, v_short), round(coalesce(v_r6.likelihood_pct / 100.0, 0.10) * coalesce(v_d1, v_short)),
     jsonb_build_object('uncovered_cents', v_d1::bigint, 'short_at_order_cents', v_short::bigint,
                        'last_release_cents', v_rel_c::bigint, 'last_release_on', v_rel_on),
     case when v_r6.reviewed_at is not null then jsonb_build_object('at', v_r6.reviewed_at, 'likelihood_pct', v_r6.likelihood_pct,
                                                                    'note', v_r6.note) end),
    ('R7', case when v_owed > 0 then round(v_bad / v_owed, 4) else 0 end, 'records', v_owed, v_bad,
     jsonb_build_object('owed_cents', v_owed::bigint, 'expected_bad_debt_cents', v_bad::bigint,
                        'very_late_cents', (v_credit ->> 'very_late_cents')::bigint),
     null::jsonb)),
  k as (select r.*, row_number() over (order by r.expected desc, r.id) as rank from r)
  select jsonb_agg(jsonb_build_object(
           'id', k.id, 'rank', k.rank, 'likelihood', k.likelihood, 'likelihood_from', k.likelihood_from,
           'impact_cents', k.impact::bigint, 'expected_cents', k.expected::bigint,
           -- red at ₱ an empty day or more, amber at ₱100 or more
           'status', case when v_eday > 0 and k.expected >= v_eday then 'red' when k.expected >= 10000 then 'amber' else 'green' end,
           'facts', k.facts, 'reviewed', k.reviewed) order by k.rank),
         sum(k.expected::bigint)
    into v_reg, v_total
    from k;

  -- The Monday review: due while R3, R5 or R6 has no review in the last 7 days
  select jsonb_build_object(
    'last_at', (select max(r.reviewed_at) from public.risk_reviews r where r.reviewed_at <= p_at),
    'due', exists (select 1 from unnest(array['R3', 'R5', 'R6']) i(id)
                    where not exists (select 1 from public.risk_reviews r
                                       where r.risk_id = i.id and r.reviewed_at <= p_at and r.reviewed_at > p_at - interval '7 days')))
    into v_review;

  return jsonb_build_object(
    'run_at', p_at, 'today', v_today, 'empty_day_cents', v_eday::bigint,
    'register', v_reg, 'total_expected_cents', v_total::bigint, 'review', v_review,
    'next_batch', v_nb, 'credit', v_credit, 'stock', v_stock, 'payout', v_payout,
    'concentration', v_conc, 'tax', v_taxj, 'to_do', v_to_do);
end;
$$;

drop function public.risk_at_base(timestamptz);

-- Home's first half now: what to do, Can pay out and the next batch (owners and managers). home_report() has the rest; Home
-- asks for both at the same time.
create function public.home_today()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.risk_at(now(), true);
end;
$$;

-- ───────── This batch against the earlier ones ─────────
-- The newest batch that has come: the pods sold since then, against the earlier batches in as many days from their own
-- arrival. Once the pods have run out, both stop at that moment (as the plan's days on the shelf), so a small batch that
-- sold out doesn't read as slow. Reseller orders are left out (plan_sale_lines_at). An earlier batch counts when at that age
-- it was still the newest and the shelf still had pods. status: faster (more than every one of them), slower (less than
-- every one), else usual; no status and no range with fewer than 3 to compare. Null before any batch has come.
create function public.batch_so_far_at(p_at timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  with
  mv as materialized (       -- the pods on the shelf after each move
    select m.created_at as at, m.id, m.delta, sum(m.delta) over (order by m.created_at, m.id) as level
      from public.stock_movements m join public.products p on p.id = m.product_id
     where m.created_at <= p_at and public.product_kind(p.category_id) = 'pod'),
  l as materialized (select l.at, l.qty from public.plan_sale_lines_at(p_at) l where l.kind = 'pod'),
  a as (                     -- each batch's arrival (its first restock), and the next one's; only batches that brought pods
    select x.id, x.batch_no, x.at, lead(x.at) over (order by x.at, x.batch_no) as next_at
      from (select b.id, b.batch_no, min(m.created_at) as at
              from public.stock_movements m join public.stock_batches b on b.id = m.batch_id join public.products p on p.id = m.product_id
             where m.kind in ('opening', 'restock') and m.delta > 0 and m.created_at <= p_at
             group by b.id having bool_or(public.product_kind(p.category_id) = 'pod')) x),
  n as (select a.*, case when (select mv.level from mv order by mv.at desc, mv.id desc limit 1) <= 0
                         then coalesce((select max(mv.at) from mv where mv.at >= a.at and mv.level <= 0 and mv.level - mv.delta > 0), p_at)
                         else p_at end - a.at as age
          from a where a.next_at is null),
  s as (                     -- pods sold in the first n.age of the newest batch and of the earlier ones that can be compared
    select a.next_at is null as newest,
           coalesce((select sum(l.qty) from l where l.at between a.at and a.at + n.age), 0)::int as sold
      from a, n
     where a.next_at is null
        or (a.at + n.age <= a.next_at and (select mv.level from mv where mv.at <= a.at + n.age order by mv.at desc, mv.id desc limit 1) > 0)),
  e as (select max(s.sold) filter (where s.newest) as sold, count(*) filter (where not s.newest)::int as earlier,
               min(s.sold) filter (where not s.newest) as low, max(s.sold) filter (where not s.newest) as high from s)
  select jsonb_build_object('batch_no', n.batch_no, 'batch_id', n.id, 'days', round(extract(epoch from n.age) / 86400, 2),
           'sold', e.sold, 'low', case when e.earlier >= 3 then e.low end, 'high', case when e.earlier >= 3 then e.high end,
           'earlier', e.earlier,
           'status', case when e.earlier < 3 then null when e.sold > e.high then 'faster' when e.sold < e.low then 'slower'
                          else 'usual' end)
    from n, e
$$;

-- ───────── Home as of a moment ─────────
-- {run_at, today, cash, sold, owed, batch, month}; amounts in centavos.
--   cash   Finance's cash and where it is (the places as they stand now: wallet_now); the register holds the rest
--   sold   completed sales by business day, today and yesterday
--   owed   Risk's figures, and what buyers should pay by soon_by, the 7th day counted with today: the average over the slow,
--          the usual and the fast week (collection_odds_at), to the nearest ₱100 and never more than is owed
--   month  the calendar month so far; on days 1 to 7 the month before, whole (back 1: a week is too few days to judge),
--          unless the shop opened this month. Figures and statuses are the reports' own (period_report_at, opportunity_at):
--          lost = profit lost to empty shelves, made = Cash from running the shop. prev is the month before it, null when
--          the shop wasn't open then.
create function public.home_at(p_at timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_today  date := (p_at at time zone 'Asia/Manila')::date;
  v_cash   numeric := (public.finance_derive(public.finance_totals(v_today)) ->> 'cash')::numeric;
  v_places jsonb := public.wallet_now();
  v_credit jsonb := public.collection_stats_at(p_at);
  v_soon   numeric;
  v_back   int;
  v_m      jsonb;       -- the month, and the month before it
  v_m1     jsonb;
  v_o      jsonb;
  v_o1     jsonb;
begin
  select round((sum(o.cents * o.p) / count(distinct k.pay_days) / 10000)::numeric) * 10000 into v_soon
    from public.money_weeks() k cross join lateral public.collection_odds_at(p_at, 6, k.pay_days) o;

  select case when extract(day from v_today) <= 7 and w.first_day < w.f then 1 else 0 end into v_back
    from public.report_window('month', 0, p_at) w;
  v_m := public.period_report_at(p_at, 'month', v_back);
  v_o := public.opportunity_at(p_at, 'month', v_back);
  if v_m -> 'prev' <> 'null'::jsonb then
    v_m1 := public.period_report_at(p_at, 'month', v_back + 1);
    v_o1 := public.opportunity_at(p_at, 'month', v_back + 1);
  end if;

  return jsonb_build_object(
    'run_at', p_at, 'today', v_today,
    'cash', jsonb_build_object(
      'cents', v_cash::bigint, 'register_cents', (v_cash - (v_places ->> 'noncash_cents')::numeric)::bigint,
      'gcash_cents', v_places -> 'places' -> 'gcash' -> 'cents', 'maya_cents', v_places -> 'places' -> 'maya' -> 'cents',
      'bank_cents', v_places -> 'places' -> 'bank' -> 'cents'),
    'sold', (select jsonb_build_object('today_cents', coalesce(sum(s.total_cents) filter (where s.business_date = v_today), 0),
                                       'yesterday_cents', coalesce(sum(s.total_cents) filter (where s.business_date = v_today - 1), 0))
               from public.sales s where s.status = 'completed' and s.business_date between v_today - 1 and v_today),
    'owed', jsonb_build_object(
      'cents', v_credit -> 'owed_cents', 'sales', v_credit -> 'owed_sales', 'buyers', v_credit -> 'owed_buyers',
      'soon_cents', least((v_credit ->> 'owed_cents')::numeric, v_soon)::bigint, 'soon_by', v_today + 6),
    'batch', public.batch_so_far_at(p_at),
    'month', jsonb_build_object(
      'back', v_back, 'from', v_m -> 'period' -> 'from', 'to', v_m -> 'period' -> 'to',
      'prev_from', v_m1 -> 'period' -> 'from', 'prev_to', v_m1 -> 'period' -> 'to',
      'net_profit', jsonb_build_object('cur', v_m -> 'cur' -> 'net_profit_cents', 'prev', v_m -> 'prev' -> 'net_profit_cents'),
      'sold_a_day', jsonb_build_object('cur', v_m -> 'per_day' -> 'net_cents', 'prev', v_m -> 'per_day' -> 'prev_net_cents'),
      'margin_pct', jsonb_build_object('cur', v_m -> 'ratios' -> 'margin_pct', 'prev', v_m -> 'ratios' -> 'prev_margin_pct'),
      'lost', jsonb_build_object('cur', v_o -> 'lost' -> 'low_cents', 'prev', v_o1 -> 'lost' -> 'low_cents',
                                 'status', v_o -> 'status' -> 'lost'),
      'made', jsonb_build_object('cur', v_m -> 'cash' -> 'made_cents', 'prev', v_m1 -> 'cash' -> 'made_cents',
                                 'status', v_m -> 'cash' -> 'made_status'),
      'owed_days', jsonb_build_object('cur', v_m -> 'owed_days' -> 'at_end', 'prev', v_m -> 'owed_days' -> 'at_prev_end',
                                      'usual', v_m -> 'owed_days' -> 'usual_days', 'status', v_m -> 'owed_days' -> 'status')));
end;
$$;

-- Home now (owners and managers).
create function public.home_report()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.home_at(now());
end;
$$;

-- ───────── Owed by buyers: which sales are late ─────────
-- Every sale with money still owed, oldest first. All active staff get this list, including days whose sales are otherwise
-- hidden from them, because they collect at the counter. (25 Dec) Each adds days (since the sale's business day) and late:
-- null, 'late' or 'very_late', by the thresholds and the ages of Risk's Late and Very late money (collection_stats_at).
create or replace function public.collectibles()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when public.is_staff() then coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'sale_number', s.sale_number,
           'business_date', s.business_date,
           'created_at', s.created_at,
           'customer_name', s.customer_name,
           'total_cents', s.total_cents,
           'balance_cents', s.balance_cents,
           'days', public.manila_today() - s.business_date,
           'late', case when public.manila_today() - s.business_date > b.very_late_after then 'very_late'
                        when public.manila_today() - s.business_date > b.late_after then 'late' end,
           'items', (select coalesce(jsonb_agg(jsonb_build_object('name', si.name, 'quantity', si.quantity) order by si.name), '[]'::jsonb)
                       from public.sale_items si where si.sale_id = s.id)
         ) order by s.business_date, s.sale_number), '[]'::jsonb) end
    from public.sales s cross join public.collection_basis_at(now()) b
   where s.status = 'completed' and s.balance_cents > 0
$$;

-- ───────── Words only ─────────
-- The pages have new names (Money for Finance, Money set aside for the next batch for Inventory reserve, Payouts for Owner
-- distributions). Five functions say them when they refuse something: copies of their latest versions (8 Dec), only the
-- messages changed. What they allow and refuse stays the same.

create or replace function public.payout_refuse(v jsonb, p_limit numeric)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if (v ->> 'owed_owner')::numeric > 0 then
    if (v ->> 'can_pay_back')::numeric > 0 then
      raise exception 'Nothing can be paid out until the owner is paid back (₱% can be paid back now)',
        to_char((v ->> 'can_pay_back')::numeric / 100.0, 'FM999,999,990.00') using errcode = '22023';
    elsif (v ->> 'reserve_due')::boolean then
      raise exception 'Nothing can be paid out yet: set money aside for the next batch, then pay the owner back' using errcode = '22023';
    end if;
    raise exception 'Nothing can be paid out until the owner is paid back; no cash is left after tax, suppliers and the money set aside yet'
      using errcode = '22023';
  end if;
  raise exception 'The app allows up to ₱% (the lower of the profit kept and spare cash)',
    to_char(greatest(p_limit, 0) / 100.0, 'FM999,999,990.00') using errcode = '22023';
end;
$$;

create or replace function public.wallet_check(p_wallet text, p_on date, p_created timestamptz, p_cents numeric, p_was numeric default 0)
returns void
language plpgsql set search_path = ''
as $$
declare
  v_have numeric;
begin
  perform public.wallet_require(p_wallet);
  if p_wallet = 'cash' then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('wallet:' || p_wallet));
  if not public.wallet_after(p_wallet, p_on, p_created) or p_cents <= coalesce(p_was, 0) then
    return;
  end if;
  v_have := (public.wallet_now() -> 'places' -> p_wallet ->> 'cents')::numeric + coalesce(p_was, 0);
  if p_cents > v_have then
    raise exception '% holds only ₱% in the records. If it really holds more, the owner counts it first (Money → Where the money is).',
      case p_wallet when 'gcash' then 'GCash' when 'maya' then 'Maya' else 'The bank' end,
      to_char(greatest(v_have, 0) / 100.0, 'FM999,999,990.00') using errcode = '22023';
  end if;
end;
$$;

create or replace function public.update_fund_release(p_id uuid, p_amount_cents int, p_note text default null, p_released_on date default null,
                                           p_wallet text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old     int;
  v_safe    numeric;
  v_manager int;
  v_parts   int;
  -- (8 Dec)
  v_now         jsonb;
  v_old_wallet  text;
  v_old_on      date;
  v_old_created timestamptz;
  v_wallet      text;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can release profits' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 1000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if p_released_on is null or p_released_on > public.manila_today() or p_released_on < public.manila_today() - 400 then
    raise exception 'The date must be in the last 400 days' using errcode = '22023';
  end if;
  if p_wallet is not null then
    perform public.wallet_require(p_wallet);
  end if;
  perform pg_advisory_xact_lock(hashtext('fund_releases'));
  select amount_cents, wallet, released_on, created_at into v_old, v_old_wallet, v_old_on, v_old_created
    from public.fund_releases where id = p_id for update;
  if not found then
    raise exception 'That payout no longer exists' using errcode = 'P0002';
  end if;
  v_wallet := coalesce(p_wallet, v_old_wallet);
  -- Today's limit already has this distribution taken out: it may grow by at most that limit.
  v_now := public.finance_now();
  v_safe := (v_now ->> 'safe_to_distribute')::numeric;
  if p_amount_cents > v_old + v_safe then
    perform public.payout_refuse(v_now, v_old + v_safe);   -- (8 Dec) refused by its cause
  end if;
  perform public.wallet_check(v_wallet, p_released_on, v_old_created, p_amount_cents,
                              case when v_old_wallet = v_wallet and public.wallet_after(v_wallet, v_old_on, v_old_created)
                                   then v_old else 0 end);
  select split_owner_parts + split_manager_parts, split_manager_parts into v_parts, v_manager from public.settings where id = 1;
  v_manager := round(p_amount_cents::numeric * v_manager / v_parts);
  update public.fund_releases
     set amount_cents = p_amount_cents, owner_cents = p_amount_cents - v_manager, manager_cents = v_manager,
         note = nullif(btrim(p_note), ''), released_on = p_released_on, wallet = v_wallet
   where id = p_id;
end;
$$;

create or replace function public.pay_back_owner(p_amount_cents bigint, p_paid_on date default null, p_wallet text default 'cash',
                                      p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_on date := coalesce(p_paid_on, public.manila_today());
  v    jsonb;
begin
  if not public.is_owner() then
    raise exception 'Only the owner records a pay-back' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if v_on > public.manila_today() or v_on < public.manila_today() - 7 then
    raise exception 'The date must be in the last 7 days' using errcode = '22023';
  end if;
  perform public.wallet_require(p_wallet);
  perform pg_advisory_xact_lock(hashtext('fund_releases'));   -- one lock for payouts and pay-backs
  v := public.finance_now();
  if (v ->> 'owed_owner')::numeric <= 0 then
    raise exception 'Nothing is owed to the owner' using errcode = '22023';
  end if;
  if (v ->> 'reserve_due')::boolean then
    raise exception 'Set money aside for the next batch first (Money → Money set aside for the next batch). A pay-back waits for it.'
      using errcode = '22023';
  end if;
  if p_amount_cents > (v ->> 'owed_owner')::numeric then
    raise exception 'Only ₱% is owed to the owner', to_char((v ->> 'owed_owner')::numeric / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;
  if p_amount_cents > (v ->> 'can_pay_back')::numeric then
    raise exception 'Only ₱% can be paid back now (cash after tax, suppliers and the money set aside)',
      to_char((v ->> 'can_pay_back')::numeric / 100.0, 'FM999,999,990.00') using errcode = '22023';
  end if;
  perform public.wallet_check(p_wallet, v_on, now(), p_amount_cents, 0);
  insert into public.owner_repayments (amount_cents, paid_on, wallet, note)
  values (p_amount_cents, v_on, p_wallet, nullif(btrim(p_note), ''))
  returning id into v_id;
  return v_id;   -- the debt guard refuses a day before the money was lent
end;
$$;

create or replace function public.update_owner_repayment(p_id uuid, p_amount_cents bigint, p_paid_on date, p_wallet text default null,
                                              p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v             jsonb;
  v_old         bigint;
  v_old_wallet  text;
  v_old_on      date;
  v_old_created timestamptz;
  v_wallet      text;
begin
  if not public.is_owner() then
    raise exception 'Only the owner records a pay-back' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > public.manila_today() or p_paid_on < public.manila_today() - 400 then
    raise exception 'The date must be in the last 400 days' using errcode = '22023';
  end if;
  if p_wallet is not null then
    perform public.wallet_require(p_wallet);
  end if;
  perform pg_advisory_xact_lock(hashtext('fund_releases'));
  select amount_cents, wallet, paid_on, created_at into v_old, v_old_wallet, v_old_on, v_old_created
    from public.owner_repayments where id = p_id for update;
  if not found then
    raise exception 'That pay-back no longer exists' using errcode = 'P0002';
  end if;
  v_wallet := coalesce(p_wallet, v_old_wallet);
  -- Today's limits already have this pay-back taken out: it may grow by at most what can be paid back now.
  if p_amount_cents > v_old then
    v := public.finance_now();
    if (v ->> 'reserve_due')::boolean then
      raise exception 'Set money aside for the next batch first (Money → Money set aside for the next batch). A pay-back waits for it.'
        using errcode = '22023';
    end if;
    if p_amount_cents > v_old + (v ->> 'owed_owner')::numeric then
      raise exception 'Only ₱% is owed to the owner', to_char((v_old + (v ->> 'owed_owner')::numeric) / 100.0, 'FM999,999,990.00')
        using errcode = '22023';
    end if;
    if p_amount_cents > v_old + (v ->> 'can_pay_back')::numeric then
      raise exception 'Only ₱% can be paid back now (cash after tax, suppliers and the money set aside)',
        to_char((v_old + (v ->> 'can_pay_back')::numeric) / 100.0, 'FM999,999,990.00') using errcode = '22023';
    end if;
  end if;
  perform public.wallet_check(v_wallet, p_paid_on, v_old_created, p_amount_cents,
                              case when v_old_wallet = v_wallet and public.wallet_after(v_wallet, v_old_on, v_old_created)
                                   then v_old else 0 end);
  update public.owner_repayments
     set amount_cents = p_amount_cents, paid_on = p_paid_on, wallet = v_wallet, note = nullif(btrim(p_note), '')
   where id = p_id;
end;
$$;

-- ───────── The tax rate ─────────
-- As before, and 0% is an answer too: no percentage tax is due. It settles R3 (0% likely), as the owner can on Risks.
create or replace function public.set_tax_rate(p_bp integer) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can change the tax rate' using errcode = '42501';
  end if;
  if p_bp is null or p_bp not between 0 and 3000 then
    raise exception 'Enter a rate from 0%% to 30%%' using errcode = '22023';
  end if;
  update public.settings set tax_rate_bp = p_bp, updated_at = now() where id = 1;
  if p_bp = 0 then
    insert into public.risk_reviews (risk_id, likelihood_pct, note, reviewed_by)
    values ('R3', 0, 'Tax rate saved as 0%: no percentage tax is due', auth.uid());
  end if;
end;
$$;

-- ───────── Grants ─────────
-- Internal.
revoke all on function public.risk_at(timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.batch_so_far_at(timestamptz) from public, anon, authenticated;
revoke all on function public.home_at(timestamptz) from public, anon, authenticated;
-- The app: Home for owners and managers (checked inside), Owed for every active staff member.
revoke all on function public.home_today() from public, anon;
grant execute on function public.home_today() to authenticated;
revoke all on function public.home_report() from public, anon;
grant execute on function public.home_report() to authenticated;
revoke all on function public.collectibles() from public, anon;
grant execute on function public.collectibles() to authenticated;
