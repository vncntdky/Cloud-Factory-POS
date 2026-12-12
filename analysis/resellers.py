#!/usr/bin/env python3
"""Reseller prices -- every number in analysis/resellers.md comes from this script.

Run:  python3 analysis/resellers.py          (standard library only, under a second)

Data: analysis/resellers.json, the read-only snapshot of the live shop taken Sat 12 Dec 2026, 14:10-14:30 Manila
(no buyer, staff or flavour names). The script checks itself against the live figures in the snapshot (Finance's
cost of goods sold, the batch plan's paces and needs) and stops if any check fails. It writes nothing.

Sections (as in the .md):
  1  Landed cost, retail profit and the break-even reseller price, by category
  2  A 10-piece reseller order at P20 / P40 / P60 below retail, against the same pieces at retail
  3  What the reports must show (the example lines)
  4  Planning: the batch plan's steady pace with a reseller order counted or left out; Opportunity cost and Risk
  5  Guardrails: credit exposure and the warning floor
"""
import json
import math
import os
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
S = json.load(open(os.path.join(HERE, "resellers.json"), encoding="utf-8"))

CUTS = (2000, 4000, 6000)          # P20, P40, P60 below retail, in centavos
ORDER = 10                         # pieces in the example reseller order
TAX_IF = 300                       # 3% percentage tax (the app's default; the shop runs 0% now)
DAY = 86400.0


def p(c, dp=2):
    """centavos -> 'P1,234.56' (P = peso sign in the .md)."""
    s = f"{abs(c) / 100:,.{dp}f}"
    return ("-" if c < 0 else "") + "P" + s


def ts(x):
    return datetime.fromisoformat(x.replace("Z", "+00:00"))


def manila(d):
    return (d + timedelta(hours=8)).strftime("%a %d %b %H:%M")


checks = []


def check(name, ok, detail=""):
    checks.append((name, ok))
    print(f"  [{'ok' if ok else 'FAIL'}] {name} {detail}")


cats = {c["name"]: c for c in S["categories"]}
kind = {c["name"]: c["kind"] for c in S["categories"]}
cols = S["sale_lines"]["columns"]
lines = [dict(zip(cols, r)) for r in S["sale_lines"]["rows"]]
for ln in lines:
    ln["at"] = ts(ln["created_at_utc"])
    ln["kind"] = kind[ln["category"]]

# ------------------------------------------------------------------------------------------------------------
print("=" * 100)
print("1. LANDED COST, RETAIL PROFIT AND BREAK-EVEN, BY CATEGORY")
print("=" * 100)
# landed cost a piece = unit cost + the batch's restocking fees / pieces received (CLAUDE.md, Domain rules)
fee_pp = {}
for b in S["batches"]:
    n = sum(l["pieces"] for l in b["lines"])
    fee_pp[b["batch_no"]] = b["fees_cents"] / n
latest = {}                                   # category -> (batch_no, unit cost, landed)
for b in S["batches"]:                        # in batch order, so the last write is the latest batch
    for l in b["lines"]:
        latest[l["category"]] = (b["batch_no"], l["unit_cost_cents"], l["unit_cost_cents"] + fee_pp[b["batch_no"]])

ROWS = {}
print(f"  {'Category':24} {'Price':>8} {'Batch':>5} {'Cost':>8} {'Fees/pc':>8} {'Landed':>9} {'Profit/pc':>10} "
      f"{'Margin':>7} {'Break-even':>11} {'at 3% tax':>10} {'On shelf':>8}")
for name in ("TRANSPARENT V2 PODS", "BLXCK Signature 88000", "Black TEO", "Device"):
    price = cats[name]["price_cents"]
    bno, uc, landed = latest[name]
    prof = price - landed
    be_tax = landed / (1 - TAX_IF / 10000)
    ROWS[name] = dict(price=price, batch=bno, landed=landed, profit=prof, be=landed, be_tax=be_tax)
    print(f"  {name:24} {p(price):>8} {bno:>5} {p(uc):>8} {p(fee_pp[bno]):>8} {p(landed):>9} {p(prof):>10} "
          f"{prof / price:>7.1%} {p(landed):>11} {p(be_tax):>10} {cats[name]['on_hand']:>8}")
