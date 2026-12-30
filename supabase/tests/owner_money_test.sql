-- Owed to the owner (Pay back) and the money places: Register, GCash, Maya, Bank (20261208000000_owner_pay_back_and_gcash.sql).
-- Included from pos_test.sql after risk_test.sql. Runs on the emptied test shop, built through the RPCs as the owner or
-- the manager; reads of internal functions run as postgres. Days are relative to today (Manila). Amounts in centavos.
reset role;
select pg_temp.clean_shop();

-- ───────── Helpers (call as postgres) ─────────
-- Today's balance (finance_report's "end") and Finance now.
create function pg_temp.om_end() returns jsonb language sql stable as $$
  select public.finance_derive(public.finance_totals(public.manila_today()))
$$;
create function pg_temp.om_now() returns jsonb language sql stable as $$ select public.finance_now() $$;
-- What GCash, Maya or the bank holds now.
create function pg_temp.om_place(p text) returns numeric language sql stable as $$
  select (public.wallet_now() -> 'places' -> p ->> 'cents')::numeric
$$;
-- cash + receivables + inventory + on the way = tax payable + owed to suppliers + owed to the owner + capital + profit kept
create function pg_temp.om_balanced() returns boolean language sql stable as $$
  select (e ->> 'cash')::numeric + (e ->> 'receivables')::numeric + (e ->> 'inventory')::numeric + (e ->> 'on_the_way')::numeric
       = (e ->> 'tax_payable')::numeric + (e ->> 'owed_suppliers')::numeric + (e ->> 'owed_owner')::numeric
         + (e ->> 'capital')::numeric + (e ->> 'retained')::numeric
    from (select pg_temp.om_end() as e) x
$$;
-- The register's keys add up, the register plus the other places is Finance's cash, and every money record by place
-- adds up to Finance's cash.
create function pg_temp.om_register_ok() returns boolean language sql stable as $$
  select (r ->> 'expected')::numeric
         = (r ->> 'cash_received')::numeric + (r ->> 'capital_cash')::numeric - (r ->> 'stock')::numeric
           - (r ->> 'expenses')::numeric - (r ->> 'tax_paid')::numeric - (r ->> 'distributions')::numeric
           - (r ->> 'repaid')::numeric + (r ->> 'moved_in')::numeric + (r ->> 'count_adjust')::numeric
     and (r ->> 'expected')::numeric + (n -> 'wallets' ->> 'noncash_cents')::numeric = (n ->> 'cash')::numeric
     and (select sum(m.cents) from public.wallet_moves(public.manila_today()) m) = (n ->> 'cash')::numeric
    from (select public.finance_now() as n) x, lateral (select x.n -> 'register' as r) y
$$;
-- Finance, the scorecard and Risk give the same Safe to distribute, spare cash, owed to the owner and can pay back.
create function pg_temp.om_agree() returns boolean language sql stable as $$
  select (f ->> 'safe_to_distribute')::numeric = (p -> 'now' ->> 'safe_cents')::numeric
     and (f ->> 'safe_to_distribute')::numeric = (r -> 'payout' ->> 'safe_cents')::numeric
     and (f ->> 'spare_cash')::numeric = (p -> 'now' ->> 'spare_cents')::numeric
     and (f ->> 'owed_owner')::numeric = (p -> 'now' ->> 'owed_owner_cents')::numeric
     and (f ->> 'owed_owner')::numeric = (r -> 'payout' ->> 'owed_owner_cents')::numeric
     and (f ->> 'can_pay_back')::numeric = (p -> 'now' ->> 'can_pay_back_cents')::numeric
     and (f ->> 'can_pay_back')::numeric = (r -> 'payout' ->> 'can_pay_back_cents')::numeric
     and (f ->> 'reserve_due')::boolean = (r -> 'payout' ->> 'reserve_due')::boolean
    from (select public.finance_now() as f, public.period_report_at(now(), 'month', 0) as p, public.risk_at(now()) as r) x
$$;
-- The reserve as of now (by entry time) is funds_summary's.
create function pg_temp.om_reserve_agree() returns boolean language sql stable as $$
  select public.reserve_decision_due_at(now()) = (fs ->> 'needs_decision')::boolean
     and public.inventory_reserve_at(now()) = (fs ->> 'kept_cents')::numeric
    from (select public.funds_summary() as fs) x
$$;
-- Expect a statement to fail with this SQLSTATE and a message containing p_want.
create function pg_temp.om_refused(p_name text, p_sql text, p_code text, p_want text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
    insert into results values (p_name || ' (no error)', false);
  exception when others then
    insert into results values (p_name || case when sqlstate = p_code and sqlerrm ilike '%' || p_want || '%' then ''
                                               else ' (got: ' || sqlstate || ' ' || sqlerrm || ')' end,
                                sqlstate = p_code and sqlerrm ilike '%' || p_want || '%');
  end;
end $$;
grant execute on function pg_temp.om_refused(text, text, text, text) to authenticated;

-- ───────── The shop ─────────
-- X and Y sell at ₱500. ₱10,000 of the owner's money kept in the shop, 12 days ago. Batch A (Batch 1): 20 X at ₱300 came
-- 10 days ago, paid in full by the company fund from Cash. Today: 6 X for cash (₱3,000) and 1 X by GCash (₱500).
insert into public.categories (id, name) values ('e1000000-0000-4000-8000-000000000001', 'Owner Pods');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'Owner Pods', 'X', 50000),
  ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'Owner Pods', 'Y', 50000);
