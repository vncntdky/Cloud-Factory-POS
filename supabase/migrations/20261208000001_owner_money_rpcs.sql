-- Owed to the owner, part 2: what people call (8 Dec 2026). Builds on 20261208000000_owner_pay_back_and_gcash.sql,
-- which explains the rules. Function bodies changed here are copies of their latest versions, with the changes marked
-- "(8 Dec)".

-- ───────── Supplier payments: where the money came from, and whether the owner's money is paid back ─────────
drop function public.batch_pay(uuid, bigint, text, date, text, uuid);

-- Record (or, with p_id, change) a payment for a batch, at most what is still owed (internal).
-- (8 Dec) p_wallet: where a company payment came from (left out: as it was, else Cash; the owner's money and an investment
-- are always 'cash'). p_pay_back: whether the owner's money is paid back (left out: as it was, else true for new owner
-- money). Only the owner changes it from that, or changes a payment to or from an investment or from owner money kept in.
create function public.batch_pay(p_batch uuid, p_amount bigint, p_source text, p_on date, p_note text, p_id uuid default null,
                                 p_wallet text default null, p_pay_back boolean default null)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_id       uuid := p_id;
  v_no       int;
  v_left     bigint;
  v_was      bigint;
  v_uncosted int;
  -- (8 Dec) the payment as it was, where the money came from, whether it is paid back
  v_old_source   text;
  v_old_wallet   text;
  v_old_pay_back boolean;
  v_old_on       date;
  v_old_created  timestamptz;
  v_old_amount   bigint;
  v_wallet       text;
  v_default      boolean;
  v_pay_back     boolean;
