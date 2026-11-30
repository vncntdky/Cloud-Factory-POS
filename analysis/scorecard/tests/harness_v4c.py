#!/usr/bin/env python3
"""harness_v4c (fix 2, 29 Nov: amended payment rule A).
 1. harness_v4b's 22 cases (harness_v4.py's 18 + P-a, P-a', P-b, P-c), with P-c's expectation updated for rule A: a payment
    entered on its day before a same-day arrival is now paid on pick-up at the arrival (late 0.25, supplier 4.25).
 2. Cases through the REAL app RPCs, each form a transaction of its own (committed in the throwaway copy esc_fix2 of
    esc_audit, so a payment "added later" really is entered after the arrival):
    AF-1  arrive_batch, paid on pick-up {amount_cents:'rest', source:'company'} (recheck/arrive_flow.py)
    AF-2  the same with an earlier received day, yesterday (recheck/arrive_flow_yday.py)
    OL-1  order_batch entered after its order day with a payment at order, then Arrived (recheck/order_paid_late_entry.py)
    AF-3a receive_batch (one-step receive, paid in full by default) today; AF-3b the same received yesterday
    AF-4a arrive_batch with no payment, then add_batch_payment dated the order day (entered later)
    AF-4b the same dated another day (25 Nov); AF-4c AF-1, then update_batch_payment moves its day to yesterday;
    AF-4d arrive_batch with no payment, then add_batch_payment dated the arrival day, entered after it
 Every case is checked two ways: (a) hand expectations written from the rules, (b) the independent oracle
 fix-work/fix2/fields3.py (oracle3 = recheck/oracle.py with rule A) on the rows the case left in the database, every new
 ops field and every gaps field. Each case is run on the new SQL (scorecard/) and on the previous SQL
 (fix-work/fix2/prefix2-sql/) on the same rows.
  python3 harness_v4c.py <scorecard dir> [<old sql dir>] [--only NAME-PREFIX]"""
import sys, os, json, csv, io, subprocess, math, time
from datetime import date, datetime, timedelta, timezone

FW = os.path.dirname(os.path.abspath(__file__))
H = os.path.join(FW, '..', 'audit-esc', 'sqltest', 'harness_v4.py')
sys.path.insert(0, os.path.join(FW, 'fix2'))
import fields3
from oracle3 import mdate, mmid, eod, fmt

args = [a for a in sys.argv[1:]]
only = None
dump = None
if '--dump-variants' in args:                      # write each RPC flow's new ops/gaps rows as a page variant (rows file)
    i = args.index('--dump-variants'); dump = args[i + 1]; del args[i:i + 2]
if '--only' in args:
    i = args.index('--only'); only = args[i + 1]; del args[i:i + 2]
SC = args[0]
OLD = args[1] if len(args) > 1 else os.path.join(FW, 'fix2', 'prefix2-sql')
_argv = sys.argv
sys.argv = [H, SC]
src = open(H).read()
ns = {'__name__': 'h', '__file__': H}
exec(src[:src.index('fails = 0')], ns)
sys.argv = _argv
CASES, build, check, show, num, ts, dt, DAY0 = (ns[k] for k in ('CASES', 'build', 'check', 'show', 'num', 'ts', 'dt', 'DAY0'))
OWNER = ns['OWNER']
CAUSES = ('late', 'money', 'unknown', 'supplier')
TPL = {'new': (open(os.path.join(SC, 'ops.v4.sql')).read(), open(os.path.join(SC, 'gaps.v1.sql')).read()),
       'old': (open(os.path.join(OLD, 'ops.v4.sql')).read(), open(os.path.join(OLD, 'gaps.v1.sql')).read())}

# ── harness_v4b's four payment cases; P-c updated for rule A ──
base = dict(products=[("P1", True)],
            moves=[("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "restock", 1, 2, 14.5, 100000, None)],
            sales=[("s1", 10, "unpaid", 10000, "P1", "completed")], capital=[(900000, 0)], lines=[(2, "P1", 1, 100000)])
CASES["P-a placeholder dated the arrival day, entered at order time"] = dict(base, now=20,
    batches=[(1, None, 0, 0), (2, 3, 14, 5.3)], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 14, "company", 5.3)],
    expect=[dict(late=0.5, supplier=4.0)], days_late=0.5, counted_from=None, order_time_known='f')