:as_owner
select public.add_capital(1000000, 'Start', public.manila_today() - 12, false) as om_c0 \gset
select public.receive_batch(jsonb_build_object('received_on', public.manila_today() - 10, 'items', jsonb_build_array(
  jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000001', 'qty', 20, 'unit_cost_cents', 30000)))) as om_a \gset
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000001", "payment_method": "cash", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 6}]}');
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000002", "payment_method": "gcash", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 1}]}');
reset role;
select pg_temp.check('owner money: the shop starts with ₱7,500 (₱7,000 in the register, ₱500 in GCash), ₱10,000 capital, nothing owed to the owner',
  (pg_temp.om_end() ->> 'cash')::numeric = 750000 and (pg_temp.om_end() ->> 'capital')::numeric = 1000000
  and (pg_temp.om_end() ->> 'owed_owner')::numeric = 0 and pg_temp.om_place('gcash') = 50000
  and (pg_temp.om_now() -> 'register' ->> 'expected')::numeric = 700000 and pg_temp.om_balanced());

-- ───────── N1: defaults ─────────
select pg_temp.check('owner money N1: Batch A''s company payment is from Cash and not to be paid back',
  (select bool_and(wallet = 'cash' and not pay_back and source = 'company') and count(*) = 1
     from public.batch_payments where batch_id = :'om_a'));
:as_owner
select public.add_expense('{"category": "fees", "amount_cents": 1000, "note": "GCash fee"}') as om_fee \gset
select public.add_expense('{"category": "supplies", "amount_cents": 2000}') as om_sup \gset
reset role;
select pg_temp.check('owner money N1: a payment fee is paid from GCash unless a place is picked; any other expense from Cash',
  (select wallet from public.expenses where id = :'om_fee') = 'gcash'
  and (select wallet from public.expenses where id = :'om_sup') = 'cash');
select pg_temp.check('owner money N1: a capital entry is kept in when the owner says so, and went into Cash',
  (select not pay_back and wallet = 'cash' from public.capital_contributions where id = :'om_c0'));

-- ───────── N16: GCash with no count ─────────
select pg_temp.om_now() as om_n \gset
select pg_temp.check('owner money N16: GCash with no count = the ₱500 GCash sale − the ₱10 fee paid from it; Maya and the bank never used',
  (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'cents')::numeric = 49000
  and :'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' -> 'in_by_method' = '{"gcash": 50000}'::jsonb
  and (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'in_cents')::numeric = 50000
  and (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'out_cents')::numeric = 1000
  and (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'moved_cents')::numeric = 0
  and (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'used')::boolean
  and :'om_n'::jsonb -> 'wallets' -> 'places' -> 'gcash' -> 'counted' = 'null'::jsonb
  and not (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'maya' ->> 'used')::boolean
  and not (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'bank' ->> 'used')::boolean
  and (:'om_n'::jsonb -> 'wallets' -> 'places' -> 'bank' ->> 'cents')::numeric = 0
  and (:'om_n'::jsonb -> 'wallets' ->> 'noncash_cents')::numeric = 49000
  and :'om_n'::jsonb -> 'wallets' -> 'register_count' = 'null'::jsonb);
select pg_temp.check('owner money N16: the register should hold Finance''s cash − GCash (₱7,470 − ₱490 = ₱6,980), and its keys add up',
  (:'om_n'::jsonb ->> 'cash')::numeric = 747000
  and (:'om_n'::jsonb -> 'register' ->> 'expected')::numeric = 698000
  and (:'om_n'::jsonb -> 'register' ->> 'cash_received')::numeric = 300000
  and (:'om_n'::jsonb -> 'register' ->> 'capital_cash')::numeric = 1000000
  and (:'om_n'::jsonb -> 'register' ->> 'stock')::numeric = 600000
  and (:'om_n'::jsonb -> 'register' ->> 'expenses')::numeric = 2000
  and (:'om_n'::jsonb -> 'register' ->> 'count_adjust')::numeric = 0
  and (:'om_n'::jsonb -> 'register' ->> 'payment_fees')::numeric = 1000
  and (:'om_n'::jsonb -> 'register' ->> 'elsewhere')::numeric = 50000
  and :'om_n'::jsonb -> 'register' -> 'elsewhere_by_method' = '{"gcash": 50000}'::jsonb
  and pg_temp.om_register_ok());
select pg_temp.check('owner money: finance_now, its register and its wallets have exactly the keys the app reads',
  (select array_agg(k order by k) from jsonb_object_keys(:'om_n'::jsonb) k)
    = '{after_reserves,can_pay_back,cash,inventory_reserve,owed_owner,register,reserve_due,retained,safe_to_distribute,spare_cash,supplier_reserve,tax_reserve,wallets}'
  and (select array_agg(k order by k) from jsonb_object_keys(:'om_n'::jsonb -> 'register') k)
    = '{capital_cash,cash_received,count_adjust,distributions,elsewhere,elsewhere_by_method,expected,expenses,moved_in,payment_fees,repaid,stock,tax_paid}'
  and (select array_agg(k order by k) from jsonb_object_keys(:'om_n'::jsonb -> 'wallets') k) = '{noncash_cents,places,register_count}'
  and (select array_agg(k order by k) from jsonb_object_keys(:'om_n'::jsonb -> 'wallets' -> 'places') k) = '{bank,gcash,maya}'
  and (select bool_and((select array_agg(k order by k) from jsonb_object_keys(p.value) k)
                       = '{cents,counted,in_by_method,in_cents,moved_cents,out_cents,used}')
         from jsonb_each(:'om_n'::jsonb -> 'wallets' -> 'places') p));

-- ───────── N2: the owner's money to be paid back ─────────
select pg_temp.om_end() as om_e0 \gset
:as_owner
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 2, 'items', jsonb_build_array(
  jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000002', 'qty', 10, 'unit_cost_cents', 40000)),
  'payment', jsonb_build_object('amount_cents', 124400, 'source', 'owner'))) as om_b \gset
reset role;
select id as om_loan from public.batch_payments where batch_id = :'om_b' and source = 'owner' \gset
select pg_temp.om_end() as om_e1 \gset
select pg_temp.check('owner money N2: a ₱1,244 downpayment of the owner''s money on Batch B is to be paid back by default, from Cash',
  (select pay_back and wallet = 'cash' and amount_cents = 124400 and paid_on = public.manila_today() - 2
     from public.batch_payments where id = :'om_loan'));
select pg_temp.check('owner money N2: owed to the owner +₱1,244; capital, capital put in and cash unchanged; the owners'' stock payments and lent +₱1,244; the balance adds up',
  (:'om_e1'::jsonb ->> 'owed_owner')::numeric = (:'om_e0'::jsonb ->> 'owed_owner')::numeric + 124400
  and (:'om_e1'::jsonb ->> 'capital')::numeric = (:'om_e0'::jsonb ->> 'capital')::numeric
  and (:'om_e1'::jsonb ->> 'capital_cash')::numeric = (:'om_e0'::jsonb ->> 'capital_cash')::numeric
  and (:'om_e1'::jsonb ->> 'paid_owner')::numeric = (:'om_e0'::jsonb ->> 'paid_owner')::numeric + 124400
  and (:'om_e1'::jsonb ->> 'owner_lent')::numeric = (:'om_e0'::jsonb ->> 'owner_lent')::numeric + 124400
  and (:'om_e1'::jsonb ->> 'cash')::numeric = (:'om_e0'::jsonb ->> 'cash')::numeric
  and (:'om_e1'::jsonb ->> 'on_the_way')::numeric = (:'om_e0'::jsonb ->> 'on_the_way')::numeric + 400000
  and (:'om_e1'::jsonb ->> 'owed_suppliers')::numeric = (:'om_e0'::jsonb ->> 'owed_suppliers')::numeric + 275600
  and pg_temp.om_balanced());

-- ───────── N3, N3b: a manager and the owner's money ─────────
:as_manager
select public.add_batch_payment(:'om_b', '{"amount_cents": 10000, "source": "owner"}') as om_mp \gset
select pg_temp.om_refused('owner money N3: a manager can''t mark the owner''s money as kept in',
  format($$select public.add_batch_payment(%L, '{"amount_cents": 10000, "source": "owner", "pay_back": false}')$$, :'om_b'),
  '42501', 'Only the owner decides');
select public.update_batch_payment(:'om_mp', '{"amount_cents": 12000, "source": "owner"}');
select pg_temp.om_refused('owner money N3b: a manager can''t turn the owner''s money to be paid back into an investment',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 12000, "source": "investment"}')$$, :'om_mp'),
  '42501', 'Only the owner decides');
select pg_temp.om_refused('owner money N3: a manager can''t change the mark on a payment',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 12000, "source": "owner", "pay_back": false}')$$, :'om_mp'),
  '42501', 'Only the owner decides');
select pg_temp.om_refused('owner money N21: a manager can''t set the mark directly',
  format($$select public.set_owner_money_mark('batch_payment', %L, false)$$, :'om_mp'), '42501', 'Only the owner decides');
reset role;
select pg_temp.check('owner money N3: a manager''s owner-money payment is to be paid back, and a manager''s amount fix keeps the mark',
  (select pay_back and source = 'owner' and amount_cents = 12000 and wallet = 'cash' from public.batch_payments where id = :'om_mp'));

-- ───────── N4: an investment is always kept in ─────────
:as_owner
select public.add_batch_payment(:'om_b', '{"amount_cents": 5000, "source": "investment"}') as om_inv \gset
select pg_temp.om_refused('owner money N4: an investment can''t be marked to be paid back',
  format($$select public.add_batch_payment(%L, '{"amount_cents": 5000, "source": "investment", "pay_back": true}')$$, :'om_b'),
  '22023', 'always kept in the shop');
select pg_temp.om_refused('owner money N4: the mark can''t be set on an investment',
  format($$select public.set_owner_money_mark('batch_payment', %L, true)$$, :'om_inv'), '22023', 'always kept in the shop');
select pg_temp.om_refused('owner money N4: the mark can''t be set on a company payment',
  format($$select public.set_owner_money_mark('batch_payment', (select id from public.batch_payments where batch_id = %L), true)$$, :'om_a'),
  '22023', 'Only the owner''s money can be paid back');
reset role;
select pg_temp.check('owner money N4: an investment is kept in: capital +₱50, owed to the owner ₱1,364 (₱1,244 + ₱120)',
  (select not pay_back from public.batch_payments where id = :'om_inv')
  and (pg_temp.om_end() ->> 'capital')::numeric = (:'om_e1'::jsonb ->> 'capital')::numeric + 5000
  and (pg_temp.om_end() ->> 'owed_owner')::numeric = 136400 and pg_temp.om_balanced());

-- ───────── N5: a reserve decision is due ─────────
select pg_temp.om_now() as om_n \gset
select pg_temp.check('owner money N5: no reserve decided yet: reserve due, nothing can be paid back and nothing is safe, though ₱3,520 is spare',
  (:'om_n'::jsonb ->> 'reserve_due')::boolean and (:'om_n'::jsonb ->> 'can_pay_back')::numeric = 0
  and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric = 0 and (:'om_n'::jsonb ->> 'owed_owner')::numeric = 136400
  and (:'om_n'::jsonb ->> 'supplier_reserve')::numeric = 258600 and (:'om_n'::jsonb ->> 'inventory_reserve')::numeric = 0
  and (:'om_n'::jsonb ->> 'after_reserves')::numeric = 488400 and (:'om_n'::jsonb ->> 'spare_cash')::numeric = 352000);
:as_owner
select pg_temp.om_refused('owner money N5: no pay-back while the reserve is due',
  'select public.pay_back_owner(100)', '22023', 'Set money aside for the next batch first (Money → Money set aside for the next batch)');
select pg_temp.om_refused('owner money N5: no payout while the owner is owed and the reserve is due',
  'select public.release_profits(1)', '22023', 'Nothing can be paid out yet: set money aside for the next batch, then pay the owner back');
reset role;
select pg_temp.check('owner money N11: with a reserve due, reserve_decision_due_at and inventory_reserve_at match funds_summary',
  pg_temp.om_reserve_agree() and public.reserve_decision_due_at(now()));
select pg_temp.check('owner money N12: with a reserve due, Finance, the scorecard and Risk agree on safe, spare, owed to the owner and can pay back',
  pg_temp.om_agree());

