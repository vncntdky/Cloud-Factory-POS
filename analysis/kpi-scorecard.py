#!/usr/bin/env python3
"""The KPI scorecard the app should add (consultant v2, section F), applied to Cloud Factory (6 Dec 2026).

The owner asked: "Can you add this new Consultant v2 together with the new KPI he learned on the app", then "Consult
the consultant on what he needs to add."

Every number in analysis/kpi-scorecard.md comes from this script:  python3 analysis/kpi-scorecard.py
Standard library only, offline, data embedded. Amounts are centavos in the data (100 = P1), pesos in the output.

Data: read live, read-only, on Mon 7 Dec 2026 at 06:21-06:24 Manila (the database's today is 7 Dec; nothing was
entered after Sun 6 Dec 12:07, so "Dec to date" = 1-6 Dec):
- plain selects on sales, sale_items, sale_payments, stock_movements, batch_matches(), batch_money(), stock_batches,
  batch_order_lines, batch_payments, expenses, fund_releases, capital_contributions, fund_set_asides;
- finance_report(d, d) for 12 days, as the owner inside begin ... rollback (only numeric fields kept);
- period_report and opportunity_report (Month this / last / 2 back, Week 1-4 back) and risk_report, as the owner,
  rolled back;
- collection_stats_at at the end of 6 days (plain select; it returns no names).

Privacy: no buyer or staff names. Sales are summed by day; later payments by (sale day, payment day). Expense notes
are left out.

Rules (docs/finance-guide.md, supabase/migrations/20261126000000_batch_orders.sql finance_totals / finance_derive):
- profit is accrual: net sales - landed cost of the pieces sold (first in, first out) - expenses - percentage tax;
- landed cost a piece = unit cost + the batch's restocking fees / pieces received;
- a batch's cost counts from its order day, moves onto the shelf on its arrival day; company-fund payments leave cash
  on the day paid; payments with the owner's money are owner capital.
"""
from datetime import date, timedelta
from fractions import Fraction as F

P = 100            # centavos per peso
TAX_BP = 0         # settings.tax_rate_bp (0% now)
WACC_MONTH = F(3, 100)   # MEMORY.md: cost of money 3% a month (assumption, the owners' opportunity cost)


def peso(c, dp=0):
    v = float(c) / P
    s = f"{abs(v):,.{dp}f}"
    return ("-" if v < 0 else "") + "P" + s


def d(iso):
    return date.fromisoformat(iso)


def iso(x):
    return x.isoformat()


def pg_round(x):
    """Postgres round(numeric): half away from zero."""
    x = F(x)
    sign = -1 if x < 0 else 1
    a = abs(x)
    w = a.numerator // a.denominator
    return sign * (w + (1 if a - w >= F(1, 2) else 0))