CASES["P-a' the same, replayed on day 12 (before the arrival)"] = dict(base, now=12,
    batches=[(1, None, 0, 0), (2, 3, 14, 5.3)], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 14, "company", 5.3)],
    expect=[dict(late=0.5, supplier=1.5)], days_late=0.5, counted_from=None, order_time_known='f',
    open=True, batch=2, to_arrival=dict(late=0.5, supplier=1.5), expected_arrival=12)
CASES["P-b payment entered before the day it is dated"] = dict(base, now=20,
    batches=[(1, None, 0, 0), (2, 3, 14, 3.25)], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 8, "company", 3.25)],
    expect=[dict(late=4.5)], days_late=6.0, counted_from="2026-12-09T23:59", order_time_known='t')
# RULE A: payment entered day 14 06:00, dated day 14, the batch arrives day 14 12:00 -> paid on pick-up at the arrival.
# Order day 3 06:00 (entered then), sold out day 10, L 7: late day 10 00:00 -> 06:00 (0.25), supplier 06:00 -> 14.5 (4.25)
CASES["P-c payment entered on its day, before a same-day arrival"] = dict(base, now=20,
    batches=[(1, None, 0, 0), (2, 3, 14, 3.25)], bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 14, "company", 14.25)],
    expect=[dict(late=0.25, supplier=4.25)], days_late=0.25, counted_from=None, order_time_known='t')

PULL = """select json_build_object(
 'np', (select count(*) from pr),
 'mov', (select json_agg(json_build_array(pr.k, m.kind, m.delta, m.unit_cost_cents, ba.batch_no, extract(epoch from m.created_at), sa.k) order by m.created_at, m.id)
           from public.stock_movements m join pr on pr.id = m.product_id left join ba on ba.id = m.batch_id left join sa on sa.id = m.sale_id),
 'sales', (select json_agg(json_build_array(sa.k, s.business_date, s.status, s.total_cents, s.payment_method, extract(epoch from s.created_at), extract(epoch from s.voided_at)) order by sa.k)
           from public.sales s join sa on sa.id = s.id),
 'items', (select json_agg(json_build_array(sa.k, pr.k, i.quantity, i.line_total_cents) order by sa.k, pr.k) from public.sale_items i join sa on sa.id = i.sale_id join pr on pr.id = i.product_id),
 'spay', (select json_agg(json_build_array(sa.k, p.amount_cents, p.business_date, extract(epoch from p.created_at)) order by p.created_at) from public.sale_payments p join sa on sa.id = p.sale_id),
 'batches', (select json_agg(json_build_array(b.batch_no, b.received_on, b.ordered_on, extract(epoch from b.created_at), b.shipping_cents, b.tax_cents, b.mooe_cents, b.other_cents) order by b.batch_no) from public.stock_batches b),
 'lines', (select json_agg(json_build_array(ba.batch_no, pr.k, l.qty, l.unit_cost_cents, extract(epoch from l.created_at)) order by ba.batch_no, pr.k) from public.batch_order_lines l join ba on ba.id = l.batch_id join pr on pr.id = l.product_id),
 'bpay', (select json_agg(json_build_array(ba.batch_no, y.amount_cents, y.paid_on, y.source, extract(epoch from y.created_at)) order by y.created_at) from public.batch_payments y join ba on ba.id = y.batch_id),
 'exp', (select json_agg(json_build_array(x.spent_on, x.category, x.amount_cents, extract(epoch from x.created_at), (select batch_no from ba where ba.id = x.batch_id)) order by x.created_at) from public.expenses x),
 'rel', (select json_agg(json_build_array(r.amount_cents, r.released_on, extract(epoch from r.created_at)) order by r.created_at) from public.fund_releases r),
 'cap', (select json_agg(json_build_array(c.amount_cents, c.put_in_on, extract(epoch from c.created_at)) order by c.created_at) from public.capital_contributions c),
 'tax_bp', (select tax_rate_bp from public.settings where id = 1)
)::text as r
from (select 1) one,
lateral (select 1) l1"""
PULL = ("with pr as (select id, row_number() over (order by created_at, id) as k, active from public.products),\n"
        "sa as (select id, row_number() over (order by created_at, id) as k from public.sales),\n"
        "ba as (select id, batch_no from public.stock_batches)\n" + PULL.replace("\nfrom (select 1) one,\nlateral (select 1) l1", ""))