-- ───────── N6: the reserve is set ─────────
:as_owner
select public.set_restock_set_aside(400000, 'Next batch');
reset role;
select pg_temp.om_now() as om_n \gset
select pg_temp.check('owner money N6: reserve ₱4,000 set: cash ₱7,470 − suppliers ₱2,586 − reserve ₱4,000 = ₱884 can be paid back of ₱1,364 owed; spare −₱480; safe ₱0',
  not (:'om_n'::jsonb ->> 'reserve_due')::boolean and (:'om_n'::jsonb ->> 'inventory_reserve')::numeric = 400000
  and (:'om_n'::jsonb ->> 'after_reserves')::numeric = 88400 and (:'om_n'::jsonb ->> 'can_pay_back')::numeric = 88400
  and (:'om_n'::jsonb ->> 'spare_cash')::numeric = -48000 and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric = 0);
select pg_temp.check('owner money N6: can pay back = max(0, min(owed, cash − tax − suppliers − reserve)) and spare = after − owed, by the rule',
  (:'om_n'::jsonb ->> 'can_pay_back')::numeric
    = greatest(0, least((:'om_n'::jsonb ->> 'owed_owner')::numeric,
                        (:'om_n'::jsonb ->> 'cash')::numeric - (:'om_n'::jsonb ->> 'tax_reserve')::numeric
                        - (:'om_n'::jsonb ->> 'supplier_reserve')::numeric - (:'om_n'::jsonb ->> 'inventory_reserve')::numeric))
  and (:'om_n'::jsonb ->> 'spare_cash')::numeric
      = (:'om_n'::jsonb ->> 'after_reserves')::numeric - (:'om_n'::jsonb ->> 'owed_owner')::numeric);
select pg_temp.check('owner money N11: with the reserve set, reserve_decision_due_at and inventory_reserve_at match funds_summary',
  pg_temp.om_reserve_agree() and not public.reserve_decision_due_at(now()) and public.inventory_reserve_at(now()) = 400000);
select pg_temp.check('owner money N12: with the reserve set, Finance, the scorecard and Risk agree',
  pg_temp.om_agree());
:as_owner
select pg_temp.om_refused('owner money: a payout while the owner can be paid back says how much can be paid back',
  'select public.release_profits(1)', '22023', 'Nothing can be paid out until the owner is paid back (₱884.00 can be paid back now)');
reset role;

-- ───────── The reserve: owner money to be paid back is the company's cost ─────────
begin;
:as_owner
select public.order_batch(jsonb_build_object('items', jsonb_build_array(
  jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000002', 'qty', 1, 'unit_cost_cents', 40000)),
  'payment', jsonb_build_object('amount_cents', 'rest', 'source', 'owner'))) as om_c \gset
reset role;
select (public.funds_summary() ->> 'needs_decision')::boolean as om_due1, public.reserve_decision_due_at(now()) as om_due1b,
       (public.funds_summary() ->> 'kept_cents')::numeric as om_kept1, (public.finance_now() ->> 'reserve_due')::boolean as om_due1c,
       (select bool_and(pay_back) from public.batch_payments where batch_id = :'om_c') as om_pb1 \gset
rollback;
begin;
:as_owner
select public.order_batch(jsonb_build_object('items', jsonb_build_array(
  jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000002', 'qty', 1, 'unit_cost_cents', 40000)),
  'payment', jsonb_build_object('amount_cents', 'rest', 'source', 'owner', 'pay_back', false))) as om_c \gset
reset role;
select (public.funds_summary() ->> 'needs_decision')::boolean as om_due2, public.reserve_decision_due_at(now()) as om_due2b,
       (public.funds_summary() ->> 'kept_cents')::numeric as om_kept2 \gset
rollback;
select pg_temp.check('owner money: an order paid 100% with the owner''s money to be paid back uses the reserve (₱4,000 → ₱3,600) and makes Finance ask again',
  :'om_pb1'::boolean and :'om_due1'::boolean and :'om_due1b'::boolean and :'om_due1c'::boolean and :'om_kept1'::numeric = 360000);
select pg_temp.check('owner money: the same order with the owner''s money kept in leaves the reserve alone',
  not :'om_due2'::boolean and not :'om_due2b'::boolean and :'om_kept2'::numeric = 400000);

-- ───────── N7: at most what is owed and what can be paid back ─────────
:as_owner
select pg_temp.om_refused('owner money N7: a pay-back above what is owed is refused',
  'select public.pay_back_owner(136401)', '22023', 'Only ₱1,364.00 is owed to the owner');
select pg_temp.om_refused('owner money N7: a pay-back above what can be paid back now is refused',
  'select public.pay_back_owner(88401)', '22023', 'Only ₱884.00 can be paid back now');
select pg_temp.om_refused('owner money: a pay-back dated 8 days ago is refused',
  format('select public.pay_back_owner(100, %L)', public.manila_today() - 8), '22023', 'The date must be in the last 7 days');
select pg_temp.om_refused('owner money: a pay-back dated tomorrow is refused',
  format('select public.pay_back_owner(100, %L)', public.manila_today() + 1), '22023', 'The date must be in the last 7 days');
select pg_temp.om_refused('owner money: a pay-back from no known place is refused',
  $$select public.pay_back_owner(100, null, 'wallet')$$, '22023', 'Pick where the money came from');

-- ───────── N17: GCash limits (GCash holds ₱490) ─────────
select pg_temp.om_refused('owner money N17: a pay-back from GCash above what GCash holds is refused',
  $$select public.pay_back_owner(60000, null, 'gcash')$$, '22023', 'GCash holds only ₱490.00 in the records');
select pg_temp.om_refused('owner money N17: an expense paid from GCash above what it holds is refused',
  $$select public.add_expense('{"category": "supplies", "amount_cents": 60000, "wallet": "gcash"}')$$, '22023', 'GCash holds only ₱490.00');
select pg_temp.om_refused('owner money N17: a company supplier payment from GCash above what it holds is refused',
  format($$select public.add_batch_payment(%L, '{"amount_cents": 60000, "source": "company", "wallet": "gcash"}')$$, :'om_b'),
  '22023', 'GCash holds only ₱490.00');
select pg_temp.om_refused('owner money N17: an expense from Maya, which holds nothing, is refused',
  $$select public.add_expense('{"category": "supplies", "amount_cents": 1, "wallet": "maya"}')$$, '22023', 'Maya holds only ₱0.00');
select public.add_batch_payment(:'om_b', '{"amount_cents": 100, "source": "owner", "wallet": "gcash", "pay_back": false}') as om_gp \gset
reset role;
select pg_temp.check('owner money N17: the owner''s money is always stored as from Cash, whatever place is sent',
  (select wallet = 'cash' and not pay_back from public.batch_payments where id = :'om_gp'));
select pg_temp.expect_error('owner money N17: the database refuses the owner''s money from GCash',
  format($$insert into public.batch_payments (batch_id, amount_cents, paid_on, source, wallet) values (%L, 100, current_date, 'owner', 'gcash')$$, :'om_b'),
  'batch_payments_wallet_company');
select pg_temp.expect_error('owner money: the database refuses company money marked to be paid back',
  format($$insert into public.batch_payments (batch_id, amount_cents, paid_on, source, pay_back) values (%L, 100, current_date, 'company', true)$$, :'om_b'),
  'batch_payments_pay_back_owner');
-- ───────── N3c: a manager can't get around the mark in two edits through the company fund ─────────
:as_manager
select public.update_batch_payment(:'om_mp', '{"amount_cents": 12000, "source": "company"}');
select pg_temp.om_refused('owner money N3c: a manager can''t turn the owner''s money to be paid back into an investment through the company fund',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 12000, "source": "investment"}')$$, :'om_mp'),
  '42501', 'Only the owner decides');
select public.update_batch_payment(:'om_mp', '{"amount_cents": 12000, "source": "owner"}');
select pg_temp.om_refused('owner money N3c: a manager can''t turn the owner''s money kept in into company money (then to be paid back)',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 100, "source": "company"}')$$, :'om_gp'),
  '42501', 'Only the owner decides');
select pg_temp.om_refused('owner money N3c: a manager can''t turn the owner''s money kept in into an investment',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 100, "source": "investment"}')$$, :'om_gp'),
  '42501', 'Only the owner decides');
select pg_temp.om_refused('owner money N3c: a manager can''t turn an investment into the owner''s money to be paid back',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 5000, "source": "owner"}')$$, :'om_inv'),
  '42501', 'Only the owner decides');
select pg_temp.om_refused('owner money N3c: a manager can''t turn an investment into company money',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 5000, "source": "company"}')$$, :'om_inv'),
  '42501', 'Only the owner decides');
reset role;
select pg_temp.check('owner money N3c: a manager may switch a payment between the company fund and the owner''s money (to be paid back again); the investment and the kept-in money are unchanged',
  (select source = 'owner' and pay_back and amount_cents = 12000 from public.batch_payments where id = :'om_mp')
  and (select source = 'investment' and not pay_back and amount_cents = 5000 from public.batch_payments where id = :'om_inv')
  and (select source = 'owner' and not pay_back and amount_cents = 100 from public.batch_payments where id = :'om_gp'));
:as_owner
select public.delete_batch_payment(:'om_gp');
reset role;
begin;
select public.wallet_check('gcash', public.manila_today(), now(), 1, 0);
select exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid()
                 and ((l.classid::bigint << 32) | l.objid::bigint) = hashtext('wallet:gcash')::bigint) as om_lock \gset