# =====================================================================================================================
# 1. RECORDS (live, read-only, 7 Dec 2026 06:21 Manila)
# =====================================================================================================================
# Completed sales by business day: (day, sales, before discount, discount, net, paid at the till, pieces, net on credit)
# "paid at the till" = total - balance now - later payments (finance_totals' receipts rule). One voided sale (22 Nov)
# had a P0 total and changes nothing.
DAYS = [
    ("2026-10-27", 6, 256000, 0, 256000, 0, 8, 256000), ("2026-10-28", 5, 192000, 0, 192000, 64000, 6, 128000),
    ("2026-10-29", 3, 128000, 0, 128000, 64000, 4, 64000), ("2026-10-30", 5, 160000, 0, 160000, 96000, 5, 64000),
    ("2026-10-31", 1, 32000, 0, 32000, 0, 1, 32000), ("2026-11-03", 2, 128000, 0, 128000, 32000, 4, 96000),
    ("2026-11-04", 1, 32000, 0, 32000, 0, 1, 32000), ("2026-11-06", 1, 32000, 0, 32000, 32000, 1, 0),
    ("2026-11-10", 7, 272000, 0, 272000, 34000, 8, 238000), ("2026-11-13", 5, 170000, 0, 170000, 68000, 5, 102000),
    ("2026-11-14", 1, 34000, 0, 34000, 0, 1, 34000), ("2026-11-15", 1, 68000, 0, 68000, 0, 2, 68000),
    ("2026-11-16", 2, 68000, 0, 68000, 34000, 2, 34000), ("2026-11-17", 5, 170000, 0, 170000, 34000, 5, 136000),
    ("2026-11-19", 2, 68000, 0, 68000, 34000, 2, 34000), ("2026-11-20", 1, 34000, 0, 34000, 34000, 1, 0),
    ("2026-11-22", 1, 68000, 0, 68000, 0, 2, 68000), ("2026-11-25", 1, 34000, 0, 34000, 0, 1, 34000),
    ("2026-11-26", 1, 34000, 0, 34000, 0, 1, 34000), ("2026-11-29", 13, 721000, 0, 721000, 69000, 21, 652000),
    ("2026-11-30", 5, 343000, 0, 343000, 136000, 10, 207000), ("2026-12-02", 4, 170000, 0, 170000, 0, 5, 170000),
    ("2026-12-04", 1, 34000, 0, 34000, 0, 1, 34000),
]
# Later payments on credit sales: (sale day, payment day, amount)
LATER = [
    ("2026-10-27", "2026-11-03", 32000), ("2026-10-27", "2026-11-04", 50000), ("2026-10-28", "2026-11-04", 64000),
    ("2026-10-30", "2026-11-04", 32000), ("2026-10-27", "2026-11-05", 14000), ("2026-10-29", "2026-11-05", 32000),
    ("2026-10-27", "2026-11-06", 32000), ("2026-10-28", "2026-11-06", 32000), ("2026-10-30", "2026-11-08", 32000),
    ("2026-10-27", "2026-11-09", 128000), ("2026-10-28", "2026-11-09", 32000), ("2026-10-29", "2026-11-09", 32000),
    ("2026-10-31", "2026-11-09", 32000), ("2026-11-03", "2026-11-10", 32000), ("2026-11-04", "2026-11-12", 32000),
    ("2026-11-03", "2026-11-17", 40000), ("2026-11-17", "2026-11-17", 34000), ("2026-11-10", "2026-11-18", 34000),
    ("2026-11-10", "2026-11-19", 136000), ("2026-11-15", "2026-11-19", 68000), ("2026-11-14", "2026-11-20", 34000),
    ("2026-11-13", "2026-11-21", 34000), ("2026-11-16", "2026-11-21", 34000), ("2026-11-13", "2026-11-22", 34000),
    ("2026-11-10", "2026-11-23", 30000), ("2026-11-17", "2026-11-23", 34000), ("2026-11-03", "2026-11-24", 24000),
    ("2026-11-13", "2026-11-24", 34000), ("2026-11-17", "2026-11-24", 34000), ("2026-11-17", "2026-11-26", 34000),
    ("2026-11-10", "2026-11-28", 4000), ("2026-11-19", "2026-11-28", 34000), ("2026-11-26", "2026-11-28", 34000),
    ("2026-11-29", "2026-11-30", 34000), ("2026-11-10", "2026-12-01", 34000), ("2026-11-22", "2026-12-01", 34000),
    ("2026-11-29", "2026-12-02", 69000), ("2026-11-22", "2026-12-04", 34000), ("2026-11-29", "2026-12-04", 68000),
    ("2026-11-29", "2026-12-06", 60000),
]
# Stock that came in (stock_movements opening / restock, delta > 0): ref -> (batch, pieces, unit cost, day)
ARR = {r: (1, 3, 16000, "2026-10-27") for r in range(1, 11)}
ARR.update({r: (2, 3, 16500, "2026-11-09") for r in range(11, 20)})
ARR[20] = (2, 3, 16500, "2026-11-10")
ARR.update({r: (3, 3, 16500, "2026-11-28") for r in list(range(21, 25)) + list(range(26, 32))})
ARR[25] = (3, 10, 20000, "2026-11-28")
# Pieces sold matched first in, first out (batch_matches): (arrival ref, day sold, pieces)
MATCHES = [
    (4, "2026-10-27", 1), (6, "2026-10-27", 1), (7, "2026-10-27", 1), (8, "2026-10-27", 2), (9, "2026-10-27", 2),
    (10, "2026-10-27", 1), (1, "2026-10-28", 1), (3, "2026-10-28", 1), (4, "2026-10-28", 1), (6, "2026-10-28", 1),
    (10, "2026-10-28", 2), (2, "2026-10-29", 1), (3, "2026-10-29", 1), (4, "2026-10-29", 1), (5, "2026-10-29", 1),
    (1, "2026-10-30", 1), (3, "2026-10-30", 1), (6, "2026-10-30", 1), (7, "2026-10-30", 1), (8, "2026-10-30", 1),
    (9, "2026-10-31", 1), (2, "2026-11-03", 1), (5, "2026-11-03", 2), (7, "2026-11-03", 1), (1, "2026-11-04", 1),
    (2, "2026-11-06", 1), (11, "2026-11-10", 1), (13, "2026-11-10", 1), (14, "2026-11-10", 2), (18, "2026-11-10", 1),
    (19, "2026-11-10", 2), (20, "2026-11-10", 1), (11, "2026-11-13", 1), (13, "2026-11-13", 1), (14, "2026-11-13", 1),
    (17, "2026-11-13", 1), (18, "2026-11-13", 1), (16, "2026-11-14", 1), (12, "2026-11-15", 1), (15, "2026-11-15", 1),
    (13, "2026-11-16", 1), (19, "2026-11-16", 1), (12, "2026-11-17", 1), (15, "2026-11-17", 2), (16, "2026-11-17", 1),
    (17, "2026-11-17", 1), (17, "2026-11-19", 1), (20, "2026-11-19", 1), (18, "2026-11-20", 1), (11, "2026-11-22", 1),
    (16, "2026-11-22", 1), (12, "2026-11-25", 1), (20, "2026-11-26", 1), (21, "2026-11-29", 1), (22, "2026-11-29", 2),
    (23, "2026-11-29", 1), (24, "2026-11-29", 3), (25, "2026-11-29", 7), (27, "2026-11-29", 1), (28, "2026-11-29", 1),
    (29, "2026-11-29", 2), (30, "2026-11-29", 1), (31, "2026-11-29", 2), (21, "2026-11-30", 1), (23, "2026-11-30", 1),
    (25, "2026-11-30", 3), (26, "2026-11-30", 1), (27, "2026-11-30", 1), (29, "2026-11-30", 1), (30, "2026-11-30", 2),
    (21, "2026-12-02", 1), (22, "2026-12-02", 1), (27, "2026-12-02", 1), (28, "2026-12-02", 1), (31, "2026-12-02", 1),
    (26, "2026-12-04", 1),
]
# Batches (batch_money): restocking fees, cost in full (goods + fees), order day, arrival day. Batch 4 is on the way:
# its cost is its order lines (10 devices x P190 + 50 pods x P145) + P364 shipping.
BATCHES = {
    1: dict(fees=23900, cost=503900, ordered="2026-10-27", arrived="2026-10-27"),
    2: dict(fees=24400, cost=519400, ordered="2026-11-09", arrived="2026-11-09"),
    3: dict(fees=26400, cost=721400, ordered="2026-11-21", arrived="2026-11-28"),
    4: dict(fees=36400, cost=951400, ordered="2026-12-01", arrived=None),
}
B4_LINES = [(10, 19000)] + [(5, 14500)] * 10
assert sum(q * c for q, c in B4_LINES) + BATCHES[4]["fees"] == BATCHES[4]["cost"]
for b in (1, 2, 3):
    assert sum(q * c for (bb, q, c, _) in ARR.values() if bb == b) + BATCHES[b]["fees"] == BATCHES[b]["cost"]
