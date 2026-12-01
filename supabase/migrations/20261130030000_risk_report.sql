-- Risk: risk_report(), review_risk(), risk_reviews (M4). Owner: package P3 (see the build design).
--
-- Sales → Finance → Risk: what could go wrong next, in pesos, and what to do (consultant Page 2, §A-G). Live, as of
-- now; no period. Everything is worked out from the records by the functions of M1-M3:
--   batch_plan_at (M2)        the pods' pace, the delivery (L and its 5-7-10 triangle), what is on the way, the order-by,
--                             the next batch's cost
--   collection_stats_at (M1)  the credit block (rule v3), unchanged
--   money_basis_at / fund_odds (M1, the engine of fund_on_pickup_at)  the exact money odds; one Finance run (basis) is
--                             shared by every money question here, the "collections 1.5 times slower" basis stretches
--                             its pool of days to collect (each ⌈d × 1.5⌉, as money_basis_at(p_at, 1.5) does)
--   shelf_rates_core (M3)     ₱ an empty day = the 90-day pace on days with stock × Finance's profit a piece (shown to
--                             the centavo; the week without a delivery and R5 use it unrounded, as Opportunity cost's
--                             sell-out yardstick does, so the same 7 days read the same pesos on both pages)
--
-- The register (expected loss = likelihood × pesos; ranked by expected loss; red at ₱ an empty day or more, amber at
-- ₱100 or more):
--   R1 the shelf empties before the next batch arrives: P(arrival > the moment the pods run out) under the delivery
--      triangle (the batch on the way, counted from its order moment; else ordered now); pesos = days from that moment
--      to the usual arrival × ₱ an empty day
--   R2 the fund is short on pick-up: P(short) on pick-up; pesos = what waiting for the money costs ÷ P(short), so the
--      expected loss is B4
--   R3 percentage tax due at 3% while the rate is 0%: the owner's likelihood, else 50% (assumed); 3% × net sales to date
--   R4 the supplier slower than the usual delivery: P(L > usual) under the triangle; E[days past usual] ÷ P × ₱ an empty day
--   R5 the supplier can't supply for a week: the owner's likelihood, else 5% (assumed); 7 × ₱ an empty day
--   R6 a payout leaves the next order short: the owner's likelihood, else 10% (assumed); the latest payout's uncovered
--      part (Opportunity cost D1) while no supplier payment followed it, else what the next batch is short at order
--   R7 bad debt: expected bad debt ÷ what is owed; what is owed
-- The next batch to pay for: the oldest batch on the way that still owes (its pick-up counted from its order moment),
-- else the plan's order (the batch the shop needs when the fund can't pay for any piece of it); its pick-up uses the
-- plan's own question, so the chance short matches Restock → Next batch. B1's wait (paid at order) leaves the shelf's
-- own till sales out, as the consultant's "about 6.7 days". Payout: hold = cost − (P20 − fund now) + a month of
-- running costs; suggested = the lower of Safe to distribute and fund now − hold, so it is never above Safe to distribute.
-- The inventory reserve is checked against the batch the plan sizes (Restock → Next batch: with a batch on the way, the
-- batch after it), never against what a batch on the way still owes: Safe to distribute already holds that back as owed
-- to suppliers. SOP 3 and 14: right after each order is recorded, set the reserve to the next batch's Suggested, at
-- least its Minimum. Red below the Minimum, amber below the Suggested, else green (green while the plan has no range).
-- The owner sets R3, R5 and R6 (review_risk, history in risk_reviews; the latest review counts). No function here
-- returns a buyer's name: credit comes from collection_stats_at, which groups buyers inside the database.

-- ───────── The owner's likelihoods ─────────
create table public.risk_reviews (
  id             uuid primary key default gen_random_uuid(),
  risk_id        text not null check (risk_id in ('R3', 'R5', 'R6')),
  likelihood_pct int not null check (likelihood_pct between 0 and 100),
  note           text check (char_length(note) <= 300),
  reviewed_by    uuid not null references public.profiles (id),
  reviewed_at    timestamptz not null default now()
);
create index risk_reviews_risk_idx on public.risk_reviews (risk_id, reviewed_at desc);
create index risk_reviews_reviewed_by_idx on public.risk_reviews (reviewed_by);
alter table public.risk_reviews enable row level security;
revoke all on public.risk_reviews from anon, authenticated;