rollback;
select pg_temp.check('owner money: money out of GCash takes the GCash lock, so two payments can''t both fit under what it holds',
  :'om_lock'::boolean);

-- ───────── N9: never more than was lent by that day ─────────
:as_owner
select pg_temp.om_refused('owner money N9: a pay-back dated before the loan is refused (nothing was lent by then)',
  format('select public.pay_back_owner(100, %L)', public.manila_today() - 3), '22023', 'more than the owner lent');

-- ───────── N8: a pay-back from Cash ─────────
reset role;
select pg_temp.om_end() as om_e0, pg_temp.om_now() as om_n0 \gset
:as_owner
select public.pay_back_owner(50000, public.manila_today() - 1, 'cash', 'First pay-back') as om_r1 \gset
reset role;
select pg_temp.om_end() as om_e1, pg_temp.om_now() as om_n1 \gset
select pg_temp.check('owner money N8: a ₱500 pay-back from Cash: cash −₱500, owed −₱500, paid back +₱500; capital, profit kept and net profit unchanged; the balance adds up',
  (:'om_e1'::jsonb ->> 'cash')::numeric = (:'om_e0'::jsonb ->> 'cash')::numeric - 50000
  and (:'om_e1'::jsonb ->> 'owed_owner')::numeric = (:'om_e0'::jsonb ->> 'owed_owner')::numeric - 50000
  and (:'om_e1'::jsonb ->> 'owner_repaid')::numeric = (:'om_e0'::jsonb ->> 'owner_repaid')::numeric + 50000
  and (:'om_e1'::jsonb ->> 'capital')::numeric = (:'om_e0'::jsonb ->> 'capital')::numeric
  and (:'om_e1'::jsonb ->> 'retained')::numeric = (:'om_e0'::jsonb ->> 'retained')::numeric
  and (:'om_e1'::jsonb ->> 'net_profit')::numeric = (:'om_e0'::jsonb ->> 'net_profit')::numeric
  and (:'om_e1'::jsonb ->> 'opex')::numeric = (:'om_e0'::jsonb ->> 'opex')::numeric
  and (:'om_e1'::jsonb ->> 'distributions')::numeric = (:'om_e0'::jsonb ->> 'distributions')::numeric
  and pg_temp.om_balanced());
select pg_temp.check('owner money N8: the register should hold ₱500 less, shown as paid back; GCash unchanged; can pay back now ₱384',
  (:'om_n1'::jsonb -> 'register' ->> 'expected')::numeric = (:'om_n0'::jsonb -> 'register' ->> 'expected')::numeric - 50000
  and (:'om_n1'::jsonb -> 'register' ->> 'repaid')::numeric = 50000
  and (:'om_n1'::jsonb -> 'wallets' ->> 'noncash_cents') = (:'om_n0'::jsonb -> 'wallets' ->> 'noncash_cents')
  and (:'om_n1'::jsonb ->> 'can_pay_back')::numeric = 38400 and pg_temp.om_register_ok()
  and (select wallet = 'cash' and paid_on = public.manila_today() - 1 and created_by = '11111111-1111-1111-1111-111111111111'
         from public.owner_repayments where id = :'om_r1'));

-- ───────── N10: the loan can't shrink below what was paid back ─────────
:as_owner
select pg_temp.om_refused('owner money N10: the loan can''t be marked kept in after ₱500 of it was paid back',
  format($$select public.set_owner_money_mark('batch_payment', %L, false)$$, :'om_loan'), '22023', 'more than the owner lent');
:as_manager
select pg_temp.om_refused('owner money N10: a manager can''t remove the loan after ₱500 of it was paid back',
  format('select public.delete_batch_payment(%L)', :'om_loan'), '22023', 'more than the owner lent');
select pg_temp.om_refused('owner money N10: a manager can''t move the loan to after the pay-back',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 124400, "source": "owner", "paid_on": "%s"}')$$,
         :'om_loan', public.manila_today()),
  '22023', 'more than the owner lent');
select pg_temp.om_refused('owner money N10: a manager can''t make the loan smaller than what was paid back by then',
  format($$select public.update_batch_payment(%L, '{"amount_cents": 40000, "source": "owner", "paid_on": "%s"}')$$,
         :'om_loan', public.manila_today() - 2),
  '22023', 'more than the owner lent');
reset role;
select pg_temp.check('owner money N10: the loan is unchanged',
  (select pay_back and amount_cents = 124400 and paid_on = public.manila_today() - 2 from public.batch_payments where id = :'om_loan'));

-- ───────── N13: Risk while the owner is owed ─────────
select public.risk_at(now()) -> 'payout' as om_rp \gset
-- was "(Suggested green)": since 25 Dec Suggested is Can pay out, and it has no status
select pg_temp.check('owner money N13: while the owner is owed, Risk''s Safe to distribute and Can pay out are ₱0, because the owner is owed',
  (:'om_rp'::jsonb ->> 'safe_cents')::numeric = 0 and (:'om_rp'::jsonb ->> 'suggested_cents')::numeric = 0
  and (:'om_rp'::jsonb ->> 'can_pay_out_cents')::numeric = 0 and :'om_rp'::jsonb ->> 'why' = 'owner_owed'
  and (:'om_rp'::jsonb ->> 'owed_owner_cents')::numeric = 86400 and (:'om_rp'::jsonb ->> 'can_pay_back_cents')::numeric = 38400
  and not (:'om_rp'::jsonb ->> 'reserve_due')::boolean and :'om_rp'::jsonb -> 'status' -> 'suggested' = 'null'::jsonb);

-- ───────── N14: changing and removing a pay-back ─────────
:as_owner
select pg_temp.om_refused('owner money N14: a pay-back can''t grow by more than can be paid back now',
  format('select public.update_owner_repayment(%L, %s, %L)', :'om_r1', 50000 + 38400 + 1, public.manila_today() - 1),
  '22023', 'Only ₱884.00 can be paid back now');
select pg_temp.om_refused('owner money: a pay-back changed to 401 days ago is refused',
  format('select public.update_owner_repayment(%L, 50000, %L)', :'om_r1', public.manila_today() - 401), '22023', 'The date must be in the last 400 days');
select pg_temp.om_refused('owner money: the owner may move a pay-back back up to 400 days, but never to before the money was lent',
  format('select public.update_owner_repayment(%L, 50000, %L)', :'om_r1', public.manila_today() - 30), '22023', 'more than the owner lent');
select public.update_owner_repayment(:'om_r1', 88400, public.manila_today() - 1);
select pg_temp.om_refused('owner money N14: moving a pay-back to GCash above what GCash holds is refused',
  format($$select public.update_owner_repayment(%L, 88400, %L, 'gcash')$$, :'om_r1', public.manila_today() - 1),
  '22023', 'GCash holds only ₱490.00');
select pg_temp.om_refused('owner money: a payout while the owner is owed and no cash is left after the reserves',
  'select public.release_profits(1)', '22023', 'no cash is left after tax, suppliers and the money set aside yet');
reset role;
select pg_temp.check('owner money N14: raised to ₱884, the pay-back leaves ₱480 owed and nothing to pay back now',
  (select amount_cents = 88400 and wallet = 'cash' from public.owner_repayments where id = :'om_r1')
  and (pg_temp.om_now() ->> 'owed_owner')::numeric = 48000 and (pg_temp.om_now() ->> 'can_pay_back')::numeric = 0
  and pg_temp.om_balanced());
:as_manager
select pg_temp.om_refused('owner money N14: a manager can''t record a pay-back', 'select public.pay_back_owner(100)',
  '42501', 'Only the owner records a pay-back');
select pg_temp.om_refused('owner money N14: a manager can''t change a pay-back',
  format('select public.update_owner_repayment(%L, 100, %L)', :'om_r1', public.manila_today()), '42501', 'Only the owner records a pay-back');
select pg_temp.om_refused('owner money N14: a manager can''t remove a pay-back',
  format('select public.delete_owner_repayment(%L)', :'om_r1'), '42501', 'Only the owner records a pay-back');
:as_cashier
select pg_temp.om_refused('owner money N14: staff can''t record a pay-back', 'select public.pay_back_owner(100)',
  '42501', 'Only the owner records a pay-back');
select pg_temp.om_refused('owner money N14: staff can''t change a pay-back',
  format('select public.update_owner_repayment(%L, 100, %L)', :'om_r1', public.manila_today()), '42501', 'Only the owner records a pay-back');
select pg_temp.om_refused('owner money N14: staff can''t remove a pay-back',
  format('select public.delete_owner_repayment(%L)', :'om_r1'), '42501', 'Only the owner records a pay-back');
:as_owner
select public.delete_owner_repayment(:'om_r1');
reset role;
select pg_temp.check('owner money N14: removing the pay-back puts ₱1,364 owed and the cash back',
  (pg_temp.om_now() ->> 'owed_owner')::numeric = 136400 and (pg_temp.om_now() ->> 'cash')::numeric = 747000
  and (pg_temp.om_now() ->> 'can_pay_back')::numeric = 88400 and pg_temp.om_balanced()
  and not exists (select 1 from public.owner_repayments));

