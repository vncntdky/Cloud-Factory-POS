#!/usr/bin/env python3
"""Runs the scorecard's ops.v4.sql and gaps.v1.sql (the empty-shelf split by why the shelf was empty) on synthetic
edge cases in the throwaway local Postgres 16 database esc_audit (supabase/tests/supabase_stub.sql + every migration).
Adapted from harness.py (the math check's harness for the consultant's causes-check.sql), which is left unchanged.

Each case loads its rows inside a transaction with triggers off, signs in as the owner, runs both templates with
now() and manila_today() fixed, checks the split against the expected days, then rolls back.
  python3 harness_v4.py <scorecard dir>"""
import csv, io, math, os, subprocess, sys, uuid
from datetime import datetime, timedelta

SC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'scorecard')
OPS = open(os.path.join(SC, 'ops.v4.sql')).read()
GAPS = open(os.path.join(SC, 'gaps.v1.sql')).read()
OWNER = '11111111-1111-1111-1111-111111111111'
DAY0 = datetime(2026, 12, 1)            # day 0 = 1 Dec 2026 00:00 Manila
CAUSES = ('late', 'money', 'unknown', 'supplier')


def ts(d):
    return (DAY0 + timedelta(days=d)).strftime("%Y-%m-%d %H:%M:%S") + "+08"


def dt(d):
    return (DAY0 + timedelta(days=math.floor(d))).strftime("%Y-%m-%d")


def q(x):
    return "null" if x is None else f"'{x}'"


def body(tpl, case, period, back):
    """The template's one statement, filled in like the runtime does, with the clock fixed."""
    start = tpl.index("set local role authenticated;\n") + len("set local role authenticated;\n")
    stmt = tpl[start:tpl.rindex("rollback;")].strip()
    stmt = stmt.replace("'{{period}}'", f"'{period}'").replace("{{back}}", str(back))
    stmt = stmt.replace("public.manila_today()", f"date '{dt(case['now'])}'")
    stmt = stmt.replace("now()", f"'{ts(case['now'])}'::timestamptz")
    assert "{{" not in stmt
    return stmt


