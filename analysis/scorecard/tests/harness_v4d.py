#!/usr/bin/env python3
"""harness_v4d (fix 3, 30 Nov: the main session's decisions D1-D6). harness_v4c's 31 cases, plus:
    EB-V   (round 2) as RB-1 with a void instead of the count: ended_by 'void' (round 2's gaps.ended_by is checked on every case)
    RB-1, RB-2, RB-3  rule B made exact (D2): groups ended by a count, with a batch on the way / nothing on the way and one
                      ordered later / two on the way, the later-ordered one arriving first
    D1-SD  order_batch today with a payment at order, then arrive_batch the same day (recheck2 flow F-D): step 0, paid ahead
    D3-a   an owner payment (entered with the order) re-dated to today with update_batch_payment, the batch on the way
    D3-b   order_batch dated 21 Nov entered today, Arrived, then an investment payment dated the order day (entered later)
           (D3-b checks the investment path only: a step-2 payment counts at O, before the run once it is entered, so the
           previous SQL passes it too)
    D3-c   (round 2) an investment payment entered with the order re-dated to today (update_batch_payment), on the way:
           step 4, entered by the run but counted at the end of today, after it (a payment dated after the day it is
           entered can't be added: batch_pay refuses a day after today, so a re-date is the app's only path)
    D5-a/b Arrived, then "Put back on the way" (undo_batch_arrival); read now (a) and replayed at 29 Nov 12:00 (b), before
           the arrival the undo re-dated the order lines to
 and on every case the D6 fields: run_at (ops and every gaps row) = the run's moment; counted_from_time_known null exactly
 when counted_from is; expected_arrival = the later of run_at and due_at; due_at null => expected_arrival null; the ops now_*
 copies equal the open row; plus hand values of due_at / counted_from_time_known where given. Expected values come from
 the rules by hand and from the oracle fix3/fields5.py (oracle5 = oracle3 + D1-D6), profit a piece per D4 (Finance's gross
 profit / the pieces of the same business days). The previous SQL (scorecard/pre-fix3/) runs on the same rows and is judged
 on the fields it has (the D6 fields are new).
  python3 harness_v4d.py <scorecard dir> [<old sql dir>] [--only NAME-PREFIX]

harness_v4c (fix 2, 29 Nov: amended payment rule A).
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
H = os.path.join(FW, '..', '..', 'audit-esc', 'sqltest', 'harness_v4.py')
FW = os.path.dirname(FW)                           # fix-work/
sys.path.insert(0, os.path.join(FW, 'fix3'))
import fields5
from oracle5 import mdate, mmid, eod, fmt, hround

args = [a for a in sys.argv[1:]]
only = None
dump = None
if '--dump-variants' in args:                      # write each RPC flow's new ops/gaps rows as a page variant (rows file)
    i = args.index('--dump-variants'); dump = args[i + 1]; del args[i:i + 2]
if '--only' in args:
    i = args.index('--only'); only = args[i + 1]; del args[i:i + 2]
SC = args[0]
OLD = args[1] if len(args) > 1 else os.path.join(SC, 'pre-fix3')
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


D6KEYS = {'run_at', 'due_at', 'now_due_at', 'counted_from_time_known', 'now_counted_from_time_known', 'ended_by'}   # + round 2's ended_by


def oracle_diff(o, ops, gaps, pesos=True, skip=()):
    diffs = []
    for k, v in o['ops'].items():
        if k in skip:
            continue
        if not pesos and ('cost' in k or 'profit' in k or 'plan_saved' in k):
            continue
        if norm(ops.get(k)) != norm(v):
            diffs.append(f"ops.{k}: sql {ops.get(k)!r} oracle {v!r}")
    if len(o['gaps']) != len(gaps):
        diffs.append(f"gaps rows: sql {len(gaps)} oracle {len(o['gaps'])}")
    for i, (og, sg) in enumerate(zip(o['gaps'], gaps)):
        for k, v in og.items():
            if k in skip:
                continue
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
    sh = fields5.Shop(raw, N)
    rg = fields5.rate_and_gpp(sh, today, period, back)
    pesos = bool(rg['pcs_bd']) and rg['open_rate'] is not None and gpc is not None
    gpp = gpc / 100 / rg['pcs_bd'] if pesos else 0.0           # D4: the pieces of the same business days
    if rg['open_rate'] is None:
        return None, raw, False
    return fields5.compute(raw, N, today, period, back, gpp), raw, pesos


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


def d6_check(N, ops, gaps, hand=None):
    """D6 fields on every case: run_at, counted_from_time_known, due_at against expected_arrival, the ops now_* copies"""
    lines, ok = [], True
    ra = fmt(N)
    if ops.get('run_at') != ra:
        ok = False; lines.append(f"FAIL ops.run_at {ops.get('run_at')!r} expected {ra!r}")
    for i, g in enumerate(gaps):
        if g.get('run_at') != ra:
            ok = False; lines.append(f"FAIL gap{i + 1}.run_at {g.get('run_at')!r} expected {ra!r}")
        if (g.get('counted_from') or None) is None and (g.get('counted_from_time_known') or None) is not None:
            ok = False; lines.append(f"FAIL gap{i + 1}.counted_from_time_known {g.get('counted_from_time_known')!r} without counted_from")
        if (g.get('counted_from') or None) is not None and g.get('counted_from_time_known') not in ('t', 'f'):
            ok = False; lines.append(f"FAIL gap{i + 1}.counted_from_time_known {g.get('counted_from_time_known')!r} with counted_from")
        ea, du = g.get('expected_arrival') or None, g.get('due_at') or None
        if ea is not None and (du is None or ea != max(ra, du)):
            ok = False; lines.append(f"FAIL gap{i + 1}: expected_arrival {ea} != max(run_at {ra}, due_at {du})")
        if g.get('is_open') == 't' and ops.get('empty_now') == 't':
            for a, b in (('now_due_at', 'due_at'), ('now_counted_from_time_known', 'counted_from_time_known'), ('now_counted_from', 'counted_from')):
                if (ops.get(a) or None) != (g.get(b) or None):
                    ok = False; lines.append(f"FAIL ops.{a} {ops.get(a)!r} != open row {b} {g.get(b)!r}")
        # round 2: ended_by is null exactly while the stretch is open, else one of four words
        eb = g.get('ended_by') or None
        if (g.get('is_open') == 't') != (eb is None) or eb not in (None, 'batch', 'count', 'void', 'other'):
            ok = False; lines.append(f"FAIL gap{i + 1}.ended_by {eb!r} with is_open {g.get('is_open')!r}")
    if ops.get('empty_now') != 't':
        for a in ('now_due_at', 'now_counted_from_time_known'):
            if ops.get(a) not in ('', None):
                ok = False; lines.append(f"FAIL ops.{a} {ops.get(a)!r} with the shelf not empty now")
    for k, v in (hand or {}).items():          # hand values: ('gap', i, field) or ('ops', field)
        got = (gaps[k[1]].get(k[2]) if len(gaps) > k[1] else 'NO ROW') if k[0] == 'gap' else ops.get(k[1])
        if (got or None) != v:
            ok = False; lines.append(f"FAIL {k} {got!r} expected {v!r}")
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


# ── D2: rule B made exact. One piece (Batch 1, the owner's) sells on day 10: the shelf is empty; a count puts a piece back
# on day 11 (stock not from a batch), and the shelf doesn't empty again before the next batch restock, so the group
# 10 -> 11 is ended by the count. Capital P9,000 on day 0. Day d = 1 Dec 2026 + d days, Manila; L = 7 (guess), T = day 3.
rbase = dict(products=[("P1", True)], capital=[(900000, 0)], sales=[("s1", 10, "unpaid", 10000, "P1", "completed")])
rmv = [("P1", "opening", 1, 1, 0, 10000, None), ("P1", "sale", -1, None, 10, None, "s1"), ("P1", "count", 1, 1, 11, None, None)]
# RB-1: Batch 2 ordered day 5 (entered then) is on the way when the group ends, and arrives day 14 -> Batch 2 (as before)
CASES["RB-1 count-ended, the batch on the way arrives later"] = dict(rbase, now=20,
    batches=[(1, None, 0, 0), (2, 5, 14, 5)], moves=rmv + [("P1", "restock", 1, 2, 14, 100000, None)],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 14, "company", 14.5)],
    expect=[dict(late=1)], days_late=2.0, gap_fields=[dict(batch_no='2', ordered_on='2026-12-06', due_at='2026-12-13T00:00')])
# RB-2: nothing on the way when the group ends; Batch 2 is ordered day 12 (after it) and arrives day 16 -> no batch
CASES["RB-2 count-ended, nothing on the way, a batch ordered later"] = dict(rbase, now=20,
    batches=[(1, None, 0, 0), (2, 12, 16, 12)], moves=rmv + [("P1", "restock", 1, 2, 16, 100000, None)],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 16, "company", 16.5)],
    expect=[dict(late=1)], gap_fields=[dict(batch_no=None, ordered_on=None, days_late=None, due_at=None, latest_on_time='2026-12-04T00:00')])
# RB-3: Batch 2 ordered day 5 and Batch 3 ordered day 8 are both on the way; Batch 3 arrives first (day 14), Batch 2 on
# day 16 -> Batch 2, the earlier order (the previous SQL took the first restock after the group: Batch 3)
CASES["RB-3 count-ended, two on the way, the later order arrives first"] = dict(rbase, now=20,
    batches=[(1, None, 0, 0), (2, 5, 16, 5), (3, 8, 14, 8)],
    moves=rmv + [("P1", "restock", 1, 3, 14, 100000, None), ("P1", "restock", 1, 2, 16, 100000, None)],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 16, "company", 16.5), (3, 100000, 14, "company", 14.5)],
    expect=[dict(late=1)], days_late=2.0, gap_fields=[dict(batch_no='2', ordered_on='2026-12-06', due_at='2026-12-13T00:00')])

# EB-V (round 2): as RB-1 with a void: the sale of day 10 is voided on day 11, the piece goes back and the shelf stays
# stocked to Batch 2's restock (day 14): the group 10 -> 11 is ended by the void (ended_by 'void'); Batch 2 on the way then
# (a piece sold on day 2 and kept gives the profit a piece; the voided one gives none)
rmv_v = [("P1", "opening", 2, 1, 0, 10000, None), ("P1", "sale", -1, None, 2, None, "s0"), ("P1", "sale", -1, None, 10, None, "s1"),
         ("P1", "void", 1, None, 11, None, "s1")]
CASES["EB-V void-ended, the batch on the way arrives later"] = dict(rbase, now=20,
    sales=[("s0", 2, "unpaid", 10000, "P1", "completed"), ("s1", 10, "unpaid", 10000, "P1", "voided")],
    batches=[(1, None, 0, 0), (2, 5, 14, 5)], moves=rmv_v + [("P1", "restock", 1, 2, 14, 100000, None)],
    bpay=[(1, 10000, 0, "owner", 0), (2, 100000, 14, "company", 14.5)],
    expect=[dict(late=1)], days_late=2.0, gap_fields=[dict(batch_no='2', ordered_on='2026-12-06', due_at='2026-12-13T00:00')])

# D6 hand values for some earlier cases (key = the case name's first word): due_at = O_eff + L (not capped);
# counted_from_time_known = the first payment ahead's time is recorded
D6HAND = {
    'E10': {('gap', 0, 'due_at'): '2026-12-14T00:00', ('gap', 0, 'counted_from_time_known'): 't'},   # paid day 6, entered then
    'P-b': {('gap', 0, 'due_at'): '2026-12-16T23:59', ('gap', 0, 'counted_from_time_known'): 'f'},   # end of 9 Dec + 7
    'P-c': {('gap', 0, 'due_at'): '2026-12-11T06:00', ('gap', 0, 'counted_from_time_known'): None},  # order 4 Dec 06:00 + 7
    "P-a'": {('gap', 0, 'due_at'): '2026-12-11T12:00', ('ops', 'now_due_at'): '2026-12-11T12:00'},   # noon 4 Dec + 7
    'N4': {('gap', 0, 'due_at'): '2026-12-17T00:00', ('ops', 'now_due_at'): '2026-12-17T00:00', ('gap', 0, 'counted_from_time_known'): None},
    'E1': {('gap', 0, 'due_at'): None, ('ops', 'now_due_at'): None, ('gap', 0, 'ended_by'): None},
    # round 2: ended_by, what ended the stretch
    'RB-1': {('gap', 0, 'ended_by'): 'count'}, 'RB-2': {('gap', 0, 'ended_by'): 'count'}, 'RB-3': {('gap', 0, 'ended_by'): 'count'},
    'EB-V': {('gap', 0, 'ended_by'): 'void'}, 'E12': {('gap', 0, 'ended_by'): 'batch'}, 'E5': {('gap', 0, 'ended_by'): 'batch'},
    'E3': {('gap', 0, 'due_at'): '2026-12-13T23:59', ('gap', 0, 'counted_from_time_known'): 'f'},   # no order day; dated day 5, entered day 20: end of 6 Dec
}


def gap_fields(case, gaps, skip=()):
    lines, ok = [], True
    for i, want in enumerate(case.get('gap_fields', [])):
        g = gaps[i] if i < len(gaps) else {}
        for k, v in want.items():
            if k in skip:
                continue
            got = g.get(k) or None
            if k == 'days_late' and got is not None:
                got = float(got)
            if got != v:
                ok = False; lines.append(f"   FAIL gap{i + 1}.{k} {got!r} expected {v!r}")
    return ok, lines


# ── 1. the 22 synthetic cases (+ RB-1..3) ──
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
        ok3, l3 = gap_fields(case, gaps, () if v == 'new' else D6KEYS)
        ok4, l4 = d6_check(N, ops, gaps, D6HAND.get(name.split(' ')[0])) if v == 'new' else (True, [])
        hand[v] = (ok1 and ok2 and ok3 and ok4, l1 + l2 + l3 + l4)
        d = oracle_diff(o, ops, gaps, pesos, () if v == 'new' else D6KEYS) if o else ['no oracle (no stock time)']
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
# hand expectations, from the rules (A = the arrival, the first restock; O = Batch 2's entry time; N = the read; all read back
# from the rows). harness_v4c's 9 flows keep their expectations; D6 adds due (= O_eff + L) and cfk (counted_from_time_known).
FLOWS0 = [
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

D6EXP = {   # the 9 earlier flows: due_at and counted_from_time_known, by the rules
    'AF-1': lambda c: dict(due='2026-11-28T09:00', cfk=None), 'AF-2': lambda c: dict(due='2026-11-28T09:00', cfk=None),
    'OL-1': lambda c: dict(due='2026-11-28T12:00', cfk=None),             # paid at O = noon 21 Nov (step 0)
    'AF-3a': lambda c: dict(due=None, cfk=None), 'AF-3b': lambda c: dict(due=None, cfk=None),   # no order day, paid on pick-up
    'AF-4a': lambda c: dict(due='2026-11-28T09:00', cfk=None),            # paid at O (step 2)
    'AF-4b': lambda c: dict(due='2026-12-02T23:59', cfk='f'),             # end of 25 Nov (step 4) + 7
    'AF-4c': lambda c: dict(due=fmt(eod(mdate(c['A']) - timedelta(days=1)) + 7 * D), cfk='f'),
    'AF-4d': lambda c: dict(due='2026-11-28T09:00', cfk=None),
}
FLOWS = [(n, s, f, (lambda e, d6: (lambda c: dict(e(c['A']), **d6(c))))(e, D6EXP[n.split(' ')[0]]), None) for n, s, f, e in FLOWS0]

# ── fix 3's flows ──
# Batch 2 ordered on 21 Nov and entered then (09:00), 1 piece at P10,000: more than the fund's P9,000
BIG_ORDER = (f"insert into public.stock_batches (id, batch_no, ordered_on, received_on, created_at) values ('{B2}', 2, '2026-11-21', null, '2026-11-21 09:00+08');\n"
             f"insert into public.batch_order_lines (batch_id, product_id, qty, unit_cost_cents, created_at) values ('{B2}', '{P1}', 1, 1000000, '2026-11-21 09:00+08');")
# the owners paid it in full with the order (dated the order day, entered with it)
OWNER_WITH_ORDER = BIG_ORDER + (f"\ninsert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values "
                                f"('{B2}', 1000000, '2026-11-21', 'owner', '2026-11-21 09:00+08');")
INVEST_WITH_ORDER = BIG_ORDER + (f"\ninsert into public.batch_payments (batch_id, amount_cents, paid_on, source, created_at) values "
                                 f"('{B2}', 1000000, '2026-11-21', 'investment', '2026-11-21 09:00+08');")
ITEMS_BIG = f"jsonb_build_array(jsonb_build_object('product_id', '{P1}', 'qty', 1, 'unit_cost_cents', 1000000))"
O28 = O21 + 7 * D                                                        # 28 Nov 09:00: due on the usual 7 days
FLOWS += [
    # D1: the order form with a payment at order today, then Arrived today. The payment is dated the order day = the arrival
    # day and entered with the order: step 0, at O (before the arrival): paid ahead. T = 15 Nov 10:00; the fund holds 0
    # before the capital of 20 Nov 10:00 -> money from 22 Nov 10:00 to 27 Nov 10:00 (tau before 20 Nov 10:00), then late to
    # the arrival; money enough 20 Nov 10:00, days late = O - 20 Nov 10:00; the clock counts from the order (no counted_from)
    ("D1-SD order and payment today, Arrived the same day (step 0: paid ahead at the order)", "",
     [f"select public.order_batch(jsonb_build_object('items', {ITEMS}, 'payment', {REST}))",
      f"select public.arrive_batch({B2ID}, jsonb_build_object('received_on', public.manila_today()))"],
     lambda c: dict(money=(T27 - T22) / D, late=(c['A'] - T27) / D, days_late=round((c['O'] - C20) / D, 1), counted_from=None, known='t',
                    me='2026-11-20T10:00', due=fmt(c['O'] + 7 * D), cfk=None), None),
    # D3-a: on the way; the owners' P10,000 (entered with the order, 21 Nov 09:00) re-dated to today: its moment is the end
    # of today (step 4), after the run. Company due = 10,000 - 10,000 = 0: no money test. Open: late to 28 Nov 09:00,
    # then supplier to now; days late 6.0; expected = now (the usual delivery has passed); due 28 Nov 09:00
    ("D3-a owner payment re-dated to today (update_batch_payment), batch on the way", OWNER_WITH_ORDER,
     [f"select public.update_batch_payment({PAYID}, jsonb_build_object('amount_cents', 1000000, 'source', 'owner', 'paid_on', public.manila_today()::text))"],
     lambda c: dict(late=(O28 - T22) / D, supplier=(c['N'] - O28) / D, days_late=6.0, counted_from=None, known='t', me=None,
                    open=True, due='2026-11-28T09:00', cfk=None, expected=fmt(c['N'])), None),
    # D3-b: order_batch dated 21 Nov entered today (no payment; O = noon 21 Nov, time not known), Arrived today, then an
    # investment payment of the full P10,000 dated the order day, entered later (step 2: at O). Company due 0: late to 28 Nov
    # 12:00, supplier to the arrival; days late = noon 21 Nov - 10:00 15 Nov = 6.1
    ("D3-b investment payment dated the order day, entered after the arrival", "",
     [f"select public.order_batch(jsonb_build_object('ordered_on', date '2026-11-21', 'items', {ITEMS_BIG}))",
      f"select public.arrive_batch({B2ID}, jsonb_build_object('received_on', public.manila_today()))",
      f"select public.add_batch_payment({B2ID}, jsonb_build_object('amount_cents', 1000000, 'source', 'investment', 'paid_on', '2026-11-21'))"],
     lambda c: dict(late=(NOON21 + 7 * D - T22) / D, supplier=(c['A'] - NOON21 - 7 * D) / D, days_late=6.1, counted_from=None, known='f',
                    me=None, due='2026-11-28T12:00', cfk=None), None),
    # D3-c (round 2): as D3-a, with an investment payment: entered with the order (21 Nov 09:00), re-dated to today, so it
    # counts at the end of today (step 4), after the run. D3: company due = 10,000 - 10,000 entered = 0, no money test. The
    # previous SQL counts only payments whose moment has come: due 10,000 > the fund's 9,000, waiting for money
    ("D3-c investment payment re-dated to today (update_batch_payment), batch on the way", INVEST_WITH_ORDER,
     [f"select public.update_batch_payment({PAYID}, jsonb_build_object('amount_cents', 1000000, 'source', 'investment', 'paid_on', public.manila_today()::text))"],
     lambda c: dict(late=(O28 - T22) / D, supplier=(c['N'] - O28) / D, days_late=6.0, counted_from=None, known='t', me=None,
                    open=True, due='2026-11-28T09:00', cfk=None, expected=fmt(c['N'])), None),
    # D5: Arrived (no payment), then "Put back on the way" (undo_batch_arrival re-enters the order line with the restock
    # time). On the way again; the P10,000 is due on pick-up and the fund holds P9,000: waiting for money to 28 Nov 09:00,
    # then supplier. Read (a) now and (b) replayed at 29 Nov 12:00, before the line's new entry time: the same split
    # (the previous SQL read the order as fees only there: no money due, all ordered late)
    ("D5-a Arrived, then put back on the way (read now)", BIG_ORDER,
     [f"select public.arrive_batch({B2ID}, jsonb_build_object('received_on', public.manila_today()))",
      f"select public.undo_batch_arrival({B2ID})"],
     lambda c: dict(money=(O28 - T22) / D, supplier=(c['N'] - O28) / D, days_late=6.0, counted_from=None, known='t', me=None,
                    open=True, due='2026-11-28T09:00', cfk=None, expected=fmt(c['N'])),
     at('2026-11-29 12:00')),
]


def hand_flow(exp, ops, gaps, d6=True):
    # days rounded as Postgres does (half away from zero: 1.125 -> 1.13)
    lines, ok = [], True
    if len(gaps) != 1:
        return False, [f"FAIL {len(gaps)} gaps rows, expected 1"]
    g = gaps[0]
    for c in CAUSES:
        if abs((num(g[c + '_days']) or 0) - hround(exp.get(c, 0), 2)) > 0.0051:
            ok = False; lines.append(f"FAIL {c}_days {g[c + '_days']} expected {exp.get(c, 0):.4f}")
        if abs((num(ops['empty_%s_days' % c]) or 0) - hround(exp.get(c, 0), 2)) > 0.0051:
            ok = False; lines.append(f"FAIL ops empty_{c}_days {ops['empty_%s_days' % c]} expected {exp.get(c, 0):.4f}")
    if num(g['days_late']) != exp['days_late']:
        ok = False; lines.append(f"FAIL days_late {g['days_late']} expected {exp['days_late']}")
    if (g['counted_from'] or None) != exp['counted_from']:
        ok = False; lines.append(f"FAIL counted_from {g['counted_from']!r} expected {exp['counted_from']!r}")
    if (g['order_time_known'] or None) != exp['known']:
        ok = False; lines.append(f"FAIL order_time_known {g['order_time_known']!r} expected {exp['known']!r}")
    if (g['money_enough_at'] or None) != exp['me']:
        ok = False; lines.append(f"FAIL money_enough_at {g['money_enough_at']!r} expected {exp['me']!r}")
    op = 't' if exp.get('open') else 'f'
    if num(g['batch_no']) != exp.get('batch', 2) or g['is_open'] != op or ops['empty_now'] != op:
        ok = False; lines.append(f"FAIL batch {g['batch_no']} open {g['is_open']} empty_now {ops['empty_now']}")
    if 'ordered' in exp and (g['ordered_on'] or None) != exp['ordered']:
        ok = False; lines.append(f"FAIL ordered_on {g['ordered_on']!r}")
    if exp.get('open'):
        if num(ops['now_batch_no']) != exp.get('batch', 2) or (ops['expected_arrival'] or None) != exp.get('expected') \
                or (g['expected_arrival'] or None) != exp.get('expected'):
            ok = False; lines.append(f"FAIL now_batch_no {ops['now_batch_no']} expected_arrival {ops['expected_arrival']} / {g['expected_arrival']} expected {exp.get('expected')}")
    if d6:
        if 'due' in exp and (g.get('due_at') or None) != exp['due']:
            ok = False; lines.append(f"FAIL due_at {g.get('due_at')!r} expected {exp['due']!r}")
        if 'cfk' in exp and (g.get('counted_from_time_known') or None) != exp['cfk']:
            ok = False; lines.append(f"FAIL counted_from_time_known {g.get('counted_from_time_known')!r} expected {exp['cfk']!r}")
        if exp.get('open') and (ops.get('now_due_at') or None) != exp.get('due'):
            ok = False; lines.append(f"FAIL now_due_at {ops.get('now_due_at')!r} expected {exp.get('due')!r}")
    return ok, lines


def conv(r):
    o = {}
    for k, v in r.items():
        if v == '': o[k] = None
        elif v in ('t', 'f'): o[k] = v == 't'
        else:
            try: o[k] = float(v) if ('.' in v or k.endswith('_days') or k in ('days_late', 'lead_days')) else int(v)
            except ValueError: o[k] = v
    return o


flows = [f for f in FLOWS if not only or f[0].startswith(only)]
if flows:
    subprocess.run(["su", "postgres", "-c", "dropdb --if-exists esc_fix3 && createdb -T esc_audit esc_fix3"], check=True, capture_output=True)
for name, setup, forms, expf, replay in flows:
    psql('esc_fix3', RESET % setup)
    for f in forms:                                   # each form in a transaction of its own, as the app does
        psql('esc_fix3', "begin;\n" + AUTH + f + " \\g /dev/null\ncommit;\n")
    info = psql('esc_fix3', f"select extract(epoch from (select min(created_at) from public.stock_movements where batch_id = {B2ID} and kind = 'restock')) as a, "
                            f"extract(epoch from (select created_at from public.stock_batches where batch_no = 2)) as o, "
                            f"extract(epoch from clock_timestamp()) as c, (select string_agg(paid_on::text || ' ' || source || ' entered ' || to_char(created_at at time zone 'Asia/Manila', 'DD Mon HH24:MI:SS.MS'), '; ') from public.batch_payments where batch_id = {B2ID}) as pays;")
    row = list(csv.DictReader(io.StringIO(info)))[0]
    A = float(row['a']) if row['a'] else None
    Ob, C = float(row['o']), float(row['c'])
    Nreal = C + 3600 if mdate(C + 3600) == mdate(C) else eod(mdate(C)) - 60   # an hour after the forms, same Manila day
    for label, N in [('', Nreal)] + ([(' -> D5-b replay at 29 Nov 12:00', replay)] if replay else []):
        today = mdate(N)
        now_lit = f"to_timestamp({N!r})"
        text = psql('esc_fix3', "begin;\n" + AUTH + "\n".join(read_block(now_lit, today, 'month', 0)) + "\nrollback;\n")
        res = parse(text)
        o, raw, pesos = run_oracle(res, N, today, 'month', 0)
        exp = expf(dict(A=A, O=Ob, N=N))
        hand, orc = {}, {}
        for v in ('new', 'old'):
            ops, gaps = res[v + 'OPS'][0], res[v + 'GAPS']
            h_ok, h_lines = hand_flow(exp, ops, gaps, d6=(v == 'new'))
            if v == 'new':
                ok4, l4 = d6_check(N, ops, gaps)
                h_ok, h_lines = h_ok and ok4, h_lines + l4
            hand[v] = (h_ok, h_lines)
            d = oracle_diff(o, ops, gaps, pesos, () if v == 'new' else D6KEYS)
            orc[v] = (not d, d)
        g = res['newGAPS'][0] if res['newGAPS'] else {}
        sl = [f"   arrival {fmt(A) if A else 'none (on the way)'}, B2 entered {fmt(Ob)}, payments: {row['pays']}; read at {fmt(N)}",
              "   expected (rules): " + ", ".join(f"{k} {v:.4f}" if isinstance(v, float) else f"{k} {v}" for k, v in exp.items()),
              f"   new SQL gap: {g.get('started_at')} -> {g.get('ended_at') or 'open'} batch {g.get('batch_no')} ordered {g.get('ordered_on') or '-'} "
              f"counted_from {g.get('counted_from') or '-'} ({g.get('counted_from_time_known') or '-'}) known {g.get('order_time_known') or '-'} T {g.get('latest_on_time')} "
              f"money {g.get('money_enough_at') or '-'} late {g.get('days_late') or '-'} d due {g.get('due_at') or '-'} exp {g.get('expected_arrival') or '-'} run {g.get('run_at')} | "
              f"{g.get('days')} d: " + ", ".join(f"{c} {g.get(c + '_days')}" for c in CAUSES if num(g.get(c + '_days')))]
        go = res['oldGAPS'][0] if res['oldGAPS'] else {}
        sl.append(f"   old SQL gap: batch {go.get('batch_no')} counted_from {go.get('counted_from') or '-'} late {go.get('days_late') or '-'} d | {go.get('days')} d: "
                  + ", ".join(f"{c} {go.get(c + '_days')}" for c in CAUSES if num(go.get(c + '_days'))))
        report(name + label, hand, orc, sl)
        if dump:
            os.makedirs(dump, exist_ok=True)
            tag = name.split(' ')[0] + ('-replay' if label else '')
            json.dump(dict(ops=[conv(res['newOPS'][0])], gaps=[conv(x) for x in res['newGAPS']]), open(os.path.join(dump, tag + '.json'), 'w'))
if flows:
    subprocess.run(["su", "postgres", "-c", "dropdb --if-exists esc_fix3"], check=True, capture_output=True)

print("\nSUMMARY (hand + oracle)")
for name, n_ok, o_ok in SUMMARY:
    print(f"  new {'pass' if n_ok else 'FAIL'} | old {'pass' if o_ok else 'FAIL'}  {name}")
print(f"new SQL: {sum(1 for x in SUMMARY if x[1])} of {len(SUMMARY)} pass; old SQL: {sum(1 for x in SUMMARY if x[2])} of {len(SUMMARY)} pass")