# Supplier payments: (batch, day, amount, whose money)
BPAY = [(1, "2026-10-27", 503900, "owner"), (2, "2026-11-09", 519400, "company"),
        (3, "2026-11-28", 721400, "company"), (4, "2026-12-02", 30000, "company")]
EXPENSES = [("2026-11-09", "other", 64000), ("2026-11-24", "utilities", 10000)]   # (day, category, amount); no 'tax'
RELEASES = [("2026-11-25", 423200)]      # fund_releases (owner P2,821.33 : manager P1,410.67)
CAPITAL = []                             # capital_contributions: none
COUNT_DIFFS = []                         # stock_movements of kind count / waste: none
FIRST_DAY = "2026-10-27"
TODAY = "2026-12-06"                     # last day with records (the database's today is 7 Dec, nothing entered yet)

# =====================================================================================================================
# 2. WHAT THE APP RETURNED (live, as the owner, rolled back)
# =====================================================================================================================
_K = ("net", "cogs", "opex", "count_diffs", "tax", "tax_paid", "net_profit", "collected", "paid_company",
      "paid_owner", "paid_investment", "loose_goods", "cash", "receivables", "inventory", "on_the_way",
      "suppliers_owed", "suppliers_ahead", "tax_payable", "distributions", "capital_cash", "retained")
_Z = dict.fromkeys(_K, 0)


def _f(**kw):
    return {**_Z, **kw}


# finance_report(day, day) -> 'end' (running totals at the end of that day)
FIN = {
    "2026-09-30": _f(), "2026-10-26": _f(),
    "2026-10-30": _f(net=736000, cogs=386323, net_profit=349677, collected=224000, paid_owner=503900, cash=224000,
                     receivables=512000, inventory=117577, retained=349677),
    "2026-10-31": _f(net=768000, cogs=403120, net_profit=364880, collected=224000, paid_owner=503900, cash=224000,
                     receivables=544000, inventory=100780, retained=364880),
    "2026-11-06": _f(net=960000, cogs=503900, net_profit=456100, collected=576000, paid_owner=503900, cash=576000,
                     receivables=384000, inventory=0, retained=456100),
    "2026-11-08": _f(net=960000, cogs=503900, net_profit=456100, collected=608000, paid_owner=503900, cash=608000,
                     receivables=352000, inventory=0, retained=456100),
    "2026-11-15": _f(net=1504000, cogs=780913, opex=64000, net_profit=659087, collected=998000, paid_company=519400,
                     paid_owner=503900, cash=414600, receivables=506000, inventory=242387, retained=659087),
    "2026-11-22": _f(net=1912000, cogs=988673, opex=64000, net_profit=859327, collected=1582000, paid_company=519400,
                     paid_owner=503900, cash=998600, receivables=330000, inventory=34627, on_the_way=721400,
                     suppliers_owed=721400, retained=859327),
    "2026-11-29": _f(net=2701000, cogs=1408160, opex=74000, net_profit=1218840, collected=1913000,
                     paid_company=1240800, paid_owner=503900, cash=175000, receivables=788000, inventory=336540,
                     distributions=423200, retained=795640),
    "2026-11-30": _f(net=3044000, cogs=1590260, opex=74000, net_profit=1379740, collected=2083000,
                     paid_company=1240800, paid_owner=503900, cash=345000, receivables=961000, inventory=154440,
                     distributions=423200, retained=956540),
    "2026-12-06": _f(net=3248000, cogs=1693220, opex=74000, net_profit=1480780, collected=2382000,
                     paid_company=1270800, paid_owner=503900, cash=614000, receivables=866000, inventory=51480,
                     on_the_way=951400, suppliers_owed=921400, distributions=423200, retained=1057580),
}
FIN["2026-12-07"] = dict(FIN["2026-12-06"])  # nothing entered on 7 Dec yet: same totals
# finance_report -> 'now' (7 Dec 06:2x)
NOW = dict(cash=614000, retained=1057580, tax_reserve=0, supplier_reserve=921400, inventory_reserve=98600,
           spare_cash=-406000, safe_to_distribute=0)