def build(case):
    ids = {}

    def uid(k):
        ids.setdefault(k, str(uuid.uuid4()))
        return ids[k]
    out = ["begin;",
           # the first sign-up becomes the active owner (trigger), as in the app
           f"insert into auth.users (id, email) values ('{OWNER}', 'owner@test');",
           "set session_replication_role = replica;"]
    for t in ["sale_payments", "sale_items", "stock_movements", "reservations", "sales", "batch_payments",
              "batch_order_lines", "expenses", "stock_batches", "fund_releases", "capital_contributions",
              "fund_set_asides", "product_costs", "products"]:
        out.append(f"delete from public.{t};")
    out.append(f"update public.settings set tax_rate_bp = {case.get('bp', 0)} where id = 1;")
    for p, active in case["products"]:
        out.append(f"insert into public.products (id, name, price_cents, active) values ('{uid(p)}', '{p}', 100, {str(active).lower()});")
    for no, ordered, received, created in case["batches"]:
        out.append("insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at) values "
                   f"('{uid('B' + str(no))}', {no}, {q(dt(ordered)) if ordered is not None else 'null'}, "
                   f"{q(dt(received)) if received is not None else 'null'}, '{ts(created)}');")
    for no, p, qty, uc in case.get("lines", []):
        out.append(f"insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents) values ('{uid('B' + str(no))}', '{uid(p)}', {qty}, {uc});")
    n = 0
    for k, d, method, total, p, status in case.get("sales", []):
        n += 1
        out.append("insert into public.sales (id, client_ref, sale_number, business_date, status, subtotal_cents, total_cents, "
                   f"payment_method, age_verified, created_at, customer_name) values ('{uid(k)}', '{uuid.uuid4()}', {n}, '{dt(d)}', '{status}', "
                   f"{total}, {total}, '{method}', true, '{ts(d)}', 'test buyer');")
        out.append(f"insert into public.sale_items (sale_id, product_id, name, unit_price_cents, quantity, line_total_cents) values "
                   f"('{uid(k)}', '{uid(p)}', '{p}', {total}, 1, {total});")
    level = {}
    for p, kind, delta, bno, d, uc, sale in sorted(case["moves"], key=lambda r: r[4]):
        level[p] = level.get(p, 0) + delta
        out.append("insert into public.stock_movements (product_id, kind, delta, on_hand_after, sale_id, unit_cost_cents, batch_id, created_at) "
                   f"values ('{uid(p)}', '{kind}', {delta}, {level[p]}, {q(uid(sale)) if sale else 'null'}, {uc if uc is not None else 'null'}, "
                   f"{q(uid('B' + str(bno))) if bno else 'null'}, '{ts(d)}');")
    for k, amt, d in case.get("payments", []):
        out.append(f"insert into public.sale_payments (sale_id, amount_cents, payment_method, business_date, created_at) values "
                   f"('{uid(k)}', {amt}, 'cash', '{dt(d)}', '{ts(d)}');")
    for no, amt, paid_on, source, created in case.get("bpay", []):
        out.append(f"insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values "
                   f"('{uid('B' + str(no))}', {amt}, '{dt(paid_on)}', '{source}', '{ts(created)}');")
    for amt, d in case.get("capital", []):
        out.append(f"insert into public.capital_contributions (amount_cents, put_in_on, created_at) values ({amt}, '{dt(d)}', '{ts(d)}');")
    out.append("set session_replication_role = origin;")
    # sign in as the owner, as the scorecard runtime does (the stub's auth.uid() reads request.jwt.claim.sub)
    out.append(f"select set_config('request.jwt.claim.sub', '{OWNER}', true) \\g /dev/null")
    out.append(f"select set_config('request.jwt.claims', json_build_object('sub', '{OWNER}', 'role', 'authenticated')::text, true) \\g /dev/null")
    out.append("set local role authenticated;")
    period, back = case.get("period", ("month", 0))
    out.append("\\echo ===OPS===")
    out.append(body(OPS, case, period, back))
    out.append("\\echo ===GAPS===")
    out.append(body(GAPS, case, period, back))
    out.append("\\echo ===END===")
    out.append("rollback;")
    return "\n".join(out)


def run(case):
    sql = build(case)
    r = subprocess.run(["su", "postgres", "-c", "psql -X -q --csv -v ON_ERROR_STOP=1 -d esc_audit -f -"], input=sql,
                       capture_output=True, text=True)
    if r.returncode:
        print(r.stderr)
        raise SystemExit(1)
    text = r.stdout
    ops_txt = text[text.index("===OPS===") + 10:text.index("===GAPS===")]
    gaps_txt = text[text.index("===GAPS===") + 11:text.index("===END===")]
    ops = list(csv.DictReader(io.StringIO(ops_txt)))
    gaps = list(csv.DictReader(io.StringIO(gaps_txt)))
    return ops[0], gaps


def num(v):
    return None if v in (None, '') else float(v)


CASES = {}

# ── the math check's cases (harness.py), with the expected splits under the final rules ──
CASES["E5 ordered before sell-out, arrives late (control)"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 7, 20, 7)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 20, 100000, None)],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 7, "company", 7)],
    capital=[(900000, 0)], expect=[dict(late=4, supplier=6)])

CASES["E1 open gap, nothing on order"] = dict(
    now=15, products=[("P1", True)], batches=[(1, None, 0, 0)],
    moves=[("P1", "opening", 1, 1, 0, 500000, None), ("P1", "sale", -1, None, 10, None, "s1")],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")], bpay=[(1, 500000, 0, "company", 0)],
    capital=[(800000, 0), (200000, 5)], expect=[dict(money=2, late=3)], open=True, batch=None)

