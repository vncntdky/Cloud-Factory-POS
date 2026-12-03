#!/usr/bin/env python3
"""The next profit: Batch 3's last pieces + all of Batch 4 sold, no expenses, Batches 2-4 fully collected (3 Dec 2026).

The owner asked: "With batch 4 coming and if it sells out together with batch 3 and both batch without expense how much
is the next profit? with all batch 2-4 collected."

Every number in analysis/next-profit-batch3-4.md comes from this script:  python3 analysis/next-profit-batch3-4.py
Runs offline with the standard library. Amounts are centavos in the data, pesos in the output, Manila time.

Data: read live, read-only, as the owner inside begin ... rollback, on 3 Dec 2026 at 11:37:51 Manila
(finance_report('2026-10-01', '2026-12-03'), batch_sales(), batch_report for Batches 2 and 3, the batch, line and
payment tables, settings, fund_set_asides) and 11:39:17 (batch_plan()). Plain selects on sale_items and sales for the
prices actually received.

Privacy: no buyer names. Only totals by batch and product line are copied; Finance's list of balances is not.

Rules (docs/finance-guide.md):
- profit is counted when sold (accrual); collection changes cash, not profit;
- landed cost a piece = unit cost + the batch's restocking fees / pieces received; sales match batches first in, first out;
- tax = settings.tax_rate_bp x net sales (0 now);
- Safe to distribute = lower of profit kept and spare cash; spare cash = cash - tax reserve - owed to suppliers -
  inventory reserve.
"""
from datetime import datetime, timedelta
from fractions import Fraction as F

P = 100  # centavos per peso


def peso(c, dp=0):
    v = float(c) / P
    s = f"{abs(v):,.{dp}f}"
    return ("-" if v < 0 else "") + "P" + s


# ---------------------------------------------------------------------------------------------
# 1. DATA (live, read-only, 3 Dec 2026 11:37:51 Manila)
# ---------------------------------------------------------------------------------------------
FIN = dict(  # finance_report('2026-10-01', '2026-12-03'): end of period and "now"
    net=3214000, discounts=0, cogs=1676060, opex=74000, net_profit=1463940, distributions=423200, retained=1040740,
    capital=503900, cash=452000, receivables=994000, inventory=68640, on_the_way=951400, owed_suppliers=921400,
    tax_payable=0, tax_rate_bp=0, inventory_reserve=98600, spare_cash=-568000, safe_to_distribute=0, sales=73)
SPLIT = (2, 1)          # settings.split_owner_parts : split_manager_parts
TAX_BP = 0              # settings.tax_rate_bp

LIST = dict(blxck=34000, teo=34000, xmax=32000, device=35000)  # products.price_cents

# Batches as recorded: lines (pieces, unit cost), restocking fees, supplier payments
B3 = dict(lines=dict(blxck=(30, 16500), device=(10, 20000)), fees=26400, paid=721400,
          ordered="2026-11-21", arrived="2026-11-28")
B4 = dict(lines=dict(xmax=(50, 14500), device=(10, 19000)), fees=36400, paid=30000,
          ordered="2026-12-01", arrived=None)  # 10 XBLACK MAX flavours x 5 + 10 V5 devices; P300 paid 2 Dec

# batch_sales(): first in, first out, by batch and line (sold, net sales, unit cost of the pieces sold, still owed)
SOLD = {
    (1, "xmax"): dict(rcv=30, sold=30, sales=960000, goods=480000, owed=0),
    (2, "teo"): dict(rcv=30, sold=30, sales=1020000, goods=495000, owed=68000),
    (3, "blxck"): dict(rcv=30, sold=26, sales=884000, goods=429000, owed=646000),
    (3, "device"): dict(rcv=10, sold=10, sales=350000, goods=200000, owed=280000),
}
FEES = {1: (23900, 30), 2: (24400, 30), 3: (B3["fees"], 40)}   # fees, pieces received
B3_LEFT = dict(Grapes=1, Melon=1, Strawberry=2)                 # batch_report: BLXCK pods still on the shelf

# Prices actually received, completed sales (sale_items): pieces, line totals. Discounts on completed sales: P0.
RECEIVED = dict(teo=(30, 1020000), blxck=(26, 884000), device=(10, 350000), xmax=(30, 960000))

# batch_plan() at 11:39:17 Manila
PLAN = dict(pods_a_day=3.111, devices_a_day=1.088, waiting_pod_buyers=5.13,
            b3_pods_empty=datetime(2026, 12, 4, 18, 30), b4_due=datetime(2026, 12, 8, 12, 0),
            devices_out_since=datetime(2026, 11, 30, 8, 14),
            b5_order_by=datetime(2026, 12, 13, 20, 16), b5_suggested=547150, b5_min=547150, b5_max=1332050)
