-- Collections rule v3 and the exact money odds (M1). Owner: package P1 (see the build design).
--
-- * product_kind: a product is a device when its category's name contains "device"; every other product is a pod.
-- * Collections, v3 (credit-and-collections rec. 5): how long buyers take to pay is learned only from Not-paid-yet
--   sales paid in full whose business day is in the last 180 days (days to collect = the last payment's day − the
--   sale's day). Under 10 of them: usual 7, Late after 7, Very late after 30 (a starting guess). Else usual = the
--   median, Late after the 80th percentile, Very late after the larger of the 95th percentile and Late + 7. What is
--   still owed is grouped by age (today − the sale's day): Usual up to Late, Late up to Very late, Very late after.
-- * Money odds, exact (no Monte Carlo): each open balance comes in by the end of day j from today with chance
--     p = count(d : age ≤ d ≤ age + j) / count(d : d ≥ age)
--   over the days to collect d above (0 past Very late, or with no such d). The money collected is the sum of the
--   balances that come in, each on its own (a Poisson-binomial), worked out exactly in ₱10 steps. With a large credit
--   book the step grows so that one mix stays under about 250,000 cells (open balances × steps owed): ₱10 × ⌈balances ×
--   ₱10 steps owed ÷ 250,000⌉, the balances rounded to it with the remainder carried to the next one (each within a step
--   of its size, the total within half a step). Today's book (about 16 balances, ₱10,000) is far below that, so its odds
--   are the ₱10 ones.
-- * The fund on pick-up: what the company fund can pay now (cash − tax still owed − what arrived batches still owe
--   their supplier; the inventory reserve counts, it is kept for this order) + buyers' money in by the end of the day
--   before pick-up + the shelf's own sales by then (expected) − running costs, over the delivery's whole pick-up days
--   weighted by the delivery triangle.
-- Every function here is internal (as postgres); the reports carry the numbers. None returns a buyer's name: buyers are
-- grouped inside by the app's buyer key (lower case, spaces collapsed) and only amounts and shares come out.

-- ───────── Pods and devices ─────────
create function public.product_kind(p_category uuid)
returns text
language sql stable set search_path = ''
as $$
  select case when exists (select 1 from public.categories c where c.id = p_category and c.name ilike '%device%')
              then 'device' else 'pod' end
$$;

-- ───────── Credit sales as they stood at a moment ─────────
-- Each Not-paid-yet sale entered by p_at and not voided by then: what was paid on it by then, what is still owed, the
-- business day of its last payment, and the buyer key (internal only; it never leaves the database).
create function public.credit_sales_at(p_at timestamptz)
returns table (sale_id uuid, sold_on date, total_cents bigint, paid_cents bigint, balance_cents bigint,
               last_paid_on date, buyer text)
language sql stable set search_path = ''
as $$
  select s.id, s.business_date, s.total_cents::bigint, coalesce(y.paid, 0)::bigint,
         greatest(0, s.total_cents - coalesce(y.paid, 0))::bigint, y.last_on,
         lower(regexp_replace(btrim(coalesce(s.customer_name, '')), '\s+', ' ', 'g'))
    from public.sales s
    left join lateral (select sum(p.amount_cents) as paid, max(p.business_date) as last_on
                         from public.sale_payments p
                        where p.sale_id = s.id and p.created_at <= p_at) y on true
   where s.payment_method = 'unpaid' and s.created_at <= p_at
     and (s.status = 'completed' or s.voided_at > p_at)
$$;

-- The collection rule's inputs at a moment: days to collect of the sales paid in full (sorted), the thresholds, and
-- each open balance's age (days) and size in steps, oldest first. A step is ₱10 (each balance rounded up) while open
-- balances × ₱10 steps owed is at most 250,000 (the cells of one mix); past that it is ₱10 × ⌈that ÷ 250,000⌉ (step_cents)
-- and the balances, oldest first, are rounded to it with the remainder carried to the next one (step i = the running
-- total to i in steps, rounded, less the running total before i, rounded): each balance is within a step of its size
-- and the total within half a step, so the odds don't drift as a whole, and the work stays bounded however large the
-- credit book grows.
create function public.collection_basis_at(p_at timestamptz,
  out paid_days int[], out paid_count int, out guess boolean, out usual_days int, out late_after int,
  out very_late_after int, out open_ages int[], out open_steps int[], out step_cents int)
language sql stable set search_path = ''
as $$
  with t as (select (p_at at time zone 'Asia/Manila')::date as today),
  c as (select * from public.credit_sales_at(p_at)),
  d as (select greatest(0, c.last_paid_on - c.sold_on) as d
          from c, t where c.balance_cents = 0 and c.paid_cents > 0 and c.sold_on >= t.today - 180),
  q as (select array_agg(d.d order by d.d) as arr, count(*)::int as n,
               percentile_disc(0.5) within group (order by d.d) as p50,
               percentile_disc(0.8) within group (order by d.d) as p80,
               percentile_disc(0.95) within group (order by d.d) as p95
          from d),
  k as (select greatest(1, ceil(count(*) * coalesce(sum(ceil(c.balance_cents / 1000.0)), 0) / 250000.0))::int as k
          from c where c.balance_cents > 0),
  ob as (select c.sold_on, c.sale_id, c.balance_cents,
                 sum(c.balance_cents) over (order by c.sold_on, c.sale_id rows unbounded preceding) as cum
            from c where c.balance_cents > 0),
  o as (select coalesce(array_agg(t.today - ob.sold_on order by ob.sold_on, ob.sale_id), '{}') as ages,
               coalesce(array_agg(case when k.k = 1 then ceil(ob.balance_cents / 1000.0)
                                       else round(ob.cum / (1000.0 * k.k)) - round((ob.cum - ob.balance_cents) / (1000.0 * k.k)) end::int
                                  order by ob.sold_on, ob.sale_id), '{}') as steps
          from ob, t, k)
  select coalesce(q.arr, '{}'), q.n, q.n < 10,
         case when q.n < 10 then 7 else q.p50 end,
         case when q.n < 10 then 7 else q.p80 end,
         case when q.n < 10 then 30 else greatest(q.p95, q.p80 + 7) end,
         o.ages, o.steps, 1000 * k.k
    from q, o, k
$$;

-- ───────── What buyers owe (Risk → credit) ─────────
-- Returns the credit object of the Risk report, status included:
--   buckets amber on anything Late, red on anything Very late; days of sales green up to the usual days, amber to 14,
--   red over 14; credit share amber over 80% (7 or 30 days) while the supplier's terms are unknown; largest buyer
--   amber over 25%, red over 50% or when that buyer's balance is Late or Very late; expected bad debt amber over 5% of
--   what is owed, red over 10%. Expected bad debt = Σ balance × Jeffreys PD of its age group, PD = 0.5 ÷ (paid sales
--   whose days to collect reached the group + 1).
create function public.collection_stats_at(p_at timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  with t as (select (p_at at time zone 'Asia/Manila')::date as today),
  b as (select * from public.collection_basis_at(p_at)),
  o as (select c.balance_cents as bal, c.buyer, t.today - c.sold_on as age,
               case when t.today - c.sold_on <= b.late_after then 'usual'
                    when t.today - c.sold_on <= b.very_late_after then 'late' else 'very_late' end as grp
          from public.credit_sales_at(p_at) c, t, b where c.balance_cents > 0),
  -- (count the paid sales and the open balances, not the rows: the outer joins keep one empty row when there are none)
  pd as (select 0.5 / (count(u.d) + 1) as usual,
                0.5 / (count(*) filter (where u.d >= b.late_after + 1) + 1) as late,
                0.5 / (count(*) filter (where u.d >= b.very_late_after + 1) + 1) as very_late
           from b left join lateral unnest(b.paid_days) u(d) on true),
  tot as (select coalesce(sum(o.bal), 0)::numeric as owed, count(o.bal) as n, count(distinct o.buyer) as buyers,
                 coalesce(sum(o.bal) filter (where o.grp = 'usual'), 0) as usual_c,
                 coalesce(sum(o.bal) filter (where o.grp = 'late'), 0) as late_c,
                 coalesce(sum(o.bal) filter (where o.grp = 'very_late'), 0) as very_late_c,
                 count(*) filter (where o.grp = 'late') as late_n,
                 count(*) filter (where o.grp = 'very_late') as very_late_n,
                 coalesce(max(o.age), 0) as oldest,
                 coalesce(sum(o.bal * case o.grp when 'usual' then pd.usual when 'late' then pd.late
                                                  else pd.very_late end), 0) as bad_debt
            from pd left join o on true),
  byb as (select o.buyer, sum(o.bal)::numeric as cents, bool_or(o.grp <> 'usual') as overdue,
                 row_number() over (order by sum(o.bal) desc, bool_or(o.grp <> 'usual') desc) as rk
            from o group by o.buyer),
  conc as (select max(byb.cents) filter (where byb.rk = 1) as top, coalesce(sum(byb.cents) filter (where byb.rk <= 3), 0) as top3,
                  bool_or(byb.overdue) filter (where byb.rk = 1) as top_overdue,
                  sum((byb.cents / nullif(tot.owed, 0)) ^ 2) as hhi
             from tot left join byb on true group by tot.owed),
  s as (select s.business_date as day, s.total_cents::numeric as cents, s.payment_method = 'unpaid' as credit
          from public.sales s where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at)),
  sh as (select sum(s.cents) filter (where s.credit and s.day between t.today - 6 and t.today)
                  / nullif(sum(s.cents) filter (where s.day between t.today - 6 and t.today), 0) as d7,
                sum(s.cents) filter (where s.credit and s.day between t.today - 29 and t.today)
                  / nullif(sum(s.cents) filter (where s.day between t.today - 29 and t.today), 0) as d30,
                sum(s.cents) filter (where s.credit) / nullif(sum(s.cents), 0) as all_time,
                sum(s.cents) filter (where s.day between t.today - 29 and t.today) as net30,
                least(30, t.today - min(s.day) + 1) as open_days
           from t left join s on true group by t.today),
  r as (select tot.*, b.*, pd.usual as pd_u, pd.late as pd_l, pd.very_late as pd_v,
               conc.top / nullif(tot.owed, 0) as top_share, conc.top3 / nullif(tot.owed, 0) as top3_share,
               conc.top_overdue, 1 / nullif(conc.hhi, 0) as equiv,
               tot.owed / nullif(sh.net30 / nullif(sh.open_days, 0), 0) as days_of_sales,
               sh.d7, sh.d30, sh.all_time
          from tot, b, pd, conc, sh)
  select jsonb_build_object(
    'paid_count', r.paid_count, 'guess', r.guess, 'usual_days', r.usual_days, 'late_after', r.late_after,
    'very_late_after', r.very_late_after,
    'owed_cents', r.owed::bigint, 'owed_sales', r.n, 'owed_buyers', r.buyers,
    'usual_cents', r.usual_c::bigint, 'late_cents', r.late_c::bigint, 'very_late_cents', r.very_late_c::bigint,
    'late_sales', r.late_n, 'very_late_sales', r.very_late_n, 'oldest_days', r.oldest,
    'days_of_sales', round(r.days_of_sales, 2),
    'credit_share_7d', round(r.d7, 4), 'credit_share_30d', round(r.d30, 4), 'credit_share_to_date', round(r.all_time, 4),
    'top_buyer_share', round(r.top_share, 4), 'top3_share', round(r.top3_share, 4),
    'buyers_equivalent', round(r.equiv, 2),
    'pd', jsonb_build_object('usual', round(r.pd_u, 4), 'late', round(r.pd_l, 4), 'very_late', round(r.pd_v, 4)),
    'expected_bad_debt_cents', round(r.bad_debt)::bigint,
    'status', jsonb_build_object(
      'buckets', case when r.very_late_c > 0 then 'red' when r.late_c > 0 then 'amber' else 'green' end,
      'days_of_sales', case when r.days_of_sales is null then null when r.days_of_sales <= r.usual_days then 'green'
                            when r.days_of_sales <= 14 then 'amber' else 'red' end,
      'credit_share', case when r.d7 is null and r.d30 is null then null
                           when greatest(coalesce(r.d7, 0), coalesce(r.d30, 0)) > 0.8 then 'amber' else 'green' end,
      'concentration', case when r.owed = 0 then 'green' when r.top_share > 0.5 or r.top_overdue then 'red'
                            when r.top_share > 0.25 then 'amber' else 'green' end,
      'bad_debt', case when r.owed = 0 then 'green' when r.bad_debt / r.owed > 0.10 then 'red'
                       when r.bad_debt / r.owed > 0.05 then 'amber' else 'green' end))
  from r
$$;

-- ───────── The exact distribution of what buyers pay ─────────
-- The chance each open balance (by age) is paid by the end of day p_day from today, from the pool of days to collect.
create function public.collection_chances(p_ages int[], p_pool int[], p_very_late int, p_day int)
returns float8[]
language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(case
           when p_day < 0 or a.age > p_very_late then 0::float8
           else coalesce((select (count(*) filter (where d.d <= a.age + p_day))::float8 / nullif(count(*), 0)
                            from unnest(p_pool) d(d) where d.d >= a.age), 0) end order by a.i), '{}')
    from unnest(p_ages) with ordinality a(age, i)
$$;

-- Each balance (in ₱10 steps) comes in with its chance or not, independently: the reachable totals and their chances,
-- smallest first (dp'[s] = dp[s] × (1 − p) + dp[s − b] × p). Kept as one dense array indexed by the step: the same sums
-- as merging the two shifted lists and adding equal totals, about 3 times faster with many open balances (one pass of
-- array lookups per balance instead of a sort or hash of every reachable total); totals with chance 0 are left out.
create function public.collection_mix(p_steps int[], p_chances float8[], out steps int[], out chances float8[])
language plpgsql immutable set search_path = ''
as $$
declare
  v_i   int;
  v_q   float8;
  v_n   int;
  v_dp  float8[] := array[1::float8];   -- v_dp[s + 1] = the chance of s steps in all
  v_len int := 1;
begin
  for v_i in 1 .. coalesce(array_length(p_steps, 1), 0) loop
    v_q := p_chances[v_i];
    v_n := p_steps[v_i];
    continue when v_q is null or v_q <= 0 or v_n is null or v_n <= 0;
    if v_q >= 1 then
      v_dp := array_fill(0::float8, array[v_n]) || v_dp;
    else
      v_dp := array(select coalesce(v_dp[g], 0) * (1 - v_q) + coalesce(v_dp[g - v_n], 0) * v_q
                      from generate_series(1, v_len + v_n) g order by g);
    end if;
    v_len := v_len + v_n;
  end loop;
  select array_agg(g - 1 order by g), array_agg(v_dp[g] order by g) into steps, chances
    from generate_series(1, v_len) g where v_dp[g] > 0;
end;
$$;

-- The money buyers pay by the end of day p_day counted from today (0 = today), exactly: one row per amount that can
-- come in, with its chance (rows with a chance above 0; the chances add up to 1). p_scale stretches the days buyers
-- take to pay (each ⌈d × p_scale⌉), for the "collections slower" what-if.
create function public.collection_odds_at(p_at timestamptz, p_day int, p_scale numeric default 1)
returns table (cents bigint, p double precision)
language plpgsql stable set search_path = ''
as $$
declare
  b record;
  m record;
begin
  select * into b from public.collection_basis_at(p_at);
  select * into m from public.collection_mix(b.open_steps,
    public.collection_chances(b.open_ages, array(select ceil(d * coalesce(p_scale, 1))::int from unnest(b.paid_days) d),
                              b.very_late_after, p_day));
  return query select (u.s::bigint * b.step_cents), u.c from unnest(m.steps, m.chances) u(s, c) where u.c > 0 order by u.s;
end;
$$;

-- ───────── The fund on pick-up ─────────
-- What the money odds need at one moment (one Finance run): the fund now, running costs a day, the share of sales on
-- credit to date, the days to collect (stretched by p_scale) and the open balances.
--   fund now = cash − tax still owed − what arrived batches still owe their supplier (Finance's supplier reserve less
--   what batches on the way still owe: that is either the cost being tested or due_first_cents, never twice). The
--   inventory reserve counts: it is kept for this order.
--   running costs a day = expenses other than tax to date ÷ days open (the last 90 days once the shop is older).
create function public.money_basis_at(p_at timestamptz, p_scale numeric default 1)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_today date := (p_at at time zone 'Asia/Manila')::date;
  v_d jsonb;
  v_otw numeric;
  v_first date;
  v_days int;
  v_run numeric;
  v_share numeric;
  b record;
begin
  v_d := public.finance_derive(public.finance_totals(v_today));
  select coalesce(sum(greatest(0, bm.cost_cents - coalesce((select sum(y.amount_cents) from public.batch_payments y
                                                             where y.batch_id = bm.batch_id and y.paid_on <= v_today), 0))), 0)
    into v_otw
    from public.batch_money() bm
   where bm.received_on is null and bm.ordered_day <= v_today;
  select min(s.business_date) into v_first from public.sales s where s.created_at <= p_at;
  v_days := greatest(1, v_today - coalesce(least(v_first, v_today), v_today) + 1);
  if v_days > 90 then
    select coalesce(sum(e.amount_cents), 0) / 90.0 into v_run
      from public.expenses e where e.category <> 'tax' and e.spent_on between v_today - 89 and v_today;
  else
    v_run := (v_d ->> 'opex')::numeric / v_days;
  end if;
  select sum(s.total_cents) filter (where s.payment_method = 'unpaid')::numeric / nullif(sum(s.total_cents), 0)
    into v_share
    from public.sales s where s.created_at <= p_at and (s.status = 'completed' or s.voided_at > p_at);
  select * into b from public.collection_basis_at(p_at);
  return jsonb_build_object(
    'at', p_at, 'today', v_today,
    'frac', extract(epoch from p_at - (v_today::timestamp at time zone 'Asia/Manila')) / 86400,
    'fund0', (v_d ->> 'cash')::numeric - greatest(0, (v_d ->> 'tax_payable')::numeric)
             - ((v_d ->> 'suppliers_owed')::numeric - v_otw),
    'run_day', v_run, 'credit_share', coalesce(v_share, 0),
    'pool', to_jsonb(array(select ceil(d * coalesce(p_scale, 1))::int from unnest(b.paid_days) d order by 1)),
    'very_late_after', b.very_late_after, 'ages', to_jsonb(b.open_ages), 'steps', to_jsonb(b.open_steps),
    'step_cents', b.step_cents);
end;
$$;

-- The inventory reserve as of p_at (funds_summary's rule, by entry time): the owners' latest decision entered by p_at,
-- less what batches entered since (by p_at) cost the company fund (their cost less the owners' and investors' payments).
-- Equals finance_now()'s inventory_reserve when p_at = now().
create function public.inventory_reserve_at(p_at timestamptz)
returns numeric
language sql stable set search_path = ''
as $$
  select coalesce((
    select greatest(0, d.amount_cents
                       - coalesce((select sum(x.cost_cents - x.paid_owner_cents - x.paid_investment_cents)
                                     from public.batch_money() x join public.stock_batches b on b.id = x.batch_id
                                    where b.created_at > d.created_at and b.created_at <= p_at
                                      and x.cost_cents - x.paid_owner_cents - x.paid_investment_cents > 0), 0))
      from (select f.amount_cents, f.created_at from public.fund_set_asides f where f.created_at <= p_at
             order by f.created_at desc limit 1) d), 0)::numeric
$$;

-- The shelf's own sales by x days from now, as money in the fund (expected values), counting buyers' money in by the
-- end of day p_j from today: each line {pieces, pace, price} sells min(pieces, pace × x) pieces; the cash share is
-- paid at the till, and each piece sold on credit adds its price × the share of buyers who pay within the days from
-- its sale day to day p_j (p_le[d + 1] = share of the days to collect ≤ d).
create function public.fund_shelf_cash(p_n int[], p_v float8[], p_c float8[], p_x float8, p_j int, p_frac float8,
                                       p_cs float8, p_le float8[], p_new boolean)
returns float8
language plpgsql immutable set search_path = ''
as $$
declare
  v_cash float8 := 0;
  v_i    int;
  v_g    int;
  v_t    float8;
  v_dmax int;
begin
  if not p_new then
    return 0;
  end if;
  for v_i in 1 .. coalesce(array_length(p_n, 1), 0) loop
    continue when p_n[v_i] is null or p_n[v_i] <= 0 or p_v[v_i] is null or p_v[v_i] <= 0;
    v_cash := v_cash + least(p_n[v_i], p_v[v_i] * p_x) * p_c[v_i] * (1 - p_cs);
    for v_g in 0 .. p_n[v_i] - 1 loop
      v_t := (v_g + 0.5) / p_v[v_i];
      exit when v_t >= p_x;
      v_dmax := p_j - floor(p_frac + v_t)::int;
      if v_dmax >= 0 then
        v_cash := v_cash + p_c[v_i] * p_cs * coalesce(p_le[least(v_dmax, array_length(p_le, 1) - 1) + 1], 0);
      end if;
    end loop;
  end loop;
  return v_cash;
end;
$$;

-- The odds themselves, from a basis (money_basis_at) and the question p (see fund_on_pickup_at). Also takes, for the
-- callers in this build: wait (default true: work out wait_days, and wait_exact unrounded for the pesos), mixture
-- (default false: return the weighted values as mix_v / mix_w), cover_cents (the first day the fund covers that much at
-- 90%: cover_by, cover_p).
create function public.fund_odds(p_basis jsonb, p jsonb)
returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_at       timestamptz := (p_basis ->> 'at')::timestamptz;
  v_today    date := (p_basis ->> 'today')::date;
  v_frac     float8 := (p_basis ->> 'frac')::float8;
  v_fund0    float8 := (p_basis ->> 'fund0')::float8;
  v_run      float8 := (p_basis ->> 'run_day')::float8;
  v_cs       float8 := (p_basis ->> 'credit_share')::float8;
  v_vlate    int := (p_basis ->> 'very_late_after')::int;
  v_pool     int[] := array(select x::int from jsonb_array_elements_text(p_basis -> 'pool') x);
  v_ages     int[] := array(select x::int from jsonb_array_elements_text(p_basis -> 'ages') x);
  v_steps    int[] := array(select x::int from jsonb_array_elements_text(p_basis -> 'steps') x);
  v_unit     float8 := coalesce((p_basis ->> 'step_cents')::float8, 1000);   -- centavos a step (₱10 unless the book is large)
  v_cost     float8 := coalesce((p ->> 'cost_cents')::float8, 0);
  v_due      float8 := coalesce((p ->> 'due_first_cents')::float8, 0);
  v_lead     float8 := coalesce((p ->> 'lead')::float8, 7);
  v_lo       float8;
  v_hi       float8;
  v_start    timestamptz := coalesce((p ->> 'start')::timestamptz, v_at);
  v_new      boolean := coalesce((p ->> 'with_new_sales')::boolean, true);
  v_want_wait boolean := coalesce((p ->> 'wait')::boolean, true);
  v_want_mix boolean := coalesce((p ->> 'mixture')::boolean, false);
  v_cover    float8 := (p ->> 'cover_cents')::float8;
  v_off      float8;
  v_fixed    boolean;
  v_at_order boolean;
  -- the shelf's lines
  v_ln_n     int[];
  v_ln_v     float8[];
  v_ln_c     float8[];
  -- share of the pool paid within d days: v_le[d + 1], d = 0 .. max
  v_le       float8[];
  v_pool_n   int := coalesce(array_length(v_pool, 1), 0);
  -- pick-up days
  v_pk       int[] := '{}';
  v_px       float8[] := '{}';
  v_pw       float8[] := '{}';
  v_k        int;
  v_x        float8;
  v_u        float8;
  v_w        float8;
  v_wsum     float8;
  -- the collection distribution, cached for the last chances
  v_q        float8[];
  v_last_q   float8[];
  v_ms       int[];
  v_mc       float8[];
  -- the mixture
  v_mv       float8[] := '{}';
  v_mw       float8[] := '{}';
  v_base     float8;
  v_i        int;
  v_d        int;
  v_j        int;
  v_cw       float8;
  v_s        float8;
  v_wait     float8 := 0;
  v_cover_by date;
  v_cover_p  float8;
  v_best_p   float8 := 0;
begin
  v_lo := coalesce((p ->> 'lead_lo')::float8, v_lead);
  v_hi := coalesce((p ->> 'lead_hi')::float8, v_lead);
  if v_lo < 0 or v_lo > v_lead or v_lead > v_hi then
    raise exception 'Delivery days must be 0 or more, with lead_lo ≤ lead ≤ lead_hi' using errcode = '22023';
  end if;
  v_off := greatest(0, extract(epoch from v_start - v_at) / 86400);
  select coalesce(array_agg(coalesce((e ->> 'pieces')::int, 0) order by o), '{}'),
         coalesce(array_agg(coalesce((e ->> 'pace')::float8, 0) order by o), '{}'),
         coalesce(array_agg(coalesce((e ->> 'price_cents')::float8, 0) order by o), '{}')
    into v_ln_n, v_ln_v, v_ln_c
    from jsonb_array_elements(coalesce(p -> 'lines', '[]'::jsonb)) with ordinality l(e, o);
  v_le := array(select (select count(*) from unnest(v_pool) q where q <= g)::float8 / greatest(v_pool_n, 1)
                  from generate_series(0, coalesce((select max(q) from unnest(v_pool) q), 0)) g);

  -- Pick-up on whole days from today: day k's middle, x = k + 0.5 − frac days from now, inside the delivery triangle
  -- (start + lo, start + lead, start + hi), weighted by its density. A fixed delivery: that one moment, weight 1.
  v_fixed := v_hi - v_lo < 1e-9;
  v_at_order := v_fixed and v_lead = 0;
  if not v_fixed then
    for v_k in floor(v_frac + v_off + v_lo)::int .. ceil(v_frac + v_off + v_hi)::int loop
      v_x := v_k + 0.5 - v_frac;
      v_u := v_x - v_off;
      continue when v_u <= v_lo or v_u >= v_hi;
      v_w := case when v_u < v_lead then 2 * (v_u - v_lo) / ((v_hi - v_lo) * (v_lead - v_lo))
                  else 2 * (v_hi - v_u) / ((v_hi - v_lo) * (v_hi - v_lead)) end;
      continue when v_w <= 0;
      v_pk := v_pk || v_k;
      v_px := v_px || v_x;
      v_pw := v_pw || v_w;
    end loop;
  end if;
  if coalesce(array_length(v_pk, 1), 0) = 0 then
    v_fixed := true;
    v_pk := array[floor(v_frac + v_off + v_lead)::int];
    v_px := array[v_off + v_lead];
    v_pw := array[1::float8];
  end if;
  select sum(w) into v_wsum from unnest(v_pw) w;
  v_pw := array(select w / v_wsum from unnest(v_pw) with ordinality u(w, o) order by o);

  -- One pass over the days from the first pick-up day: day d's pick-up sees buyers' money in by the end of day d − 1.
  -- Paid on pick-up, wait_days = Σ over the pick-up day and the days after it of P(fund < cost), each pick-up day
  -- weighted (horizon 60 days, stops once that chance is under 0.001).
  v_cw := 0;
  v_d := v_pk[1];
  loop
    v_j := v_d - 1;
    v_x := v_px[1] + (v_d - v_pk[1]);
    v_q := public.collection_chances(v_ages, v_pool, v_vlate, v_j);
    if v_last_q is null or v_q is distinct from v_last_q then
      select m.steps, m.chances into v_ms, v_mc from public.collection_mix(v_steps, v_q) m;
      v_last_q := v_q;
    end if;
    -- the fund on day d, less the steps buyers pay: now + the shelf's own sales by then − running costs − due first
    v_base := public.fund_shelf_cash(v_ln_n, v_ln_v, v_ln_c, v_x, v_j, v_frac, v_cs, v_le, v_new)
              + v_fund0 - v_run * v_x - v_due;
    v_i := array_position(v_pk, v_d);
    if v_i is not null then
      v_cw := v_cw + v_pw[v_i];
      v_mv := v_mv || array(select v_base + s * v_unit from unnest(v_ms) with ordinality u(s, o) order by o);
      v_mw := v_mw || array(select c * v_pw[v_i] from unnest(v_mc) with ordinality u(c, o) order by o);
    end if;
    if v_want_wait and not v_at_order then
      select coalesce(sum(u.c) filter (where v_base + u.s * v_unit < v_cost), 0) into v_s from unnest(v_ms, v_mc) u(s, c);
      v_wait := v_wait + v_cw * v_s;
      exit when v_d >= v_pk[array_length(v_pk, 1)] and (v_s < 0.001 or v_d >= v_pk[array_length(v_pk, 1)] + 60);
    else
      exit when v_d >= v_pk[array_length(v_pk, 1)];
    end if;
    v_d := v_d + 1;
  end loop;

  -- Paid at order (a fixed delivery of 0 days): wait_days = Σ over the ends of the days from the order day of
  -- P(fund < cost), the money of each day counted at its end (horizon 60 days).
  if v_want_wait and v_at_order then
    v_wait := 0;
    for v_d in v_pk[1] .. v_pk[1] + 60 loop
      v_x := v_d + 1 - v_frac;
      v_q := public.collection_chances(v_ages, v_pool, v_vlate, v_d);
      if v_q is distinct from v_last_q then
        select m.steps, m.chances into v_ms, v_mc from public.collection_mix(v_steps, v_q) m;
        v_last_q := v_q;
      end if;
      v_base := public.fund_shelf_cash(v_ln_n, v_ln_v, v_ln_c, v_x, v_d, v_frac, v_cs, v_le, v_new)
                + v_fund0 - v_run * v_x - v_due;
      select coalesce(sum(u.c) filter (where v_base + u.s * v_unit < v_cost), 0) into v_s from unnest(v_ms, v_mc) u(s, c);
      v_wait := v_wait + v_s;
      exit when v_s < 0.001;
    end loop;
  end if;

  -- The first day whose end sees the fund cover cover_cents in 9 cases out of 10.
  if v_cover is not null then
    for v_d in 0 .. 60 loop
      v_x := v_d + 1 - v_frac;
      v_q := public.collection_chances(v_ages, v_pool, v_vlate, v_d);
      if v_q is distinct from v_last_q then
        select m.steps, m.chances into v_ms, v_mc from public.collection_mix(v_steps, v_q) m;
        v_last_q := v_q;
      end if;
      v_base := public.fund_shelf_cash(v_ln_n, v_ln_v, v_ln_c, v_x, v_d, v_frac, v_cs, v_le, v_new)
                + v_fund0 - v_run * v_x - v_due;
      select coalesce(sum(u.c) filter (where v_base + u.s * v_unit >= v_cover), 0) into v_s from unnest(v_ms, v_mc) u(s, c);
      v_best_p := greatest(v_best_p, v_s);
      if v_s >= 0.9 then
        v_cover_by := v_today + v_d;
        v_cover_p := v_s;
        exit;
      end if;
    end loop;
    v_cover_p := coalesce(v_cover_p, v_best_p);
  end if;

  return (
    with m as (select u.v, u.w from unnest(v_mv, v_mw) u(v, w)),
    c as (select m.v, sum(m.w) over (order by m.v rows unbounded preceding) as cw from m),
    tw as (select sum(m.w) as tw from m)
    select jsonb_build_object(
      -- centavos rounded half away from zero (numeric), as everywhere else; round(float8) would round half to even
      'mean_cents', round(((select sum(m.v * m.w) from m) / tw.tw)::numeric)::bigint,
      'p5_cents', (select round(c.v::numeric)::bigint from c where c.cw >= 0.05 * tw.tw - 1e-12 order by c.v limit 1),
      'p20_cents', (select round(c.v::numeric)::bigint from c where c.cw >= 0.20 * tw.tw - 1e-12 order by c.v limit 1),
      'p50_cents', (select round(c.v::numeric)::bigint from c where c.cw >= 0.50 * tw.tw - 1e-12 order by c.v limit 1),
      'p_short', round(((select coalesce(sum(m.w), 0) from m where m.v < v_cost) / tw.tw)::numeric, 4),
      'e_short_cents', round(((select coalesce(sum(greatest(0, v_cost - m.v) * m.w), 0) from m) / tw.tw)::numeric)::bigint,
      'wait_days', case when v_want_wait then round(v_wait::numeric, 2) end,
      -- unrounded, for the pesos worked out from it (the reports show wait_days; fund_on_pickup_at leaves this out)
      'wait_exact', case when v_want_wait then v_wait end,
      'pickup_from', v_today + v_pk[1], 'pickup_to', v_today + v_pk[array_length(v_pk, 1)])
      || case when v_want_mix then jsonb_build_object('mix_v', to_jsonb(v_mv), 'mix_w', to_jsonb(v_mw)) else '{}'::jsonb end
      || case when v_cover is not null then jsonb_build_object('cover_by', v_cover_by, 'cover_p', round(v_cover_p::numeric, 4))
              else '{}'::jsonb end
    from tw);
end;
$$;

-- The fund on pick-up day (internal). p:
--   cost_cents       what must be paid on pick-up (P(short) and the expected gap are against it; default 0)
--   due_first_cents  owed on batches that are paid first (default 0)
--   lead_lo, lead, lead_hi  days from start to pick-up: a triangle; all equal = a fixed delivery (default 7)
--   start            the moment the delivery clock starts (default p_at)
--   lines            [{pieces, pace, price_cents}]: the stock on the shelf and its steady pace a day
--   scale            stretches the days buyers take to pay (default 1); with_new_sales (default true)
-- Returns {mean_cents, p5_cents, p20_cents, p50_cents, p_short, e_short_cents, wait_days, pickup_from, pickup_to}:
-- the mixture over the whole pick-up days (pickup_from .. pickup_to); P20 = what the fund has on pick-up 4 times in 5.
-- wait_days = Σ over the pick-up day and the days after it of P(fund < cost) (horizon 60 days). With lead_lo = lead =
-- lead_hi = 0 it answers "paid at order": Σ over the ends of the days from today of P(fund < cost), i.e. how many days
-- until the money is there, on average.
create function public.fund_on_pickup_at(p_at timestamptz, p jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('mean_cents', r -> 'mean_cents', 'p5_cents', r -> 'p5_cents', 'p20_cents', r -> 'p20_cents',
                            'p50_cents', r -> 'p50_cents', 'p_short', r -> 'p_short', 'e_short_cents', r -> 'e_short_cents',
                            'wait_days', r -> 'wait_days', 'pickup_from', r -> 'pickup_from', 'pickup_to', r -> 'pickup_to')
    from (select public.fund_odds(public.money_basis_at(p_at, coalesce((p ->> 'scale')::numeric, 1)),
                                  coalesce(p, '{}'::jsonb) - 'wait' - 'mixture' - 'cover_cents') as r) x
$$;

-- Grants: everything here is internal (the reports call it as their owner).
revoke all on function public.product_kind(uuid) from public, anon, authenticated;
revoke all on function public.credit_sales_at(timestamptz) from public, anon, authenticated;
revoke all on function public.collection_basis_at(timestamptz) from public, anon, authenticated;
revoke all on function public.collection_stats_at(timestamptz) from public, anon, authenticated;
revoke all on function public.collection_chances(int[], int[], int, int) from public, anon, authenticated;
revoke all on function public.collection_mix(int[], float8[]) from public, anon, authenticated;
revoke all on function public.collection_odds_at(timestamptz, int, numeric) from public, anon, authenticated;
revoke all on function public.money_basis_at(timestamptz, numeric) from public, anon, authenticated;
revoke all on function public.inventory_reserve_at(timestamptz) from public, anon, authenticated;
revoke all on function public.fund_shelf_cash(int[], float8[], float8[], float8, int, float8, float8, float8[], boolean)
  from public, anon, authenticated;
revoke all on function public.fund_odds(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.fund_on_pickup_at(timestamptz, jsonb) from public, anon, authenticated;