-- ───────── N22: the scorecard with a pay-back ─────────
select public.period_report_at(now(), 'month', 0) as om_p0 \gset
:as_owner
select public.pay_back_owner(30000) as om_r2 \gset
reset role;
select public.period_report_at(now(), 'month', 0) as om_p1 \gset
select pg_temp.check('owner money N22: the scorecard shows the ₱300 paid back in the cash walk, nothing left over, and Cash from running the shop unchanged',
  (:'om_p1'::jsonb -> 'cash' ->> 'repaid_cents')::numeric = 30000
  and (:'om_p0'::jsonb -> 'cash' ->> 'repaid_cents')::numeric = 0
  and (:'om_p1'::jsonb -> 'cash' ->> 'other_cents')::numeric = 0
  and pg_temp.sc_made_adds_up(:'om_p0'::jsonb) and pg_temp.sc_made_adds_up(:'om_p1'::jsonb)
  and (:'om_p1'::jsonb -> 'cash' ->> 'made_cents') = (:'om_p0'::jsonb -> 'cash' ->> 'made_cents')
  and (:'om_p1'::jsonb -> 'cash' ->> 'end_cents')::numeric = (:'om_p0'::jsonb -> 'cash' ->> 'end_cents')::numeric - 30000);
select pg_temp.check('owner money N22: the scorecard''s now has Finance''s owed to the owner (₱1,064) and can pay back (₱584)',
  (:'om_p1'::jsonb -> 'now' ->> 'owed_owner_cents')::numeric = (pg_temp.om_now() ->> 'owed_owner')::numeric
  and (:'om_p1'::jsonb -> 'now' ->> 'can_pay_back_cents')::numeric = (pg_temp.om_now() ->> 'can_pay_back')::numeric
  and (:'om_p1'::jsonb -> 'now' ->> 'owed_owner_cents')::numeric = 106400
  and (:'om_p1'::jsonb -> 'now' ->> 'can_pay_back_cents')::numeric = 58400);

-- ───────── N15: capital to be paid back ─────────
select pg_temp.om_end() as om_e0 \gset
:as_owner
select public.add_capital(100000) as om_c1 \gset
reset role;
select pg_temp.om_end() as om_e1 \gset
select pg_temp.check('owner money N15: new capital is to be paid back unless the owner says so: owed +₱1,000, capital unchanged, cash +₱1,000 into Cash',
  (select pay_back and wallet = 'cash' and put_in_on = public.manila_today() from public.capital_contributions where id = :'om_c1')
  and (:'om_e1'::jsonb ->> 'owed_owner')::numeric = (:'om_e0'::jsonb ->> 'owed_owner')::numeric + 100000
  and (:'om_e1'::jsonb ->> 'capital')::numeric = (:'om_e0'::jsonb ->> 'capital')::numeric
  and (:'om_e1'::jsonb ->> 'cash')::numeric = (:'om_e0'::jsonb ->> 'cash')::numeric + 100000
  and pg_temp.om_balanced());
:as_manager
select pg_temp.om_refused('owner money N15: a manager can''t mark capital', format($$select public.set_owner_money_mark('capital', %L, false)$$, :'om_c1'),
  '42501', 'Only the owner decides');
:as_owner
select public.set_owner_money_mark('capital', :'om_c1', false);
select public.update_capital(:'om_c1', 100000, 'Top-up', public.manila_today(), null, null);
reset role;
select pg_temp.check('owner money N15: marked kept in, it moves from owed to capital; a change with no mark or place keeps both',
  (select not pay_back and wallet = 'cash' and note = 'Top-up' from public.capital_contributions where id = :'om_c1')
  and (pg_temp.om_end() ->> 'owed_owner')::numeric = (:'om_e0'::jsonb ->> 'owed_owner')::numeric
  and (pg_temp.om_end() ->> 'capital')::numeric = (:'om_e0'::jsonb ->> 'capital')::numeric + 100000
  and pg_temp.om_balanced());
begin;
:as_owner
select public.add_capital(5000, 'Into Maya', null, false, 'maya');
reset role;
select pg_temp.om_place('maya') as om_maya_cap \gset
rollback;
select pg_temp.check('owner money N15: capital put into Maya is in Maya', :'om_maya_cap'::numeric = 5000);
:as_owner
select pg_temp.om_refused('owner money N15: capital into no known place is refused',
  $$select public.add_capital(5000, null, null, false, 'drawer')$$, '22023', 'Pick where the money came from');
reset role;

-- ───────── N18: move GCash to cash (GCash holds ₱490) ─────────
select pg_temp.om_end() as om_e0, pg_temp.om_now() as om_n0 \gset
:as_manager
select public.move_to_cash('gcash', 30000, 600, null, 'To the drawer') as om_mv \gset
reset role;
select pg_temp.om_end() as om_e1, pg_temp.om_now() as om_n1 \gset
select pg_temp.check('owner money N18: moving ₱300 from GCash with a ₱6 fee: GCash −₱306, the register +₱300, cash −₱6, net profit −₱6 under payment fees',
  (:'om_n1'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'cents')::numeric
    = (:'om_n0'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'cents')::numeric - 30600
  and (:'om_n1'::jsonb -> 'register' ->> 'expected')::numeric = (:'om_n0'::jsonb -> 'register' ->> 'expected')::numeric + 30000
  and (:'om_n1'::jsonb -> 'register' ->> 'moved_in')::numeric = 30000
  and (:'om_n1'::jsonb -> 'wallets' -> 'places' -> 'gcash' ->> 'moved_cents')::numeric = 30000
  and (:'om_e1'::jsonb ->> 'cash')::numeric = (:'om_e0'::jsonb ->> 'cash')::numeric - 600
  and (:'om_e1'::jsonb ->> 'net_profit')::numeric = (:'om_e0'::jsonb ->> 'net_profit')::numeric - 600
  and (:'om_e1'::jsonb -> 'opex_by_category' ->> 'fees')::numeric = (:'om_e0'::jsonb -> 'opex_by_category' ->> 'fees')::numeric + 600
  and pg_temp.om_balanced() and pg_temp.om_register_ok());
select pg_temp.om_place('gcash') as om_g \gset
select pg_temp.check('owner money N18: the fee is one payment-fees expense paid from GCash, linked to the move',
  (select e.category = 'fees' and e.wallet = 'gcash' and e.amount_cents = 600 and e.note = 'GCash to cash fee'
          and m.from_wallet = 'gcash' and m.amount_cents = 30000 and m.created_by = '33333333-3333-3333-3333-333333333333'
     from public.cash_moves m join public.expenses e on e.id = m.fee_expense_id where m.id = :'om_mv'));
:as_manager
select pg_temp.om_refused('owner money N18: moving more than GCash holds is refused',
  format($$select public.move_to_cash('gcash', %s)$$, :om_g + 1), '22023', 'GCash holds only');
select pg_temp.om_refused('owner money N18: the move and its fee together must fit what GCash holds',
  format($$select public.move_to_cash('gcash', %s, 1)$$, :om_g), '22023', 'GCash holds only');
select pg_temp.om_refused('owner money N18: nothing moves from the register to itself',
  $$select public.move_to_cash('cash', 100)$$, '22023', 'Pick where the money comes from: GCash, Maya or Bank');
select pg_temp.om_refused('owner money N18: a move dated 8 days ago is refused',
  format($$select public.move_to_cash('gcash', 100, 0, %L)$$, public.manila_today() - 8), '22023', 'The date must be in the last 7 days');
select pg_temp.om_refused('owner money N18: a negative fee is refused',
  $$select public.move_to_cash('gcash', 100, -1)$$, '22023', 'Enter a fee from ₱0');
select public.delete_cash_move(:'om_mv');
reset role;
select pg_temp.check('owner money N18: undoing the move removes it and its fee, so every figure returns',
  not exists (select 1 from public.cash_moves where id = :'om_mv')
  and not exists (select 1 from public.expenses where note = 'GCash to cash fee')
  and pg_temp.om_end() = :'om_e0'::jsonb and pg_temp.om_now() = :'om_n0'::jsonb);

-- ───────── N19: counting GCash ─────────
:as_owner
select public.count_money('gcash', 12345, 'Checked the app') as om_cnt \gset
reset role;
select pg_temp.check('owner money N19: the first GCash count is its opening count, against ₱490 in the records',
  :'om_cnt'::jsonb ->> 'kind' = 'opening' and (:'om_cnt'::jsonb ->> 'expected_cents')::numeric = 49000
  and (:'om_cnt'::jsonb ->> 'difference_cents')::numeric = 12345 - 49000
  and (select kind = 'opening' and place = 'gcash' and counted_on = public.manila_today() and expected_cents = 49000
         from public.money_counts where id = (:'om_cnt'::jsonb ->> 'id')::uuid));