def period_e(today, period, back):
    if period == 'month':
        y, m = today.year, today.month - back
        while m <= 0:
            m += 12; y -= 1
        l = date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)
    elif period == 'week':
        l = today - timedelta(days=today.weekday()) - timedelta(days=7 * back) + timedelta(days=6)
    else:
        qm = (today.month - 1) // 3 * 3 + 1 - 3 * back
        y = today.year
        while qm <= 0:
            qm += 12; y -= 1
        nm, ny = qm + 3, y
        if nm > 12:
            nm -= 12; ny += 1
        l = date(ny, nm, 1) - timedelta(days=1)
    return min(l, today)


def stmt(tpl, now_lit, today, period, back):
    a = tpl.index("set local role authenticated;\n") + len("set local role authenticated;\n")
    s = tpl[a:tpl.rindex("rollback;")].strip().rstrip(';')
    s = s.replace("'{{period}}'", f"'{period}'").replace("{{back}}", str(back))
    s = s.replace("public.manila_today()", f"date '{today}'").replace("now()", now_lit)
    assert "{{" not in s
    return s + ';'


def read_block(now_lit, today, period, back):
    """the statements run on a case's rows: the raw dump, Finance's figure for the oracle's profit a piece, both SQL versions"""
    e = period_e(today, period, back)
    fin = (f"select ((r->'end'->>'net')::numeric - (r->'start'->>'net')::numeric - (r->'end'->>'cogs')::numeric + (r->'start'->>'cogs')::numeric) as gp_cents "
           f"from (select public.finance_report(greatest(date '{e}' - 89, coalesce(least("
           f"(select min(business_date) from public.sales where (status = 'completed' or voided_at > {now_lit}) and created_at <= {now_lit}), "
           f"(select min((created_at at time zone 'Asia/Manila')::date) from public.stock_movements where created_at <= {now_lit})), date '{today}')), date '{e}') as r) x;")
    out = ["\\echo ===RAW===", PULL + ";", "\\echo ===FIN===", fin]
    for v in ('new', 'old'):
        out += [f"\\echo ==={v}OPS===", stmt(TPL[v][0], now_lit, today, period, back),
                f"\\echo ==={v}GAPS===", stmt(TPL[v][1], now_lit, today, period, back)]
    out.append("\\echo ===END===")
    return out


LABS = ['RAW', 'FIN', 'newOPS', 'newGAPS', 'oldOPS', 'oldGAPS', 'END']


def parse(text):
    res = {}
    for i, lab in enumerate(LABS[:-1]):
        a = text.index(f"==={lab}===") + len(lab) + 7
        b = text.index(f"==={LABS[i + 1]}===")
        res[lab] = list(csv.DictReader(io.StringIO(text[a:b])))
    return res


def psql(db, sql):
    r = subprocess.run(["su", "postgres", "-c", f"psql -X -q --csv -v ON_ERROR_STOP=1 -d {db} -f -"], input=sql, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-3000:])
    return r.stdout


def norm(v):
    if v is None or v == '':
        return None
    if v in ('t', 'f'):
        return v == 't'
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return float(v)
    try:
        return float(v)
    except ValueError:
        return v


def oracle_diff(o, ops, gaps, pesos=True):
    diffs = []
    for k, v in o['ops'].items():
        if not pesos and ('cost' in k or 'profit' in k or 'plan_saved' in k):
            continue
        if norm(ops.get(k)) != norm(v):
            diffs.append(f"ops.{k}: sql {ops.get(k)!r} oracle {v!r}")
    if len(o['gaps']) != len(gaps):
        diffs.append(f"gaps rows: sql {len(gaps)} oracle {len(o['gaps'])}")
    for i, (og, sg) in enumerate(zip(o['gaps'], gaps)):
        for k, v in og.items():
            if not pesos and 'cost' in k:
                continue
            if norm(sg.get(k)) != norm(v):
                diffs.append(f"gap{i + 1}.{k}: sql {sg.get(k)!r} oracle {v!r}")
    return diffs


def run_oracle(res, N, today, period, back):
    raw = json.loads(res['RAW'][0]['r'])
    for k in ('mov', 'sales', 'items', 'spay', 'batches', 'lines', 'bpay', 'exp', 'rel', 'cap'):
        raw[k] = raw[k] or []
    gpc = num(res['FIN'][0]['gp_cents'])
    sh = fields3.Shop(raw, N)
    rg = fields3.rate_and_gpp(sh, today, period, back)
    pesos = bool(rg['pcs']) and rg['open_rate'] is not None and gpc is not None
    gpp = gpc / 100 / rg['pcs'] if pesos else 0.0
    if rg['open_rate'] is None:
        return None, raw, False
    return fields3.compute(raw, N, today, period, back, gpp), raw, pesos