begin
  -- One payment at a time per batch, so two can't both fit under what is owed.
  perform 1 from public.stock_batches where id = p_batch for update;
  if p_source is null or p_source not in ('company', 'owner', 'investment') then
    raise exception 'Pick whose money paid: company fund, owner''s money or investment' using errcode = '22023';
  end if;
  if p_amount is null or p_amount not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  v_was := coalesce((select y.amount_cents from public.batch_payments y where y.id = p_id and y.batch_id = p_batch), 0);
  -- An old payment keeps its day when only its amount, whose money or note is fixed.
  if p_on is null or p_on > public.manila_today()
     or (p_on < public.manila_today() - 400
         and p_on is distinct from (select y.paid_on from public.batch_payments y where y.id = p_id)) then
    raise exception 'The payment date must be in the last 400 days' using errcode = '22023';
  end if;
  select bm.batch_no, bm.owed_cents + v_was, bm.uncosted
    into v_no, v_left, v_uncosted
    from public.batch_money(p_batch) bm;
  if not found then
    raise exception 'That batch no longer exists' using errcode = 'P0002';
  end if;
  -- At most what is still owed. Not checked when some pieces have no cost (what is owed isn't known), nor when a
  -- payment's amount isn't going up (its day, whose money or note can always be fixed).
  if p_amount > v_left and v_uncosted = 0 and (p_id is null or p_amount > v_was) then
    if v_left <= 0 then
      raise exception 'Batch % is already paid in full', v_no using errcode = '22023';
    end if;
    raise exception 'Only ₱% is still to pay for Batch %', to_char(v_left / 100.0, 'FM999,999,990.00'), v_no
      using errcode = '22023';
  end if;
  -- (8 Dec) where the money came from: only the company fund's money can come from GCash, Maya or the bank
  if p_id is not null then
    select y.source, y.wallet, y.pay_back, y.paid_on, y.created_at, y.amount_cents
      into v_old_source, v_old_wallet, v_old_pay_back, v_old_on, v_old_created, v_old_amount
      from public.batch_payments y where y.id = p_id;
  end if;
  if p_wallet is not null then
    perform public.wallet_require(p_wallet);
  end if;
  v_wallet := case when p_source <> 'company' then 'cash'
                   else coalesce(p_wallet, case when v_old_source = 'company' then v_old_wallet end, 'cash') end;
  -- (8 Dec) whether the owner's money is paid back: as it was, else yes for new owner money; never for an investment
  if p_source = 'investment' and p_pay_back then
    raise exception 'An investment is always kept in the shop' using errcode = '22023';
  end if;
  v_default := case when p_source <> 'owner' then false when v_old_source = 'owner' then v_old_pay_back else true end;
  v_pay_back := case when p_source = 'owner' then coalesce(p_pay_back, v_default) else false end;
  -- A manager may switch a payment only between the company fund and the owner's money to be paid back. Changing a
  -- payment to or from an investment, or from owner money kept in, is the owner's: otherwise two edits through the
  -- company fund would turn money owed to the owner into capital, or capital into money owed.
  if not public.is_owner()
     and (v_pay_back is distinct from v_default
          or (p_id is not null and p_source is distinct from v_old_source
              and (p_source = 'investment' or v_old_source = 'investment'
                   or (v_old_source = 'owner' and not v_old_pay_back)))) then
    raise exception 'Only the owner decides whether the owner''s money is paid back' using errcode = '42501';
  end if;
  perform public.wallet_check(v_wallet, p_on, coalesce(v_old_created, now()), p_amount,
                              case when v_old_source = 'company' and v_old_wallet = v_wallet
                                        and public.wallet_after(v_wallet, v_old_on, v_old_created) then v_old_amount else 0 end);
  if p_id is null then
    insert into public.batch_payments (batch_id, amount_cents, paid_on, source, note, wallet, pay_back)
    values (p_batch, p_amount, p_on, p_source, nullif(btrim(p_note), ''), v_wallet, v_pay_back)
    returning id into v_id;
  else
    update public.batch_payments
       set amount_cents = p_amount, paid_on = p_on, source = p_source, note = nullif(btrim(p_note), ''),
           wallet = v_wallet, pay_back = v_pay_back
     where id = p_id;
  end if;
  return v_id;
end;
$$;

-- The payment that came with an order or a delivery: {"amount_cents": …, "source": …, "wallet": …, "pay_back": …};
-- 0 or none = not paid yet; "rest" = everything still owed (paid in full).
create or replace function public.batch_pay_now(p_batch uuid, p_pay jsonb, p_on date)
returns void
language plpgsql set search_path = ''
as $$
declare
  v_amount bigint;
begin
  if p_pay is null or jsonb_typeof(p_pay) <> 'object' then
    return;
  end if;
  if p_pay ->> 'amount_cents' = 'rest' then
    if (select uncosted from public.batch_money(p_batch)) > 0 then
      raise exception 'Some pieces have no cost per piece, so the full amount can''t be worked out. Enter the amount paid instead.'
        using errcode = '22023';
    end if;
    select greatest(0, owed_cents) into v_amount from public.batch_money(p_batch);
  else
    v_amount := coalesce(nullif(p_pay ->> 'amount_cents', '')::bigint, 0);
  end if;
  if v_amount < 0 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if v_amount > 0 then
    -- (8 Dec) where the money came from, and whether the owner's money is paid back
    perform public.batch_pay(p_batch, v_amount, coalesce(nullif(p_pay ->> 'source', ''), 'company'), p_on, null, null,
                             nullif(p_pay ->> 'wallet', ''), nullif(p_pay ->> 'pay_back', '')::boolean);
  end if;
end;
$$;

-- p: amount_cents, source (company | owner | investment), paid_on (default today), note, (8 Dec) wallet (cash | gcash |
-- maya | bank; company money only), pay_back (owner's money only; owner).
create or replace function public.add_batch_payment(p_batch uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can record payments' using errcode = '42501';
  end if;
  return public.batch_pay(p_batch, nullif(p ->> 'amount_cents', '')::bigint, nullif(p ->> 'source', ''),
                          coalesce(nullif(p ->> 'paid_on', '')::date, public.manila_today()), p ->> 'note', null,
                          nullif(p ->> 'wallet', ''), nullif(p ->> 'pay_back', '')::boolean);
end;
$$;

-- (8 Dec) wallet and pay_back left out = as they were.
create or replace function public.update_batch_payment(p_id uuid, p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch uuid;
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can record payments' using errcode = '42501';
  end if;
  select batch_id into v_batch from public.batch_payments where id = p_id for update;
  if not found then
    raise exception 'That payment no longer exists' using errcode = 'P0002';
  end if;
  perform public.batch_pay(v_batch, nullif(p ->> 'amount_cents', '')::bigint, nullif(p ->> 'source', ''),
                           coalesce(nullif(p ->> 'paid_on', '')::date, public.manila_today()), p ->> 'note', p_id,
                           nullif(p ->> 'wallet', ''), nullif(p ->> 'pay_back', '')::boolean);
end;
$$;

-- Whether the owner's money on a supplier payment ('batch_payment') or a capital entry ('capital') is paid back
-- (owner only). The debt guard refuses "kept in" when more was already paid back than would then be lent.
create function public.set_owner_money_mark(p_kind text, p_id uuid, p_pay_back boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_source text;
begin
  if not public.is_owner() then
    raise exception 'Only the owner decides whether the owner''s money is paid back' using errcode = '42501';
  end if;
  if p_pay_back is null then
    raise exception 'Pick whether the owner''s money is paid back or kept in the shop' using errcode = '22023';
  end if;
  if p_kind = 'batch_payment' then
    select source into v_source from public.batch_payments where id = p_id for update;
    if not found then
      raise exception 'That payment no longer exists' using errcode = 'P0002';
    end if;
    if v_source = 'investment' then
      raise exception 'An investment is always kept in the shop' using errcode = '22023';
    end if;
    if v_source <> 'owner' then
      raise exception 'Only the owner''s money can be paid back' using errcode = '22023';
    end if;
    update public.batch_payments set pay_back = p_pay_back where id = p_id;
  elsif p_kind = 'capital' then
    update public.capital_contributions set pay_back = p_pay_back where id = p_id;
    if not found then
      raise exception 'That entry no longer exists' using errcode = 'P0002';
    end if;
  else
    raise exception 'Pick a supplier payment or capital entry' using errcode = '22023';
  end if;
end;
$$;

-- ───────── Capital: to be paid back or kept in, and which place it went into ─────────
drop function public.add_capital(bigint, text, date);
create function public.add_capital(p_amount_cents bigint, p_note text default null, p_put_in_on date default null,
                                   p_pay_back boolean default true, p_wallet text default 'cash')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id   uuid;
  v_date date := coalesce(p_put_in_on, public.manila_today());
begin
  if not public.is_owner() then
    raise exception 'Only the owner can record capital' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if v_date > public.manila_today() or v_date < public.manila_today() - 3650 then
    raise exception 'The date can''t be in the future' using errcode = '22023';
  end if;
  -- (8 Dec) which place it went into; paid back unless the owner keeps it in
  perform public.wallet_require(p_wallet);
  insert into public.capital_contributions (amount_cents, note, put_in_on, pay_back, wallet)
  values (p_amount_cents, nullif(btrim(p_note), ''), v_date, coalesce(p_pay_back, true), p_wallet)
  returning id into v_id;
  return v_id;
end;
$$;

drop function public.update_capital(uuid, bigint, text, date);
-- (8 Dec) p_pay_back and p_wallet left out (null) = as they were.
create function public.update_capital(p_id uuid, p_amount_cents bigint, p_note text default null, p_put_in_on date default null,
                                      p_pay_back boolean default null, p_wallet text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can record capital' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if p_put_in_on is null or p_put_in_on > public.manila_today() or p_put_in_on < public.manila_today() - 3650 then
    raise exception 'The date can''t be in the future' using errcode = '22023';
  end if;
  if p_wallet is not null then
    perform public.wallet_require(p_wallet);
  end if;
  update public.capital_contributions
     set amount_cents = p_amount_cents, note = nullif(btrim(p_note), ''), put_in_on = p_put_in_on,
         pay_back = coalesce(p_pay_back, pay_back), wallet = coalesce(p_wallet, wallet)
   where id = p_id;
  if not found then
    raise exception 'That entry no longer exists' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────── Expenses: which place paid ─────────
-- (8 Dec) p.wallet: cash | gcash | maya | bank (left out: GCash for payment fees, else Cash).
create or replace function public.add_expense(p jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id     uuid;
  v_batch  uuid := nullif(p ->> 'batch_id', '')::uuid;
  v_date   date := coalesce(nullif(p ->> 'spent_on', '')::date, public.manila_today());
  v_amount int := nullif(p ->> 'amount_cents', '')::int;
  -- (8 Dec)
  v_wallet text := coalesce(nullif(p ->> 'wallet', ''), case when p ->> 'category' = 'fees' then 'gcash' else 'cash' end);
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can record expenses' using errcode = '42501';
  end if;
  if v_batch is not null and not exists (select 1 from public.stock_batches where id = v_batch) then
    raise exception 'That batch no longer exists' using errcode = '22023';
  end if;
  if coalesce(p ->> 'category', '') not in ('salary', 'rent', 'utilities', 'supplies', 'fees', 'tax', 'other') then
    raise exception 'Pick what the expense was for' using errcode = '22023';
  end if;
  if v_amount is null or v_amount not between 1 and 100000000 then
    raise exception 'Enter an amount from ₱0.01 to ₱1,000,000' using errcode = '22023';
  end if;
  if v_date > public.manila_today() or v_date < public.manila_today() - 400 then
    raise exception 'The date must be in the last 400 days' using errcode = '22023';
  end if;
  -- (8 Dec) money out of GCash, Maya or the bank must fit what it holds in the records
  perform public.wallet_check(v_wallet, v_date, now(), v_amount, 0);
  insert into public.expenses (batch_id, spent_on, category, amount_cents, note, wallet)
  values (v_batch, v_date, p ->> 'category', v_amount, nullif(btrim(p ->> 'note'), ''), v_wallet)
  returning id into v_id;
  return v_id;
end;
$$;

-- (8 Dec) p.wallet left out = as it was.
create or replace function public.update_expense(p_id uuid, p jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch  uuid := nullif(p ->> 'batch_id', '')::uuid;
  v_date   date := nullif(p ->> 'spent_on', '')::date;
  v_amount int := nullif(p ->> 'amount_cents', '')::int;
  -- (8 Dec)
  v_old_wallet  text;
  v_old_on      date;
  v_old_amount  int;
  v_old_created timestamptz;
  v_wallet      text;
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can change expenses' using errcode = '42501';
  end if;
  if v_batch is not null and not exists (select 1 from public.stock_batches where id = v_batch) then
    raise exception 'That batch no longer exists' using errcode = '22023';
  end if;
  if coalesce(p ->> 'category', '') not in ('salary', 'rent', 'utilities', 'supplies', 'fees', 'tax', 'other') then
    raise exception 'Pick what the expense was for' using errcode = '22023';
  end if;
  if v_amount is null or v_amount not between 1 and 100000000 then
    raise exception 'Enter an amount from ₱0.01 to ₱1,000,000' using errcode = '22023';
  end if;
  if v_date is null or v_date > public.manila_today() or v_date < public.manila_today() - 400 then
    raise exception 'The date must be in the last 400 days' using errcode = '22023';
  end if;
  -- (8 Dec) which place paid; money out of GCash, Maya or the bank must fit what it holds in the records
  select x.wallet, x.spent_on, x.amount_cents, x.created_at into v_old_wallet, v_old_on, v_old_amount, v_old_created
    from public.expenses x where x.id = p_id for update;
  if not found then
    raise exception 'That expense no longer exists' using errcode = 'P0002';
  end if;
  v_wallet := coalesce(nullif(p ->> 'wallet', ''), v_old_wallet);
  perform public.wallet_check(v_wallet, v_date, v_old_created, v_amount,
                              case when v_old_wallet = v_wallet and public.wallet_after(v_wallet, v_old_on, v_old_created)
                                   then v_old_amount else 0 end);
  update public.expenses
     set batch_id = v_batch, spent_on = v_date, category = p ->> 'category', amount_cents = v_amount,
         note = nullif(btrim(p ->> 'note'), ''), wallet = v_wallet
   where id = p_id;
end;
$$;

-- ───────── Payouts: wait while the owner is owed; which place paid ─────────
drop function public.release_profits(int, text);
create function public.release_profits(p_amount_cents int, p_note text default null, p_wallet text default 'cash')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id      uuid;
  v_safe    numeric;
  v_manager int;
  v_parts   int;
  v_now     jsonb;   -- (8 Dec)
begin
  if not public.is_owner() then
    raise exception 'Only the owner can release profits' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 1000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  perform public.wallet_require(p_wallet);   -- (8 Dec)
  perform pg_advisory_xact_lock(hashtext('fund_releases'));
  v_now := public.finance_now();
  v_safe := (v_now ->> 'safe_to_distribute')::numeric;
  if p_amount_cents > v_safe then
    perform public.payout_refuse(v_now, v_safe);   -- (8 Dec) refused by its cause
  end if;
  perform public.wallet_check(p_wallet, public.manila_today(), now(), p_amount_cents, 0);   -- (8 Dec)
  select split_owner_parts + split_manager_parts, split_manager_parts into v_parts, v_manager from public.settings where id = 1;
  v_manager := round(p_amount_cents::numeric * v_manager / v_parts);
  insert into public.fund_releases (amount_cents, owner_cents, manager_cents, note, wallet)
  values (p_amount_cents, p_amount_cents - v_manager, v_manager, nullif(btrim(p_note), ''), p_wallet)
  returning id into v_id;
  return v_id;
end;
$$;

drop function public.update_fund_release(uuid, int, text, date);
-- (8 Dec) p_wallet left out (null) = as it was.
create function public.update_fund_release(p_id uuid, p_amount_cents int, p_note text default null, p_released_on date default null,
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
    raise exception 'That distribution no longer exists' using errcode = 'P0002';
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

-- ───────── Pay-backs to the owner (owner only) ─────────
-- Not an expense, not a payout, not split: cash and owed to the owner both go down. At most what is owed, and at most
-- the cash after tax, suppliers and the inventory reserve; none while Finance is asking for the next reserve. The day:
-- from 7 days ago to today (an edit by the owner may use the last 400 days).
create function public.pay_back_owner(p_amount_cents bigint, p_paid_on date default null, p_wallet text default 'cash',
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
    raise exception 'Set the inventory reserve for the next order first (Finance → Inventory reserve). A pay-back waits for it.'
      using errcode = '22023';
  end if;
  if p_amount_cents > (v ->> 'owed_owner')::numeric then
    raise exception 'Only ₱% is owed to the owner', to_char((v ->> 'owed_owner')::numeric / 100.0, 'FM999,999,990.00')
      using errcode = '22023';
  end if;
  if p_amount_cents > (v ->> 'can_pay_back')::numeric then
    raise exception 'Only ₱% can be paid back now (cash after tax, suppliers and the inventory reserve)',
      to_char((v ->> 'can_pay_back')::numeric / 100.0, 'FM999,999,990.00') using errcode = '22023';
  end if;
  perform public.wallet_check(p_wallet, v_on, now(), p_amount_cents, 0);
  insert into public.owner_repayments (amount_cents, paid_on, wallet, note)
  values (p_amount_cents, v_on, p_wallet, nullif(btrim(p_note), ''))
  returning id into v_id;
  return v_id;   -- the debt guard refuses a day before the money was lent
end;
$$;

-- p_wallet left out (null) = as it was.
create function public.update_owner_repayment(p_id uuid, p_amount_cents bigint, p_paid_on date, p_wallet text default null,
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
      raise exception 'Set the inventory reserve for the next order first (Finance → Inventory reserve). A pay-back waits for it.'
        using errcode = '22023';
    end if;
    if p_amount_cents > v_old + (v ->> 'owed_owner')::numeric then
      raise exception 'Only ₱% is owed to the owner', to_char((v_old + (v ->> 'owed_owner')::numeric) / 100.0, 'FM999,999,990.00')
        using errcode = '22023';
    end if;
    if p_amount_cents > v_old + (v ->> 'can_pay_back')::numeric then
      raise exception 'Only ₱% can be paid back now (cash after tax, suppliers and the inventory reserve)',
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

-- Always allowed: it puts back what is owed.
create function public.delete_owner_repayment(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner records a pay-back' using errcode = '42501';
  end if;
  delete from public.owner_repayments where id = p_id;
  if not found then
    raise exception 'That pay-back no longer exists' using errcode = 'P0002';
  end if;
end;
$$;

-- ───────── Move to cash (owner, manager) ─────────
-- Money taken out of GCash, Maya or the bank into the drawer: that place − (amount + fee), the register + amount. The
-- fee is a 'fees' expense paid from that place. The day: from 7 days ago to today. To change one, undo it and record it
-- again.
create function public.move_to_cash(p_from text, p_amount_cents bigint, p_fee_cents bigint default 0, p_on date default null,
                                    p_note text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id  uuid;
  v_fee uuid;
  v_on  date := coalesce(p_on, public.manila_today());
  v_cut bigint := coalesce(p_fee_cents, 0);
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can record a move to cash' using errcode = '42501';
  end if;
  if p_from is null or p_from not in ('gcash', 'maya', 'bank') then
    raise exception 'Pick where the money comes from: GCash, Maya or Bank' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents not between 1 and 100000000000 then
    raise exception 'Enter an amount from ₱0.01' using errcode = '22023';
  end if;
  if v_cut not between 0 and 100000000 then
    raise exception 'Enter a fee from ₱0 to ₱1,000,000' using errcode = '22023';
  end if;
  if v_on > public.manila_today() or v_on < public.manila_today() - 7 then
    raise exception 'The date must be in the last 7 days' using errcode = '22023';
  end if;
  perform public.wallet_check(p_from, v_on, now(), p_amount_cents + v_cut, 0);
  if v_cut > 0 then
    insert into public.expenses (spent_on, category, amount_cents, note, wallet)
    values (v_on, 'fees', v_cut,
            case p_from when 'gcash' then 'GCash' when 'maya' then 'Maya' else 'Bank' end || ' to cash fee', p_from)
    returning id into v_fee;
  end if;
  insert into public.cash_moves (from_wallet, amount_cents, fee_expense_id, moved_on, note)
  values (p_from, p_amount_cents, v_fee, v_on, nullif(btrim(p_note), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Undo a move to cash, with its fee.
create function public.delete_cash_move(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_fee uuid;
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can record a move to cash' using errcode = '42501';
  end if;
  delete from public.cash_moves where id = p_id returning fee_expense_id into v_fee;
  if not found then
    raise exception 'That move no longer exists' using errcode = 'P0002';
  end if;
  if v_fee is not null then
    delete from public.expenses where id = v_fee;
  end if;
end;
$$;

-- ───────── Counts ─────────
-- The register (owner, manager): stores what the records expected (Finance's cash − GCash, Maya and the bank) and what
-- was counted; it posts nothing. GCash, Maya or the bank (owner only): the count sets that place. The first count of a
-- place is its opening count. Counts are made now. Returns {id, kind, expected_cents, difference_cents}.
create function public.count_money(p_place text, p_counted_cents bigint, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id       uuid;
  v_w        jsonb;
  v_expected bigint;
  v_kind     text;
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can count money' using errcode = '42501';
  end if;
  if p_place is null or p_place not in ('register', 'gcash', 'maya', 'bank') then
    raise exception 'Pick what you counted: the register, GCash, Maya or Bank' using errcode = '22023';
  end if;
  if p_place <> 'register' and not public.is_owner() then
    raise exception 'Only the owner counts GCash, Maya and the bank' using errcode = '42501';
  end if;
  if p_counted_cents is null or p_counted_cents not between 0 and 100000000000 then
    raise exception 'Enter what you counted, ₱0 or more' using errcode = '22023';
  end if;
  if p_place <> 'register' then
    perform pg_advisory_xact_lock(hashtext('wallet:' || p_place));
  end if;
  v_w := public.wallet_now();
  v_expected := case when p_place = 'register'
                     then (public.finance_derive(public.finance_totals(public.manila_today())) ->> 'cash')::numeric
                          - (v_w ->> 'noncash_cents')::numeric
                     else (v_w -> 'places' -> p_place ->> 'cents')::numeric end;
  v_kind := case when exists (select 1 from public.money_counts c where c.place = p_place) then 'count' else 'opening' end;
  insert into public.money_counts (place, kind, counted_cents, expected_cents, counted_on, note)
  values (p_place, v_kind, p_counted_cents, v_expected, public.manila_today(), nullif(btrim(p_note), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', v_kind, 'expected_cents', v_expected,
                            'difference_cents', p_counted_cents - v_expected);
end;
$$;

-- Undo a count: the register's (owner, manager); GCash's, Maya's or the bank's (owner only).
create function public.delete_money_count(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_place text;
begin
  if not public.is_manager() then
    raise exception 'Only owners and managers can count money' using errcode = '42501';
  end if;
  select place into v_place from public.money_counts where id = p_id for update;
  if not found then
    raise exception 'That count no longer exists' using errcode = 'P0002';
  end if;
  if v_place <> 'register' and not public.is_owner() then
    raise exception 'Only the owner counts GCash, Maya and the bank' using errcode = '42501';
  end if;
  delete from public.money_counts where id = p_id;
end;
$$;


-- ───────── Grants ─────────
-- What people call (each checks the role itself).
revoke all on function public.pay_back_owner(bigint, date, text, text) from public, anon;
grant execute on function public.pay_back_owner(bigint, date, text, text) to authenticated;
revoke all on function public.update_owner_repayment(uuid, bigint, date, text, text) from public, anon;
grant execute on function public.update_owner_repayment(uuid, bigint, date, text, text) to authenticated;
revoke all on function public.delete_owner_repayment(uuid) from public, anon;
grant execute on function public.delete_owner_repayment(uuid) to authenticated;
revoke all on function public.set_owner_money_mark(text, uuid, boolean) from public, anon;
grant execute on function public.set_owner_money_mark(text, uuid, boolean) to authenticated;
revoke all on function public.move_to_cash(text, bigint, bigint, date, text) from public, anon;
grant execute on function public.move_to_cash(text, bigint, bigint, date, text) to authenticated;
revoke all on function public.delete_cash_move(uuid) from public, anon;
grant execute on function public.delete_cash_move(uuid) to authenticated;
revoke all on function public.count_money(text, bigint, text) from public, anon;
grant execute on function public.count_money(text, bigint, text) to authenticated;
revoke all on function public.delete_money_count(uuid) from public, anon;
grant execute on function public.delete_money_count(uuid) to authenticated;
revoke all on function public.add_capital(bigint, text, date, boolean, text) from public, anon;
grant execute on function public.add_capital(bigint, text, date, boolean, text) to authenticated;
revoke all on function public.update_capital(uuid, bigint, text, date, boolean, text) from public, anon;
grant execute on function public.update_capital(uuid, bigint, text, date, boolean, text) to authenticated;
revoke all on function public.release_profits(int, text, text) from public, anon;
grant execute on function public.release_profits(int, text, text) to authenticated;
revoke all on function public.update_fund_release(uuid, int, text, date, text) from public, anon;
grant execute on function public.update_fund_release(uuid, int, text, date, text) to authenticated;
revoke all on function public.add_expense(jsonb) from public, anon;
grant execute on function public.add_expense(jsonb) to authenticated;
revoke all on function public.update_expense(uuid, jsonb) from public, anon;
grant execute on function public.update_expense(uuid, jsonb) to authenticated;
revoke all on function public.add_batch_payment(uuid, jsonb) from public, anon;
grant execute on function public.add_batch_payment(uuid, jsonb) to authenticated;
revoke all on function public.update_batch_payment(uuid, jsonb) from public, anon;
grant execute on function public.update_batch_payment(uuid, jsonb) to authenticated;
-- Internal.
revoke all on function public.batch_pay(uuid, bigint, text, date, text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.batch_pay_now(uuid, jsonb, date) from public, anon, authenticated;