select public.wallet_now() as om_w \gset
select pg_temp.check('owner money N19: after the count GCash is what was counted, with the count shown',
  (:'om_w'::jsonb -> 'places' -> 'gcash' ->> 'cents')::numeric = 12345
  and (:'om_w'::jsonb -> 'places' -> 'gcash' -> 'counted' ->> 'cents')::numeric = 12345
  and (:'om_w'::jsonb -> 'places' -> 'gcash' -> 'counted' ->> 'expected_cents')::numeric = 49000
  and :'om_w'::jsonb -> 'places' -> 'gcash' -> 'counted' ->> 'kind' = 'opening'
  and (:'om_w'::jsonb -> 'places' -> 'gcash' -> 'counted' ->> 'on')::date = public.manila_today()
  and (select array_agg(k order by k) from jsonb_object_keys(:'om_w'::jsonb -> 'places' -> 'gcash' -> 'counted') k)
      = '{at,cents,expected_cents,kind,on}'
  and (:'om_w'::jsonb -> 'places' -> 'gcash' ->> 'in_cents')::numeric = 0
  and :'om_w'::jsonb -> 'places' -> 'gcash' -> 'in_by_method' = '{}'::jsonb);
:as_owner
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000003", "payment_method": "gcash", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 1}]}');
select public.add_expense(jsonb_build_object('category', 'supplies', 'amount_cents', 1000, 'wallet', 'gcash',
                                             'spent_on', public.manila_today() - 1, 'note', 'Yesterday from GCash')) as om_old \gset
reset role;
select pg_temp.check('owner money N19: a GCash sale after the count adds to GCash; an expense from GCash dated before the count day does not',
  pg_temp.om_place('gcash') = 12345 + 50000
  and (public.wallet_now() -> 'places' -> 'gcash' -> 'in_by_method') = '{"gcash": 50000}'::jsonb
  and (select wallet = 'gcash' from public.expenses where id = :'om_old'));
select pg_temp.check('owner money N19: after a count the register''s keys still add up (the count''s difference is count_adjust)',
  (pg_temp.om_now() -> 'register' ->> 'count_adjust')::numeric = (49000 + 50000 - 1000) - (12345 + 50000)
  and pg_temp.om_register_ok() and pg_temp.om_balanced());
:as_owner
select public.count_money('gcash', 62345) as om_cnt2 \gset
reset role;
select pg_temp.check('owner money N19: a later count is a count, not an opening one, and matches the records',
  :'om_cnt2'::jsonb ->> 'kind' = 'count' and (:'om_cnt2'::jsonb ->> 'expected_cents')::numeric = 62345
  and (:'om_cnt2'::jsonb ->> 'difference_cents')::numeric = 0);
:as_manager
select pg_temp.om_refused('owner money N19: a manager can''t count GCash', $$select public.count_money('gcash', 1)$$,
  '42501', 'Only the owner counts GCash, Maya and the bank');
select pg_temp.om_refused('owner money N19: a manager can''t count the bank', $$select public.count_money('bank', 1)$$,
  '42501', 'Only the owner counts GCash, Maya and the bank');
select pg_temp.om_refused('owner money N19: a manager can''t undo a GCash count',
  format('select public.delete_money_count(%L)', :'om_cnt2'::jsonb ->> 'id'), '42501', 'Only the owner counts GCash, Maya and the bank');
:as_owner
select pg_temp.om_refused('owner money N19: a count below ₱0 is refused', $$select public.count_money('gcash', -1)$$,
  '22023', 'Enter what you counted, ₱0 or more');
select pg_temp.om_refused('owner money N19: a count of no known place is refused', $$select public.count_money('drawer', 1)$$,
  '22023', 'Pick what you counted');

-- ───────── N20: counting the register ─────────
reset role;
select pg_temp.om_end() as om_e0, (pg_temp.om_now() -> 'register' ->> 'expected')::numeric as om_reg \gset
:as_manager
select public.count_money('register', (:om_reg - 500)::bigint) as om_rc \gset
reset role;
select pg_temp.check('owner money N20: a manager counts the register (its first count, an opening one): expected = Finance''s cash − the other places, ₱5 short',
  :'om_rc'::jsonb ->> 'kind' = 'opening' and (:'om_rc'::jsonb ->> 'expected_cents')::numeric = :om_reg
  and :om_reg = (pg_temp.om_end() ->> 'cash')::numeric - (public.wallet_now() ->> 'noncash_cents')::numeric
  and (:'om_rc'::jsonb ->> 'difference_cents')::numeric = -500);
select pg_temp.check('owner money N20: a register count posts nothing: Finance, net profit and the balance unchanged; the count is shown',
  pg_temp.om_end() = :'om_e0'::jsonb and pg_temp.om_balanced()
  and (public.wallet_now() -> 'register_count' ->> 'cents')::numeric = :om_reg - 500
  and (public.wallet_now() -> 'register_count' ->> 'expected_cents')::numeric = :om_reg
  and (select array_agg(k order by k) from jsonb_object_keys(public.wallet_now() -> 'register_count') k) = '{at,cents,expected_cents,on}');

-- ───────── Maya and the bank ─────────
:as_owner
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000004", "payment_method": "maya", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 1}]}');
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000005", "payment_method": "card", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 1}]}');
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000006", "payment_method": "bank_transfer", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 1}]}');
reset role;
select public.wallet_now() as om_w \gset
select pg_temp.check('owner money: a Maya sale goes to Maya; a card sale and a bank transfer go to the bank',
  (:'om_w'::jsonb -> 'places' -> 'maya' ->> 'cents')::numeric = 50000 and (:'om_w'::jsonb -> 'places' -> 'maya' ->> 'used')::boolean
  and :'om_w'::jsonb -> 'places' -> 'maya' -> 'in_by_method' = '{"maya": 50000}'::jsonb
  and (:'om_w'::jsonb -> 'places' -> 'bank' ->> 'cents')::numeric = 100000 and (:'om_w'::jsonb -> 'places' -> 'bank' ->> 'used')::boolean
  and :'om_w'::jsonb -> 'places' -> 'bank' -> 'in_by_method' = '{"card": 50000, "bank_transfer": 50000}'::jsonb
  and (:'om_w'::jsonb ->> 'noncash_cents')::numeric = 62345 + 50000 + 100000
  and pg_temp.om_register_ok() and pg_temp.om_balanced());
select pg_temp.om_end() as om_e0 \gset
:as_manager
select public.move_to_cash('bank', 20000) as om_mvb \gset
select pg_temp.om_refused('owner money: moving more than Maya holds is refused', $$select public.move_to_cash('maya', 50001)$$,
  '22023', 'Maya holds only ₱500.00');
reset role;
select pg_temp.check('owner money: moving ₱200 from the bank with no fee: the bank −₱200, the register +₱200, Finance''s cash unchanged',
  pg_temp.om_place('bank') = 80000 and (public.wallet_now() -> 'places' -> 'bank' ->> 'moved_cents')::numeric = 20000
  and (pg_temp.om_now() -> 'register' ->> 'moved_in')::numeric = 20000
  and (select fee_expense_id is null and from_wallet = 'bank' from public.cash_moves where id = :'om_mvb')
  and pg_temp.om_end() = :'om_e0'::jsonb and pg_temp.om_register_ok());
-- The owner counts the bank: it sets the bank only (GCash and Maya keep their own counts); undone, the records come back.
select pg_temp.om_now() as om_n0 \gset
:as_owner
select public.count_money('bank', 70000, 'Bank app') as om_bc \gset
reset role;
select pg_temp.om_now() as om_n1 \gset
select pg_temp.check('owner money: the owner''s first bank count is its opening count and sets the bank only (₱100 short of ₱800); GCash, Maya and Finance''s cash unchanged; the register reads ₱100 more',
  :'om_bc'::jsonb ->> 'kind' = 'opening' and (:'om_bc'::jsonb ->> 'expected_cents')::numeric = 80000
  and (:'om_bc'::jsonb ->> 'difference_cents')::numeric = -10000
  and (:'om_n1'::jsonb -> 'wallets' -> 'places' -> 'bank' ->> 'cents')::numeric = 70000
  and (:'om_n1'::jsonb -> 'wallets' -> 'places' -> 'bank' -> 'counted' ->> 'kind') = 'opening'
  and (:'om_n1'::jsonb -> 'wallets' -> 'places' -> 'bank' ->> 'moved_cents')::numeric = 0
  and :'om_n1'::jsonb -> 'wallets' -> 'places' -> 'gcash' = :'om_n0'::jsonb -> 'wallets' -> 'places' -> 'gcash'
  and :'om_n1'::jsonb -> 'wallets' -> 'places' -> 'maya' = :'om_n0'::jsonb -> 'wallets' -> 'places' -> 'maya'
  and (:'om_n1'::jsonb ->> 'cash') = (:'om_n0'::jsonb ->> 'cash')
  and (:'om_n1'::jsonb -> 'register' ->> 'expected')::numeric = (:'om_n0'::jsonb -> 'register' ->> 'expected')::numeric + 10000
  and (:'om_n1'::jsonb -> 'register' ->> 'count_adjust')::numeric = (:'om_n0'::jsonb -> 'register' ->> 'count_adjust')::numeric + 10000
  and pg_temp.om_register_ok());