# period_report (Scorecard): cur net / cogs / net profit, margin %, cash bridge (in, stock, costs, payouts), days
PR = {
    "Oct":        dict(net=768000, cogs=403120, np=364880, margin=47.5, cin=224000, stock=0, costs=0, payouts=0, days=5),
    "Nov":        dict(net=2276000, cogs=1187140, np=1014860, margin=47.8, cin=1859000, stock=1240800, costs=74000,
                       payouts=423200, days=30, net_pct=-51, margin_pts=0.3),
    "Dec 1-7":    dict(net=204000, cogs=102960, np=101040, margin=49.5, cin=299000, stock=30000, costs=0, payouts=0,
                       days=7, net_pct=-62, margin_pts=1.7),
    "9-15 Nov":   dict(net=544000, cogs=277013, np=202987, margin=49.1, cin=390000, stock=519400, costs=64000,
                       payouts=0, days=7, net_pct=183, margin_pts=1.6),
    "16-22 Nov":  dict(net=408000, cogs=207760, np=200240, margin=49.1, cin=584000, stock=0, costs=0, payouts=0,
                       days=7, net_pct=-25, margin_pts=0.0),
    "23-29 Nov":  dict(net=789000, cogs=419487, np=359513, margin=46.8, cin=331000, stock=721400, costs=10000,
                       payouts=423200, days=7, net_pct=93, margin_pts=-2.2),
    "30 Nov-6 Dec": dict(net=547000, cogs=285060, np=261940, margin=47.9, cin=469000, stock=30000, costs=0,
                         payouts=0, days=7, net_pct=-31, margin_pts=1.1),
}
# opportunity_report -> lost: profit lost to empty shelves ("about", the Scorecard's headline) and "up to"
OPP = {"Oct": (0, 49358), "Nov": (266964, 1472359), "Dec 1-7": (0, 441561), "9-15 Nov": (36270, 49628),
       "16-22 Nov": (0, 186913), "23-29 Nov": (105827, 431915), "30 Nov-6 Dec": (0, 404856)}
# collection_stats_at(end of day): owed, owed in days of sales, usual days to collect, status (Risk -> Credit)
COLL = {
    "2026-10-31": dict(owed=544000, days=3.54, usual=7, status="green"),
    "2026-11-15": dict(owed=506000, days=6.73, usual=9, status="green"),
    "2026-11-22": dict(owed=330000, days=4.66, usual=9, status="green"),
    "2026-11-29": dict(owed=788000, days=12.03, usual=9, status="amber"),
    "2026-11-30": dict(owed=961000, days=12.67, usual=9, status="amber"),
    "2026-12-06": dict(owed=866000, days=11.35, usual=9, status="amber"),
}
# risk_report() 7 Dec 06:23: credit now
RISK_CREDIT = dict(owed=866000, owed_sales=17, days_of_sales=11.35, usual_days=9, late_after=12, very_late_after=21,
                   late_cents=0, very_late_cents=0, oldest_days=12, credit_share_30d=0.8064, paid_count=39)

# =====================================================================================================================
# 3. REBUILD FINANCE FROM THE RECORDS (finance_totals + finance_derive) AND CHECK IT
# =====================================================================================================================
PIECES_IN = {b: sum(q for (bb, q, _, _) in ARR.values() if bb == b) for b in BATCHES}
FEE_PP = {b: (F(v["fees"], PIECES_IN[b]) if PIECES_IN[b] else None) for b, v in BATCHES.items()}