# risk_report() at 11:43:10 Manila: Batch 4's pick-up, credit timing, running costs
RISK = dict(pickup_from="Sun 6 Dec", pickup_to="Thu 10 Dec", p_short=0.5145, fund_p20=759059, fund_p50=898951,
            usual_collect_days=9, late_after=11, running_costs_month=58421, empty_day=48466, r1_empty_days=3.73, r1_impact=180561)

# ---------------------------------------------------------------------------------------------
# 2. CHECKS: the embedded records rebuild Finance to the centavo
# ---------------------------------------------------------------------------------------------
def batch_cost(b):
    return sum(q * c for q, c in b["lines"].values()) + b["fees"]


def batch_pieces(b):
    return sum(q for q, _ in b["lines"].values())


assert batch_cost(B3) == 721400
assert batch_cost(B4) == FIN["on_the_way"] == 951400
assert batch_cost(B4) - B4["paid"] == FIN["owed_suppliers"]
fee_a_piece = {b: F(f, n) for b, (f, n) in FEES.items()}
cogs = sum(v["goods"] + v["sold"] * fee_a_piece[b] for (b, _), v in SOLD.items())
assert cogs == FIN["cogs"], cogs
assert sum(v["sales"] for v in SOLD.values()) == FIN["net"]
assert sum(v["owed"] for v in SOLD.values()) == FIN["receivables"]
b3_landed_pod = B3["lines"]["blxck"][1] + fee_a_piece[3]
assert sum(B3_LEFT.values()) * b3_landed_pod == FIN["inventory"]
assert FIN["net_profit"] == FIN["net"] - FIN["cogs"] - FIN["opex"]
assert FIN["retained"] == FIN["net_profit"] - FIN["distributions"]
# balance now: cash + receivables + inventory + on the way = tax + owed + capital + profit kept
assert (FIN["cash"] + FIN["receivables"] + FIN["inventory"] + FIN["on_the_way"]
        == FIN["tax_payable"] + FIN["owed_suppliers"] + FIN["capital"] + FIN["retained"])
for k, (n, c) in RECEIVED.items():
    assert c == n * LIST[k], k        # every piece so far sold at list: average received = list
assert FIN["discounts"] == 0

# ---------------------------------------------------------------------------------------------
# 3. PROFIT: earned so far, still to come, full, by batch
# ---------------------------------------------------------------------------------------------
def avg_received(k):
    n, c = RECEIVED[k]
    return F(c, n)


def batch_profit(b, prices):
    """Full statement of a batch sold out at the given prices (no expenses, tax at TAX_BP)."""
    sales = sum(q * prices[k] for k, (q, _) in b["lines"].items())
    tax = F(sales * TAX_BP, 10000)
    return dict(sales=sales, cost=batch_cost(b), tax=tax, profit=sales - batch_cost(b) - tax)


out = {}
for basis, prices in (("list", LIST), ("avg received", {k: avg_received(k) for k in LIST})):
    b3_full = batch_profit(B3, prices)
    b3_sold_sales = SOLD[(3, "blxck")]["sales"] + SOLD[(3, "device")]["sales"]
    b3_sold_cost = sum(SOLD[(3, k)]["goods"] + SOLD[(3, k)]["sold"] * fee_a_piece[3] for k in ("blxck", "device"))
    b3_so_far = b3_sold_sales - b3_sold_cost - F(b3_sold_sales * TAX_BP, 10000)
    left_sales = sum(B3_LEFT.values()) * prices["blxck"]
    b3_to_come = left_sales - sum(B3_LEFT.values()) * b3_landed_pod - F(left_sales * TAX_BP, 10000)
    assert b3_so_far + b3_to_come == b3_full["profit"]
    b4_full = batch_profit(B4, prices)
    out[basis] = dict(b3_so_far=b3_so_far, b3_to_come=b3_to_come, b3_full=b3_full["profit"], b3_sales=b3_full["sales"],
                      b3_left_sales=left_sales, b4_full=b4_full["profit"], b4_sales=b4_full["sales"])

R = out["list"]
to_come = R["b3_to_come"] + R["b4_full"]
both_full = R["b3_full"] + R["b4_full"]


def split(x):
    o, m = SPLIT
    return F(x * o, o + m), F(x * m, o + m)