print("  Break-even = the landed cost: a reseller price below it loses money on the piece. 'at 3% tax' = landed / 0.97,")
print("  if the accountant sets the 3% percentage tax (the app runs 0% now).")
print("  The most a piece can go below retail and still break even = retail profit a piece (column Profit/pc).")

# Check: first in, first out landed cost of every piece sold = Finance's cost of goods sold
batch_of_line = []                            # FIFO per category over the batches in order
left = {}
for b in S["batches"]:
    for l in b["lines"]:
        left.setdefault(l["category"], []).append([b["batch_no"], l["pieces"], l["unit_cost_cents"]])
cogs = 0.0
for ln in sorted(lines, key=lambda x: (x["at"], x["sale_seq"])):
    q = ln["qty"]
    while q:
        head = left[ln["category"]][0]
        take = min(q, head[1])
        cogs += take * (head[2] + fee_pp[head[0]])
        head[1] -= take
        q -= take
        if head[1] == 0:
            left[ln["category"]].pop(0)
fin = S["finance_totals_to_today"]
check("FIFO landed cost of the 128 pieces sold = Finance's cost of goods sold", abs(round(cogs) - fin["cogs"]) <= 1,
      f"({p(round(cogs))} vs {p(fin['cogs'])})")
on_hand_calc = {k: sum(h[1] for h in v) for k, v in left.items()}
check("pieces left by category = products' on hand", all(on_hand_calc.get(k, 0) == cats[k]["on_hand"] for k in cats),
      str(on_hand_calc))
pcs = {}
for ln in lines:
    pcs[ln["category"]] = pcs.get(ln["category"], 0) + ln["qty"]
net = sum(ln["qty"] * ln["unit_price_cents"] for ln in lines)
check("sale lines add up to Finance's net sales", net == fin["net"], f"({p(net)}, {sum(pcs.values())} pieces {pcs})")
check("every line at list price, no discount", all(ln["unit_price_cents"] == cats[ln["category"]]["price_cents"] for ln in lines)
      and S["sales_count"]["discount_cents_completed"] == 0)
per_sale = {}
for ln in lines:
    per_sale[ln["sale_seq"]] = per_sale.get(ln["sale_seq"], 0) + ln["qty"]
print(f"  Completed sales {len(per_sale)}; most pieces in one sale {max(per_sale.values())}; "
      f"sales of 1 piece {sum(1 for v in per_sale.values() if v == 1)}")
check("89 completed sales, largest 6 pieces", len(per_sale) == 89 and max(per_sale.values()) == 6)

# ------------------------------------------------------------------------------------------------------------
print()
print("=" * 100)
print(f"2. A {ORDER}-PIECE RESELLER ORDER AT P20 / P40 / P60 BELOW RETAIL")
print("=" * 100)
print("  Extra      = the reseller's pieces are on top of what the shop's own buyers take (bought for them).")
print("  Substitute = they are pieces the shop's own buyers would have paid full price for before the next batch.")
print(f"  {'Category':24} {'Off':>5} {'Price':>8} {'Profit/pc':>10} {'Margin':>7} {'10 pcs profit':>14} "
      f"{'at retail':>10} {'Difference':>11} {'= retail pcs':>12}")
TABLE2 = {}
for name, r in ROWS.items():
    retail10 = ORDER * r["profit"]
    for c in CUTS:
        price = r["price"] - c
        prof = price - r["landed"]
        tot = ORDER * prof
        TABLE2[(name, c)] = dict(price=price, profit=prof, total=tot, retail=retail10, diff=tot - retail10,
                                 eq=tot / r["profit"], margin=prof / price)
        print(f"  {name:24} {p(c, 0):>5} {p(price, 0):>8} {p(prof):>10} {prof / price:>7.1%} {p(tot):>14} "
              f"{p(retail10):>10} {p(tot - retail10):>11} {tot / r['profit']:>12.2f}")
print("  So what: as EXTRA sales the order adds its whole '10 pcs profit'. As a SUBSTITUTE it costs the 'Difference'")
print("  (10 x the cut), whether the shop's buyers then wait or leave; it never costs more than that unless the price")
print("  goes below the break-even.")
v2 = TABLE2[("TRANSPARENT V2 PODS", 4000)]
print(f"  Headline (V2 pods, P40 off): extra +{p(v2['total'])}; substitute {p(v2['diff'])}; "
      f"10 reseller pieces earn as much as {v2['eq']:.1f} at retail.")