:as_manager
select pg_temp.om_refused('owner money: a manager can''t undo the bank count',
  format('select public.delete_money_count(%L)', :'om_bc'::jsonb ->> 'id'), '42501', 'Only the owner counts GCash, Maya and the bank');
:as_owner
select public.delete_money_count((:'om_bc'::jsonb ->> 'id')::uuid);
reset role;
select pg_temp.check('owner money: the owner undoes the bank count, and the bank is back to its records (₱800)',
  pg_temp.om_place('bank') = 80000 and pg_temp.om_now() = :'om_n0'::jsonb);

-- ───────── N21: roles ─────────
:as_cashier
select pg_temp.om_refused('owner money N21: staff can''t move money to cash', $$select public.move_to_cash('gcash', 100)$$,
  '42501', 'Only owners and managers can record a move to cash');
select pg_temp.om_refused('owner money N21: staff can''t undo a move to cash', format('select public.delete_cash_move(%L)', :'om_mvb'),
  '42501', 'Only owners and managers can record a move to cash');
select pg_temp.om_refused('owner money N21: staff can''t count the register', $$select public.count_money('register', 100)$$,
  '42501', 'Only owners and managers can count money');
select pg_temp.om_refused('owner money N21: staff can''t undo a count', format('select public.delete_money_count(%L)', :'om_rc'::jsonb ->> 'id'),
  '42501', 'Only owners and managers can count money');
select pg_temp.om_refused('owner money N21: staff can''t set the mark', format($$select public.set_owner_money_mark('capital', %L, true)$$, :'om_c1'),
  '42501', 'Only the owner decides');
select pg_temp.check('owner money N24: staff see no pay-backs, moves or counts (RLS)',
  (select count(*) from public.owner_repayments) = 0 and (select count(*) from public.cash_moves) = 0
  and (select count(*) from public.money_counts) = 0);
:as_manager
select pg_temp.check('owner money N24: a manager sees pay-backs, moves and counts',
  (select count(*) from public.owner_repayments) = 1 and (select count(*) from public.cash_moves) = 1
  and (select count(*) from public.money_counts) = 3);
select pg_temp.expect_error('owner money N24: no one writes a count except through count_money',
  $$insert into public.money_counts (place, counted_cents, expected_cents) values ('register', 1, 1)$$, 'permission denied');
select pg_temp.expect_error('owner money N24: no one writes a pay-back except through pay_back_owner',
  $$update public.owner_repayments set amount_cents = 1$$, 'permission denied');
select pg_temp.expect_error('owner money N24: no one removes a move except through delete_cash_move',
  $$delete from public.cash_moves$$, 'permission denied');
select public.delete_money_count((:'om_rc'::jsonb ->> 'id')::uuid);
reset role;
select pg_temp.check('owner money N21: a manager can undo a register count',
  not exists (select 1 from public.money_counts where place = 'register') and public.wallet_now() -> 'register_count' = 'null'::jsonb);

-- ───────── N23: the Activity log ─────────
select pg_temp.check('owner money N23: the Activity log has the pay-back (owner), the move and its fee (manager) and the counts (owner, manager)',
  exists (select 1 from public.audit_log where tbl = 'owner_repayments' and op = 'insert' and row_id = :'om_r2'
            and actor = '11111111-1111-1111-1111-111111111111')
  and exists (select 1 from public.audit_log where tbl = 'cash_moves' and op = 'insert' and row_id = :'om_mv'
                and actor = '33333333-3333-3333-3333-333333333333')
  and exists (select 1 from public.audit_log where tbl = 'cash_moves' and op = 'delete' and row_id = :'om_mv')
  and exists (select 1 from public.audit_log where tbl = 'expenses' and op = 'insert' and new ->> 'note' = 'GCash to cash fee'
                and new ->> 'wallet' = 'gcash' and actor = '33333333-3333-3333-3333-333333333333')
  and exists (select 1 from public.audit_log where tbl = 'money_counts' and op = 'insert' and row_id = :'om_cnt'::jsonb ->> 'id'
                and actor = '11111111-1111-1111-1111-111111111111')
  and exists (select 1 from public.audit_log where tbl = 'money_counts' and op = 'insert' and row_id = :'om_rc'::jsonb ->> 'id'
                and actor = '33333333-3333-3333-3333-333333333333')
  and exists (select 1 from public.audit_log where tbl = 'batch_payments' and op = 'insert' and row_id = :'om_loan'
                and (new ->> 'pay_back')::boolean));
:as_owner
select public.audit_feed(public.manila_today(), public.manila_today(), 'owner_repayments') as om_af,
       public.audit_feed(public.manila_today(), public.manila_today(), 'cash_moves') as om_am,
       public.audit_feed(public.manila_today(), public.manila_today(), 'money_counts') as om_ac \gset
reset role;
select pg_temp.check('owner money N23: the owner''s Activity feed lists pay-backs, moves to cash and counts',
  exists (select 1 from jsonb_array_elements(:'om_af'::jsonb -> 'rows') r where r ->> 'row_id' = :'om_r2' and r ->> 'op' = 'insert')
  and exists (select 1 from jsonb_array_elements(:'om_am'::jsonb -> 'rows') r where r ->> 'row_id' = :'om_mvb' and r ->> 'op' = 'insert')
  and exists (select 1 from jsonb_array_elements(:'om_ac'::jsonb -> 'rows') r where r ->> 'row_id' = :'om_cnt2'::jsonb ->> 'id'));

-- ───────── N24: privileges ─────────
select pg_temp.check('owner money N24: the public sign-in can''t run any new or changed RPC',
  not has_function_privilege('anon', 'public.pay_back_owner(bigint, date, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.update_owner_repayment(uuid, bigint, date, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.delete_owner_repayment(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.set_owner_money_mark(text, uuid, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.move_to_cash(text, bigint, bigint, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.delete_cash_move(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.count_money(text, bigint, text)', 'execute')
  and not has_function_privilege('anon', 'public.delete_money_count(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.add_capital(bigint, text, date, boolean, text)', 'execute')
  and not has_function_privilege('anon', 'public.update_capital(uuid, bigint, text, date, boolean, text)', 'execute')
  and not has_function_privilege('anon', 'public.release_profits(int, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.update_fund_release(uuid, int, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.add_expense(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.update_expense(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.add_batch_payment(uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.update_batch_payment(uuid, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.pay_back_owner(bigint, date, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.move_to_cash(text, bigint, bigint, date, text)', 'execute')
  and has_function_privilege('authenticated', 'public.count_money(text, bigint, text)', 'execute'));
