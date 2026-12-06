"""Does Cloud Factory need EBITDA? (6 Dec 2026, live data read-only at 20:37 Manila)

EBITDA = net profit + interest + income tax + depreciation and amortisation.
This script rebuilds Finance's profit and loss and cash flow from the shop's own records (embedded below,
no names), checks them against what Finance returned (finance_report run as the owner, then rolled back),
classifies every expense row and batch fee, and works out EBITDA by month and to date.

Standard library only. Run: python3 analysis/ebitda-check.py
Amounts are in centavos (100 = P1), as the database stores them.
"""
from datetime import date, timedelta
from fractions import Fraction

# ───────── Records (live, 6 Dec 2026 20:37 Manila) ─────────
TAX_RATE_BP = 0  # settings.tax_rate_bp: percentage tax on net sales, 0% now

# Stock that came in: (ref, batch, pieces, cost a piece, day). Batch 4 is on the way, so it has none yet.
ARRIVALS = [(r, 1, 3, 16000, "2026-10-27") for r in range(1, 11)] + \
    [(r, 2, 3, 16500, "2026-11-09") for r in range(11, 20)] + [(20, 2, 3, 16500, "2026-11-10")] + \
    [(r, 3, 3, 16500, "2026-11-28") for r in range(21, 25)] + [(25, 3, 10, 20000, "2026-11-28")] + \
    [(r, 3, 3, 16500, "2026-11-28") for r in range(26, 32)]

# Batches: restocking fees by kind, cost in full (goods + fees), order day, arrival day (batch_money()).
BATCHES = {
    1: dict(shipping=23900, tax=0, mooe=0, other=0, cost=503900, ordered="2026-10-27", arrived="2026-10-27"),
    2: dict(shipping=24400, tax=0, mooe=0, other=0, cost=519400, ordered="2026-11-09", arrived="2026-11-09"),
    3: dict(shipping=26400, tax=0, mooe=0, other=0, cost=721400, ordered="2026-11-21", arrived="2026-11-28"),
    4: dict(shipping=36400, tax=0, mooe=0, other=0, cost=951400, ordered="2026-12-01", arrived=None),
}

# Supplier payments: (batch, day, amount, whose money).
PAYMENTS = [(1, "2026-10-27", 503900, "owner"), (2, "2026-11-09", 519400, "company"),
            (3, "2026-11-28", 721400, "company"), (4, "2026-12-02", 30000, "company")]

# Pieces sold matched first in, first out (batch_matches): (arrival ref, day sold, pieces).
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

