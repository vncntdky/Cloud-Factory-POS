-- Owed to the owner (Pay back) and the money places: Register, GCash, Maya, Bank (8 Dec 2026).
-- Builds on 20261207000000_scorecard_cash_and_owed_days.sql.
-- Kept in three files only so each can be applied live in one call: this one (columns, tables, Finance, the reserve,
-- the order of money, the money places, finance_now), 20261208000001_owner_money_rpcs.sql (what people call) and
-- 20261208000002_owner_money_reports.sql (period_report_at, opportunity_at, risk_at).
--
-- It reverses the 26 Nov rule "owner money is capital, never paid back" (20261126000000_batch_orders.sql): the owner's
-- money can now be marked to be paid back.
--   * batch_payments.pay_back (owner money only) and capital_contributions.pay_back: true = the company pays it back
--     (Owed to the owner), false = kept in the shop (owner capital). A new owner payment or capital entry defaults to
--     true. The column default (false) keeps every row already there, and batch_existing_stock's earlier stock, kept in.
--     Only the owner changes the mark (set_owner_money_mark, or pay_back on a payment or capital entry); an investment is
--     always kept in. The mark applies from the day the money was put in.
--   * owner_repayments: pay-backs (owner only). The total paid back by any day can never be more than what was lent by
--     that day (owner_debt_guard).
--   * Finance: owed_owner = lent − paid back; capital = capital put in + the owners' stock payments − lent (kept in +
--     investment); cash goes down by what is paid back. The balance identity becomes
--       cash + receivables + inventory + on the way = tax payable + owed to suppliers + owed to the owner + capital
--       + profit kept.
--   * The order of money (payout_limits): tax → suppliers → the inventory reserve → owed to the owner → payouts.
--     can_pay_back = 0 while a reserve decision is due, else the lower of owed and the cash after tax, suppliers and the
--     reserve. Safe to distribute = 0 while the owner is owed anything; else the lower of profit kept and that cash.
--     finance_now, period_report_at and risk_at all take it from this one helper.
--   * The reserve: only kept-in owner money and investment are "not the company's" (batch_company_cost, used by
--     funds_summary, inventory_reserve_at and reserve_decision_due_at), so owner money to be paid back uses the reserve
--     and makes Finance ask again.
--   * Money places: cash (shown as Register), gcash, maya, bank (bank transfers and card payments). wallet on company
--     supplier payments, expenses, payouts, pay-backs and capital ("put into"). Money in by a method goes to its place
--     (wallet_of). A place's balance = its last count + money in after it − money paid from it after it − moves to cash
--     after it (wallet_now). Money out of GCash, Maya or the bank above its balance in the records is refused
--     (wallet_check, one lock per place). cash_moves: Move to cash (owner, manager; the fee is a 'fees' expense paid from
--     that place). money_counts: the register (owner, manager) and GCash, Maya and the bank (owner only); the first count
--     of a place is its opening count. The register should hold Finance's cash − the other places.
--   * Reports: the scorecard's cash walk gains "Paid back" (cash.repaid_cents), and now gains owed_owner_cents and
--     can_pay_back_cents; Risk's payout gains owed_owner_cents, can_pay_back_cents and reserve_due, and its Safe to
--     distribute and Suggested follow the strict order; Opportunity cost's fund counts pay-backs as money out.
-- Planning (money_basis_at, fund_on_pickup_at, batch_plan) is unchanged: a pay-back lowers cash, so it lowers the fund.
-- Function bodies changed here are copies of their latest versions, with the changes marked "(8 Dec)".

-- ───────── Columns ─────────
alter table public.batch_payments
  add column pay_back boolean not null default false,
  add column wallet text not null default 'cash' check (wallet in ('cash', 'gcash', 'maya', 'bank')),
  add constraint batch_payments_pay_back_owner check (not pay_back or source = 'owner'),
  add constraint batch_payments_wallet_company check (wallet = 'cash' or source = 'company');
alter table public.capital_contributions
  add column pay_back boolean not null default false,
  add column wallet text not null default 'cash' check (wallet in ('cash', 'gcash', 'maya', 'bank'));
alter table public.expenses
  add column wallet text not null default 'cash' check (wallet in ('cash', 'gcash', 'maya', 'bank'));