def hand_extra(case, ops, gaps):
    """harness_v4b's extra checks (counted_from, order_time_known)"""
    lines, ok = [], True
    g = gaps[-1] if gaps else {}
    if "counted_from" in case and (g.get('counted_from') or None) != case["counted_from"]:
        ok = False; lines.append(f"   FAIL counted_from {g.get('counted_from')!r} expected {case['counted_from']!r}")
    if "order_time_known" in case and g.get('order_time_known') != case["order_time_known"]:
        ok = False; lines.append(f"   FAIL order_time_known {g.get('order_time_known')!r} expected {case['order_time_known']!r}")
    if case.get("open") and "counted_from" in case:
        if (ops.get('now_counted_from') or None) != case["counted_from"] or ops.get('now_order_time_known') != case["order_time_known"]:
            ok = False; lines.append(f"   FAIL now_counted_from {ops.get('now_counted_from')!r} now_order_time_known {ops.get('now_order_time_known')!r}")
    return ok, lines


SUMMARY = []


def report(name, hand, orc, show_lines):
    print(f"── {name}")
    for v in ('new', 'old'):
        h_ok, h_lines = hand[v]
        o_ok, o_lines = orc[v]
        print(f"   {v} SQL: hand {'ok' if h_ok else 'FAIL'} | oracle {'equal' if o_ok else 'DIFFERS'}")
        for l in h_lines:
            print('     ' + l.strip())
        for l in o_lines[:12]:
            print('      oracle: ' + l)
        if v == 'new':
            for l in show_lines:
                print('  ' + l)
    SUMMARY.append((name, hand['new'][0] and orc['new'][0], hand['old'][0] and orc['old'][0]))


# ── 1. the 22 synthetic cases ──
for name, case in CASES.items():
    if only and not name.startswith(only):
        continue
    sql = build(case)
    cut = sql.index("\\echo ===OPS===")
    period, back = case.get("period", ("month", 0))
    today = date.fromisoformat(dt(case['now']))
    now_lit = f"'{ts(case['now'])}'::timestamptz"
    text = psql('esc_audit', sql[:cut] + "\n".join(read_block(now_lit, today, period, back)) + "\nrollback;\n")
    res = parse(text)
    N = (DAY0 + timedelta(days=case['now'])).replace(tzinfo=timezone(timedelta(hours=8))).timestamp()
    o, raw, pesos = run_oracle(res, N, today, period, back)
    hand, orc = {}, {}
    for v in ('new', 'old'):
        ops, gaps = res[v + 'OPS'][0], res[v + 'GAPS']
        ok1, l1 = check(name, case, ops, gaps)
        ok2, l2 = hand_extra(case, ops, gaps)
        hand[v] = (ok1 and ok2, l1 + l2)
        d = oracle_diff(o, ops, gaps, pesos) if o else ['no oracle (no stock time)']
        orc[v] = (not d, d)
    report(name, hand, orc, show(res['newOPS'][0], res['newGAPS'], case) + [f"   counted_from {(res['newGAPS'][-1].get('counted_from') if res['newGAPS'] else '') or '-'}"])

# ── 2. the app's own forms (real RPCs), committed in esc_fix2 ──
P1, B1, B2, S1 = ('aaaaaaaa-0000-4000-8000-00000000000%d' % i for i in range(1, 5))
AUTH = (f"select set_config('request.jwt.claim.sub', '{OWNER}', true) \\g /dev/null\n"
        f"select set_config('request.jwt.claims', json_build_object('sub', '{OWNER}', 'role', 'authenticated')::text, true) \\g /dev/null\n"
        "set local role authenticated;\n")