# Completed sales: (day, before discount, discount, net, still owed, later payments [(day, amount)]). No names.
P = lambda *x: list(x)  # noqa: E731
SALES = [
    ("2026-10-27", 32000, 0, 32000, 0, P(("2026-11-03", 32000))), ("2026-10-27", 32000, 0, 32000, 0, P(("2026-11-06", 32000))),
    ("2026-10-27", 64000, 0, 64000, 0, P(("2026-11-04", 50000), ("2026-11-05", 14000))),
    ("2026-10-27", 32000, 0, 32000, 0, P(("2026-11-09", 32000))), ("2026-10-27", 64000, 0, 64000, 0, P(("2026-11-09", 64000))),
    ("2026-10-27", 32000, 0, 32000, 0, P(("2026-11-09", 32000))), ("2026-10-28", 64000, 0, 64000, 0, P()),
    ("2026-10-28", 32000, 0, 32000, 0, P(("2026-11-04", 32000))), ("2026-10-28", 32000, 0, 32000, 0, P(("2026-11-06", 32000))),
    ("2026-10-28", 32000, 0, 32000, 0, P(("2026-11-04", 32000))), ("2026-10-28", 32000, 0, 32000, 0, P(("2026-11-09", 32000))),
    ("2026-10-29", 32000, 0, 32000, 0, P(("2026-11-05", 32000))), ("2026-10-29", 64000, 0, 64000, 0, P()),
    ("2026-10-29", 32000, 0, 32000, 0, P(("2026-11-09", 32000))), ("2026-10-30", 32000, 0, 32000, 0, P()),
    ("2026-10-30", 32000, 0, 32000, 0, P()), ("2026-10-30", 32000, 0, 32000, 0, P(("2026-11-08", 32000))),
    ("2026-10-30", 32000, 0, 32000, 0, P()), ("2026-10-30", 32000, 0, 32000, 0, P(("2026-11-04", 32000))),
    ("2026-10-31", 32000, 0, 32000, 0, P(("2026-11-09", 32000))),
    ("2026-11-03", 96000, 0, 96000, 0, P(("2026-11-10", 32000), ("2026-11-17", 40000), ("2026-11-24", 24000))),
    ("2026-11-03", 32000, 0, 32000, 0, P()), ("2026-11-04", 32000, 0, 32000, 0, P(("2026-11-12", 32000))),
    ("2026-11-06", 32000, 0, 32000, 0, P()), ("2026-11-10", 34000, 0, 34000, 0, P()),
    ("2026-11-10", 34000, 0, 34000, 0, P(("2026-11-18", 34000))),
    ("2026-11-10", 34000, 0, 34000, 0, P(("2026-11-23", 30000), ("2026-11-28", 4000))),
    ("2026-11-10", 68000, 0, 68000, 0, P(("2026-11-19", 34000), ("2026-11-19", 34000))),
    ("2026-11-10", 34000, 0, 34000, 0, P(("2026-12-01", 34000))), ("2026-11-10", 34000, 0, 34000, 0, P(("2026-11-19", 34000))),
    ("2026-11-10", 34000, 0, 34000, 0, P(("2026-11-19", 34000))), ("2026-11-13", 34000, 0, 34000, 0, P()),
    ("2026-11-13", 34000, 0, 34000, 0, P(("2026-11-22", 34000))), ("2026-11-13", 34000, 0, 34000, 0, P(("2026-11-21", 34000))),
    ("2026-11-13", 34000, 0, 34000, 0, P(("2026-11-24", 34000))), ("2026-11-13", 34000, 0, 34000, 0, P()),
    ("2026-11-14", 34000, 0, 34000, 0, P(("2026-11-20", 34000))), ("2026-11-15", 68000, 0, 68000, 0, P(("2026-11-19", 68000))),
    ("2026-11-16", 34000, 0, 34000, 0, P()), ("2026-11-16", 34000, 0, 34000, 0, P(("2026-11-21", 34000))),
    ("2026-11-17", 34000, 0, 34000, 0, P(("2026-11-23", 34000))), ("2026-11-17", 34000, 0, 34000, 0, P(("2026-11-17", 34000))),
    ("2026-11-17", 34000, 0, 34000, 0, P()), ("2026-11-17", 34000, 0, 34000, 0, P(("2026-11-24", 34000))),
    ("2026-11-17", 34000, 0, 34000, 0, P(("2026-11-26", 34000))), ("2026-11-19", 34000, 0, 34000, 0, P()),
    ("2026-11-19", 34000, 0, 34000, 0, P(("2026-11-28", 34000))), ("2026-11-20", 34000, 0, 34000, 0, P()),
    ("2026-11-22", 68000, 0, 68000, 0, P(("2026-12-01", 34000), ("2026-12-04", 34000))),
    ("2026-11-25", 34000, 0, 34000, 34000, P()), ("2026-11-26", 34000, 0, 34000, 0, P(("2026-11-28", 34000))),
    ("2026-11-29", 69000, 0, 69000, 0, P()), ("2026-11-29", 69000, 0, 69000, 69000, P()),
    ("2026-11-29", 34000, 0, 34000, 0, P(("2026-12-04", 34000))), ("2026-11-29", 34000, 0, 34000, 34000, P()),
    ("2026-11-29", 69000, 0, 69000, 69000, P()), ("2026-11-29", 69000, 0, 69000, 69000, P()),
    ("2026-11-29", 68000, 0, 68000, 34000, P(("2026-12-04", 34000))), ("2026-11-29", 34000, 0, 34000, 4000, P(("2026-12-06", 30000))),
    ("2026-11-29", 69000, 0, 69000, 69000, P()), ("2026-11-29", 69000, 0, 69000, 0, P(("2026-12-02", 69000))),
    ("2026-11-29", 34000, 0, 34000, 0, P(("2026-11-30", 34000))), ("2026-11-29", 34000, 0, 34000, 34000, P()),
    ("2026-11-29", 69000, 0, 69000, 39000, P(("2026-12-06", 30000))), ("2026-11-30", 69000, 0, 69000, 69000, P()),
    ("2026-11-30", 138000, 0, 138000, 138000, P()), ("2026-11-30", 68000, 0, 68000, 0, P()),
    ("2026-11-30", 34000, 0, 34000, 0, P()), ("2026-11-30", 34000, 0, 34000, 0, P()),
    ("2026-12-02", 34000, 0, 34000, 34000, P()), ("2026-12-02", 34000, 0, 34000, 34000, P()),
    ("2026-12-02", 34000, 0, 34000, 34000, P()), ("2026-12-02", 68000, 0, 68000, 68000, P()),
    ("2026-12-04", 34000, 0, 34000, 34000, P()),
]