def totals(to):
    """Running totals at the end of day `to` (centavos), as finance_derive(finance_totals(to))."""
    net = sum(x[4] for x in DAYS if x[0] <= to)
    till = sum(x[5] for x in DAYS if x[0] <= to)
    later = sum(a for _, pd, a in LATER if pd <= to)
    collected = till + later
    cogs = pg_round(sum((F(ARR[r][2]) + (FEE_PP[ARR[r][0]] or 0)) * n for r, sd, n in MATCHES if sd <= to))
    diffs = sum(x for _, x in COUNT_DIFFS if _ <= to)
    opex = sum(a for dd, c, a in EXPENSES if dd <= to and c != "tax")
    tax_paid = sum(a for dd, c, a in EXPENSES if dd <= to and c == "tax")
    tax = pg_round(F(net * TAX_BP, 10000))
    ordered = sum(b["cost"] for b in BATCHES.values() if b["ordered"] <= to)
    arrived = sum(b["cost"] for b in BATCHES.values() if b["arrived"] and b["arrived"] <= to)
    paid = {s: sum(a for _, dd, a, src in BPAY if dd <= to and src == s) for s in ("company", "owner", "investment")}
    owe = [(b["cost"] if b["ordered"] <= to else 0) - sum(a for n, dd, a, _ in BPAY if n == k and dd <= to)
           for k, b in BATCHES.items()]
    loose = 0                     # no stock outside batches
    cap = sum(a for dd, a in CAPITAL if dd <= to)
    dist = sum(a for dd, a in RELEASES if dd <= to)
    np_ = net - cogs + diffs - opex - tax
    return dict(net=net, cogs=cogs, opex=opex, count_diffs=diffs, tax=tax, tax_paid=tax_paid, net_profit=np_,
                collected=collected, paid_company=paid["company"], paid_owner=paid["owner"],
                paid_investment=paid["investment"], loose_goods=loose,
                cash=cap + collected - paid["company"] - loose - opex - tax_paid - dist,
                receivables=net - collected, inventory=arrived + loose - cogs + diffs, on_the_way=ordered - arrived,
                suppliers_owed=sum(max(0, o) for o in owe), suppliers_ahead=sum(max(0, -o) for o in owe),
                tax_payable=tax - tax_paid, distributions=dist, capital_cash=cap, retained=np_ - dist)


CHECKS = 0
for day_, fin in FIN.items():
    t = totals(day_)
    for k in _K:   # every field, including the seven the brief names: net sales, cost of goods, operating profit
        assert t[k] == fin[k], (day_, k, t[k], fin[k])   # (below), net profit, cash, receivables, inventory
        CHECKS += 1
    assert t["net"] - t["cogs"] + t["count_diffs"] - t["opex"] == fin["net"] - fin["cogs"] + fin["count_diffs"] - fin["opex"]
    CHECKS += 1
# Balance identity (finance-guide): cash + receivables + inventory + on the way + paid ahead
#   = tax payable + owed to suppliers + owner capital + profit kept
for day_ in FIN:
    t = totals(day_)
    capital = t["capital_cash"] + t["paid_owner"] + t["paid_investment"]
    assert t["cash"] + t["receivables"] + t["inventory"] + t["on_the_way"] + t["suppliers_ahead"] == \
        t["tax_payable"] + t["suppliers_owed"] + capital + t["retained"], day_
    CHECKS += 1
# Today's payout limit (finance_now)
t = totals(TODAY)
spare = t["cash"] - max(0, t["tax_payable"]) - t["suppliers_owed"] - NOW["inventory_reserve"]
assert spare == NOW["spare_cash"] and max(0, min(t["retained"], spare)) == NOW["safe_to_distribute"]
CHECKS += 2

# =====================================================================================================================
# 4. PERIODS
# =====================================================================================================================
MONTHS = [("Oct", "2026-10-01", "2026-10-31"), ("Nov", "2026-11-01", "2026-11-30"), ("Dec 1-6", "2026-12-01", TODAY)]
WEEKS = [("9-15 Nov", "2026-11-09", "2026-11-15"), ("16-22 Nov", "2026-11-16", "2026-11-22"),
         ("23-29 Nov", "2026-11-23", "2026-11-29"), ("30 Nov-6 Dec", "2026-11-30", "2026-12-06")]
TO_DATE = ("To date", FIRST_DAY, TODAY)
PR_KEY = {"Dec 1-6": "Dec 1-7"}   # the app's This month ran to 7 Dec 06:2x (same totals, 7 days)


def before(x):
    return iso(d(x) - timedelta(days=1))


def open_days(f, e):
    return max(0, (d(e) - max(d(f), d(FIRST_DAY))).days + 1)