-- Set how likely R3, R5 or R6 is (owner only). The risks worked out from the records can't be set by hand.
create function public.review_risk(p_id text, p_likelihood_pct int, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_owner() then
    raise exception 'Only the owner can set how likely a risk is.' using errcode = '42501';
  end if;
  if p_id in ('R1', 'R2', 'R4', 'R7') then
    raise exception 'This one is worked out from the records; it can''t be set by hand.' using errcode = '22023';
  end if;
  if p_id is null or p_id not in ('R3', 'R5', 'R6') then
    raise exception 'Pick a risk from the list.' using errcode = '22023';
  end if;
  if p_likelihood_pct is null or p_likelihood_pct < 0 or p_likelihood_pct > 100 then
    raise exception 'Pick a likelihood from 0%% to 100%%.' using errcode = '22023';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'Keep the note to 300 characters.' using errcode = '22023';
  end if;
  insert into public.risk_reviews (risk_id, likelihood_pct, note, reviewed_by)
  values (p_id, p_likelihood_pct, v_note, auth.uid());
end;
$$;

-- ───────── The delivery triangle (lo, usual, hi) ─────────
-- P(X ≤ t).
create function public.risk_tri_cdf(p_t float8, p_a float8, p_c float8, p_b float8)
returns float8
language sql immutable set search_path = ''
as $$
  select case when p_b - p_a < 1e-9 then case when p_t >= p_a then 1::float8 else 0::float8 end
              when p_t <= p_a then 0::float8
              when p_t >= p_b then 1::float8
              when p_t <= p_c then (p_t - p_a) ^ 2 / ((p_b - p_a) * (p_c - p_a))
              else 1 - (p_b - p_t) ^ 2 / ((p_b - p_a) * (p_b - p_c)) end
$$;

-- E[max(0, X − d)]: the days a delivery comes after d, on average.
create function public.risk_tri_excess(p_d float8, p_a float8, p_c float8, p_b float8)
returns float8
language sql immutable set search_path = ''
as $$
  select case when p_b - p_a < 1e-9 then greatest(0, p_a - p_d)
              when p_d <= p_a then (p_a + p_b + p_c) / 3 - p_d
              when p_d >= p_b then 0::float8
              when p_d >= p_c then (p_b - p_d) ^ 3 / (3 * (p_b - p_a) * (p_b - p_c))
              else (p_c - p_d) - ((p_c - p_a) ^ 3 - (p_d - p_a) ^ 3) / (3 * (p_b - p_a) * (p_c - p_a))
                   + (p_b - p_c) ^ 2 / (3 * (p_b - p_a)) end
$$;

-- ───────── The report as of p_at (internal) ─────────
-- Returns the RiskReport of lib/risk.ts.
create function public.risk_at(p_at timestamptz)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  c_day      constant interval := interval '1 second' * 86400;
  c_tax_bp   constant numeric := 300;     -- the percentage tax the accountant may confirm (3%)
  v_today    date := (p_at at time zone 'Asia/Manila')::date;
  v_plan     jsonb;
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
  v_d        float8;
  v_r1_p     numeric := 0;
  v_r1_days  numeric := 0;
  v_order_by timestamptz;
  v_ion      jsonb := 'null';
  v_stock    jsonb;
  -- payout
  v_kept     numeric;
  v_safe     numeric;
  v_month    numeric;
  v_hold     numeric;
  v_sugg     numeric;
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
begin
  v_plan := public.batch_plan_at(p_at);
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
    v_nhi := greatest(0, v_hi - v_s);
  elsif v_plan -> 'current_batch' <> 'null'::jsonb then
    v_src := 'plan';
    v_nb_no := (v_plan -> 'target' ->> 'batch_no')::int;
    v_cost := case when (v_plan -> 'order' ->> 'pieces')::int > 0 then (v_plan -> 'order' ->> 'cost_cents')::numeric
                   when (v_plan -> 'need' ->> 'pieces')::numeric > 0 then (v_plan -> 'need' ->> 'cost_cents')::numeric end;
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
    v_pick := public.fund_odds(v_basis, v_q || jsonb_build_object('wait', true));
    -- pesos from the unrounded days (wait_exact); the report shows the days to 2 decimals
    v_wait_c := round(coalesce((v_pick ->> 'wait_exact')::numeric, 0) * v_ed);
    -- B1: paid at order, how long until the fund has it without a top-up (the till sales of the shelf left out)
    if v_short > 0 then
      v_ord := public.fund_odds(v_basis, jsonb_build_object('cost_cents', v_cost, 'lead_lo', 0, 'lead', 0, 'lead_hi', 0,
                                                            'lines', v_lines, 'with_new_sales', false, 'wait', true));
      v_wait_o := (v_ord ->> 'wait_days')::numeric;
      v_wait_oc := round(coalesce((v_ord ->> 'wait_exact')::numeric, 0) * v_ed);
    else
      v_wait_o := 0;
      v_wait_oc := 0;
    end if;
    -- B5: a fixed delivery at the fastest days; buyers paying 1.5 times slower
    v_fast := public.fund_odds(v_basis, v_q || jsonb_build_object('lead_lo', v_nlo, 'lead', v_nlo, 'lead_hi', v_nlo, 'wait', false));
    v_slowr := public.fund_odds(v_slow, v_q || jsonb_build_object('wait', false));
    v_nb := jsonb_build_object(
      'source', v_src, 'batch_no', v_nb_no, 'cost_cents', v_cost::bigint, 'fund_now_cents', v_fund0::bigint,
      'short_at_order_cents', v_short::bigint, 'wait_days_at_order', v_wait_o, 'wait_cost_at_order_cents', v_wait_oc::bigint,
      'terms', 'unknown',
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
  -- R1's arrival: the first batch on the way (its delivery triangle counted from its order moment, less the days
  -- already gone), else a batch ordered now. The shelf empties when the pods on it run out at the steady pace.
  select e into v_first_otw from jsonb_array_elements(v_plan -> 'on_the_way') with ordinality t(e, o) order by o limit 1;
  if v_first_otw is not null then
    select case when (b.created_at at time zone 'Asia/Manila')::date = b.ordered_on then b.created_at
                else (b.ordered_on + time '12:00') at time zone 'Asia/Manila' end
      into v_om from public.stock_batches b where b.id = (v_first_otw ->> 'batch_id')::uuid;
    v_s := greatest(0, extract(epoch from p_at - coalesce(v_om, p_at)) / 86400);
    v_alo := greatest(0, v_lo - v_s);
    v_aL := greatest(0, v_L - v_s);
    v_ahi := greatest(0, v_hi - v_s);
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
  if v_e is not null and v_pace_p > 0 then
    v_d := greatest(0, extract(epoch from v_e - p_at) / 86400);
    v_r1_p := case when v_d <= 0 then 1 else 1 - public.risk_tri_cdf(v_d, v_alo, v_aL, v_ahi) end;
    v_r1_days := greatest(0, extract(epoch from v_arr_at - greatest(v_e, p_at)) / 86400);
  end if;

  v_order_by := (v_plan -> 'target' ->> 'order_by')::timestamptz;
  if v_order_by is not null then
    -- ordered now, the next batch comes after L (spread: the triangle); its shelf empties at order-by + L
    v_d := extract(epoch from v_order_by - p_at) / 86400 + v_L;
    v_ion := jsonb_build_object(
      'empty_days', round(greatest(0, extract(epoch from p_at - v_order_by) / 86400)::numeric, 2),
      'cents', round(greatest(0, extract(epoch from p_at - v_order_by) / 86400)::numeric * v_ed)::bigint,
      'spread_empty_days', round(public.risk_tri_excess(v_d, v_lo, v_L, v_hi)::numeric, 2),
      'spread_cents', round(public.risk_tri_excess(v_d, v_lo, v_L, v_hi)::numeric * v_ed)::bigint);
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
  -- The inventory reserve as of p_at (inventory_reserve_at, M1: funds_summary's rule, the latest decision less what
  -- company-paid batches entered since have used); Safe to distribute = the lower of profit kept and spare cash
  -- (finance_now's arithmetic)
  v_kept := public.inventory_reserve_at(p_at);
  v_safe := greatest(0, least((v_tot ->> 'retained')::numeric,
                              (v_tot ->> 'cash')::numeric - greatest(0, (v_tot ->> 'tax_payable')::numeric)
                              - (v_tot ->> 'suppliers_owed')::numeric - v_kept));
  v_month := round(v_run * 30);
  -- E2: what the next batch may still need on pick-up 4 times in 5, plus a month of running costs; E3: no more than that
  v_hold := case when v_cost is not null then greatest(0, v_cost - ((v_pick ->> 'p20_cents')::numeric - v_fund0)) else 0 end
            + v_month;
  v_sugg := greatest(0, least(v_safe, v_fund0 - v_hold));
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
  if jsonb_typeof(v_plan -> 'range') = 'object' then
    v_rfor := jsonb_build_object('batch_no', (v_plan -> 'target' ->> 'batch_no')::int,
                                 'suggested_cents', (v_plan -> 'range' -> 'suggested' ->> 'cost_cents')::bigint,
                                 'min_cents', (v_plan -> 'range' -> 'min' ->> 'cost_cents')::bigint);
  end if;
  v_payout := jsonb_build_object(
    'safe_cents', v_safe::bigint, 'hold_cents', v_hold::bigint, 'suggested_cents', v_sugg::bigint,
    'running_costs_month_cents', v_month::bigint, 'running_costs_guess', v_open < 30,
    'reserve_cents', v_kept::bigint, 'next_batch_cents', v_cost::bigint, 'reserve_for', v_rfor, 'last_release', v_last_rel,
    'status', jsonb_build_object(
      'suggested', case when v_safe > v_sugg then 'amber' else 'green' end,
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

  -- ───────── A. The register ─────────
  if v_hi - v_lo > 1e-9 then
    v_r4_p := 1 - public.risk_tri_cdf(v_L, v_lo, v_L, v_hi);
    v_r4_days := case when v_r4_p > 0 then public.risk_tri_excess(v_L, v_lo, v_L, v_hi) / v_r4_p else 0 end;
  end if;
  v_owed := coalesce((v_credit ->> 'owed_cents')::numeric, 0);
  v_bad := coalesce((v_credit ->> 'expected_bad_debt_cents')::numeric, 0);
  with r (id, likelihood, likelihood_from, impact, expected, facts, reviewed) as (
    values
    ('R1', round(v_r1_p, 4), 'records', round(v_r1_days * v_ed), round(v_r1_p * v_r1_days * v_ed),
     jsonb_build_object('empty_at', v_e, 'arrival_at', v_arr_at, 'days', round(v_r1_days, 2), 'on_the_way', v_first_otw is not null,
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
    'concentration', v_conc, 'tax', v_taxj);
end;
$$;

-- ───────── The report (owner and manager) ─────────
create function public.risk_report()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can see this report.' using errcode = '42501';
  end if;
  return public.risk_at(now());
end;
$$;

revoke all on function public.risk_tri_cdf(float8, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.risk_tri_excess(float8, float8, float8, float8) from public, anon, authenticated;
revoke all on function public.risk_at(timestamptz) from public, anon, authenticated;
revoke all on function public.review_risk(text, int, text) from public, anon;
grant execute on function public.review_risk(text, int, text) to authenticated;
revoke all on function public.risk_report() from public, anon;
grant execute on function public.risk_report() to authenticated;