# Every expense row (notes summarised by kind: they name people). Classified for EBITDA.
EXPENSES = [
    dict(day="2026-11-09", category="other", amount=64000, batch=1,
         what="one-off cost; the note names people, no item, loan or tax", asset=False, interest=False, income_tax=False),
    dict(day="2026-11-24", category="utilities", amount=10000, batch=2,
         what="gas for a named person (a running cost)", asset=False, interest=False, income_tax=False),
]
CAPITAL_ENTRIES = []                      # capital_contributions: none
DISTRIBUTIONS = [("2026-11-25", 423200)]  # fund_releases: one payout (a share of profit, not a cost)
COUNT_DIFFS = 0                           # stock_movements of kind count / waste: none
# Tables that would hold a loan or equipment: none exist (public schema: audit_log, batch_order_lines,
# batch_payments, capital_contributions, categories, expenses, fund_releases, fund_set_asides, product_costs,
# products, profiles, reservations, risk_reviews, sale_items, sale_payments, sales, settings, stock_batches,
# stock_movements).

# ───────── What Finance returned (finance_report, as the owner, rolled back) ─────────
# Running totals at the end of each day named. Start of Oct = all zero (first day 27 Oct).
FIN = {
    "2026-10-26": dict(net=0, cogs=0, opex=0, count_diffs=0, tax=0, net_profit=0, collected=0, paid_company=0,
                       paid_owner=0, cash=0, receivables=0, inventory=0, on_the_way=0, suppliers_owed=0,
                       suppliers_ahead=0, tax_payable=0, retained=0, distributions=0, capital_cash=0),
    "2026-10-31": dict(net=768000, cogs=403120, opex=0, count_diffs=0, tax=0, net_profit=364880, collected=224000,
                       paid_company=0, paid_owner=503900, cash=224000, receivables=544000, inventory=100780,
                       on_the_way=0, suppliers_owed=0, suppliers_ahead=0, tax_payable=0, retained=364880,
                       distributions=0, capital_cash=0),
    "2026-11-30": dict(net=3044000, cogs=1590260, opex=74000, count_diffs=0, tax=0, net_profit=1379740,
                       collected=2083000, paid_company=1240800, paid_owner=503900, cash=345000, receivables=961000,
                       inventory=154440, on_the_way=0, suppliers_owed=0, suppliers_ahead=0, tax_payable=0,
                       retained=956540, distributions=423200, capital_cash=0),
    "2026-12-06": dict(net=3248000, cogs=1693220, opex=74000, count_diffs=0, tax=0, net_profit=1480780,
                       collected=2382000, paid_company=1270800, paid_owner=503900, cash=614000, receivables=866000,
                       inventory=51480, on_the_way=951400, suppliers_owed=921400, suppliers_ahead=0, tax_payable=0,
                       retained=1057580, distributions=423200, capital_cash=0),
}
FIN["2026-09-30"] = FIN["2026-10-26"]  # the day before October: nothing yet
FIN_NOW = dict(cash=614000, retained=1057580, tax_reserve=0, supplier_reserve=921400, inventory_reserve=98600,
               spare_cash=-406000, safe_to_distribute=0)