# ---------- KPI A: Cash from running the shop (operating cash flow = free cash flow here: no equipment) ----------
def cash_made(f, e):
    s, t = totals(before(f)), totals(e)
    dd = lambda k: t[k] - s[k]  # noqa: E731
    made = dd("collected") - dd("paid_company") - dd("loose_goods") - dd("opex") - dd("tax_paid")
    # the same from the cash walk: change in cash - owner money put in + payouts
    assert made == dd("cash") - dd("capital_cash") + dd("distributions")
    # profit -> cash: net profit, less more owed by buyers, less more stock (shelf + on the way), plus more owed to the
    # supplier, plus tax still to pay, plus stock the owners paid with their own money
    walk = dict(net_profit=dd("net_profit"), buyers=-dd("receivables"), stock=-(dd("inventory") + dd("on_the_way")),
                supplier=dd("suppliers_owed") - dd("suppliers_ahead"), tax=dd("tax_payable"),
                owners=dd("paid_owner") + dd("paid_investment"))
    assert sum(walk.values()) == made, (f, e, walk, made)
    return made, walk, dd("distributions"), dd("net_profit")


def cash_status(kind, made, payouts):
    """Week: Watch below P0 (usually a pick-up week), never Act now. Month / Quarter: Act now below P0, Watch below the
    payouts, On track at or above both."""
    if kind == "week":
        return "On track" if made >= 0 else "Watch"
    if made < 0:
        return "Act now"
    return "Watch" if made < payouts else "On track"


# ---------- KPI B: Owed in days of sales (DSO) at the period's last day, Risk's formula ----------
def owed_days(e):
    """receivables at the end of e / (net sales of the 30 days to e / least(30, days open to e))."""
    t = totals(e)
    lo = iso(d(e) - timedelta(days=30))           # running total before the 30-day window
    net30 = t["net"] - totals(lo)["net"]
    days30 = min(30, open_days(FIRST_DAY, e))
    per_day = F(net30, days30)
    return F(t["receivables"]) / per_day, per_day, t["receivables"]


def owed_status(x, usual):
    return "On track" if x <= usual else ("Watch" if x <= 14 else "Act now")


RAG = {"green": "On track", "amber": "Watch", "red": "Act now"}
for e, c in COLL.items():
    x, _, owed = owed_days(e)
    assert owed == c["owed"] and round(float(x), 2) == c["days"], (e, float(x), c)
    assert owed_status(x, c["usual"]) == RAG[c["status"]], e
    CHECKS += 3
assert round(float(owed_days(TODAY)[0]), 2) == RISK_CREDIT["days_of_sales"]
CHECKS += 1


# ---------- Already shown, rebuilt for the five to watch ----------
def profit_period(f, e):
    s, t = totals(before(f)), totals(e)
    net = t["net"] - s["net"]
    gp = net - (t["cogs"] - s["cogs"])
    op = gp + (t["count_diffs"] - s["count_diffs"]) - (t["opex"] - s["opex"])
    np_ = t["net_profit"] - s["net_profit"]
    pcs = sum(x[6] for x in DAYS if f <= x[0] <= e)
    credit = sum(x[7] for x in DAYS if f <= x[0] <= e)
    return dict(net=net, gp=gp, op=op, np=np_, pcs=pcs, credit=credit,
                gm=F(gp, net) if net else None, om=F(op, net) if net else None, nm=F(np_, net) if net else None)


# period_report rebuilt from the records (Scorecard numbers): net, cost, net profit, margin, cash bridge
for name, f, e in MONTHS + WEEKS:
    pr = PR[PR_KEY.get(name, name)]
    pp = profit_period(f, e)
    made, walk, payouts, _ = cash_made(f, e)
    s, t = totals(before(f)), totals(e)
    assert (pp["net"], t["cogs"] - s["cogs"], pp["np"]) == (pr["net"], pr["cogs"], pr["np"]), name
    assert round(float(100 * pp["gm"]), 1) == pr["margin"], name
    assert (t["collected"] - s["collected"], t["paid_company"] - s["paid_company"], t["opex"] - s["opex"],
            t["distributions"] - s["distributions"]) == (pr["cin"], pr["stock"], pr["costs"], pr["payouts"]), name
    assert made == pr["cin"] - pr["stock"] - pr["costs"], name
    CHECKS += 5

# Net sales a day against the period before (the Scorecard's Net sales tile), rebuilt
PREV = {"Nov": ("2026-10-01", "2026-10-31"), "9-15 Nov": ("2026-11-02", "2026-11-08"),
        "16-22 Nov": ("2026-11-09", "2026-11-15"), "23-29 Nov": ("2026-11-16", "2026-11-22"),
        "30 Nov-6 Dec": ("2026-11-23", "2026-11-29")}
GROWTH = {}
for name, f, e in MONTHS + WEEKS:
    if name == "Oct":
        continue
    if name == "Dec 1-6":   # the app counted 7 Dec as the 7th day
        pf, pe, days, pdays = "2026-11-01", "2026-11-30", 7, 30
    else:
        pf, pe = PREV[name]
        days, pdays = open_days(f, e), open_days(pf, pe)
    cur = F(profit_period(f, e)["net"], days)
    prv = F(profit_period(pf, pe)["net"], pdays)
    g = pg_round(100 * (cur / prv - 1))
    assert g == PR[PR_KEY.get(name, name)]["net_pct"], (name, g)
    GROWTH[name] = g
    CHECKS += 1