select pg_temp.check('owner money N24: signed-in people can''t run the internal helpers',
  not has_function_privilege('authenticated', 'public.wallet_now()', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_moves(date)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_check(text, date, timestamptz, numeric, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_after(text, date, timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_of(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.wallet_require(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.payout_limits(jsonb, numeric, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.payout_limits_at(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.payout_refuse(jsonb, numeric)', 'execute')
  and not has_function_privilege('authenticated', 'public.reserve_decision_due_at(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_company_cost()', 'execute')
  and not has_function_privilege('authenticated', 'public.owner_debt_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_pay(uuid, bigint, text, date, text, uuid, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.batch_pay_now(uuid, jsonb, date)', 'execute')
  and not has_function_privilege('authenticated', 'public.finance_now()', 'execute')
  and not has_function_privilege('authenticated', 'public.finance_totals(date)', 'execute')
  and not has_function_privilege('authenticated', 'public.period_report_at(timestamptz, text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.opportunity_at(timestamptz, text, int)', 'execute')
  and not has_function_privilege('authenticated', 'public.risk_at(timestamptz, boolean)', 'execute')
  and to_regprocedure('public.risk_at_base(timestamptz)') is null);   -- its body is in risk_at since 25 Dec
select pg_temp.check('owner money N24: signed-in people read the three new tables but never write them directly; the public sign-in can''t read them',
  (select bool_and(has_table_privilege('authenticated', t, 'select')
                   and not has_table_privilege('authenticated', t, 'insert')
                   and not has_table_privilege('authenticated', t, 'update')
                   and not has_table_privilege('authenticated', t, 'delete')
                   and not has_table_privilege('anon', t, 'select'))
     from unnest(array['public.owner_repayments', 'public.cash_moves', 'public.money_counts']) t)
  and (select bool_and(c.relrowsecurity) from pg_class c
        where c.oid in ('public.owner_repayments'::regclass, 'public.cash_moves'::regclass, 'public.money_counts'::regclass)));

-- ───────── Paid back in full, then payouts (from GCash too) ─────────
:as_owner
select public.set_restock_set_aside(0, 'Nothing kept for now');
reset role;
select (pg_temp.om_now() ->> 'owed_owner')::numeric as om_owed, (pg_temp.om_now() ->> 'can_pay_back')::numeric as om_can \gset
select pg_temp.check('owner money: with no reserve, all ₱1,064 owed can be paid back', :om_owed = 106400 and :om_can = 106400);
:as_owner
select public.pay_back_owner(:om_owed) as om_r3 \gset
select pg_temp.om_refused('owner money: nothing more is owed once the owner is paid back', 'select public.pay_back_owner(1)',
  '22023', 'Nothing is owed to the owner');
reset role;
select pg_temp.om_now() as om_n \gset
select public.risk_at(now()) -> 'payout' as om_rp \gset
select pg_temp.check('owner money: paid back in full, Safe to distribute is the lower of profit kept and the cash after the reserves again',
  (:'om_n'::jsonb ->> 'owed_owner')::numeric = 0 and (:'om_n'::jsonb ->> 'can_pay_back')::numeric = 0
  and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric
      = greatest(0, least((:'om_n'::jsonb ->> 'retained')::numeric, (:'om_n'::jsonb ->> 'after_reserves')::numeric))
  and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric > pg_temp.om_place('gcash') and pg_temp.om_balanced());
-- was "and is amber exactly when below it": Can pay out has no status (25 Dec)
select pg_temp.check('owner money N13: Risk''s Can pay out is never above Safe to distribute: the lower of profit kept and the cash after tax, suppliers and the next batch',
  (:'om_rp'::jsonb ->> 'safe_cents')::numeric = (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric
  and (:'om_rp'::jsonb ->> 'suggested_cents')::numeric <= (:'om_rp'::jsonb ->> 'safe_cents')::numeric
  and (:'om_rp'::jsonb ->> 'suggested_cents')::numeric
      = greatest(0, least((:'om_n'::jsonb ->> 'retained')::numeric,
                          (:'om_n'::jsonb ->> 'cash')::numeric - (:'om_n'::jsonb ->> 'tax_reserve')::numeric
                          - (:'om_n'::jsonb ->> 'supplier_reserve')::numeric
                          - greatest((:'om_n'::jsonb ->> 'inventory_reserve')::numeric,
                                     (:'om_rp'::jsonb -> 'reserve_for' ->> 'suggested_cents')::numeric,
                                     (:'om_rp'::jsonb -> 'reserve_for' ->> 'min_cents')::numeric)))
  and (:'om_rp'::jsonb ->> 'owed_owner_cents')::numeric = 0 and pg_temp.om_agree());
:as_owner
select pg_temp.om_refused('owner money: a payout above Safe to distribute says how much is safe',
  format('select public.release_profits(%s)', (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric + 1), '22023', '(the lower of the profit kept and spare cash)');
select pg_temp.om_refused('owner money N17: a payout from GCash above what GCash holds is refused',
  format($$select public.release_profits(%s, null, 'gcash')$$, 62345 + 1), '22023', 'GCash holds only ₱623.45');
select public.release_profits(10000, 'From GCash', 'gcash') as om_fr \gset
select pg_temp.om_refused('owner money: a payout changed to GCash above what it holds is refused',
  format($$select public.update_fund_release(%L, 62346, null, %L, 'gcash')$$, :'om_fr', public.manila_today()), '22023', 'GCash holds only ₱623.45');
select public.update_fund_release(:'om_fr', 12000, 'From GCash', public.manila_today());
reset role;
select pg_temp.check('owner money: a payout from GCash comes off GCash and keeps its place when changed',
  (select wallet = 'gcash' and amount_cents = 12000 from public.fund_releases where id = :'om_fr')
  and pg_temp.om_place('gcash') = 62345 - 12000 and pg_temp.om_register_ok() and pg_temp.om_balanced());
-- An expense entered before the last GCash count is in that count, so only one entered after it is checked.
:as_owner
select public.add_expense('{"category": "supplies", "amount_cents": 500}') as om_sup2 \gset
select pg_temp.om_refused('owner money: an expense moved to GCash above what it holds is refused',
  format($$select public.update_expense(%L, '{"category": "supplies", "amount_cents": 60000, "spent_on": "%s", "wallet": "gcash"}')$$,
         :'om_sup2', public.manila_today()), '22023', 'GCash holds only ₱503.45');
select public.update_expense(:'om_fee', format('{"category": "fees", "amount_cents": 1000, "spent_on": "%s", "note": "GCash fee"}', public.manila_today())::jsonb);
reset role;
select pg_temp.check('owner money: an expense changed with no place keeps its place',
  (select wallet = 'gcash' from public.expenses where id = :'om_fee'));

-- ───────── N25: the live shop on 8 Dec (AMENDMENTS E) ─────────
-- Batch 1 (₱5,039) paid by the owner and kept in, as batch_existing_stock records it. The owners keep ₱10,500 for the
-- next order. Batch 2 (₱9,514) ordered 5 days ago with ₱300 from the company fund, arrived yesterday with ₱7,970 more
-- from the fund and ₱1,244 of the owner's money at pick-up, to be paid back. Every peso of cash went to the supplier.
select pg_temp.clean_shop();
insert into public.categories (id, name) values ('e1000000-0000-4000-8000-000000000001', 'Owner Pods');
insert into public.products (id, category_id, brand, name, price_cents) values
  ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'Owner Pods', 'X', 82700),
  ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'Owner Pods', 'Y', 100000);
:as_owner
select public.receive_batch(jsonb_build_object('received_on', public.manila_today() - 40, 'payment', jsonb_build_object('amount_cents', 0),
  'items', jsonb_build_array(jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000001', 'qty', 10, 'unit_cost_cents', 50390)))) as om_b1 \gset
reset role;
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, note)
values (:'om_b1', 503900, public.manila_today() - 40, 'owner', 'Paid by the owners (earlier stock)');
:as_owner
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000011", "payment_method": "cash", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000001", "quantity": 10}]}');
select public.set_restock_set_aside(1050000, 'Next batch');
select public.order_batch(jsonb_build_object('ordered_on', public.manila_today() - 5, 'items', jsonb_build_array(
  jsonb_build_object('product_id', 'e2000000-0000-4000-8000-000000000002', 'qty', 10, 'unit_cost_cents', 95140)),
  'payment', jsonb_build_object('amount_cents', 30000, 'source', 'company'))) as om_b2 \gset
select public.arrive_batch(:'om_b2', jsonb_build_object('received_on', public.manila_today() - 1,
  'payment', jsonb_build_object('amount_cents', 797000, 'source', 'company')));
select public.add_batch_payment(:'om_b2', jsonb_build_object('amount_cents', 124400, 'source', 'owner', 'paid_on', public.manila_today() - 1)) as om_pk \gset
reset role;
select pg_temp.om_now() as om_n, pg_temp.om_end() as om_e \gset
select pg_temp.check('owner money N25: the live shop: ₱1,244 owed to the owner, capital ₱5,039, cash ₱0, the balance adds up',
  (select pay_back from public.batch_payments where id = :'om_pk')
  and (:'om_e'::jsonb ->> 'owed_owner')::numeric = 124400 and (:'om_e'::jsonb ->> 'capital')::numeric = 503900
  and (:'om_e'::jsonb ->> 'cash')::numeric = 0 and (:'om_e'::jsonb ->> 'owed_suppliers')::numeric = 0
  and pg_temp.om_balanced());
select pg_temp.check('owner money N25: reserve kept ₱986, spare −₱2,230, nothing can be paid back (reserve due) and nothing is safe',
  (:'om_n'::jsonb ->> 'inventory_reserve')::numeric = 98600 and (:'om_n'::jsonb ->> 'spare_cash')::numeric = -223000
  and (:'om_n'::jsonb ->> 'can_pay_back')::numeric = 0 and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric = 0
  and (:'om_n'::jsonb ->> 'reserve_due')::boolean and pg_temp.om_reserve_agree() and pg_temp.om_agree());
:as_owner
select public.set_restock_set_aside(500000, 'Next batch');
select public.complete_sale('{"client_ref": "e3000000-0000-4000-8000-000000000012", "payment_method": "cash", "age_verified": true, "items": [{"product_id": "e2000000-0000-4000-8000-000000000002", "quantity": 6}]}');
reset role;
select pg_temp.om_now() as om_n \gset
select pg_temp.check('owner money N25: reserve ₱5,000 set and ₱6,000 collected: can pay back = least(₱1,244, ₱6,000 − ₱5,000) = ₱1,000',
  not (:'om_n'::jsonb ->> 'reserve_due')::boolean and (:'om_n'::jsonb ->> 'cash')::numeric = 600000
  and (:'om_n'::jsonb ->> 'can_pay_back')::numeric = least(124400, 600000 - 500000)
  and (:'om_n'::jsonb ->> 'safe_to_distribute')::numeric = 0 and pg_temp.om_agree());
:as_owner
select pg_temp.om_refused('owner money N25: ₱1,000.01 is refused', 'select public.pay_back_owner(100001)', '22023', 'Only ₱1,000.00 can be paid back now');
select public.pay_back_owner(100000, null, 'cash', 'Part of the pick-up money');
reset role;
select pg_temp.check('owner money N25: after paying back ₱1,000, ₱244 is still owed and the balance adds up',
  (pg_temp.om_now() ->> 'owed_owner')::numeric = 24400 and (pg_temp.om_now() ->> 'can_pay_back')::numeric = 0
  and pg_temp.om_balanced() and pg_temp.om_register_ok());
reset role;