PERIODS = [("Oct 2026", "2026-10-01", "2026-10-31"), ("Nov 2026", "2026-11-01", "2026-11-30"),
           ("Dec 1-6", "2026-12-01", "2026-12-06"), ("To date", "2026-10-27", "2026-12-06")]


# ───────── Rebuild Finance's running totals from the records (same rules as finance_totals) ─────────
def pg_round(x: Fraction) -> int:
    """Postgres round(numeric): half away from zero."""
    sign = -1 if x < 0 else 1
    a = abs(x)
    whole = a.numerator // a.denominator
    return sign * (whole + (1 if a - whole >= Fraction(1, 2) else 0))


ARR = {r: dict(batch=b, qty=q, uc=uc, day=d) for r, b, q, uc, d in ARRIVALS}
PIECES_IN = {b: sum(a["qty"] for a in ARR.values() if a["batch"] == b) for b in BATCHES}
FEE_PP = {b: (Fraction(v["shipping"] + v["tax"] + v["mooe"] + v["other"], PIECES_IN[b]) if PIECES_IN[b] else None)
          for b, v in BATCHES.items()}


def totals(to: str) -> dict:
    gross = sum(s[1] for s in SALES if s[0] <= to)
    net = sum(s[3] for s in SALES if s[0] <= to)
    till = sum(s[3] - s[4] - sum(p[1] for p in s[5]) for s in SALES if s[0] <= to)
    later = sum(p[1] for s in SALES for p in s[5] if p[0] <= to)
    cogs = pg_round(sum((Fraction(ARR[r]["uc"]) + (FEE_PP[ARR[r]["batch"]] or 0)) * pcs
                        for r, d, pcs in MATCHES if d <= to))
    opex = sum(e["amount"] for e in EXPENSES if e["day"] <= to and e["category"] != "tax")
    tax_paid = sum(e["amount"] for e in EXPENSES if e["day"] <= to and e["category"] == "tax")
    tax = pg_round(Fraction(net * TAX_RATE_BP, 10000))
    ordered = sum(b["cost"] for b in BATCHES.values() if b["ordered"] <= to)
    arrived = sum(b["cost"] for b in BATCHES.values() if b["arrived"] and b["arrived"] <= to)
    paid = lambda src: sum(a for _, d, a, s in PAYMENTS if d <= to and s == src)  # noqa: E731
    owe = [(b["cost"] if b["ordered"] <= to else 0) - sum(a for n, d, a, _ in PAYMENTS if n == k and d <= to)
           for k, b in BATCHES.items()]
    capital_cash = sum(a for d, a in CAPITAL_ENTRIES if d <= to)
    dist = sum(a for d, a in DISTRIBUTIONS if d <= to)
    collected = till + later
    net_profit = net - cogs + COUNT_DIFFS - opex - tax
    return dict(
        gross=gross, net=net, cogs=cogs, opex=opex, count_diffs=COUNT_DIFFS, tax=tax, net_profit=net_profit,
        collected=collected, paid_company=paid("company"), paid_owner=paid("owner") + paid("investment"),
        cash=capital_cash + collected - paid("company") - opex - tax_paid - dist,
        receivables=net - collected, inventory=arrived - cogs + COUNT_DIFFS, on_the_way=ordered - arrived,
        suppliers_owed=sum(max(0, o) for o in owe), suppliers_ahead=sum(max(0, -o) for o in owe),
        tax_payable=tax - tax_paid, retained=net_profit - dist, distributions=dist, capital_cash=capital_cash,
        tax_paid=tax_paid,
    )


def day_before(iso: str) -> str:
    return (date.fromisoformat(iso) - timedelta(days=1)).isoformat()


# Check 1: every running total Finance returned is rebuilt exactly from the records.
for d, fin in FIN.items():
    t = totals(d)
    for k, v in fin.items():
        assert t[k] == v, (d, k, t[k], v)