GROWTH_DEC_6DAYS = float(100 * (F(profit_period("2026-12-01", TODAY)["net"], 6) / F(profit_period("2026-11-01", "2026-11-30")["net"], 30) - 1))

# =====================================================================================================================
# 5. THE LIBRARY KPIs THE SHOP DOES NOT NEED NOW: their values, to show why
# =====================================================================================================================
T = totals(TODAY)
NOV = profit_period("2026-11-01", "2026-11-30")
# Current ratio = current assets / current liabilities
cur_assets = T["cash"] + T["receivables"] + T["inventory"] + T["on_the_way"] + T["suppliers_ahead"]
cur_liab = T["suppliers_owed"] + max(0, T["tax_payable"])
current_ratio = F(cur_assets, cur_liab)
cash_ratio = F(T["cash"], cur_liab)          # cash alone against the Batch 4 bill
# Runway: cash / monthly net burn. Every month made money and made cash, so there is no burn.
monthly_cash = {m: cash_made(f, e)[0] for m, f, e in MONTHS}
monthly_profit = {m: profit_period(f, e)["np"] for m, f, e in MONTHS}
burning = any(v < 0 for v in monthly_cash.values()) or any(v < 0 for v in monthly_profit.values())
assert not burning
# Net debt = debt - cash (no loan): net cash
net_debt = 0 - T["cash"]


# ROIC (a month): NOPAT / average operating capital. NOPAT = operating profit x (1 - income tax 0). Operating capital =
# receivables + stock on the shelf + on the way + paid ahead - owed to suppliers - tax payable (+ equipment: none).
def op_capital(day_):
    x = totals(day_)
    return x["receivables"] + x["inventory"] + x["on_the_way"] + x["suppliers_ahead"] - x["suppliers_owed"] - x["tax_payable"]


ic_oct, ic_nov, ic_now = op_capital("2026-10-31"), op_capital("2026-11-30"), op_capital(TODAY)
roic_nov = F(NOV["op"]) / (F(ic_oct + ic_nov, 2))
econ_profit_nov = F(ic_oct + ic_nov, 2) * (roic_nov - WACC_MONTH)


# Days of stock (DIO) and days to pay the supplier (DPO), 30-day basis, and the cash conversion cycle
def cogs30(e):
    return totals(e)["cogs"] - totals(iso(d(e) - timedelta(days=30)))["cogs"]


dio_now = F(T["inventory"]) / (F(cogs30(TODAY), min(30, open_days(FIRST_DAY, TODAY))))
dio_nov = F(totals("2026-11-30")["inventory"]) / F(NOV["net"] - NOV["gp"], 30)
dpo_now = 0   # suppliers are paid on pick-up; the P9,214 owed is for Batch 4, which is not on the shelf yet
ccc_now = owed_days(TODAY)[0] + dio_now - dpo_now
ccc_nov = owed_days("2026-11-30")[0] + dio_nov - 0

# Cash freed if Owed in days of sales came back to the 9-day target
dso_now, sales_a_day, _ = owed_days(TODAY)
freed_at_target = (dso_now - 9) * sales_a_day

# December after the Batch 4 pick-up (balance P9,214), if no other money moves: a what-if on the walk
dec_made = cash_made("2026-12-01", TODAY)[0]
dec_after_pickup = dec_made - T["suppliers_owed"]
dec_buyers_needed = -dec_after_pickup  # buyers must pay this much more in December to keep December at P0 or above


# =====================================================================================================================
# 6. OUTPUT
# =====================================================================================================================
def pct(x, dp=1):
    return "-" if x is None else f"{float(100 * x):.{dp}f}%"


def walk_text(w):
    """The biggest reasons profit and cash differ, in words (largest first)."""
    names = dict(buyers="more owed by buyers", stock="more stock (shelf + on the way)",
                 supplier="owed to the supplier, not paid yet", tax="tax still to pay",
                 owners="stock paid with the owners' money")
    parts = sorted(((k, v) for k, v in w.items() if k != "net_profit" and v != 0), key=lambda kv: -abs(kv[1]))
    return "; ".join(f"{'+' if v > 0 else '-'}{peso(abs(v))} {names[k]}" for k, v in parts) or "none"