# today's shelf
plan = S["plan"]
run_at = ts(plan["run_at"])
arr = ts(plan["arrives_about"])
pods_now = plan["on_hand_pods"]
pace = plan["pace_pods"]
days_last = pods_now / pace
print(f"  Today's shelf: {pods_now} V2 pods, nothing else. At the plan's {pace} pods a day they last {days_last:.2f} days,")
print(f"  to {manila(run_at + timedelta(days=days_last))} Manila; Batch {plan['target_batch_no']} arrives about "
      f"{manila(arr)} if ordered by {manila(ts(plan['order_by']))}.")
print(f"  So every pod on the shelf now is a SUBSTITUTE: a {ORDER}-pod order from it empties the shelf "
      f"{ORDER / pace:.2f} days sooner.")

# ------------------------------------------------------------------------------------------------------------
print()
print("=" * 100)
print("3. WHAT THE REPORTS SHOW: THE EXAMPLE ORDER (10 V2 pods at P40 off)")
print("=" * 100)
r = ROWS["TRANSPARENT V2 PODS"]
reg = ORDER * r["price"]
sold = ORDER * (r["price"] - 4000)
off = reg - sold
gp = sold - ORDER * r["landed"]
print(f"  Reseller orders 1 . {ORDER} pcs")
print(f"  Reseller sales            {p(sold):>12}   (at regular prices {p(reg)})")
print(f"  Price given up            {p(-off):>12}   (= regular - charged; the P&L line 'Reseller prices')")
print(f"  Gross profit on them      {p(gp):>12}   ({p(gp / ORDER)} a piece, {gp / sold:.1%} margin)")
g2 = fin["gross"] + reg
n2 = fin["net"] + sold
print(f"  P&L since opening with it: Gross sales {p(g2)} - Discounts {p(fin['discounts'])} - Reseller prices {p(off)} "
      f"= Net sales {p(n2)} (net and everything below it unchanged in method)")
check("gross - discounts - reseller prices = net", g2 - fin["discounts"] - off == n2)

# ------------------------------------------------------------------------------------------------------------
print()
print("=" * 100)
print("4. PLANNING: THE STEADY PACE WITH A RESELLER ORDER COUNTED OR LEFT OUT")
print("=" * 100)
arrivals = [ts(b["arrived_at"]) for b in S["batches"]]
K = 7.0                                       # c_k: each pace leans on 7 days of history
# 1a. pods' history: each earlier batch's life = arrival -> last pod sold before the next batch came, at least 1 day
sx = sl = 0.0
for i in range(len(arrivals) - 1):
    xs = [ln for ln in lines if ln["kind"] == "pod" and arrivals[i] <= ln["at"] < arrivals[i + 1]]
    x = sum(ln["qty"] for ln in xs)
    life = max(1.0, (max(ln["at"] for ln in xs) - arrivals[i]).total_seconds() / DAY)
    sx += x
    sl += life
    print(f"  Batch {i + 1}: {x} pods over {life:.3f} days")
mu = sx / sl
cur = arrivals[-1]
t = (run_at - cur).total_seconds() / DAY
since = [ln for ln in lines if ln["at"] >= cur]
pods_since = sum(ln["qty"] for ln in since if ln["kind"] == "pod")
# first burst: from the first sale after the batch came while each next sale is under 60 minutes later
times = sorted({ln["at"] for ln in since})
burst_end = times[0]
for a, b in zip(times, times[1:]):
    if (b - a).total_seconds() >= 3600:
        break
    burst_end = b