CASES["E6 two overlapping orders"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 1, 20, 1), (3, 12, 15, 12)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"),
           ("P1", "restock", 1, 3, 15, 100000, None), ("P1", "restock", 1, 2, 20, 100000, None)],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 1, "company", 1), (3, 100000, 12, "company", 12)],
    capital=[(900000, 0)], expect=[dict(supplier=5)])

CASES["E7 part payment"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 12, 19, 12)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 19, 600000, None)],
    sales=[("s1", 10, "unpaid", 100000, "P1", "completed")], payments=[("s1", 100000, 16)],
    bpay=[(1, 10000, 0, "owner", 0), (2, 300000, 12, "company", 12), (2, 300000, 19, "company", 19 + 1 / 24)],
    capital=[(500000, 0)], expect=[dict(money=6, late=3)])

CASES["E8 tax rate 3%, credit sale between fund events"] = dict(
    now=27, bp=300, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 12, 19, 12)],
    moves=[("P1", "opening", 2, 1, 0, 10000, None), ("P1", "sale", -1, None, 4, None, "sa"), ("P1", "sale", -1, None, 10, None, "sb"),
           ("P1", "restock", 1, 2, 19, 500000, None)],
    sales=[("sa", 4, "unpaid", 1000000, "P1", "completed"), ("sb", 10, "unpaid", 10000, "P1", "completed")],
    payments=[("sa", 20000, 5)], bpay=[(1, 20000, 0, "owner", 0), (2, 500000, 12, "company", 12)],
    capital=[(520000, 0)], expect=[dict(late=8, money=1)], money_enough=5, days_late=7)

CASES["E9 another unpaid order booked between fund events"] = dict(
    now=27, products=[("P1", True), ("P2", True)], batches=[(1, None, 0, 0), (2, 12, 19, 12), (3, 4, 25, 4)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 19, 500000, None),
           ("P2", "restock", 1, 3, 25, 200000, None)],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")],
    bpay=[(1, 10000, 0, "owner", 0), (2, 500000, 12, "company", 12), (3, 200000, 25, "company", 25 + 1 / 24)],
    capital=[(600000, 0), (200000, 24)], expect=[dict(late=1, supplier=8)])

# new: Z (Batch 3) came on day 4 with no order day, 2,000 owed to its supplier until day 25; its stock sold out on day 6
CASES["E9b another batch owed, no order day"] = dict(
    now=27, products=[("P1", True), ("P2", True)], batches=[(1, None, 0, 0), (2, 12, 19, 12), (3, None, 4, 4)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P2", "restock", 1, 3, 4, 200000, None), ("P2", "sale", -1, None, 6, None, "s2"),
           ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 19, 500000, None)],
    sales=[("s2", 6, "unpaid", 10000, "P2", "completed"), ("s1", 10, "unpaid", 10000, "P1", "completed")],
    bpay=[(1, 10000, 0, "owner", 0), (2, 500000, 12, "company", 12), (3, 200000, 25, "company", 25 + 1 / 24)],
    capital=[(600000, 0), (200000, 24)], expect=[dict(late=1, money=8)])

CASES["E10 order day 3, paid day 6"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 3, 13, 3)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 13, 100000, None)],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 6, "company", 6)],
    capital=[(900000, 0)], expect=[dict(late=3)])

CASES["E3 no order day, paid ahead"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, None, 20, 20)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 20, 100000, None)],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed")], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 5, "company", 20)],
    capital=[(900000, 0)], expect=[dict(unknown=3, supplier=7)])

CASES["E12 void during an empty shelf"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 1, 18, 1)],
    moves=[("P1", "opening", 2, 1, 0, 10000, None), ("P1", "sale", -1, None, 5, None, "sa"), ("P1", "sale", -1, None, 10, None, "sb"),
           ("P1", "void", 1, None, 12, None, "sa"), ("P1", "sale", -1, None, 13, None, "sc"), ("P1", "restock", 1, 2, 18, 100000, None)],
    sales=[("sa", 5, "unpaid", 10000, "P1", "voided"), ("sb", 10, "unpaid", 10000, "P1", "completed"),
           ("sc", 13, "unpaid", 10000, "P1", "completed")],
    bpay=[(1, 20000, 0, "owner", 0), (2, 100000, 1, "company", 1)], capital=[(900000, 0)],
    expect=[dict(supplier=7)])