alter table public.fund_releases
  add column wallet text not null default 'cash' check (wallet in ('cash', 'gcash', 'maya', 'bank'));
-- Payment fees always came off the e-wallet (finance_now's old register rule): keep that.
update public.expenses set wallet = 'gcash' where category = 'fees';

-- ───────── New tables: pay-backs, moves to cash, counts ─────────
create table public.owner_repayments (
  id            uuid primary key default gen_random_uuid(),
  amount_cents  bigint not null check (amount_cents between 1 and 100000000000),
  paid_on       date not null default public.manila_today(),
  wallet        text not null default 'cash' check (wallet in ('cash', 'gcash', 'maya', 'bank')),
  note          text check (char_length(note) <= 200),
  created_by    uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index owner_repayments_created_by_idx on public.owner_repayments (created_by);

create table public.cash_moves (
  id              uuid primary key default gen_random_uuid(),
  from_wallet     text not null check (from_wallet in ('gcash', 'maya', 'bank')),
  amount_cents    bigint not null check (amount_cents between 1 and 100000000000),
  fee_expense_id  uuid references public.expenses (id) on delete set null,   -- the fee is that expense's amount
  moved_on        date not null default public.manila_today(),
  note            text check (char_length(note) <= 200),
  created_by      uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index cash_moves_created_by_idx on public.cash_moves (created_by);
create index cash_moves_fee_expense_idx on public.cash_moves (fee_expense_id);

create table public.money_counts (
  id              uuid primary key default gen_random_uuid(),
  place           text not null check (place in ('register', 'gcash', 'maya', 'bank')),
  kind            text not null default 'count' check (kind in ('opening', 'count')),
  counted_cents   bigint not null check (counted_cents between 0 and 100000000000),
  expected_cents  bigint not null,          -- what the records said just before the count
  counted_on      date not null default public.manila_today(),
  note            text check (char_length(note) <= 200),
  created_by      uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index money_counts_place_idx on public.money_counts (place, counted_on desc, created_at desc);
create index money_counts_created_by_idx on public.money_counts (created_by);

-- Owners and managers read them; only the RPCs below write them; the Activity log records every change.
do $$
declare t text;
begin
  foreach t in array array['owner_repayments', 'cash_moves', 'money_counts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "managers read %s" on public.%I for select to authenticated using ((select public.is_manager()))', t, t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- ───────── Debt guard: never pay the owner back more than the owner lent by that day ─────────
-- Owed only rises on lent days and falls on pay-back days, so checking at each pay-back day covers every day.
-- 22023, not 23514: the app shows the message only for 22023.
create function public.owner_debt_guard()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v record;
begin
  select d.paid_on, l.cents as lent, r.cents as repaid into v
    from (select distinct x.paid_on from public.owner_repayments x) d
    cross join lateral (select coalesce(sum(x.amount_cents), 0) as cents
                          from public.owner_repayments x where x.paid_on <= d.paid_on) r
    cross join lateral (select (select coalesce(sum(y.amount_cents), 0) from public.batch_payments y
                                 where y.pay_back and y.paid_on <= d.paid_on)
                               + (select coalesce(sum(c.amount_cents), 0) from public.capital_contributions c
                                   where c.pay_back and c.put_in_on <= d.paid_on) as cents) l
   where r.cents > l.cents
   order by d.paid_on
   limit 1;
  if found then
    raise exception 'That would pay the owner back more than the owner lent by %: lent ₱%, paid back ₱%. Change the pay-back first.',
      to_char(v.paid_on, 'FMDD Mon'), to_char(v.lent / 100.0, 'FM999,999,990.00'), to_char(v.repaid / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;
  return null;
end;
$$;
create trigger owner_debt_guard after insert or update or delete on public.owner_repayments
  for each statement execute function public.owner_debt_guard();
create trigger owner_debt_guard after insert or update or delete on public.batch_payments
  for each statement execute function public.owner_debt_guard();
create trigger owner_debt_guard after insert or update or delete on public.capital_contributions
  for each statement execute function public.owner_debt_guard();

-- ───────── Finance: lent, paid back, owed to the owner ─────────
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
           coalesce(sum(m.pcs) filter (where a.uncosted), 0) as uncosted
      from public.batch_matches() m
      join arr a on a.id = m.arrival_id
      left join bfee f on f.id = m.batch_id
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
    'owner_repaid', (select coalesce(sum(amount_cents), 0) from public.owner_repayments where paid_on <= p_to))
  from sales s, cogs c, diffs d, loose l, stock st, paid p, owe o, ex e
$$;

create or replace function public.finance_derive(t jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  with v as (
    select (t ->> 'net')::numeric as net, (t ->> 'collected')::numeric as collected,
           (t ->> 'cogs')::numeric as cogs, (t ->> 'count_diffs')::numeric as diffs,
           (t ->> 'opex')::numeric as opex, (t ->> 'tax_paid')::numeric as tax_paid,
           round((t ->> 'net')::numeric * (t ->> 'tax_rate_bp')::numeric / 10000) as tax,
           (t ->> 'loose_goods')::numeric as loose,
           (t ->> 'ordered')::numeric as ordered, (t ->> 'arrived')::numeric as arrived,
           (t ->> 'paid_company')::numeric as paid_company,
           (t ->> 'paid_owner')::numeric + (t ->> 'paid_investment')::numeric as paid_owners,
           (t ->> 'capital_cash')::numeric as capital_cash,
           (t ->> 'distributions')::numeric as dist,
           -- (8 Dec) the owner's money to be paid back, and what was paid back
           coalesce((t ->> 'owner_lent')::numeric, 0) as lent, coalesce((t ->> 'owner_repaid')::numeric, 0) as repaid
  )
  select t || jsonb_build_object(
    'tax', tax,
    'net_profit', net - cogs + diffs - opex - tax,
    'cash', capital_cash + collected - paid_company - loose - opex - tax_paid - dist - repaid,
    'receivables', net - collected,
    'inventory', arrived + loose - cogs + diffs,
    'on_the_way', ordered - arrived,
    'owed_suppliers', ordered - paid_company - paid_owners,
    -- (8 Dec) owner capital = kept in + investment; what is to be paid back and not paid back yet is owed to the owner
    'capital', capital_cash + paid_owners - lent,
    'owed_owner', lent - repaid,
    'tax_payable', tax - tax_paid,
    'retained', net - cogs + diffs - opex - tax - dist)
  from v
$$;

-- ───────── The reserve: what each batch costs the company ─────────
-- (8 Dec) Each batch's cost in full, less the investment and the owner's money kept in the shop. Owner money to be paid
-- back is the company's cost (it pays it later), so it uses the reserve and makes Finance ask for the next one.
create function public.batch_company_cost()
returns table (batch_id uuid, batch_no int, ordered_day date, cost_cents bigint, created_at timestamptz, company_cents bigint)
language sql stable set search_path = ''
as $$
  select x.batch_id, x.batch_no, x.ordered_day, x.cost_cents, b.created_at,
         (x.cost_cents - x.paid_investment_cents
          - (x.paid_owner_cents - coalesce((select sum(y.amount_cents) from public.batch_payments y
                                             where y.batch_id = x.batch_id and y.pay_back), 0)))::bigint
    from public.batch_money() x join public.stock_batches b on b.id = x.batch_id
$$;

create or replace function public.funds_summary()
returns jsonb
language sql stable set search_path = ''
as $$
  with sales as (
    select coalesce(sum(subtotal_cents), 0) as gross, coalesce(sum(discount_cents), 0) as discounts,
           coalesce(sum(total_cents), 0) as net, coalesce(sum(balance_cents), 0) as owed
      from public.sales where status = 'completed'
  ),
  by_method as (
    select method, sum(cents) as cents from (
      select s.payment_method::text as method, s.total_cents as cents
        from public.sales s where s.status = 'completed' and s.payment_method::text <> 'unpaid'
      union all
      select p.payment_method::text, p.amount_cents
        from public.sale_payments p join public.sales s on s.id = p.sale_id where s.status = 'completed'
    ) x group by method
  ),
  -- Stock paid from the company fund: supplier payments, and stock from before batches.
  stock as (
    select (select coalesce(sum(amount_cents), 0) from public.batch_payments where source = 'company')
           + (select coalesce(sum(m.delta::bigint * m.unit_cost_cents), 0) from public.stock_movements m
               where m.batch_id is null and m.kind in ('opening', 'restock') and m.delta > 0) as cents,
           (select count(*) from public.stock_movements m
             where m.batch_id is null and m.kind in ('opening', 'restock') and m.delta > 0 and m.unit_cost_cents is null) as uncosted
  ),
  -- Each batch with what it costs the company: its cost in full, less what the owners paid with their own money.
  -- (8 Dec) Only the owner's money kept in the shop (and investment): owner money to be paid back is the company's cost.
  bm as (
    select x.batch_no, x.ordered_day, x.cost_cents, x.created_at, x.company_cents
      from public.batch_company_cost() x
  ),
  latest as (select batch_no, cost_cents as cents from bm where company_cents > 0 order by ordered_day desc, batch_no desc limit 1),
  -- The latest decision on what to keep for the next restock, and what batches ordered since have used.
  decision as (select amount_cents, note, created_at from public.fund_set_asides order by created_at desc limit 1),
  since as (
    select coalesce(sum(company_cents) filter (where company_cents > 0), 0) as used,
           count(*) filter (where company_cents > 0) as batches
      from bm where created_at > coalesce((select created_at from decision), '-infinity')
  ),
  t as (
    select s.gross, s.discounts, s.net, s.owed, s.net - s.owed as collected,
           st.cents as stock_paid, st.uncosted,
           (select coalesce(sum(amount_cents), 0) from public.expenses) as expenses,
           (select coalesce(sum(amount_cents), 0) from public.fund_releases) as released,
           (select coalesce(sum(owner_cents), 0) from public.fund_releases) as owner_released,
           (select coalesce(sum(manager_cents), 0) from public.fund_releases) as manager_released,
           coalesce((select amount_cents from decision), 0) as set_aside,
           case when exists (select 1 from decision) then (select used from since) else 0 end as used,
           (select batches from since) as batches_since
      from sales s, stock st
  ),
  r as (select *, greatest(0, set_aside - used) as kept, collected - stock_paid - expenses - released as balance from t)
  select jsonb_build_object(
    'gross_cents', gross, 'discount_cents', discounts, 'net_cents', net, 'owed_cents', owed,
    'collected_cents', collected,
    'collected_by_method', coalesce((select jsonb_object_agg(method, cents) from by_method), '{}'),
    'stock_paid_cents', stock_paid, 'goods_uncosted', uncosted,
    'expenses_cents', expenses, 'released_cents', released,
    'owner_released_cents', owner_released, 'manager_released_cents', manager_released,
    'balance_cents', balance,
    'set_aside_cents', set_aside, 'set_aside_used_cents', least(used, set_aside), 'kept_cents', kept,
    'set_aside_at', (select created_at from decision), 'set_aside_note', (select note from decision),
    -- Ask for a decision when none was made yet, or a batch paid by the company was ordered since the last one.
    'needs_decision', batches_since > 0,
    'last_batch_no', (select batch_no from latest), 'last_batch_cents', (select cents from latest),
    'available_cents', greatest(0, balance - kept))
  from r
$$;

-- The inventory reserve as of p_at (funds_summary's rule, by entry time): the owners' latest decision entered by p_at,
-- less what batches entered since (by p_at) cost the company fund (their cost less the owners' and investors' payments).
-- (8 Dec) The owners' payments count here only when kept in the shop (batch_company_cost).
-- Equals finance_now()'s inventory_reserve when p_at = now().
create or replace function public.inventory_reserve_at(p_at timestamptz)
returns numeric
language sql stable set search_path = ''
as $$
  select coalesce((
    select greatest(0, d.amount_cents
                       - coalesce((select sum(x.company_cents)
                                     from public.batch_company_cost() x
                                    where x.created_at > d.created_at and x.created_at <= p_at
                                      and x.company_cents > 0), 0))
      from (select f.amount_cents, f.created_at from public.fund_set_asides f where f.created_at <= p_at
             order by f.created_at desc limit 1) d), 0)::numeric
$$;

-- Whether Finance is asking for the next reserve, as of p_at (funds_summary's needs_decision, by entry time): a batch
-- that costs the company something was entered after the latest decision (or there is no decision yet).
-- Equals funds_summary()'s needs_decision when p_at = now().
create function public.reserve_decision_due_at(p_at timestamptz)
returns boolean
language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.batch_company_cost() x
     where x.created_at <= p_at
       and x.created_at > coalesce((select max(f.created_at) from public.fund_set_asides f where f.created_at <= p_at), '-infinity')
       and x.company_cents > 0)
$$;

-- ───────── The order of money: one helper ─────────
-- tax → suppliers → inventory reserve → owed to the owner → profit payouts. d = finance_derive(...), p_kept = the
-- inventory reserve, p_due = whether a reserve decision is due.
--   after_reserves = cash − tax still owed − owed to suppliers − the reserve
--   can_pay_back   = 0 while a reserve decision is due, else the lower of owed to the owner and after_reserves (≥ 0)
--   spare_cash     = after_reserves − owed to the owner (for display)
--   safe           = 0 while the owner is owed anything, else the lower of profit kept and after_reserves (≥ 0)
create function public.payout_limits(d jsonb, p_kept numeric, p_due boolean)
returns jsonb
language sql immutable set search_path = ''
as $$
  with v as (select (d ->> 'cash')::numeric as cash, (d ->> 'retained')::numeric as retained,
                    greatest(0, (d ->> 'tax_payable')::numeric) as tax, (d ->> 'suppliers_owed')::numeric as sup,
                    coalesce((d ->> 'owed_owner')::numeric, 0) as owed, coalesce(p_kept, 0) as kept,
                    coalesce(p_due, false) as due),
       a as (select v.*, v.cash - v.tax - v.sup - v.kept as after from v)
  select jsonb_build_object(
    'tax_reserve', a.tax, 'supplier_reserve', a.sup, 'inventory_reserve', a.kept, 'reserve_due', a.due,
    'owed_owner', a.owed, 'after_reserves', a.after,
    'can_pay_back', case when a.due then 0 else greatest(0, least(a.owed, a.after)) end,
    'spare_cash', a.after - a.owed,
    'safe', case when a.owed > 0 then 0 else greatest(0, least(a.retained, a.after)) end)
  from a
$$;

-- The same as of p_at (the day's Finance, the reserve and the decision as entered by p_at).
create function public.payout_limits_at(p_at timestamptz)
returns jsonb
language sql stable set search_path = ''
as $$
  select public.payout_limits(public.finance_derive(public.finance_totals((p_at at time zone 'Asia/Manila')::date)),
                              public.inventory_reserve_at(p_at), public.reserve_decision_due_at(p_at))
$$;

-- A payout above the limit, refused by its cause (v = finance_now(); p_limit = what may be paid out). Every message says
-- "safe to distribute".
create function public.payout_refuse(v jsonb, p_limit numeric)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if (v ->> 'owed_owner')::numeric > 0 then
    if (v ->> 'can_pay_back')::numeric > 0 then
      raise exception 'Nothing is safe to distribute until the owner is paid back (₱% can be paid back now)',
        to_char((v ->> 'can_pay_back')::numeric / 100.0, 'FM999,999,990.00') using errcode = '22023';
    elsif (v ->> 'reserve_due')::boolean then
      raise exception 'Nothing is safe to distribute: set the next reserve, then pay the owner back' using errcode = '22023';
    end if;
    raise exception 'Nothing is safe to distribute until the owner is paid back; no cash is left after tax, suppliers and the reserve yet'
      using errcode = '22023';
  end if;
  raise exception 'Only ₱% is safe to distribute (the lower of profit kept and spare cash)',
    to_char(greatest(p_limit, 0) / 100.0, 'FM999,999,990.00') using errcode = '22023';
end;
$$;

-- ───────── The money places ─────────
-- Where money paid by a method goes: cash → the register, gcash → GCash, maya → Maya, card and bank transfer → the bank.
create function public.wallet_of(p_method text)
returns text
language sql immutable set search_path = ''
as $$
  select case p_method when 'cash' then 'cash' when 'gcash' then 'gcash' when 'maya' then 'maya'
                       when 'card' then 'bank' when 'bank_transfer' then 'bank' end
$$;

create function public.wallet_require(p_wallet text)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if p_wallet is null or p_wallet not in ('cash', 'gcash', 'maya', 'bank') then
    raise exception 'Pick where the money came from: Cash, GCash, Maya or Bank' using errcode = '22023';
  end if;
end;
$$;

-- Every money record by place, up to the end of p_to: place (cash, gcash, maya, bank), k (how: the payment method,
-- capital, supplier, loose, expense, fees, tax, payout, pay_back, move), d (its day), t (when it was entered), cents
-- (+ in, − out), dir (in, out, move). It is Finance's cash record by record: its total is finance_derive's cash on p_to
-- (a move to cash is − from its place and + into the register).
create function public.wallet_moves(p_to date)
returns table (place text, k text, d date, t timestamptz, cents numeric, dir text)
language sql stable set search_path = ''
as $$
  -- the till part of each sale, then later payments on what was owed (finance_totals' receipts)
  select public.wallet_of(s.payment_method::text), s.payment_method::text, s.business_date, s.created_at,
         (s.total_cents - s.balance_cents
          - coalesce((select sum(p.amount_cents) from public.sale_payments p where p.sale_id = s.id), 0))::numeric, 'in'
    from public.sales s
   where s.status = 'completed' and s.business_date <= p_to and s.payment_method::text <> 'unpaid'
  union all
  select public.wallet_of(p.payment_method::text), p.payment_method::text, p.business_date, p.created_at, p.amount_cents::numeric, 'in'
    from public.sale_payments p join public.sales s on s.id = p.sale_id
   where s.status = 'completed' and p.business_date <= p_to
  union all
  select c.wallet, 'capital', c.put_in_on, c.created_at, c.amount_cents::numeric, 'in'
    from public.capital_contributions c where c.put_in_on <= p_to
  union all
  select y.wallet, 'supplier', y.paid_on, y.created_at, -y.amount_cents::numeric, 'out'
    from public.batch_payments y where y.source = 'company' and y.paid_on <= p_to
  union all
  -- stock that came in before batches were recorded: paid from the till the day it came in
  select 'cash', 'loose', (m.created_at at time zone 'Asia/Manila')::date, m.created_at,
         -(m.delta::bigint * coalesce(m.unit_cost_cents, 0))::numeric, 'out'
    from public.stock_movements m
   where m.batch_id is null and m.kind in ('opening', 'restock') and m.delta > 0
     and (m.created_at at time zone 'Asia/Manila')::date <= p_to
  union all
  select x.wallet, case when x.category in ('tax', 'fees') then x.category else 'expense' end, x.spent_on, x.created_at,
         -x.amount_cents::numeric, 'out'
    from public.expenses x where x.spent_on <= p_to
  union all
  select r.wallet, 'payout', r.released_on, r.created_at, -r.amount_cents::numeric, 'out'
    from public.fund_releases r where r.released_on <= p_to
  union all
  select o.wallet, 'pay_back', o.paid_on, o.created_at, -o.amount_cents::numeric, 'out'
    from public.owner_repayments o where o.paid_on <= p_to
  union all
  select g.place, 'move', m.moved_on, m.created_at, g.cents, 'move'
    from public.cash_moves m
    cross join lateral (values (m.from_wallet, -m.amount_cents::numeric), ('cash', m.amount_cents::numeric)) g(place, cents)
   where m.moved_on <= p_to
$$;

-- GCash, Maya and the bank today, each from its own last count: the count + money in after it − money paid from it after
-- it − moves to cash after it. "After the count" means a later day, or the count's day and entered after the count.
-- Without a count, everything the records have. used = the place ever had a record or a count.
create function public.wallet_now()
returns jsonb
language sql stable set search_path = ''
as $$
  with mv as (select * from public.wallet_moves(public.manila_today()) x where x.place <> 'cash'),
  c as (select pl.place, lc.counted_cents, lc.expected_cents, lc.counted_on, lc.created_at, lc.kind
          from (values ('gcash'), ('maya'), ('bank')) pl(place)
          left join lateral (select x.counted_cents, x.expected_cents, x.counted_on, x.created_at, x.kind
                               from public.money_counts x where x.place = pl.place
                              order by x.counted_on desc, x.created_at desc limit 1) lc on true),
  af as (select mv.* from mv join c on c.place = mv.place
          where c.counted_on is null or mv.d > c.counted_on or (mv.d = c.counted_on and mv.t > c.created_at)),
  w as (select c.place,
               coalesce(c.counted_cents, 0) + coalesce((select sum(af.cents) from af where af.place = c.place), 0) as cents,
               case when c.counted_on is not null then
                 jsonb_build_object('cents', c.counted_cents, 'expected_cents', c.expected_cents, 'on', c.counted_on,
                                    'at', c.created_at, 'kind', c.kind) end as counted,
               coalesce((select sum(af.cents) from af where af.place = c.place and af.dir = 'in'), 0) as in_cents,
               coalesce((select jsonb_object_agg(z.k, z.cents)
                           from (select af.k, sum(af.cents) as cents from af where af.place = c.place and af.dir = 'in'
                                  group by af.k having sum(af.cents) <> 0) z), '{}'::jsonb) as in_by_method,
               -coalesce((select sum(af.cents) from af where af.place = c.place and af.dir = 'out'), 0) as out_cents,
               -coalesce((select sum(af.cents) from af where af.place = c.place and af.dir = 'move'), 0) as moved_cents,
               (c.counted_on is not null or exists (select 1 from mv where mv.place = c.place)) as used
          from c)
  select jsonb_build_object(
    'places', (select jsonb_object_agg(w.place, jsonb_build_object(
                        'cents', w.cents, 'counted', w.counted, 'in_cents', w.in_cents, 'in_by_method', w.in_by_method,
                        'out_cents', w.out_cents, 'moved_cents', w.moved_cents, 'used', w.used)) from w),
    'noncash_cents', (select sum(w.cents) from w),
    'register_count', (select jsonb_build_object('cents', x.counted_cents, 'expected_cents', x.expected_cents,
                                                 'on', x.counted_on, 'at', x.created_at)
                         from public.money_counts x where x.place = 'register'
                        order by x.counted_on desc, x.created_at desc limit 1))
$$;

-- True when a record of that place dated p_on and entered at p_created counts after the place's last count (no count:
-- always).
create function public.wallet_after(p_place text, p_on date, p_created timestamptz)
returns boolean
language sql stable set search_path = ''
as $$
  select coalesce((select p_on > c.counted_on or (p_on = c.counted_on and p_created > c.created_at)
                     from public.money_counts c where c.place = p_place
                    order by c.counted_on desc, c.created_at desc limit 1), true)
$$;

-- Money out of GCash, Maya or the bank may not take it below ₱0 in the records. p_was: what the record being changed
-- already takes out of that place after its last count (0 for a new one). A record that counts before the last count
-- isn't checked (the count has it), nor a change that takes out no more than before. One lock per place, so two
-- money-outs can't both fit under what it holds.
create function public.wallet_check(p_wallet text, p_on date, p_created timestamptz, p_cents numeric, p_was numeric default 0)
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
    raise exception '% holds only ₱% in the records. If it really holds more, the owner counts it first (Finance → Where the money is).',
      case p_wallet when 'gcash' then 'GCash' when 'maya' then 'Maya' else 'The bank' end,
      to_char(greatest(v_have, 0) / 100.0, 'FM999,999,990.00') using errcode = '22023';
  end if;
end;
$$;

-- ───────── Finance now ─────────
-- Today's payout limit and the order of money (payout_limits: tax → suppliers → the inventory reserve → owed to the
-- owner → payouts); where the money is (wallets); and what the register should hold. The register's keys add up:
-- expected = cash_received + capital_cash − stock − expenses − tax_paid − distributions − repaid + moved_in + count_adjust
-- (each Register-only; count_adjust = what the records put in GCash, Maya and the bank − what their counts say).
-- payment_fees (fees paid from GCash, Maya or the bank), elsewhere and elsewhere_by_method (money received by other
-- methods) are notes, outside that sum.
create or replace function public.finance_now()
returns jsonb
language sql stable set search_path = ''
as $$
  with t as (select public.finance_derive(public.finance_totals(public.manila_today())) as d),
       f as (select public.funds_summary() as fs),
       -- (8 Dec) Safe to distribute, spare cash and what can be paid back, from the one helper
       l as (select public.payout_limits(t.d, (f.fs ->> 'kept_cents')::numeric, (f.fs ->> 'needs_decision')::boolean) as p
               from t, f),
       -- (8 Dec) GCash, Maya and the bank, each from its last count
       w as (select public.wallet_now() as w),
       -- (8 Dec) the register's own records (paid into or out of Cash), and the other places by the records alone
       m as (select coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'cash'), 0) as cash_received,
                    coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'capital'), 0) as capital_cash,
                    -coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k in ('supplier', 'loose')), 0) as stock,
                    -coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k in ('expense', 'fees')), 0) as expenses,
                    -coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'tax'), 0) as tax_paid,
                    -coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'payout'), 0) as distributions,
                    -coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'pay_back'), 0) as repaid,
                    coalesce(sum(x.cents) filter (where x.place = 'cash' and x.k = 'move'), 0) as moved_in,
                    -coalesce(sum(x.cents) filter (where x.place <> 'cash' and x.k = 'fees'), 0) as fees_elsewhere,
                    coalesce(sum(x.cents) filter (where x.place <> 'cash'), 0) as noncash_records
               from public.wallet_moves(public.manila_today()) x),
       -- Money that came in by a method other than cash: it never reaches the register.
       e as (select coalesce(sum(m.value::numeric), 0) as cents,
                    coalesce(jsonb_object_agg(m.key, m.value::numeric), '{}'::jsonb) as by_method
               from t, jsonb_each_text(t.d -> 'collected_by_method') m
              where m.key <> 'cash')
  select jsonb_build_object(
    'cash', (t.d ->> 'cash')::numeric,
    'retained', (t.d ->> 'retained')::numeric,
    'tax_reserve', (l.p ->> 'tax_reserve')::numeric,
    'supplier_reserve', (l.p ->> 'supplier_reserve')::numeric,
    'inventory_reserve', (l.p ->> 'inventory_reserve')::numeric,
    'spare_cash', (l.p ->> 'spare_cash')::numeric,
    'safe_to_distribute', (l.p ->> 'safe')::numeric,
    -- (8 Dec)
    'owed_owner', (l.p ->> 'owed_owner')::numeric,
    'after_reserves', (l.p ->> 'after_reserves')::numeric,
    'can_pay_back', (l.p ->> 'can_pay_back')::numeric,
    'reserve_due', (l.p ->> 'reserve_due')::boolean,
    'wallets', w.w,
    'register', jsonb_build_object(
      'cash_received', m.cash_received,
      'capital_cash', m.capital_cash,
      'stock', m.stock,
      'expenses', m.expenses,
      'tax_paid', m.tax_paid,
      'distributions', m.distributions,
      'repaid', m.repaid,
      'moved_in', m.moved_in,
      'count_adjust', m.noncash_records - (w.w ->> 'noncash_cents')::numeric,
      'payment_fees', m.fees_elsewhere,
      'elsewhere', e.cents,
      'elsewhere_by_method', e.by_method,
      'expected', (t.d ->> 'cash')::numeric - (w.w ->> 'noncash_cents')::numeric))
  from t, l, w, m, e