RESET = f"""begin;
insert into auth.users (id, email) values ('{OWNER}', 'owner@test') on conflict do nothing;
set session_replication_role = replica;
delete from public.sale_payments; delete from public.sale_items; delete from public.stock_movements; delete from public.reservations; delete from public.sales;
delete from public.batch_payments; delete from public.batch_order_lines; delete from public.expenses; delete from public.stock_batches; delete from public.fund_releases;
delete from public.capital_contributions; delete from public.fund_set_asides; delete from public.product_costs; delete from public.products;
update public.settings set tax_rate_bp = 0 where id = 1;
insert into public.products (id, name, price_cents, active, on_hand) values ('{P1}', 'P1', 20000, true, 0);
insert into public.stock_batches (id, batch_no, received_on, created_at) values ('{B1}', 1, '2026-11-20', '2026-11-20 10:00+08');
insert into public.stock_movements (product_id, kind, delta, on_hand_after, unit_cost_cents, batch_id, created_at) values ('{P1}', 'opening', 1, 1, 10000, '{B1}', '2026-11-20 10:00+08');
insert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values ('{B1}', 10000, '2026-11-20', 'owner', '2026-11-20 10:00+08');
insert into public.capital_contributions (amount_cents, put_in_on, created_at) values (900000, '2026-11-20', '2026-11-20 10:00+08');
insert into public.sales (id, client_ref, sale_number, business_date, status, subtotal_cents, total_cents, payment_method, age_verified, created_at, customer_name)
  values ('{S1}', gen_random_uuid(), 1, '2026-11-22', 'completed', 20000, 20000, 'unpaid', true, '2026-11-22 10:00+08', 'test buyer');
insert into public.sale_items (sale_id, product_id, name, unit_price_cents, quantity, line_total_cents) values ('{S1}', '{P1}', 'P1', 20000, 1, 20000);
insert into public.stock_movements (product_id, kind, delta, on_hand_after, sale_id, created_at) values ('{P1}', 'sale', -1, 0, '{S1}', '2026-11-22 10:00+08');
%s
set session_replication_role = origin;
commit;
"""
# Batch 2 ordered on 21 Nov and entered then (09:00, time known), 1 piece at P1,000, on the way
ORDER_ON_DAY = (f"insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at) values ('{B2}', 2, '2026-11-21', null, '2026-11-21 09:00+08');\n"
                f"insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents, created_at) values ('{B2}', '{P1}', 1, 100000, '2026-11-21 09:00+08');")
B2ID = "(select id from public.stock_batches where batch_no = 2)"
PAYID = f"(select id from public.batch_payments where batch_id = {B2ID})"
REST = "jsonb_build_object('amount_cents', 'rest', 'source', 'company')"
ITEMS = f"jsonb_build_array(jsonb_build_object('product_id', '{P1}', 'qty', 1, 'unit_cost_cents', 100000))"
D = 86400.0
MNL = timezone(timedelta(hours=8))


def at(s):
    return datetime.strptime(s, '%Y-%m-%d %H:%M').replace(tzinfo=MNL).timestamp()