# ───────── Period figures ─────────
def period(frm: str, to: str) -> dict:
    s, e = totals(day_before(frm)), totals(to)
    fs, fe = FIN[day_before(frm)], FIN[to]
    dd = lambda k: e[k] - s[k]  # noqa: E731
    gross_profit = dd("net") - dd("cogs")
    operating = gross_profit + dd("count_diffs") - dd("opex")      # lib/finance.ts profitAndLoss().operating
    net_profit = dd("net_profit")                                   # operating - percentage tax
    # Check 2: the records rebuild Finance's operating profit and net profit for the period, exactly.
    fin_operating = (fe["net"] - fs["net"]) - (fe["cogs"] - fs["cogs"]) + (fe["count_diffs"] - fs["count_diffs"]) \
        - (fe["opex"] - fs["opex"])
    assert operating == fin_operating, (frm, to, operating, fin_operating)
    assert net_profit == fe["net_profit"] - fs["net_profit"], (frm, to)
    assert net_profit == operating - dd("tax")
    # EBITDA add-backs, from the classified rows. The percentage tax is a tax on sales: a cost of selling,
    # never added back (EBITDA adds back income tax only).
    in_p = lambda x: frm <= x["day"] <= to  # noqa: E731
    interest = sum(x["amount"] for x in EXPENSES if in_p(x) and x["interest"])
    income_tax = sum(x["amount"] for x in EXPENSES if in_p(x) and x["income_tax"])
    dep_amort = 0  # no equipment is recorded as an asset, so nothing to spread; see ASSETS_EXPENSED
    ebitda = net_profit + interest + income_tax + dep_amort
    # Cash from running the shop: Cash flow's receipts - paid for stock - operating expenses - taxes paid.
    cfo = dd("collected") - dd("paid_company") - dd("opex") - dd("tax_paid")
    # Check 3: EBITDA to cash, through what buyers owe, stock, supplier credit and owner-paid stock.
    bridge = ebitda - dd("receivables") - dd("inventory") - dd("on_the_way") + dd("suppliers_owed") \
        - dd("suppliers_ahead") + dd("tax_payable") + dd("paid_owner") - interest - income_tax
    assert bridge == cfo, (frm, to, bridge, cfo)
    return dict(net_sales=dd("net"), cogs=dd("cogs"), gross_profit=gross_profit, opex=dd("opex"),
                operating=operating, pct_tax=dd("tax"), net_profit=net_profit, interest=interest,
                income_tax=income_tax, dep_amort=dep_amort, ebitda=ebitda, cfo=cfo,
                d_receivables=dd("receivables"), d_stock=dd("inventory") + dd("on_the_way"),
                d_owed=dd("suppliers_owed"), owner_paid_stock=dd("paid_owner"), retained_end=e["retained"])


ASSETS_EXPENSED = [x for x in EXPENSES if x["asset"]]
BATCH_FEES_NOT_SHIPPING = sum(b["tax"] + b["mooe"] + b["other"] for b in BATCHES.values())
assert not ASSETS_EXPENSED and BATCH_FEES_NOT_SHIPPING == 0 and not CAPITAL_ENTRIES
assert all(s in ("company", "owner") for *_, s in PAYMENTS)  # no 'investment' money yet

R = {name: period(f, t) for name, f, t in PERIODS}
for r in R.values():
    assert r["ebitda"] == r["net_profit"] == r["operating"]  # identical while tax rate 0%, no loan, no asset

# ───────── What-ifs ─────────
td = R["To date"]
nov = R["Nov 2026"]
# A. The owner sets the 3% percentage tax (the default, not confirmed by an accountant).
pct3_to_date = pg_round(Fraction(td["net_sales"] * 300, 10000))
pct3_nov = pg_round(Fraction(totals("2026-11-30")["net"] * 300, 10000)) - pg_round(Fraction(totals("2026-10-31")["net"] * 300, 10000))
# Then net profit = operating - P974; EBITDA = that net profit (no add-back). Adding the tax back by mistake
# would overstate EBITDA by the same P974.
# B. Equipment trigger: a single purchase that lasts over a year and costs more than half of November's
#    operating profit would swing a month's profit by more than half. Rounded to P5,000.
equip_trigger = nov["operating"] // 2
equip_trigger_rounded = 500000
equip_36m = pg_round(Fraction(equip_trigger_rounded, 36))  # spread over 3 years: a month's share
# C. Running costs not recorded (rent, pay, owner time = P0): each P1,000 a month is this share of Nov's profit.
per_1000_share_nov = Fraction(100000, nov["operating"])
# D. Payout: which leg of Safe to distribute binds today.
spare = FIN_NOW["cash"] - FIN_NOW["tax_reserve"] - FIN_NOW["supplier_reserve"] - FIN_NOW["inventory_reserve"]
assert spare == FIN_NOW["spare_cash"]
assert FIN_NOW["safe_to_distribute"] == max(0, min(FIN_NOW["retained"], spare))
binding = "spare cash" if spare < FIN_NOW["retained"] else "profit kept"
ebitda_minus_safe = td["ebitda"] - FIN_NOW["safe_to_distribute"]
days_open = (date(2026, 12, 6) - date(2026, 10, 27)).days + 1