print("== 1-2. Profit, no expenses, tax %.1f%% (list price; average received is the same: no discounts ever) ==" % (TAX_BP / 100))
print(f"Batch 3 landed: pod {peso(b3_landed_pod, 2)}, device {peso(B3['lines']['device'][1] + fee_a_piece[3], 2)}")
b4_fee = F(B4['fees'], batch_pieces(B4))
print(f"Batch 4 landed: pod {peso(B4['lines']['xmax'][1] + b4_fee, 2)}, device {peso(B4['lines']['device'][1] + b4_fee, 2)}"
      f" (fees {peso(B4['fees'])} / {batch_pieces(B4)} = {peso(b4_fee, 2)} a piece, as recorded;"
      f" Batch 3's pattern P174 + P2.25 a piece would be {peso(17400 + 225 * batch_pieces(B4))})")
rows = [("Batch 3 earned so far (36 sold)", R["b3_so_far"]),
        (f"Batch 3 still to come ({sum(B3_LEFT.values())} pods: {peso(R['b3_left_sales'])} - landed cost)", R["b3_to_come"]),
        ("Batch 3 full", R["b3_full"]),
        (f"Batch 4 full = still to come ({peso(R['b4_sales'])} sales - {peso(batch_cost(B4))} cost)", R["b4_full"]),
        ("STILL TO COME (Batch 3 rest + Batch 4)", to_come),
        ("Batches 3 + 4 full", both_full)]
for name, v in rows:
    o, m = split(v)
    print(f"  {name:<62} {peso(v, 2):>12}   owner {peso(o, 2):>11}  manager {peso(m, 2):>10}")
assert out["avg received"]["b4_full"] == R["b4_full"] and out["avg received"]["b3_full"] == R["b3_full"]
print(f"  Margin: Batch 3 {float(R['b3_full'] / R['b3_sales']):.1%}, Batch 4 {float(R['b4_full'] / R['b4_sales']):.1%}")

# ---------------------------------------------------------------------------------------------
# 4. CASH when both are sold out and every credit sale from Batches 2-4 is collected
# ---------------------------------------------------------------------------------------------
cash_end = FIN["cash"] + FIN["receivables"] + R["b3_left_sales"] + R["b4_sales"]   # no expenses, no payouts
owed_b4 = FIN["owed_suppliers"]
retained_end = FIN["retained"] + to_come
# balance at sell-out: cash = tax + owed + capital + profit kept (receivables, inventory, on the way all 0)
assert cash_end == FIN["tax_payable"] + owed_b4 + FIN["capital"] + retained_end
print("\n== 3. Cash at sell-out, all credit from Batches 2-4 collected, no expenses, no payouts ==")
print(f"  Cash now {peso(FIN['cash'])} + owed by buyers now {peso(FIN['receivables'])} (Batch 2 {peso(SOLD[(2,'teo')]['owed'])},"
      f" Batch 3 {peso(SOLD[(3,'blxck')]['owed'] + SOLD[(3,'device')]['owed'])}) + Batch 3 rest {peso(R['b3_left_sales'])}"
      f" + Batch 4 {peso(R['b4_sales'])} = {peso(cash_end)}")
print(f"  Still owed to the supplier for Batch 4: {peso(owed_b4)} (cost {peso(batch_cost(B4))} - paid {peso(B4['paid'])})")
print(f"  Cash after paying Batch 4 in full: {peso(cash_end - owed_b4)} = owner capital {peso(FIN['capital'])}"
      f" + profit kept {peso(retained_end, 2)}")

print("\n  Safe to distribute = lower of profit kept and spare cash (cash - tax reserve - owed to suppliers - reserve)")
safe = {}
for label, reserve in (("reserve as now", FIN["inventory_reserve"]), ("reserve 0", 0),
                       ("reserve = Batch 5's Suggested", PLAN["b5_suggested"])):
    for paid in (False, True):
        cash = cash_end - (owed_b4 if paid else 0)
        owed = 0 if paid else owed_b4
        spare = cash - FIN["tax_payable"] - owed - reserve
        s = max(0, min(retained_end, spare))
        safe[(label, paid)] = s
        o, m = split(s)
        print(f"  {label:<31} {'after paying B4' if paid else 'B4 still owed':<16} reserve {peso(reserve):>7}"
              f"  spare {peso(spare, 2):>11}  profit kept {peso(retained_end, 2)}  -> SAFE {peso(s, 2):>11}"
              f"  (owner {peso(o, 2)}, manager {peso(m, 2)})")
    assert safe[(label, False)] == safe[(label, True)]  # paying the supplier moves cash and debt together