base13 = dict(
    now=27, products=[("P1", True), ("P2", True)], batches=[(1, None, 0, 0), (2, 6, 13, 6)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P2", "restock", 1, 2, 13, 100000, None),
           ("P2", "sale", -1, None, 20, None, "s2")],
    sales=[("s1", 10, "unpaid", 10000, "P1", "completed"), ("s2", 20, "unpaid", 10000, "P2", "completed")],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 6, "company", 6)], capital=[(900000, 0)])
CASES["E13a two lines, both active"] = dict(base13, expect=[dict(late=3), dict(late=7)], open=True, batch=None)
CASES["E13b the sold-out old line made inactive"] = dict(base13, products=[("P1", False), ("P2", True)],
                                                        expect=[dict(late=3), dict(late=7)], open=True, batch=None)

base11 = dict(
    now=10, products=[("P1", True)], batches=[(1, None, -30, -30), (2, -6, 2.5, -6)],
    moves=[("P1", "opening", 1, 1, -30, 10000, None), ("P1", "sale", -1, None, -2.5, None, "s1"), ("P1", "restock", 1, 2, 2.5, 100000, None)],
    sales=[("s1", -2.5, "unpaid", 10000, "P1", "completed")], bpay=[(1, 10000, -30, "owner", -30), (2, 100000, -6, "company", -6)],
    capital=[(900000, -30)])
CASES["E11a month-end stretch, November window"] = dict(base11, period=("month", 1), expect=[dict(late=2.5)])
CASES["E11b month-end stretch, December window"] = dict(base11, period=("month", 0), expect=[dict(late=1.0, supplier=1.5)])

# ── new cases ──
# N1: Batch 2 paid in full by the owners, ordered on day 12 after the day-10 sell-out; the company fund is empty, but the
# fund pays nothing for this batch, so there is no money test
CASES["N1 owner-paid batch ordered late"] = dict(
    now=27, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 12, 19, 12)],
    moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 19, 100000, None)],
    sales=[("s1", 10, "unpaid", 20000, "P1", "completed")], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 12, "owner", 12)],
    expect=[dict(late=9)], days_late=9)

# N2: the shelf is never empty in the period: no gaps rows, the new ops fields 0 (not null)
CASES["N2 a period with no empty time"] = dict(
    now=9, products=[("P1", True)], batches=[(1, None, 0, 0)],
    moves=[("P1", "opening", 2, 1, 0, 10000, None), ("P1", "sale", -1, None, 5, None, "s1")],
    sales=[("s1", 5, "cash", 20000, "P1", "completed")], bpay=[(1, 20000, 0, "owner", 0)], expect=[])

# N3: open group, nothing on order. Batch 1 (3 pieces, ₱3,000) paid by the fund; the fund holds ₱1,000 until a buyer pays
# ₱2,000 on day 6. Sold out on day 10; tau = t - 7 < 6 until day 13: waiting for money 3 days, then ordered late 3 (now 16)
CASES["N3 open group, nothing on order"] = dict(
    now=16, products=[("P1", True)], batches=[(1, None, 0, 0)],
    moves=[("P1", "opening", 3, 1, 0, 100000, None), ("P1", "sale", -1, None, 1, None, "s1"), ("P1", "sale", -1, None, 5, None, "s2"),
           ("P1", "sale", -1, None, 10, None, "s3")],
    sales=[("s1", 1, "unpaid", 200000, "P1", "completed"), ("s2", 5, "unpaid", 200000, "P1", "completed"),
           ("s3", 10, "unpaid", 200000, "P1", "completed")],
    payments=[("s1", 200000, 6)], bpay=[(1, 300000, 0, "company", 0)], capital=[(400000, 0)],
    expect=[dict(money=3, late=3)], open=True, batch=None)