if __name__ == "__main__":
    print("KPI SCORECARD (Cloud Factory, data 7 Dec 2026 06:21 Manila; last records 6 Dec)")
    print(f"Checks passed: {CHECKS} (Finance rebuilt to the centavo at {len(FIN)} days, balance identity, payout limit,"
          f" Scorecard periods, Risk's days of sales)\n")

    print("A. CASH FROM RUNNING THE SHOP (free cash flow = operating cash flow: no equipment, no loan)")
    print(f"{'Period':14}{'Cash made':>12}{'Net profit':>12}{'Turned to cash':>16}{'Payouts':>10}  Status    Why profit and cash differ")
    for kind, rows in (("month", MONTHS + [TO_DATE]), ("week", WEEKS)):
        for name, f, e in rows:
            made, walk, payouts, np_ = cash_made(f, e)
            st = cash_status("week" if kind == "week" else "month", made, payouts)
            share = pct(F(made, np_), 0) if np_ > 0 else "-"
            print(f"{name:14}{peso(made):>12}{peso(np_, 2):>12}{share:>16}{peso(payouts):>10}  {st:9} {walk_text(walk)}")
    print(f"  December so far {peso(dec_made)}; after Batch 4's pick-up ({peso(T['suppliers_owed'])}) it would be "
          f"{peso(dec_after_pickup)} unless buyers pay {peso(dec_buyers_needed)} more in December (they owe {peso(T['receivables'])}).")
    nov_made, _, _, nov_np = cash_made("2026-11-01", "2026-11-30")
    print(f"  November: {peso(nov_np - nov_made)} of net profit was not cash yet (the Scorecard sentence's example).\n")

    print("B. OWED IN DAYS OF SALES (DSO) at the period's last day: owed / (net sales of the 30 days to it / open days, max 30)")
    print(f"{'Last day':12}{'Owed':>10}{'Sales a day':>13}{'Days':>7}  Usual  Status")
    for e in ["2026-10-31", "2026-11-30", TODAY, "2026-11-15", "2026-11-22", "2026-11-29"]:
        x, pdy, owed = owed_days(e)
        print(f"{e:12}{peso(owed):>10}{peso(pdy):>13}{float(x):>7.2f}  {COLL[e]['usual']:>5}  {owed_status(x, COLL[e]['usual'])}")
    print(f"  Back to 9 days at today's sales frees about {peso(freed_at_target)} of cash "
          f"({float(dso_now - 9):.2f} days x {peso(sales_a_day)} a day).")
    arr_days = [x for x in DAYS if x[0] in ("2026-11-29", "2026-11-30")]
    a_net, a_credit = sum(x[4] for x in arr_days), sum(x[7] for x in arr_days)
    print(f"  Batch 3's arrival days (29-30 Nov): {peso(a_net)} of sales, {pct(F(a_credit, a_net), 0)} on credit; "
          f"Risk: Late after {RISK_CREDIT['late_after']} days, oldest balance {RISK_CREDIT['oldest_days']} days, "
          f"Late + Very late {peso(RISK_CREDIT['late_cents'] + RISK_CREDIT['very_late_cents'])}, "
          f"{RISK_CREDIT['paid_count']} sales paid in full.\n")

    print("ALREADY SHOWN (five to watch): net sales a day vs the period before, gross margin, operating / net margin,")
    print("profit lost to empty shelves (about / up to)")
    for name, f, e in MONTHS + WEEKS + [TO_DATE]:
        pp = profit_period(f, e)
        lo, hi = OPP.get(PR_KEY.get(name, name), (None, None))
        g = GROWTH.get(name)
        print(f"  {name:14} net {peso(pp['net']):>8}  a day vs before {('%+d%%' % g) if g is not None else 'n/a':>6}  "
              f"gross {pct(pp['gm'])}  operating = net {pct(pp['nm'])}  credit {pct(F(pp['credit'], pp['net']), 0)}"
              + (f"  empty shelves {peso(lo)} (up to {peso(hi)})" if lo is not None else ""))
    print(f"  Dec 1-6 on 6 days: {GROWTH_DEC_6DAYS:+.0f}% a day vs Nov (the app shows {GROWTH['Dec 1-6']:+d}% with 7 Dec counted)\n")

    print("NOT NOW (values that show why)")
    print(f"  EBITDA = operating profit = net profit (no interest, income tax or depreciation); Nov margin {pct(NOV['nm'])}")
    print(f"  Current ratio {float(current_ratio):.2f} ({peso(cur_assets)} / {peso(cur_liab)}; the only bill is Batch 4); "
          f"cash alone covers {pct(cash_ratio, 0)} of it")
    print(f"  Runway: no burn (cash made by month {', '.join(peso(v) for v in monthly_cash.values())}; "
          f"net profit {', '.join(peso(v) for v in monthly_profit.values())})")
    print(f"  Net debt {peso(net_debt)} (net cash); interest coverage: no interest")
    print(f"  ROIC Nov {pct(roic_nov, 0)} a month on {peso(F(ic_oct + ic_nov, 2))} average operating capital vs 3% cost"
          f" of money; economic profit {peso(econ_profit_nov)}; operating capital now {peso(ic_now)}")
    print(f"  Days of stock {float(dio_now):.2f} now ({float(dio_nov):.2f} at 30 Nov); days to pay the supplier 0 (paid on "
          f"pick-up); cash cycle {float(ccc_now):.2f} days now ({float(ccc_nov):.2f} at 30 Nov)")