$$;


-- ───────── Grants ─────────
-- Internal.
revoke all on function public.owner_debt_guard() from public, anon, authenticated;
revoke all on function public.batch_company_cost() from public, anon, authenticated;
revoke all on function public.reserve_decision_due_at(timestamptz) from public, anon, authenticated;
revoke all on function public.payout_limits(jsonb, numeric, boolean) from public, anon, authenticated;
revoke all on function public.payout_limits_at(timestamptz) from public, anon, authenticated;
revoke all on function public.payout_refuse(jsonb, numeric) from public, anon, authenticated;
revoke all on function public.wallet_of(text) from public, anon, authenticated;
revoke all on function public.wallet_require(text) from public, anon, authenticated;
revoke all on function public.wallet_moves(date) from public, anon, authenticated;
revoke all on function public.wallet_now() from public, anon, authenticated;
revoke all on function public.wallet_after(text, date, timestamptz) from public, anon, authenticated;
revoke all on function public.wallet_check(text, date, timestamptz, numeric, numeric) from public, anon, authenticated;
revoke all on function public.finance_totals(date) from public, anon, authenticated;
revoke all on function public.finance_derive(jsonb) from public, anon, authenticated;
revoke all on function public.finance_now() from public, anon, authenticated;
revoke all on function public.funds_summary() from public, anon, authenticated;
revoke all on function public.inventory_reserve_at(timestamptz) from public, anon, authenticated;