T22, T27, O21, NOON21, C20 = at('2026-11-22 10:00'), at('2026-11-27 10:00'), at('2026-11-21 09:00'), at('2026-11-21 12:00'), at('2026-11-20 10:00')
# hand expectations, from the rules (A = the arrival, the first restock; read back from the rows)
FLOWS = [
    ("AF-1 Arrived form, paid on pick-up (rest, company)", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today(), 'payment', {REST}))"],
     lambda A: dict(late=(O21 + 7 * D - T22) / D, supplier=(A - O21 - 7 * D) / D, days_late=6.0, counted_from=None, known='t', me=None)),
    ("AF-2 Arrived form, received yesterday, paid on pick-up", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today() - 1, 'payment', {REST}))"],
     lambda A: dict(late=(O21 + 7 * D - T22) / D, supplier=(A - O21 - 7 * D) / D, days_late=6.0, counted_from=None, known='t', me=None)),
    ("OL-1 order entered after its order day, paid at order, then Arrived", "",
     [f"select public.order_batch(jsonb_build_object('ordered_on', date '2026-11-21', 'items', {ITEMS}, 'payment', jsonb_build_object('amount_cents', 100000, 'source', 'company')))",
      f"select public.arrive_batch({B2ID}, jsonb_build_object('received_on', public.manila_today()))"],
     lambda A: dict(money=(T27 - T22) / D, late=(NOON21 + 7 * D - T27) / D, supplier=(A - NOON21 - 7 * D) / D, days_late=1.1,
                    counted_from=None, known='f', me='2026-11-20T10:00')),
    ("AF-3a receive_batch today (one step, paid in full by default)", "",
     [f"select public.receive_batch(jsonb_build_object('received_on', public.manila_today(), 'items', {ITEMS}))"],
     lambda A: dict(unknown=(A - T22) / D, days_late=None, counted_from=None, known=None, me=None, ordered=None)),
    ("AF-3b receive_batch received yesterday (paid in full by default)", "",
     [f"select public.receive_batch(jsonb_build_object('received_on', public.manila_today() - 1, 'items', {ITEMS}))"],
     lambda A: dict(unknown=(A - T22) / D, days_late=None, counted_from=None, known=None, me=None, ordered=None)),
    ("AF-4a Arrived with no payment, then a payment dated the order day", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today()))",
      f"select public.add_batch_payment('{B2}', jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', '2026-11-21'))"],
     lambda A: dict(money=(T27 - T22) / D, late=(O21 + 7 * D - T27) / D, supplier=(A - O21 - 7 * D) / D, days_late=1.0,
                    counted_from=None, known='t', me='2026-11-20T10:00')),
    ("AF-4b Arrived with no payment, then a payment dated 25 Nov", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today()))",
      f"select public.add_batch_payment('{B2}', jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', '2026-11-25'))"],
     lambda A: dict(money=(T27 - T22) / D, late=(A - T27) / D, days_late=5.6, counted_from='2026-11-25T23:59', known='t', me='2026-11-20T10:00')),
    ("AF-4c AF-1, then the payment's day edited to yesterday", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today(), 'payment', {REST}))",
      f"select public.update_batch_payment({PAYID}, jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', (public.manila_today() - 1)::text))"],
     lambda A: dict(money=(T27 - T22) / D, late=(A - T27) / D, days_late=round((eod(mdate(A) - timedelta(days=1)) - C20) / D, 1),
                    counted_from=fmt(eod(mdate(A) - timedelta(days=1))), known='t', me='2026-11-20T10:00')),
    ("AF-4d Arrived with no payment, then a payment dated the arrival day, entered after it", ORDER_ON_DAY,
     [f"select public.arrive_batch('{B2}', jsonb_build_object('received_on', public.manila_today()))",
      f"select public.add_batch_payment('{B2}', jsonb_build_object('amount_cents', 100000, 'source', 'company', 'paid_on', public.manila_today()::text))"],
     lambda A: dict(late=(O21 + 7 * D - T22) / D, supplier=(A - O21 - 7 * D) / D, days_late=6.0, counted_from=None, known='t', me=None)),
]


def hand_flow(exp, ops, gaps):
    lines, ok = [], True
    if len(gaps) != 1:
        return False, [f"FAIL {len(gaps)} gaps rows, expected 1"]
    g = gaps[0]
    for c in CAUSES:
        if abs((num(g[c + '_days']) or 0) - round(exp.get(c, 0), 2)) > 0.0051:
            ok = False; lines.append(f"FAIL {c}_days {g[c + '_days']} expected {exp.get(c, 0):.4f}")
        if abs((num(ops['empty_%s_days' % c]) or 0) - round(exp.get(c, 0), 2)) > 0.0051:
            ok = False; lines.append(f"FAIL ops empty_{c}_days {ops['empty_%s_days' % c]} expected {exp.get(c, 0):.4f}")
    if num(g['days_late']) != exp['days_late']:
        ok = False; lines.append(f"FAIL days_late {g['days_late']} expected {exp['days_late']}")
    if (g['counted_from'] or None) != exp['counted_from']:
        ok = False; lines.append(f"FAIL counted_from {g['counted_from']!r} expected {exp['counted_from']!r}")
    if (g['order_time_known'] or None) != exp['known']:
        ok = False; lines.append(f"FAIL order_time_known {g['order_time_known']!r} expected {exp['known']!r}")
    if (g['money_enough_at'] or None) != exp['me']:
        ok = False; lines.append(f"FAIL money_enough_at {g['money_enough_at']!r} expected {exp['me']!r}")
    if num(g['batch_no']) != 2 or g['is_open'] != 'f' or ops['empty_now'] != 'f':
        ok = False; lines.append(f"FAIL batch {g['batch_no']} open {g['is_open']} empty_now {ops['empty_now']}")
    if 'ordered' in exp and (g['ordered_on'] or None) != exp['ordered']:
        ok = False; lines.append(f"FAIL ordered_on {g['ordered_on']!r}")
    return ok, lines