# N4: open group with a batch on order, paid at order (like Batch 3 today). Sold out day 10, ordered and paid ₱5,000 on day
# 9; the fund held ₱4,000 until a buyer paid ₱2,000 on day 4. T = day 3, money enough day 4, 5 days late; expected day 16:
# so far money 1 + late 1 (now 12), to arrival money 1 + late 5
CASES["N4 open group, batch on the way"] = dict(
    now=12, products=[("P1", True)], batches=[(1, None, 0, 0), (2, 9, None, 9)], lines=[(2, "P1", 5, 100000)],
    moves=[("P1", "opening", 2, 1, 0, 100000, None), ("P1", "sale", -1, None, 1, None, "s1"), ("P1", "sale", -1, None, 10, None, "s2")],
    sales=[("s1", 1, "unpaid", 200000, "P1", "completed"), ("s2", 10, "unpaid", 200000, "P1", "completed")],
    payments=[("s1", 200000, 4)], bpay=[(1, 200000, 0, "owner", 0), (2, 500000, 9, "company", 9)], capital=[(400000, 0)],
    expect=[dict(money=1, late=1)], open=True, batch=2, money_enough=4, days_late=5,
    to_arrival=dict(money=1, late=5), expected_arrival=16)


def check(name, case, ops, gaps):
    lines, ok = [], True
    exp = case["expect"]
    if len(gaps) != len(exp):
        ok = False
        lines.append(f"   FAIL: {len(gaps)} gaps rows, expected {len(exp)}")
    for i, (g, e) in enumerate(zip(gaps, exp)):
        got = {c: num(g[c + '_days']) for c in CAUSES}
        for c in CAUSES:
            if abs((got[c] or 0) - e.get(c, 0)) > 0.011:
                ok = False
                lines.append(f"   FAIL group {i + 1} {c}: got {got[c]} expected {e.get(c, 0)}")
        if abs(num(g['days']) - sum(e.values())) > 0.011:
            ok = False
            lines.append(f"   FAIL group {i + 1} days {g['days']} vs parts {sum(e.values())}")
    # the period split in ops = the sum over the gaps rows (in the period), and adds up to empty_days
    tot = 0
    for c in CAUSES:
        o = num(ops['empty_%s_days' % c])
        s = sum(num(g[c + '_days']) for g in gaps)
        tot += o if o is not None else 0
        if o is None or abs(o - s) > 0.011:
            ok = False
            lines.append(f"   FAIL ops empty_{c}_days {o} vs gaps {s}")
        if ops['lost_profit_' + c] in ('', None):
            ok = False
            lines.append(f"   FAIL ops lost_profit_{c} is null")
    if abs(tot - num(ops['empty_days'])) > 0.06:
        ok = False
        lines.append(f"   FAIL parts {tot:.2f} vs empty_days {ops['empty_days']}")
    for f in ('plan_saved_low', 'plan_saved_high'):
        if ops[f] in ('', None):
            ok = False
            lines.append(f"   FAIL ops {f} is null")
    if num(ops['plan_saved_low']) != num(ops['lost_profit_late']):
        ok = False
        lines.append("   FAIL plan_saved_low != lost_profit_late")
    if "money_enough" in case:
        g = gaps[-1]
        want = (DAY0 + timedelta(days=case["money_enough"])).strftime("%Y-%m-%dT%H:%M")
        if g['money_enough_at'] != want:
            ok = False
            lines.append(f"   FAIL money_enough_at {g['money_enough_at']} expected {want}")
    if "days_late" in case:
        g = gaps[-1]
        if abs(num(g['days_late']) - case["days_late"]) > 0.051:
            ok = False
            lines.append(f"   FAIL days_late {g['days_late']} expected {case['days_late']}")
    is_open = bool(case.get("open"))
    if (ops['empty_now'] == 't') != is_open:
        ok = False
        lines.append(f"   FAIL empty_now {ops['empty_now']}")
    if is_open:
        nb = num(ops['now_batch_no'])
        if nb != (case["batch"] if case["batch"] is None else float(case["batch"])):
            ok = False
            lines.append(f"   FAIL now_batch_no {ops['now_batch_no']} expected {case['batch']}")
        for c in CAUSES:
            if ops['now_%s_cost' % c] in ('', None):
                ok = False
                lines.append(f"   FAIL now_{c}_cost is null")
        if "to_arrival" in case:
            want = (DAY0 + timedelta(days=case["expected_arrival"])).strftime("%Y-%m-%dT%H:%M")
            if ops['expected_arrival'] != want or gaps[-1]['expected_arrival'] != want:
                ok = False
                lines.append(f"   FAIL expected_arrival {ops['expected_arrival']} / {gaps[-1]['expected_arrival']} expected {want}")
        elif ops['expected_arrival'] not in ('', None) or ops['to_arrival_cost'] not in ('', None):
            ok = False
            lines.append("   FAIL expected_arrival / to_arrival_cost should be null with nothing on order")
    else:
        for f in ('now_batch_no', 'now_latest_on_time', 'now_late_cost', 'expected_arrival', 'to_arrival_cost'):
            if ops[f] not in ('', None):
                ok = False
                lines.append(f"   FAIL {f} should be null when the shelf is not empty now")
    return ok, lines