left_after_max_payout = cash_end - owed_b4 - safe[("reserve as now", True)]
print(f"  If the whole Safe to distribute were paid out, cash left: {peso(left_after_max_payout, 2)} (the owner capital):"
      f" Batch 5's Suggested is {peso(PLAN['b5_suggested'])}, its Maximum {peso(PLAN['b5_max'])}, order by"
      f" {PLAN['b5_order_by']:%a %d %b}, before Batch 4 sells out")
print(f"  Holding Batch 5's Suggested and a month of running costs ({peso(RISK['running_costs_month'], 2)}):"
      f" {peso(safe[('reserve = Batch 5' + chr(39) + 's Suggested', True)] - RISK['running_costs_month'], 2)} could go out")

# ---------------------------------------------------------------------------------------------
# 5. SENSITIVITIES (what moves the answer)
# ---------------------------------------------------------------------------------------------
print("\n== Sensitivities on the profit still to come ==")
sales_to_come = R["b3_left_sales"] + R["b4_sales"]
print(f"  Tax at 3% (the default rate, R3): -{peso(sales_to_come * 3 // 100, 2)} to come;"
      f" -{peso((R['b3_sales'] + R['b4_sales']) * 3 // 100, 2)} on Batches 3 + 4 full")
print(f"  P10 off every Batch 4 piece: -{peso(10 * P * batch_pieces(B4))}")
print(f"  Strawberry's 2 pods never sell and are written off: -{peso(2 * LIST['blxck'])}"
      f" ({peso(2 * LIST['blxck'] - 2 * b3_landed_pod, 2)} profit not made + {peso(2 * b3_landed_pod, 2)} written off)")
print(f"  A month of running costs at the recorded rate (opex {peso(FIN['opex'])} since 27 Oct) if counted: about"
      f" -{peso(F(FIN['opex'] * 30, (datetime(2026, 12, 3) - datetime(2026, 10, 27)).days + 1), 0)} a month")

# ---------------------------------------------------------------------------------------------
# 6. HOW LONG (context only): batch_plan's pace
# ---------------------------------------------------------------------------------------------
pods4, dev4 = B4["lines"]["xmax"][0], B4["lines"]["device"][0]
pods_days = pods4 / PLAN["pods_a_day"]
pods_days_w = (pods4 - PLAN["waiting_pod_buyers"]) / PLAN["pods_a_day"]
dev_days = dev4 / PLAN["devices_a_day"]
pods_out = PLAN["b4_due"] + timedelta(days=pods_days)
pods_out_w = PLAN["b4_due"] + timedelta(days=pods_days_w)
dev_out = PLAN["b4_due"] + timedelta(days=dev_days)
print("\n== 4. How long (batch_plan pace, context) ==")
print(f"  Batch 3's last {sum(B3_LEFT.values())} pods: shelf empty about {PLAN['b3_pods_empty']:%a %d %b %H:%M}")
print(f"  Batch 4 due {PLAN['b4_due']:%a %d %b %H:%M}: devices {dev4} / {PLAN['devices_a_day']} a day = {dev_days:.1f} days"
      f" -> about {dev_out:%a %d %b}")
print(f"  pods {pods4} / {PLAN['pods_a_day']} a day = {pods_days:.1f} days -> about {pods_out:%a %d %b};"
      f" if the {PLAN['waiting_pod_buyers']} waiting pod buyers buy on arrival: {pods_days_w:.1f} days -> {pods_out_w:%a %d %b}")
gap = PLAN["b4_due"] - PLAN["b3_pods_empty"]
print(f"  No pods on the shelf for about {gap.total_seconds() / 86400:.1f} days before Batch 4 arrives"
      f" (devices out since {PLAN['devices_out_since']:%d %b}); Risk R1 prices it at"
      f" {peso(RISK['r1_impact'])} of profit not made ({RISK['r1_empty_days']} days x {peso(RISK['empty_day'], 2)})")
cash_in = pods_out + timedelta(days=RISK["usual_collect_days"])
print(f"  Last credit in: sell-out + the usual {RISK['usual_collect_days']} days -> about {cash_in:%a %d %b %Y}"
      f" (Late after {RISK['late_after']} days)")
print(f"\n  Before that: Batch 4's {peso(owed_b4)} is due on pick-up ({RISK['pickup_from']} - {RISK['pickup_to']});"
      f" cash now {peso(FIN['cash'])}, so {peso(owed_b4 - FIN['cash'])} of the {peso(FIN['receivables'])} owed must come in first."
      f" The fund falls short about {RISK['p_short']:.0%} of the time (median fund then {peso(RISK['fund_p50'])})")