flows = [f for f in FLOWS if not only or f[0].startswith(only)]
if flows:
    subprocess.run(["su", "postgres", "-c", "dropdb --if-exists esc_fix2 && createdb -T esc_audit esc_fix2"], check=True, capture_output=True)
for name, setup, forms, expf in flows:
    psql('esc_fix2', RESET % setup)
    for f in forms:                                   # each form in a transaction of its own, as the app does
        psql('esc_fix2', "begin;\n" + AUTH + f + " \\g /dev/null\ncommit;\n")
    info = psql('esc_fix2', f"select extract(epoch from (select min(created_at) from public.stock_movements where batch_id = {B2ID} and kind = 'restock')) as a, "
                            f"extract(epoch from clock_timestamp()) as c, (select string_agg(paid_on::text || ' entered ' || to_char(created_at at time zone 'Asia/Manila', 'DD Mon HH24:MI:SS.MS'), '; ') from public.batch_payments where batch_id = {B2ID}) as pays;")
    row = list(csv.DictReader(io.StringIO(info)))[0]
    A, C = float(row['a']), float(row['c'])
    N = C + 3600 if mdate(C + 3600) == mdate(C) else eod(mdate(C)) - 60   # an hour after the forms, same Manila day
    today = mdate(N)
    now_lit = f"to_timestamp({N!r})"
    text = psql('esc_fix2', "begin;\n" + AUTH + "\n".join(read_block(now_lit, today, 'month', 0)) + "\nrollback;\n")
    res = parse(text)
    o, raw, pesos = run_oracle(res, N, today, 'month', 0)
    exp = expf(A)
    hand, orc = {}, {}
    for v in ('new', 'old'):
        ops, gaps = res[v + 'OPS'][0], res[v + 'GAPS']
        hand[v] = hand_flow(exp, ops, gaps)
        d = oracle_diff(o, ops, gaps, pesos)
        orc[v] = (not d, d)
    g = res['newGAPS'][0] if res['newGAPS'] else {}
    sl = [f"   arrival {fmt(A)} (first restock), payments: {row['pays']}; read at {fmt(N)}",
          "   expected (rules): " + ", ".join(f"{k} {v:.4f}" if isinstance(v, float) else f"{k} {v}" for k, v in exp.items()),
          f"   new SQL gap: {g.get('started_at')} -> {g.get('ended_at')} batch {g.get('batch_no')} ordered {g.get('ordered_on') or '-'} "
          f"counted_from {g.get('counted_from') or '-'} known {g.get('order_time_known') or '-'} T {g.get('latest_on_time')} money {g.get('money_enough_at') or '-'} "
          f"late {g.get('days_late') or '-'} d | {g.get('days')} d: " + ", ".join(f"{c} {g.get(c + '_days')}" for c in CAUSES if num(g.get(c + '_days')))]
    go = res['oldGAPS'][0] if res['oldGAPS'] else {}
    sl.append(f"   old SQL gap: counted_from {go.get('counted_from') or '-'} late {go.get('days_late') or '-'} d | {go.get('days')} d: "
              + ", ".join(f"{c} {go.get(c + '_days')}" for c in CAUSES if num(go.get(c + '_days'))))
    report(name, hand, orc, sl)
    if dump:
        def conv(r):
            o = {}
            for k, v in r.items():
                if v == '': o[k] = None
                elif v in ('t', 'f'): o[k] = v == 't'
                else:
                    try: o[k] = float(v) if ('.' in v or k.endswith('_days') or k in ('days_late', 'lead_days')) else int(v)
                    except ValueError: o[k] = v
            return o
        os.makedirs(dump, exist_ok=True)
        tag = name.split(' ')[0]
        json.dump(dict(ops=[conv(res['newOPS'][0])], gaps=[conv(g) for g in res['newGAPS']]), open(os.path.join(dump, tag + '.json'), 'w'))
if flows:
    subprocess.run(["su", "postgres", "-c", "dropdb --if-exists esc_fix2"], check=True, capture_output=True)

print("\nSUMMARY (hand + oracle)")
for name, n_ok, o_ok in SUMMARY:
    print(f"  new {'pass' if n_ok else 'FAIL'} | old {'pass' if o_ok else 'FAIL'}  {name}")
print(f"new SQL: {sum(1 for x in SUMMARY if x[1])} of {len(SUMMARY)} pass; old SQL: {sum(1 for x in SUMMARY if x[2])} of {len(SUMMARY)} pass")