# ───────── Output ─────────
def peso(c: int) -> str:
    s = f"{abs(c) / 100:,.2f}"
    return f"(P{s})" if c < 0 else f"P{s}"


if __name__ == "__main__":
    cols = ["Oct 2026", "Nov 2026", "Dec 1-6", "To date"]
    rows = [("Net sales", "net_sales"), ("Cost of goods sold", "cogs"), ("Gross profit", "gross_profit"),
            ("Operating expenses", "opex"), ("Operating profit", "operating"), ("Percentage tax (est., 0%)", "pct_tax"),
            ("Net profit", "net_profit"), ("+ Interest", "interest"), ("+ Income tax", "income_tax"),
            ("+ Depreciation and amortisation", "dep_amort"), ("= EBITDA", "ebitda"),
            ("EBITDA - net profit", None), ("Cash from running the shop", "cfo"),
            ("  less: more owed by buyers", "d_receivables"), ("  less: more stock (shelf + on the way)", "d_stock"),
            ("  plus: more owed to suppliers", "d_owed"), ("  plus: stock paid with owner's money", "owner_paid_stock"),
            ("Profit kept at period end", "retained_end")]
    print(f"{'':42}" + "".join(f"{c:>15}" for c in cols))
    for label, k in rows:
        vals = [(R[c]["ebitda"] - R[c]["net_profit"]) if k is None else R[c][k] for c in cols]
        print(f"{label:42}" + "".join(f"{peso(v):>15}" for v in vals))
    print()
    print("Checks passed: running totals at 4 dates, operating and net profit in 4 periods, EBITDA-to-cash bridge.")
    print(f"Expense rows: {len(EXPENSES)} ({peso(sum(e['amount'] for e in EXPENSES))}); assets among them: "
          f"{len(ASSETS_EXPENSED)}; interest: 0; income tax: 0. Batch fees: shipping only "
          f"({peso(sum(b['shipping'] for b in BATCHES.values()))}); tax, MOOE, other P0.")
    print(f"Supplier credit now: {peso(FIN_NOW['supplier_reserve'])} (Batch 4, paid on pick-up, no interest recorded).")
    print(f"Safe to distribute now {peso(FIN_NOW['safe_to_distribute'])}: profit kept {peso(FIN_NOW['retained'])}, "
          f"spare cash {peso(spare)} -> binding leg: {binding}. EBITDA to date is {peso(ebitda_minus_safe)} above it.")
    print(f"What-if 3% percentage tax: {peso(pct3_to_date)} to date, {peso(pct3_nov)} in Nov "
          f"(stays in EBITDA as a cost; adding it back would overstate EBITDA by that much).")
    print(f"Equipment trigger: half of Nov's operating profit = {peso(equip_trigger)} -> P5,000; "
          f"spread over 36 months = {peso(equip_36m)} a month.")
    print(f"Each P1,000 a month of unrecorded rent or pay = {float(per_1000_share_nov):.1%} of Nov's operating profit.")
    print(f"Days open to date: {days_open}; EBITDA a day {peso(td['ebitda'] // days_open)}.")
    print(f"To date: gross margin {td['gross_profit'] / td['net_sales']:.1%}, operating and net margin "
          f"{td['operating'] / td['net_sales']:.1%}; EBITDA - cash from running the shop = {peso(td['ebitda'] - td['cfo'])}.")