W = 0.0                                       # no empty shelf just before Batch 4 (3 BLXCK pods were left)
pace_p = (pods_since - W + K * mu) / (t + K)
print(f"  mu = {mu:.4f} pods a day; Batch 4 on the shelf {t:.4f} days; pods sold since {pods_since}; W = {W}")
print(f"  pace = ({pods_since} - {W} + 7 x {mu:.4f}) / ({t:.4f} + 7) = {pace_p:.4f} pods a day")
check("pods' pace = batch_plan's", abs(pace_p - plan["pace_pods"]) < 0.0006, f"({plan['pace_pods']})")
check("pods' history = batch_plan's", abs(mu - plan["pods_history"]) < 0.0006, f"({plan['pods_history']})")
# 1b. devices: after the first burst, leaned on new buyers a day nu (taken from the plan: buyer keys are not in the snapshot)
nu = plan["new_buyers_a_day"]
dev_x = sum(ln["qty"] for ln in since if ln["kind"] == "device" and ln["at"] > burst_end)
tdev = (ts(plan["devices_out_since"]) - burst_end).total_seconds() / DAY
pace_d = (dev_x + K * nu) / (tdev + K)
check("devices' pace = batch_plan's", abs(pace_d - plan["pace_devices"]) < 0.001, f"({pace_d:.4f} vs {plan['pace_devices']})")

# 2-3. delivery L, spread sigma, rhythm R
deliveries = [(datetime.fromisoformat(b["received_on"]) - datetime.fromisoformat(b["ordered_on"])).days
              for b in S["batches"] if b["ordered_on"]]
n = len(deliveries)
L = max(1.0, (sum(deliveries) + 7) / (n + 1))
sig = max(0.25, math.sqrt((sum((d - L) ** 2 for d in deliveries) + 2 * (L / 4) ** 2) / (n + 1)))
days = [datetime.fromisoformat(b["ordered_on"] or b["received_on"]) for b in S["batches"]]
R = min(30.0, max(7.0, (days[-1] - days[0]).days / (len(days) - 1)))
check("delivery, spread and rhythm = batch_plan's",
      abs(L - plan["lead_days"]) < 0.006 and abs(sig - plan["lead_sd"]) < 0.006 and abs(R - plan["rhythm_days"]) < 0.006,
      f"(L {L:.4f}, sigma {sig:.4f}, R {R:.4f})")


def lump(kind_, extra_lines=()):
    """sum q^2 / sum q over (sale, product) lines of that kind."""
    g = {}
    for ln in lines:
        if ln["kind"] == kind_:
            k = (ln["sale_seq"], ln["category"], ln["product_seq"])
            g[k] = g.get(k, 0) + ln["qty"]
    qs = list(g.values()) + list(extra_lines)
    return sum(q * q for q in qs) / sum(qs)


def need(pace_, lump_, waiting=0.0, left_=0.0):
    """the range's need per kind (batch_plan header, step 4): pace x R + waiting + 1.645 x sqrt(...) - left."""
    return pace_ * R + waiting + 1.645 * math.sqrt((L + R) * pace_ * lump_ + pace_ ** 2 * sig ** 2) - left_


lp, ld = lump("pod"), lump("device")
np_, nd = need(pace_p, lp), need(pace_d, ld)
check("need = batch_plan's (pods, devices)", abs(np_ - plan["exact"]["need_pods"]) < 0.02 and abs(nd - plan["exact"]["need_devices"]) < 0.02,
      f"({np_:.2f}, {nd:.2f}; lump pods {lp:.4f}, devices {ld:.4f})")
bridge = pace_p * max(7.0, L)
check("Minimum's bridge = batch_plan's", abs(bridge - plan["exact"]["bridge_pods"]) < 0.01, f"({bridge:.2f})")
ob = run_at + timedelta(days=pods_now / pace_p - L)
check("order-by = batch_plan's", abs((ob - ts(plan["order_by"])).total_seconds()) < 600, f"({manila(ob)} Manila)")

goods = plan["unit_cost_cents"]["pod"] + plan["fee_per_piece_cents"]   # one more pod in the order: goods + fee a piece
print()
print(f"  Scenario: a reseller takes {ORDER} V2 pods now ({manila(run_at)} Manila), as 5 flavours x 2.")
left_after = pods_now - ORDER
res_lines = [2] * 5

