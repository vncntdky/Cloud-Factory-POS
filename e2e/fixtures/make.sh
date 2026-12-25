#!/usr/bin/env bash
# Rebuilds the report fixtures (e2e/fixtures/*.json) from the database itself, so the mock answers with exactly what
# the report RPCs return: the same keys at every level, types, nulls and decimals (jsonb's own text, pretty-printed).
#
#   PGHOST=<socket dir> PGPORT=<port> PGUSER=postgres bash e2e/fixtures/make.sh
#
# How: a throwaway local Postgres database with the stub, roles and migrations (as supabase/tests/run.sh), the golden
# shop of 30 Nov 2026 (supabase/tests/fixtures/shop_20261130.sql, loaded as golden_test.sql loads it; buyers are the
# made-up "Buyer 01".."Buyer 40"), then each report's internal *_at function at a fixed moment (the public RPC is a
# thin wrapper over it at now()):
#   batch_plan.json                    batch_plan_at(30 Nov 18:45)            state A: Batch 4 not ordered yet
#   batch_plan.no-money.json           batch_plan_at(30 Nov 18:45) with a stand-in fund_odds that gives no money figures
#                                      (rolled back): no range, no money cap, the reason (the mock: PLAN=nomoney)
#   opportunity_report.json            opportunity_at(30 Nov 18:45, Quarter, This)   (the mock: any period but Month)
#   opportunity_report.month.json      opportunity_at(30 Nov 18:45, Month, This)     (the mock: p_period "month")
#   opportunity_report.empty-now.json  opportunity_at(27 Nov 18:45, Month, This)   the shelf empty since 26 Nov 11:16
#   risk_report.json                   risk_at(30 Nov 18:45)                  state A
#   home_today.json                    risk_at(30 Nov 18:45, Home)            state A: the part of risk_report Home and
#                                      Money read (the same keys and values, less what only Risks shows)
#   home_report.json                   home_at(30 Nov 18:45)                  state A: November against October; Batch 3
#                                      has only 2 batches before it, so no range and no status
#   home_report.first-week.json        home_at(5 Nov 18:45)                   the first week of a month: October, whole
#                                      (back 1), the shop's first month, so nothing before it
#   period_report.json, shelf_report.json                  *_at(30 Nov 18:45, Month, This): October before it
#   period_report.quarter.json, shelf_report.quarter.json  *_at(30 Nov 18:45, Quarter, This): no quarter before it
#   period_report.week.json, shelf_report.week.json        *_at(30 Nov 18:45, Week, This): Mon 30 Nov against 23-29 Nov
#                                      (the mock: p_period "week"); its bridge's steps, each rounded to the peso on its
#                                      own, come to ₱1 more than the end (₱514 + ₱436 + ₱12 − ₱40 + ₱14 = ₱936, end ₱935)
#   period_report.no-sales.json, shelf_report.no-sales.json  *_at(1 Nov 10:20, Month, This): the 1st, nothing sold yet,
#                                      October before it (the mock: SC=nosales)
#   batch_plan.on-the-way.json         batch_plan_at(30 Nov 18:47)            state B: Batch 4 recorded at 18:46 as
#                                      golden_test.sql does (23 pods + 8 devices, ₱5,639, nothing paid, on the way)
#   risk_report.on-the-way.json        risk_at(30 Nov 18:47)                  state B (the reserve left is for Batch 5)
#   home_today.on-the-way.json, home_report.on-the-way.json  risk_at (Home) and home_at(30 Nov 18:47)  state B
#   batch_plan, risk_report, home_today .on-the-way-ahead.json  *_at(30 Nov 18:47)  state C (rolled back): as
#                                      state B with a bigger Batch 4 on the way (50 pods + 10 devices, ₱10,494) and ₱8,000
#                                      of the owner's money kept in the shop: Batch 5's order-by still ahead (Sun 6 Dec),
#                                      its order between the Minimum and the Maximum. In state B that day has passed since
#                                      it keeps a spare (25 Dec), and the fund pays for none of Batch 5
#   audit_feed.json                    audit_feed(24 Nov, 1 Dec) as the owner: the Activity log after the backfill (kept
#                                      for the expenses only: 24 Nov's) and a few actions through the app's own functions
#                                      by the owner, the manager and the cashier, at fixed moments from 1 Dec 09:00 (a
#                                      made-up buyer, "Buyer A"; ids of new rows are random), ending with a move to cash
#                                      and two money counts
# Each is written to a work folder next to them and moved into place when all are done, so a mock that is running
# (it reads the fixtures on every call) never reads a half-written file.
# Two kinds of values are swapped after the database answers, nothing else:
#   - batch_plan's product ids become the mock's (e2e/mock-restock.js), so Order this can pre-fill the mock's rows:
#     Bubblegum → Mint (…10), Mango → Mango (…11), Grapes → Grape (…12), Black → Lychee (…13), Watermelon → Watermelon
#     (…14), Yakult → Blueberry (…15), Strawberry → Strawberry (…16), Mix Berries → Cola (…17), the device → Peach
#     (…18), Banana → Banana (…19); Melon → …f0, which the mock doesn't have (Order this says what it couldn't fill).
#   - Batch 4's random id (state B) becomes ba7c0000-0000-4000-8000-000000000004.
# Needs a local Postgres 16 (psql on PATH). The database is dropped at the end.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=e2e/fixtures
db="e2e_fixtures_$$"
work=$(mktemp -d "$out/.make.XXXXXX")
psql -q -d postgres -c "create database $db"
trap 'rm -rf "$work"; psql -q -d postgres -c "drop database if exists $db" >/dev/null' EXIT
psql -q -d postgres -c "do \$\$ begin create role anon nologin; create role authenticated nologin; create role service_role nologin; exception when duplicate_object then null; end \$\$"
psql -q -d "$db" -v ON_ERROR_STOP=1 -f supabase/tests/supabase_stub.sql
for f in supabase/migrations/*.sql; do psql -q -d "$db" -v ON_ERROR_STOP=1 -f "$f" >/dev/null; done

# The test staff (the first sign-up is the owner) and the golden shop, as pos_test.sql, clean_shop() and golden_test.sql.
psql -q -d "$db" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
set client_min_messages = warning;
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'owner@x', '{"full_name": "Olive Owner"}');
insert into auth.users (id, email, raw_user_meta_data) values
  ('22222222-2222-2222-2222-222222222222', 'cash@x', '{"full_name": "Cashier B"}'),
  ('33333333-3333-3333-3333-333333333333', 'mgr@x', '{"full_name": "Max Manager"}');
truncate public.sale_items, public.sale_payments, public.sales, public.reservations, public.stock_movements,
         public.batch_order_lines, public.batch_payments, public.stock_batches, public.expenses,
         public.fund_releases, public.fund_set_asides, public.capital_contributions, public.product_costs,
         public.products, public.categories, public.risk_reviews cascade;
update public.settings set tax_rate_bp = 0, restock_lead_days = 7, restock_buffer_days = 3, restock_cover_days = 14,
  split_owner_parts = 2, split_manager_parts = 1 where id = 1;
update public.profiles set role = 'owner', active = true where id = '11111111-1111-1111-1111-111111111111';
update public.profiles set role = 'manager', active = true where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set role = 'cashier', active = true where id = '22222222-2222-2222-2222-222222222222';
\ir supabase/tests/fixtures/shop_20261130.sql
SQL

# One fixture: the jsonb the function returns, pretty-printed (key order, numbers and nulls exactly the database's).
fixture() { psql -d "$db" -v ON_ERROR_STOP=1 -Atc "select jsonb_pretty($2)" > "$work/$1.json"; }

# State A, 30 Nov 18:45: everything that reads the shop before Batch 4 is recorded (Finance counts the whole business
# day, so these must come first).
at="'2026-11-30 18:45:00+08'::timestamptz"
fixture batch_plan "public.batch_plan_at($at)"
fixture opportunity_report "public.opportunity_at($at, 'quarter', 0)"
fixture opportunity_report.month "public.opportunity_at($at, 'month', 0)"
fixture opportunity_report.empty-now "public.opportunity_at('2026-11-27 18:45:00+08'::timestamptz, 'month', 0)"
fixture risk_report "public.risk_at($at)"
fixture home_today "public.risk_at($at, true)"
fixture home_report "public.home_at($at)"
fixture home_report.first-week "public.home_at('2026-11-05 18:45:00+08'::timestamptz)"
fixture period_report "public.period_report_at($at, 'month', 0)"
fixture shelf_report "public.shelf_report_at($at, 'month', 0)"
fixture period_report.quarter "public.period_report_at($at, 'quarter', 0)"
fixture shelf_report.quarter "public.shelf_report_at($at, 'quarter', 0)"
fixture period_report.week "public.period_report_at($at, 'week', 0)"
fixture shelf_report.week "public.shelf_report_at($at, 'week', 0)"
fixture period_report.no-sales "public.period_report_at('2026-11-01 10:20:00+08'::timestamptz, 'month', 0)"
fixture shelf_report.no-sales "public.shelf_report_at('2026-11-01 10:20:00+08'::timestamptz, 'month', 0)"
# The money on pick-up can't be worked out (plan_test.sql's stand-in fund_odds with no money figures, rolled back):
# no range, no money cap, nothing to order, and the plan's reason.
psql -q -d "$db" -v ON_ERROR_STOP=1 -At > "$work/batch_plan.no-money.json" <<SQL
begin;
create or replace function public.fund_odds(p_basis jsonb, p jsonb) returns jsonb language sql stable set search_path = '' as \$\$
  select '{"mean_cents": null, "p5_cents": null, "p20_cents": null, "p50_cents": null, "p_short": null, "e_short_cents": null,
           "pickup_from": null, "pickup_to": null, "mix_v": [], "mix_w": []}'::jsonb \$\$;
select jsonb_pretty(public.batch_plan_at($at));
rollback;
SQL

# State B: Batch 4 ordered as advised, entered 30 Nov 18:46 (golden_test.sql), read at 18:47.
b4=$(psql -q -d "$db" -v ON_ERROR_STOP=1 -At <<'SQL'
set client_min_messages = warning;
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.order_batch((
  select jsonb_build_object('shipping_cents', 24400, 'items', jsonb_agg(jsonb_build_object('product_id', p.id, 'qty', w.qty,
           'unit_cost_cents', w.uc) order by w.n))
    from (values (1, '04a2b3c7', 5, 16500), (2, 'a98e9345', 3, 16500), (3, 'f79721dd', 3, 16500), (4, 'c77fdb3e', 3, 16500),
                 (5, 'e8fc0ba3', 3, 16500), (6, '038946f7', 2, 16500), (7, 'c1650427', 2, 16500), (8, '1c8ad5e7', 1, 16500),
                 (9, '04adcf96', 1, 16500), (10, 'da86a284', 8, 20000)) w(n, p8, qty, uc)
    join public.products p on left(p.id::text, 8) = w.p8));
SQL
)
psql -q -d "$db" -v ON_ERROR_STOP=1 -c "update public.stock_batches set ordered_on = date '2026-11-30', created_at = timestamptz '2026-11-30 18:46:00+08' where id = '$b4'" \
  -c "update public.batch_order_lines set created_at = timestamptz '2026-11-30 18:46:00+08' where batch_id = '$b4'"
fixture batch_plan.on-the-way "public.batch_plan_at('2026-11-30 18:47:00+08'::timestamptz)"
fixture risk_report.on-the-way "public.risk_at('2026-11-30 18:47:00+08'::timestamptz)"
fixture home_today.on-the-way "public.risk_at('2026-11-30 18:47:00+08'::timestamptz, true)"
fixture home_report.on-the-way "public.home_at('2026-11-30 18:47:00+08'::timestamptz)"
# State C: a bigger Batch 4 and more money, so that Batch 5 is still to be ordered.
for r in batch_plan risk_report home_today; do
  fn=$([ "$r" = batch_plan ] && echo batch_plan_at || echo risk_at)
  home=$([ "$r" = home_today ] && echo ", true" || true)
  psql -q -d "$db" -v ON_ERROR_STOP=1 -At > "$work/$r.on-the-way-ahead.json" <<SQL
begin;
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (800000, '2026-11-30', '2026-11-30 18:40:00+08');
update public.batch_order_lines set qty = case left(product_id::text, 8) when '04a2b3c7' then 10 when 'da86a284' then 10 else 5 end
 where batch_id = '$b4';
select jsonb_pretty(public.$fn('2026-11-30 18:47:00+08'::timestamptz$home));
rollback;
SQL
done

# The Activity log (owner): 'before' rows for the expenses, then a delivery (manager), a cash sale and a Not paid yet sale
# collected (cashier), a void (manager), a price and low-stock level change, an expense added, one added and removed,
# the tax rate, a staff role and a risk review (owner), a move to cash from GCash with its fee and a register count
# (manager) and GCash's opening count at ₱0 (owner). Each action's row is then moved to a fixed moment, 9 minutes apart
# from 1 Dec 09:00.
psql -q -d "$db" -v ON_ERROR_STOP=1 <<'SQL' >/dev/null
set client_min_messages = warning;
delete from public.audit_log;
select public.audit_backfill();
delete from public.audit_log where tbl <> 'expenses';
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.receive_batch('{"supplier": "Cloud Supply", "items": [{"product_id": "04a2b3c7-0000-4000-8000-000000000013", "qty": 10, "unit_cost_cents": 16500}]}');
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select public.complete_sale('{"client_ref": "a0d17000-0000-4000-8000-000000000001", "payment_method": "cash", "age_verified": true, "items": [{"product_id": "04a2b3c7-0000-4000-8000-000000000013", "quantity": 2}]}');
select public.complete_sale('{"client_ref": "a0d17000-0000-4000-8000-000000000002", "payment_method": "unpaid", "customer_name": "Buyer A", "age_verified": true, "items": [{"product_id": "04a2b3c7-0000-4000-8000-000000000013", "quantity": 1}]}');
select public.record_payment((select id from public.sales where client_ref = 'a0d17000-0000-4000-8000-000000000002'), 20000, 'gcash', 'GC-1');
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.void_sale((select id from public.sales where client_ref = 'a0d17000-0000-4000-8000-000000000001'), 'Rang up twice');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.save_product('04a2b3c7-0000-4000-8000-000000000013', '{"category_id": "ca7e0000-0000-4000-8000-000000000004", "brand": "BLXCK Signature", "name": "Bubblegum", "price_cents": 35000, "reorder_at": 25}');
select public.add_expense('{"category": "rent", "amount_cents": 500000, "note": "December"}');
select public.delete_expense(public.add_expense('{"category": "supplies", "amount_cents": 15000, "note": "Receipt paper"}'));
select public.set_tax_rate(300);
update public.profiles set role = 'manager' where id = '22222222-2222-2222-2222-222222222222';
select public.review_risk('R5', 20, 'Supplier said two weeks');
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select public.move_to_cash('gcash', 15000, 300, null, 'Partner outlet');
select public.count_money('register', 150000, 'End of day');
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select public.count_money('gcash', 0);
reset role;
update public.audit_log set at = timestamptz '2026-12-01 09:00+08' + (id - (select min(id) from public.audit_log where op <> 'before')) * interval '9 minutes'
 where op <> 'before';
SQL
psql -q -d "$db" -v ON_ERROR_STOP=1 -At > "$work/audit_feed.json" <<'SQL'
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select jsonb_pretty(public.audit_feed('2026-11-24', '2026-12-01'));
SQL

# The mock's product ids for the plan's flavours, and Batch 4's fixed id.
for f in batch_plan batch_plan.no-money batch_plan.on-the-way batch_plan.on-the-way-ahead risk_report.on-the-way risk_report.on-the-way-ahead home_today.on-the-way home_today.on-the-way-ahead; do
  sed -i -e 's/04a2b3c7-0000-4000-8000-000000000013/00000000-0000-4000-8000-000000000010/' \
         -e 's/c77fdb3e-0000-4000-8000-000000000015/00000000-0000-4000-8000-000000000011/' \
         -e 's/038946f7-0000-4000-8000-000000000014/00000000-0000-4000-8000-000000000012/' \
         -e 's/f79721dd-0000-4000-8000-000000000012/00000000-0000-4000-8000-000000000013/' \
         -e 's/e8fc0ba3-0000-4000-8000-000000000019/00000000-0000-4000-8000-000000000014/' \
         -e 's/c1650427-0000-4000-8000-000000000020/00000000-0000-4000-8000-000000000015/' \
         -e 's/bffb3bca-0000-4000-8000-000000000018/00000000-0000-4000-8000-000000000016/' \
         -e 's/04adcf96-0000-4000-8000-000000000017/00000000-0000-4000-8000-000000000017/' \
         -e 's/da86a284-0000-4000-8000-000000000021/00000000-0000-4000-8000-000000000018/' \
         -e 's/a98e9345-0000-4000-8000-000000000011/00000000-0000-4000-8000-000000000019/' \
         -e 's/1c8ad5e7-0000-4000-8000-000000000016/00000000-0000-4000-8000-0000000000f0/' \
         -e "s/$b4/ba7c0000-0000-4000-8000-000000000004/" "$work/$f.json"
done

# No buyer's name in any fixture and no name key in a report's (the Activity log is the owner's, with made-up "Buyer A"),
# then each into place (a rename in the same folder).
if grep -l -i -E 'Buyer [0-9]' "$work"/*.json || grep -l -i customer_name $(ls "$work"/*.json | grep -v /audit_feed.json); then
  echo "a fixture has a buyer's name" >&2; exit 1
fi
for f in "$work"/*.json; do mv -f "$f" "$out/$(basename "$f")"; done
ls -l "$out"/*.json