def show(ops, gaps, case):
    out = []
    out.append("   ops: " + ", ".join(f"{c} {ops['empty_%s_days' % c]} d / ₱{ops['lost_profit_' + c]}" for c in CAUSES)
               + f" | empty_days {ops['empty_days']} low ₱{ops['lost_profit_low']} | plan ₱{ops['plan_saved_low']}–₱{ops['plan_saved_high']}"
               + f" | lead {ops['lead_days']}{' (guess)' if ops['lead_guess'] == 't' else ''}")
    if ops['empty_now'] == 't':
        out.append(f"   now: since {ops['empty_since']} batch {ops['now_batch_no'] or '-'} ordered {ops['now_ordered_on'] or '-'}"
                   f" on time by {ops['now_latest_on_time']} money {ops['now_money_enough_at'] or '-'} late {ops['now_days_late'] or '-'} d"
                   f" | so far late ₱{ops['now_late_cost']} money ₱{ops['now_money_cost']} unknown ₱{ops['now_unknown_cost']} supplier ₱{ops['now_supplier_cost']}"
                   f" | expected {ops['expected_arrival'] or '-'} to arrival ₱{ops['to_arrival_cost'] or '-'}"
                   f" (late ₱{ops['to_arrival_late_cost'] or '-'}, money ₱{ops['to_arrival_money_cost'] or '-'}, supplier ₱{ops['to_arrival_supplier_cost'] or '-'})")
    for g in gaps:
        out.append(f"   gap {g['started_at']} -> {g['ended_at'] or 'open'} batch {g['batch_no'] or '-'} ordered {g['ordered_on'] or '-'}"
                   f" L {g['lead_days']}{' guess' if g['lead_guess'] == 't' else ''} on time by {g['latest_on_time']}"
                   f" money {g['money_enough_at'] or '-'} late {g['days_late'] or '-'} d | {g['days']} d ₱{g['cost']}: "
                   + ", ".join(f"{c} {g[c + '_days']}" for c in CAUSES if num(g[c + '_days'])))
    return out


fails = 0
for name, case in CASES.items():
    ops, gaps = run(case)
    ok, lines = check(name, case, ops, gaps)
    fails += not ok
    exp = "; ".join(", ".join(f"{k} {v}" for k, v in e.items()) for e in case["expect"]) or "no empty time"
    print(f"{'ok  ' if ok else 'FAIL'} {name}  (expected: {exp})")
    for l in show(ops, gaps, case) + lines:
        print(l)
print(f"\n{len(CASES) - fails} of {len(CASES)} cases as expected")