# A. counted like any sale (today's rule)
pace_c = (pods_since + ORDER - W + K * mu) / (t + K)
lump_c = lump("pod", res_lines)
ob_c = pods_now - ORDER
ob_c_days = left_after / pace_c - L
wait_c = max(0.0, pace_c * L - left_after) if ob_c_days < 0 else 0.0
need_c = need(pace_c, lump_c, waiting=wait_c)
# B. left out of the pace (the recommendation); the 10 pods still leave the shelf
ob_b_days = left_after / pace_p - L
wait_b = max(0.0, pace_p * L - left_after) if ob_b_days < 0 else 0.0
need_b = need(pace_p, lp, waiting=wait_b)
base_box = math.ceil(np_)
print(f"  {'':34} {'pace/day':>9} {'order-by':>22} {'need':>7} {'box':>5} {'vs now':>7} {'goods':>10}")
print(f"  {'Now, no reseller order':34} {pace_p:>9.3f} {manila(ob):>22} {np_:>7.2f} {base_box:>5} {'':>7} {'':>10}")
for label, pc, obd, nd_ in (("A. Counted in the pace (as today)", pace_c, ob_c_days, need_c),
                            ("B. Left out of the pace", pace_p, ob_b_days, need_b)):
    box = math.ceil(nd_)
    when = manila(run_at + timedelta(days=obd)) + (" LATE" if obd < 0 else "")
    print(f"  {label:34} {pc:>9.3f} {when:>22} {nd_:>7.2f} {box:>5} {box - base_box:>+7} {p((box - base_box) * goods, 0):>10}")
print(f"  A: pace +{pace_c - pace_p:.3f} pods a day ({pace_c / pace_p - 1:+.0%}); lump {lp:.4f} -> {lump_c:.4f}; "
      f"waiting buyers at arrival {wait_c:.2f}.")
print(f"  B: the order-by moves to today because the 10 pods really left the shelf; the batch stays {base_box} pods.")
print(f"  B + the reseller's {ORDER} pods ordered on top: {base_box + ORDER} pods.")
for tt in (t, 16.5):
    print(f"  The spike fades: {ORDER} pods add {ORDER / (tt + K):.2f} pods a day to the pace at day {tt:.1f} of the batch.")
for every in (14, 30):
    rate = ORDER / every
    print(f"  If resellers came back every {every} days ({rate:.3f} pods a day), leaving them out under-orders "
          f"{rate * R:.1f} pods a batch (rhythm {R:.2f} days): add them by hand.")

# Opportunity cost and Risk: P an empty day = 90-day pace x profit a piece ~ gross profit per day with stock
sr = S["shelf_rates"]
gp_all = fin["net"] - fin["cogs"]
pcs_all = sum(pcs.values())
check("profit a piece = Opportunity's", abs(gp_all / pcs_all - sr["gp_per_pc_cents"]) < 1, f"({p(gp_all / pcs_all)})")
d_gp = TABLE2[("TRANSPARENT V2 PODS", 4000)]["total"]
gpp_new = (gp_all + d_gp) / (pcs_all + ORDER)
empty_new = sr["empty_day_cents"] * (gp_all + d_gp) / gp_all
print()
print(f"  Opportunity cost with that order (P40 off) counted: profit a piece {p(sr['gp_per_pc_cents'])} -> {p(gpp_new)} "
      f"({gpp_new - sr['gp_per_pc_cents']:+.0f} centavos); P an empty day {p(sr['empty_day_cents'])} -> {p(empty_new)} "
      f"({empty_new / sr['empty_day_cents'] - 1:+.1%}); pace {sr['open_rate']} -> {sr['open_rate'] * (pcs_all + ORDER) / pcs_all:.2f} pieces a day.")

# ------------------------------------------------------------------------------------------------------------
print()
print("=" * 100)
print("5. GUARDRAILS")
print("=" * 100)
cr = S["credit"]
bill = sold
print(f"  A {ORDER}-pod order at P40 off = {p(bill, 0)}: {bill / cr['credit_avg_cents']:.1f} x the average credit sale "
      f"({p(cr['credit_avg_cents'], 0)}); above the largest open balance ({p(cr['open_max_sale_cents'], 0)}); "
      f"{bill / cr['open_total_cents']:.0%} of all that is owed now ({p(cr['open_total_cents'], 0)}, {cr['open_sales']} sales).")
print("  Warning floor (landed cost a piece, latest batch): " +
      "; ".join(f"{k} {p(v['landed'])}" for k, v in ROWS.items()))
print(f"  Staff discount limit today {p(S['settings']['staff_discount_limit_cents'], 0)} a sale (staff can't ring reseller sales).")

print()
bad = [n for n, ok in checks if not ok]
print(f"{len(checks)} checks, {len(bad)} failed" + (": " + ", ".join(bad) if bad else ""))
if bad:
    raise SystemExit(1)
