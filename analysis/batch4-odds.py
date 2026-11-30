#!/usr/bin/env python3
"""Batch 4: will the company fund have the money? Re-run on the shop's records of 30 Nov 2026.

Every number in analysis/batch4-odds.md comes from this script:  python3 analysis/batch4-odds.py
Options: --n 10000 (trials), --no-json (don't write analysis/batch4-odds_metrics.json).

Data: one read-only statement on the live database, run as the owner inside begin ... rollback, at
30 Nov 2026 08:24:29 Manila (00:24:29 UTC). It is embedded below so the script re-runs offline.
Amounts are centavos in the data and pesos in the output. Times are Manila time.

Privacy: no buyer names. A sale is known only by its order of entry (k = 1, 2, 3 ...). Finance's list of
balances, which carries names, is not copied; the balances are worked out again from the sales and payments.

Method (the cash branch's Monte Carlo, analysis/cash-and-capital.py section 7, brought to today's records):
  - start from the company fund as Finance has it now, and the balances buyers owe now;
  - the order is placed now: the reorder point (on hand <= 22 of Batch 3's 40) was reached on 29 Nov 09:50;
  - each owed balance comes in on a day drawn from the shop's own collection times, given its age;
  - the pods still on the shelf sell at the shop's usual pace (a Poisson process, with the pace itself uncertain,
    x lognormal(0, 0.35) per trial as in the cash branch), on credit at the shop's credit share;
  - running costs leave the fund at the recorded rate;
  - the supplier is paid at order (now) or on pick-up (now + the delivery time, triangular 5-7-10 days, the cash
    branch's [A4]; the measured usual delivery is 7.0 days);
  - short = the fund holds less than the order's cost at that moment.
"""
import argparse
import json
import os

import numpy as np
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--n", type=int, default=10000)
ap.add_argument("--no-json", action="store_true")
args = ap.parse_args()

P = 100.0
NOW = pd.Timestamp("2026-11-30 08:24:29")       # Manila, the moment of the live pull
TODAY = pd.Timestamp("2026-11-30")
FIRST_DAY = pd.Timestamp("2026-10-27")
DAY = pd.Timedelta(days=1)

# ---------------------------------------------------------------------------------------------
# 1. DATA (live, read-only, as the owner, 30 Nov 2026 08:24:29 Manila; rolled back)
# ---------------------------------------------------------------------------------------------
# finance_report('2026-10-01', '2026-11-30'), the figures used here (centavos)
FIN = dict(cash=175000, receivables=995000, net=2908000, cogs=1521620, collected=1913000, opex=74000,
           distributions=423200, paid_company=1240800, paid_owner=503900, owed_suppliers=0, tax_payable=0,
           tax_rate_bp=0, inventory=223080, on_the_way=0, sales=66, inventory_reserve=800000, safe_to_distribute=0,
           spare_cash=-625000)

# sales: k, business day, entered, status, payment method, total, pieces, of which devices
SALES = """
1 2026-10-27 11:36:55 c unpaid 32000 1 0|2 2026-10-27 11:37:28 c unpaid 32000 1 0|3 2026-10-27 11:38:06 c unpaid 64000 2 0
4 2026-10-27 11:41:03 c unpaid 32000 1 0|5 2026-10-27 13:11:20 c unpaid 64000 2 0|6 2026-10-27 13:15:49 c unpaid 32000 1 0
7 2026-10-28 17:21:52 c cash 64000 2 0|8 2026-10-28 17:42:35 c unpaid 32000 1 0|9 2026-10-28 18:08:12 c unpaid 32000 1 0
10 2026-10-28 18:59:43 c unpaid 32000 1 0|11 2026-10-28 19:16:27 c unpaid 32000 1 0|12 2026-10-29 13:17:22 c unpaid 32000 1 0
13 2026-10-29 19:14:07 c cash 64000 2 0|14 2026-10-29 19:37:39 c unpaid 32000 1 0|15 2026-10-30 15:54:16 c cash 32000 1 0
16 2026-10-30 18:32:42 c cash 32000 1 0|17 2026-10-30 18:33:07 c unpaid 32000 1 0|18 2026-10-30 18:51:47 c cash 32000 1 0
19 2026-10-30 18:57:24 c unpaid 32000 1 0|20 2026-10-31 20:51:17 c unpaid 32000 1 0|21 2026-11-03 19:32:16 c unpaid 96000 3 0
22 2026-11-03 19:44:06 c cash 32000 1 0|23 2026-11-04 13:17:16 c unpaid 32000 1 0|24 2026-11-06 18:31:43 c cash 32000 1 0
25 2026-11-10 18:43:13 c cash 34000 1 0|26 2026-11-10 18:50:41 c unpaid 34000 1 0|27 2026-11-10 18:51:11 c unpaid 34000 1 0
28 2026-11-10 18:51:57 c unpaid 68000 2 0|29 2026-11-10 18:52:44 c unpaid 34000 1 0|30 2026-11-10 18:53:54 c unpaid 34000 1 0
31 2026-11-10 18:54:29 c unpaid 34000 1 0|32 2026-11-13 08:36:14 c cash 34000 1 0|33 2026-11-13 08:37:01 c unpaid 34000 1 0
34 2026-11-13 16:43:53 c unpaid 34000 1 0|35 2026-11-13 16:44:28 c unpaid 34000 1 0|36 2026-11-13 16:44:56 c cash 34000 1 0
37 2026-11-14 03:16:01 c unpaid 34000 1 0|38 2026-11-15 21:45:49 c unpaid 68000 2 0|39 2026-11-16 21:08:59 c cash 34000 1 0
40 2026-11-16 21:09:23 c unpaid 34000 1 0|41 2026-11-17 12:43:44 c unpaid 34000 1 0|42 2026-11-17 12:44:57 c unpaid 34000 1 0
43 2026-11-17 19:52:01 c cash 34000 1 0|44 2026-11-17 21:01:24 c unpaid 34000 1 0|45 2026-11-17 21:01:51 c unpaid 34000 1 0
46 2026-11-19 08:45:34 c cash 34000 1 0|47 2026-11-19 18:15:43 c unpaid 34000 1 0|48 2026-11-20 18:58:05 c cash 34000 1 0
49 2026-11-22 07:54:36 v unpaid 0 1 0|50 2026-11-22 22:03:32 c unpaid 68000 2 0|51 2026-11-25 07:05:52 c unpaid 34000 1 0
52 2026-11-26 11:16:21 c unpaid 34000 1 0|53 2026-11-29 08:57:31 c cash 69000 2 1|54 2026-11-29 08:59:19 c unpaid 69000 2 1
55 2026-11-29 08:59:39 c unpaid 34000 1 0|56 2026-11-29 09:00:20 c unpaid 34000 1 0|57 2026-11-29 09:01:17 c unpaid 69000 2 1
58 2026-11-29 09:01:43 c unpaid 69000 2 1|59 2026-11-29 09:02:42 c unpaid 68000 2 0|60 2026-11-29 09:04:03 c unpaid 34000 1 0
61 2026-11-29 09:04:50 c unpaid 69000 2 1|62 2026-11-29 09:47:23 c unpaid 69000 2 1|63 2026-11-29 09:50:22 c unpaid 34000 1 0
64 2026-11-29 12:03:27 c unpaid 34000 1 0|65 2026-11-29 20:59:25 c unpaid 69000 2 1|66 2026-11-30 00:11:47 c unpaid 69000 2 1
67 2026-11-30 08:14:05 c unpaid 138000 4 2
"""
# buyers' payments: k of the sale, business day, entered, amount
PAYS = """
1 2026-11-03 19:33:23 32000|10 2026-11-04 13:41:59 32000|8 2026-11-04 13:42:10 32000|19 2026-11-04 13:42:17 32000
3 2026-11-04 20:28:27 50000|3 2026-11-05 11:20:19 14000|12 2026-11-05 20:24:12 32000|2 2026-11-06 18:32:08 32000
9 2026-11-06 18:36:33 32000|17 2026-11-08 18:55:43 32000|6 2026-11-09 17:56:58 32000|4 2026-11-09 17:58:26 32000
5 2026-11-09 19:48:22 64000|11 2026-11-09 19:48:29 32000|14 2026-11-09 19:48:34 32000|20 2026-11-09 19:48:40 32000
21 2026-11-10 18:44:01 32000|23 2026-11-12 13:46:01 32000|42 2026-11-17 12:45:23 34000|21 2026-11-17 21:14:43 40000
26 2026-11-18 22:46:39 34000|30 2026-11-19 08:46:02 34000|31 2026-11-19 08:46:15 34000|28 2026-11-19 12:11:11 34000
38 2026-11-19 12:39:59 68000|28 2026-11-19 18:13:39 34000|37 2026-11-20 20:17:19 34000|34 2026-11-21 20:14:25 34000
40 2026-11-21 20:14:33 34000|33 2026-11-22 22:03:49 34000|27 2026-11-23 12:55:33 30000|41 2026-11-23 18:51:14 34000
35 2026-11-24 11:49:24 34000|44 2026-11-24 17:27:05 34000|21 2026-11-24 17:27:12 24000|45 2026-11-26 11:16:44 34000
47 2026-11-28 22:30:37 34000|27 2026-11-28 22:34:09 4000|52 2026-11-28 23:07:20 34000
"""
# stock movements: product (first 8 characters of its id), change, entered (to the millisecond)
OPEN_B1 = "11c368aa b11f39a1 a776106d 708718fb 7838a1a6 b36ffe23 fb0565c1 6b9844dc 2fe96e7c 51b10437"
MOVES = """
6b9844dc -1 2026-10-27 11:36:55.066|b36ffe23 -1 2026-10-27 11:37:28.154|51b10437 -1 2026-10-27 11:38:06.565
708718fb -1 2026-10-27 11:38:06.565|6b9844dc -1 2026-10-27 11:41:03.149|fb0565c1 -1 2026-10-27 13:11:20.125
2fe96e7c -1 2026-10-27 13:11:20.125|2fe96e7c -1 2026-10-27 13:15:49.276|11c368aa -1 2026-10-28 17:21:52.833
b36ffe23 -1 2026-10-28 17:21:52.833|a776106d -1 2026-10-28 17:42:35.475|51b10437 -1 2026-10-28 18:08:12.390
51b10437 -1 2026-10-28 18:59:43.760|708718fb -1 2026-10-28 19:16:27.837|708718fb -1 2026-10-29 13:17:22.170
b11f39a1 -1 2026-10-29 19:14:07.554|a776106d -1 2026-10-29 19:14:07.554|7838a1a6 -1 2026-10-29 19:37:39.435
a776106d -1 2026-10-30 15:54:16.844|6b9844dc -1 2026-10-30 18:32:42.706|11c368aa -1 2026-10-30 18:33:07.689
fb0565c1 -1 2026-10-30 18:51:47.553|b36ffe23 -1 2026-10-30 18:57:24.741|2fe96e7c -1 2026-10-31 20:51:17.931
b11f39a1 -1 2026-11-03 19:32:16.827|7838a1a6 -2 2026-11-03 19:32:16.827|fb0565c1 -1 2026-11-03 19:44:06.854
11c368aa -1 2026-11-04 13:17:16.630|b11f39a1 -1 2026-11-06 18:31:43.803
2e030261 3 2026-11-09 19:55:50.453|ad408d7d 3 2026-11-09 19:58:01.577|65d35d2b 3 2026-11-09 19:58:25.162
9264016b 3 2026-11-09 19:59:25.225|ac41e6b0 3 2026-11-09 20:02:25.139|b705f1ae 3 2026-11-09 20:04:44.265
c9eef57f 3 2026-11-09 20:06:00.174|d13c34c9 3 2026-11-09 20:06:36.633|cbb3b973 3 2026-11-09 20:07:37.664
7bf8f43d 3 2026-11-10 02:46:21.958
d13c34c9 -1 2026-11-10 18:43:13.301|9264016b -1 2026-11-10 18:50:41.502|9264016b -1 2026-11-10 18:51:11.722
7bf8f43d -1 2026-11-10 18:51:57.500|cbb3b973 -1 2026-11-10 18:51:57.500|cbb3b973 -1 2026-11-10 18:52:44.025
2e030261 -1 2026-11-10 18:53:54.225|65d35d2b -1 2026-11-10 18:54:29.351|9264016b -1 2026-11-13 08:36:14.727
65d35d2b -1 2026-11-13 08:37:01.748|2e030261 -1 2026-11-13 16:43:53.929|d13c34c9 -1 2026-11-13 16:44:28.207
c9eef57f -1 2026-11-13 16:44:56.319|b705f1ae -1 2026-11-14 03:16:01.088|ac41e6b0 -1 2026-11-15 21:45:49.138
ad408d7d -1 2026-11-15 21:45:49.138|cbb3b973 -1 2026-11-16 21:08:59.852|65d35d2b -1 2026-11-16 21:09:23.234
ac41e6b0 -1 2026-11-17 12:43:44.453|ac41e6b0 -1 2026-11-17 12:44:57.500|b705f1ae -1 2026-11-17 19:52:01.209
ad408d7d -1 2026-11-17 21:01:24.617|c9eef57f -1 2026-11-17 21:01:51.107|c9eef57f -1 2026-11-19 08:45:34.772
7bf8f43d -1 2026-11-19 18:15:43.816|d13c34c9 -1 2026-11-20 18:58:05.104|ad408d7d -1 2026-11-22 07:54:36.708
b705f1ae -1 2026-11-22 22:03:32.518|2e030261 -1 2026-11-22 22:03:32.518|ad408d7d 1 2026-11-25 07:05:27.449
ad408d7d -1 2026-11-25 07:05:52.539|7bf8f43d -1 2026-11-26 11:16:21.224
04adcf96 3 2026-11-28 18:45:34.928|e8fc0ba3 3 2026-11-28 18:45:34.934|038946f7 3 2026-11-28 18:45:34.935
04a2b3c7 3 2026-11-28 18:45:34.936|da86a284 10 2026-11-28 18:45:34.936|bffb3bca 3 2026-11-28 18:45:34.937
c77fdb3e 3 2026-11-28 18:45:34.937|1c8ad5e7 3 2026-11-28 18:45:34.938|f79721dd 3 2026-11-28 18:45:34.938
c1650427 3 2026-11-28 18:45:34.938|a98e9345 3 2026-11-28 18:45:34.938
da86a284 -1 2026-11-29 08:57:31.915|04adcf96 -1 2026-11-29 08:57:31.915|e8fc0ba3 -1 2026-11-29 08:59:19.457
da86a284 -1 2026-11-29 08:59:19.457|04a2b3c7 -1 2026-11-29 08:59:39.651|f79721dd -1 2026-11-29 09:00:20.885
c77fdb3e -1 2026-11-29 09:01:17.970|da86a284 -1 2026-11-29 09:01:17.970|da86a284 -1 2026-11-29 09:01:43.923
04a2b3c7 -1 2026-11-29 09:01:43.923|f79721dd -1 2026-11-29 09:02:42.278|04a2b3c7 -1 2026-11-29 09:02:42.278
e8fc0ba3 -1 2026-11-29 09:04:03.151|a98e9345 -1 2026-11-29 09:04:50.176|da86a284 -1 2026-11-29 09:04:50.176
1c8ad5e7 -1 2026-11-29 09:47:23.628|da86a284 -1 2026-11-29 09:47:23.628|038946f7 -1 2026-11-29 09:50:22.937
a98e9345 -1 2026-11-29 12:03:27.680|da86a284 -1 2026-11-29 20:59:25.387|c1650427 -1 2026-11-29 20:59:25.387
da86a284 -1 2026-11-30 00:11:47.437|c77fdb3e -1 2026-11-30 00:11:47.437|c1650427 -1 2026-11-30 08:14:05.729
da86a284 -2 2026-11-30 08:14:05.729|038946f7 -1 2026-11-30 08:14:05.729
"""
# Batch 3's products: pid -> (line, price, cost, on hand now)
B3_PRODUCTS = {
    "04a2b3c7": ("BLXCK Signature", 34000, 16500, 0), "bffb3bca": ("BLXCK Signature", 34000, 16500, 3),
    "a98e9345": ("BLXCK Signature", 34000, 16500, 1), "f79721dd": ("BLXCK Signature", 34000, 16500, 1),
    "c77fdb3e": ("BLXCK Signature", 34000, 16500, 1), "1c8ad5e7": ("BLXCK Signature", 34000, 16500, 2),
    "04adcf96": ("BLXCK Signature", 34000, 16500, 2), "e8fc0ba3": ("BLXCK Signature", 34000, 16500, 1),
    "038946f7": ("BLXCK Signature", 34000, 16500, 1), "c1650427": ("BLXCK Signature", 34000, 16500, 1),
    "da86a284": ("XBLACK device", 35000, 20000, 0),
}
# batches: no, order day, received day, entered, fees, pieces ordered, pieces at cost
BATCHES = {1: (None, "2026-10-27", "2026-11-07 13:25:13.631", 23900, None, None),
           2: (None, "2026-11-09", "2026-11-10 02:04:49.123", 24400, None, None),
           3: ("2026-11-21", "2026-11-28", "2026-11-25 07:34:58.144", 26400, 40, 695000)}
# supplier payments: batch, amount, dated, source, entered
BPAY = [(1, 503900, "2026-10-27", "owner", "2026-11-07 13:25:13.631"),
        (2, 519400, "2026-11-09", "company", "2026-11-10 02:04:49.123"),
        (3, 721400, "2026-11-28", "company", "2026-11-25 07:34:58.144")]
EXPENSES = [("2026-11-09", "other", 64000), ("2026-11-24", "utilities", 10000)]
RELEASES = [("2026-11-25 07:48:29", 423200)]          # the 25 Nov payout (owner 282,133 / manager 141,067)
SET_ASIDES = [("2026-11-25 02:04:25", 701400), ("2026-11-29 09:05:53", 721400), ("2026-11-29 09:06:30", 800000)]
RESERVATIONS = 0

# ---------------------------------------------------------------------------------------------
# 2. PARSE AND CHECK AGAINST FINANCE
# ---------------------------------------------------------------------------------------------
def rows(block):
    return [r.split() for line in block.strip().splitlines() for r in line.split("|") if r.strip()]

sales = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"),
                           ok=r[3] == "c", pm=r[4], tot=int(r[5]), pcs=int(r[6]), dev=int(r[7])) for r in rows(SALES)])
# every sale and payment was entered on its own business day (checked in the pull), so its day + time is its entry time
pays = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), amt=int(r[3])) for r in rows(PAYS)])
moves = pd.DataFrame([dict(pid=p, d=3, ts=pd.Timestamp("2026-10-27 09:15:05.219")) for p in OPEN_B1.split()] +
                     [dict(pid=r[0], d=int(r[1]), ts=pd.Timestamp(f"{r[2]} {r[3]}")) for r in rows(MOVES)])
done = sales[sales.ok].copy()
paid_by = pays.groupby("k").amt.sum()
done["bal"] = done.tot - done.k.map(paid_by).fillna(0).astype(int)
done.loc[done.pm != "unpaid", "bal"] = 0

CHECKS = []
def check(what, mine, theirs):
    ok = abs(mine - theirs) < 0.5
    CHECKS.append((what, mine, theirs, ok))
    assert ok, f"{what}: {mine} vs Finance {theirs}"

check("completed sales", len(done), FIN["sales"])
check("net sales", done.tot.sum(), FIN["net"])
cash_in = done[done.pm != "unpaid"].tot.sum() + pays.amt.sum()
check("money collected", cash_in, FIN["collected"])
check("owed by buyers", done.bal.sum(), FIN["receivables"])
fund_now = cash_in - sum(a for b, a, d, s, e in BPAY if s == "company") - sum(a for _, _, a in EXPENSES) - sum(a for _, a in RELEASES)
check("company fund now (Finance's cash)", fund_now, FIN["cash"])
check("paid by the company fund", sum(a for b, a, d, s, e in BPAY if s == "company"), FIN["paid_company"])
level = moves.groupby("pid").d.sum()
for pid, (_, _, _, oh) in B3_PRODUCTS.items():
    assert level.get(pid, 0) == oh, (pid, level.get(pid), oh)
assert (level.drop(list(B3_PRODUCTS), errors="ignore") == 0).all()
assert RESERVATIONS == 0

def ps(c):
    return f"₱{c / P:,.0f}"

def h(t):
    print(f"\n=== {t} ===")

METRICS = {}
def put(k, v, unit, how):
    METRICS[k] = dict(value=round(float(v), 4) if isinstance(v, (int, float, np.floating, np.integer)) else v, unit=unit, how=how)

# ---------------------------------------------------------------------------------------------
# 3. INPUTS AT THE MOMENT OF THE PULL
# ---------------------------------------------------------------------------------------------
h(f"3. Inputs at {NOW:%a %d %b %H:%M:%S} Manila")
# Batch 3
b3 = moves[moves.pid.isin(B3_PRODUCTS) & (moves.d > 0)]
b3_in = b3.ts.min()
b3_pcs = int(b3.d.sum())
b3_cost = BATCHES[3][3] + BATCHES[3][5]
b3_sales = moves[moves.pid.isin(B3_PRODUCTS) & (moves.d < 0)].sort_values("ts")
b3_sold = int(-b3_sales.d.sum())
dev_left = B3_PRODUCTS["da86a284"][3]
pods_left = sum(v[3] for p, v in B3_PRODUCTS.items() if p != "da86a284")
pods_sold = int(-b3_sales[b3_sales.pid != "da86a284"].d.sum())
since_in = (NOW - b3_in) / DAY
print(f"Batch 3: ordered {BATCHES[3][0]}, in {b3_in:%d %b %H:%M} with {b3_pcs} pieces, full cost {ps(b3_cost)} "
      f"(paid {ps(BPAY[2][1])} from the company fund, dated {BPAY[2][2]}); usual delivery "
      f"{(pd.Timestamp(BATCHES[3][1]) - pd.Timestamp(BATCHES[3][0])).days} days by dates")
print(f"  sold {b3_sold} in {since_in:.2f} days: {10 - dev_left} of 10 devices, {pods_sold} of 30 pods; on the shelf now "
      f"{pods_left} pods, {dev_left} devices")
assert b3_pcs == 40 and b3_cost == 721400 and b3_sold == 27 and pods_left == 13
# the reorder point the plan used: order when on hand + on order <= 22.5 (cash branch [A3]); with 40 in, the 18th sale
cum = (-b3_sales.d).cumsum().values
rop_at = b3_sales.ts.values[np.searchsorted(cum, 40 - 22)]
print(f"  reorder point (22 or fewer left) reached {pd.Timestamp(rop_at):%a %d %b %H:%M:%S}; no Batch 4 order yet")
# money
print(f"Company fund now {ps(fund_now)}; owed to suppliers {ps(FIN['owed_suppliers'])}; tax rate {FIN['tax_rate_bp'] / 100:.0f}%; "
      f"reserve set by the owners {ps(FIN['inventory_reserve'])} (29 Nov 09:06); safe to distribute {ps(FIN['safe_to_distribute'])}")
since = done[done.ts >= b3_in]
print(f"  since Batch 3 came: sales {ps(since.tot.sum())}, of which cash {ps(since[since.pm != 'unpaid'].tot.sum())}; "
      f"buyers paid {ps(pays[pays.ts >= b3_in].amt.sum())}")
# owed by buyers
openb = done[done.bal > 0].copy()
openb["age"] = (TODAY - openb.bd).dt.days
print(f"Owed by buyers {ps(openb.bal.sum())} on {len(openb)} sales: " +
      ", ".join(f"{ps(g.bal.sum())} aged {a} d" for a, g in openb.groupby("age")))
# credit share: by value, completed sales to date (the scorecard's credit share)
credit_share = done[done.pm == "unpaid"].tot.sum() / done.tot.sum()
credit_b3 = since[since.pm == "unpaid"].tot.sum() / since.tot.sum()
print(f"Credit share {credit_share:.1%} of sales to date; {credit_b3:.1%} since Batch 3 came")
# collection times: credit sales paid in full, last payment day - sale day, plus open balances older than the median
# at their age (a lower bound, as in the cash branch, so slow payers are not left out)
last_pay = pays.groupby("k").bd.max()
paid_full = done[(done.pm == "unpaid") & (done.bal == 0)]
d_paid = np.array([(last_pay[k] - b).days for k, b in zip(paid_full.k, paid_full.bd)])
med = np.median(d_paid)
cens = openb[openb.age > med].age.values
DELAYS = np.concatenate([d_paid, cens]).astype(float)
print(f"Collection times: {len(d_paid)} credit sales paid in full, median {med:.0f} days "
      f"(P25 {np.percentile(d_paid, 25):.0f}, P75 {np.percentile(d_paid, 75):.0f}); plus {len(cens)} open balance(s) "
      f"older than the median at their age ({', '.join(str(int(c)) for c in cens)} d) -> {len(DELAYS)} values")
within7 = (DELAYS <= 7).mean()
# running costs: every non-tax expense over the days covered
days_cov = (TODAY - FIRST_DAY).days + 1
run_day = sum(a for _, c, a in EXPENSES if c != "tax") / days_cov
print(f"Running costs {ps(run_day * 30)} a month ({ps(sum(a for _, _, a in EXPENSES))} over {days_cov} days)")

# the usual pace while the shop has stock (the scorecard's open_rate: 90 days to today, timed to the minute) and
# Finance's landed gross profit a piece (same business days)
ev = moves.sort_values("ts", kind="stable")
lvl, n_on, steps = {}, 0, []
for t, g in ev.groupby("ts", sort=True):
    for pid, d in zip(g.pid, g.d):
        before = lvl.get(pid, 0) > 0
        lvl[pid] = lvl.get(pid, 0) + d
        n_on += (lvl[pid] > 0) - before
    steps.append((t, n_on))
st = pd.DataFrame(steps, columns=["s", "n"])
st["e"] = st.s.shift(-1).fillna(NOW)
rs = max(TODAY - pd.Timedelta(days=89), FIRST_DAY)
st["d"] = ((st.e.clip(lower=rs, upper=NOW) - st.s.clip(lower=rs, upper=NOW)) / DAY)
range_ = int(st.n.max())
in_stock_d = st[st.n > 0].d.sum()
full_d = st[st.n * 10 >= range_ * 7].d.sum()
sale_pcs = done[(done.ts >= rs) & (done.ts < NOW)]
def n_before(t):
    return int(st[st.s < t].n.iloc[-1])
full_pcs = sum(r.pcs for r in sale_pcs.itertuples() if n_before(r.ts) * 10 >= range_ * 7)
pace = sale_pcs.pcs.sum() / in_stock_d
full_pace = full_pcs / full_d
gp_pc = (FIN["net"] - FIN["cogs"]) / P / done[done.bd >= rs].pcs.sum()
per_empty_day = (round(pace * gp_pc), round(full_pace * gp_pc))
pods_pace = (sale_pcs.pcs - sale_pcs.dev).sum() / in_stock_d
b3_pods_pace = pods_sold / since_in
print(f"Usual pace {pace:.2f} pieces a day with stock ({sale_pcs.pcs.sum()} pieces / {in_stock_d:.2f} days; pods only "
      f"{pods_pace:.2f}); full shelf {full_pace:.2f}; Batch 3's pods so far {b3_pods_pace:.1f} a day")
print(f"Profit a piece ₱{gp_pc:.2f} (Finance's landed gross profit over {done[done.bd >= rs].pcs.sum()} pieces); an empty day "
      f"₱{per_empty_day[0]:,} (usual pace) to ₱{per_empty_day[1]:,} (full shelf)")
for k_, v_, u_, how in [("fund_now", fund_now / P, "PHP", "Finance cash at 30 Nov 08:24:29"),
                        ("owed_by_buyers", openb.bal.sum() / P, "PHP", "receivables"),
                        ("pods_left", pods_left, "pieces", "BLXCK Signature on the shelf"),
                        ("devices_left", dev_left, "pieces", "XBLACK device on the shelf"),
                        ("credit_share", credit_share, "share", "credit sales / net sales to date"),
                        ("credit_share_since_b3", credit_b3, "share", "since 28 Nov 18:45"),
                        ("collection_median_days", med, "days", "credit sales paid in full"),
                        ("collected_within_7d", within7, "share", "of collection times <= 7 days"),
                        ("pace", pace, "pieces/day", "90 days, while in stock"),
                        ("full_pace", full_pace, "pieces/day", "while 70%+ of the flavours were out"),
                        ("b3_pods_pace", b3_pods_pace, "pieces/day", "Batch 3 pods since arrival"),
                        ("gp_per_piece", gp_pc, "PHP", "finance_report landed gross profit / pieces"),
                        ("running_costs_month", run_day * 30 / P, "PHP/month", "non-tax expenses / days x 30")]:
    put(k_, v_, u_, how)
put("reorder_point_reached", pd.Timestamp(rop_at).strftime("%Y-%m-%dT%H:%M:%S"), "Manila", "18th of 40 sold")

# ---------------------------------------------------------------------------------------------
# 4. THE SIMULATION
# ---------------------------------------------------------------------------------------------
# time in days since NOW; a Manila day index D (0 = 30 Nov) ends at END(D)
FRAC = (NOW - TODAY) / DAY
def END(D):
    return D + 1 - FRAC - 1 / 86400
HORIZON = 75.0
COST = 566400.0                                       # the adopted next order (engine v2, top-down, 33 pieces)
PAYOUT = float(sum(a for _, a in RELEASES))

def simulate(n=args.n, start=fund_now, pay="pickup", cost=COST, pace_=pace, credit=credit_share, slow=1.0,
             L_fixed=None, order_in=0.0, seed=7):
    rng = np.random.default_rng(seed)
    out = {k: np.zeros(n) for k in ("fund_pay", "topup", "wait", "extra_empty", "in_by_pay")}
    out["short"] = np.zeros(n, bool)
    dl = np.round(DELAYS * slow)
    ob_age, ob_amt = openb.age.values, openb.bal.values.astype(float)
    for k in range(n):
        L = float(L_fixed) if L_fixed is not None else rng.triangular(5, 7, 10)
        # owed balances: a collection day of at least the balance's age (it can still come in later today)
        t_ob = []
        for a in ob_age:
            pool = dl[dl >= a]
            dd = rng.choice(pool) if len(pool) else a + 7
            t_ob.append(END(dd - a))
        # the pods left: a Poisson process at the pace (uncertain, x lognormal as in the cash branch)
        if pace_ > 0:
            lam = pace_ * rng.lognormal(0.0, 0.35)
            t_s = np.cumsum(rng.exponential(1 / lam, pods_left))
        else:
            t_s = np.full(pods_left, np.inf)
        on_credit = rng.random(pods_left) < credit
        dd_new = rng.choice(dl, pods_left)
        day_s = np.floor(t_s + FRAC)
        t_in_new = np.where(on_credit, END(day_s + dd_new), t_s)
        ev_t = np.concatenate([t_ob, t_in_new])
        ev_a = np.concatenate([ob_amt, np.full(pods_left, 34000.0)])
        keep = np.isfinite(ev_t)
        ev_t, ev_a = ev_t[keep], ev_a[keep]
        o = np.argsort(ev_t); ev_t, ev_a = ev_t[o], ev_a[o]; cum = np.cumsum(ev_a)
        def fund(t):
            i = np.searchsorted(ev_t, t, side="right")
            return start + (cum[i - 1] if i > 0 else 0.0) - run_day * max(0.0, t)
        t_o = order_in
        t_p = t_o if pay == "order" else t_o + L
        c = fund(t_p)
        out["fund_pay"][k] = c
        out["in_by_pay"][k] = c - start + run_day * t_p
        if c >= cost:
            t_paid = t_p
        else:
            out["short"][k] = True; out["topup"][k] = cost - c
            ok = [t for t in ev_t[ev_t > t_p] if fund(t) >= cost]
            t_paid = ok[0] if ok else HORIZON
        out["wait"][k] = t_paid - t_p
        sell_out = t_s[-1]
        arr_free = t_o + L
        arr = t_paid + L if pay == "order" else t_paid
        out["extra_empty"][k] = max(0.0, arr - sell_out) - max(0.0, arr_free - sell_out) if np.isfinite(sell_out) else 0.0
    return out

def summ(o):
    s = o["short"]
    return dict(p_short=s.mean(), topup_p50=np.median(o["topup"][s]) / P if s.any() else 0.0,
                topup_p90=np.percentile(o["topup"], 90) / P, wait_p50=np.median(o["wait"][s]) if s.any() else 0.0,
                fund_p5=np.percentile(o["fund_pay"], 5) / P, fund_p50=np.percentile(o["fund_pay"], 50) / P,
                fund_p95=np.percentile(o["fund_pay"], 95) / P, lost_lo=o["extra_empty"].mean() * per_empty_day[0],
                lost_hi=o["extra_empty"].mean() * per_empty_day[1])

def line(lab, r):
    print(f"  {lab:48s} short {r['p_short']:6.1%}  top-up P50 ₱{r['topup_p50']:>6,.0f}  wait P50 {r['wait_p50']:4.1f} d  "
          f"fund at payment P5/P50/P95 ₱{r['fund_p5']:,.0f} / ₱{r['fund_p50']:,.0f} / ₱{r['fund_p95']:,.0f}  "
          f"profit lost ₱{r['lost_lo']:,.0f}-{r['lost_hi']:,.0f}")

h(f"4. Batch 4 at the adopted ₱5,664, ordered now ({NOW:%d %b %H:%M}), {args.n:,} trials")
print(f"  paying at order is no longer a chance: the fund holds {ps(fund_now)} against {ps(COST)}, "
      f"{ps(COST - fund_now)} short today")
MAIN = {}
for key, lab, kw in [("order", "pay at order (now)", dict(pay="order")),
                     ("pickup", "pay on pick-up (now + 5-7-10 days)", dict(pay="pickup")),
                     ("held_order", "25 Nov payout held, pay at order", dict(pay="order", start=fund_now + PAYOUT)),
                     ("held_pickup", "25 Nov payout held, pay on pick-up", dict(pay="pickup", start=fund_now + PAYOUT))]:
    r = summ(simulate(**kw)); MAIN[key] = r; line(lab, r)
    for m_ in ("p_short", "topup_p50", "wait_p50", "fund_p5", "fund_p50", "fund_p95", "lost_lo", "lost_hi"):
        put(f"{key}_{m_}", r[m_], "share" if m_ == "p_short" else ("days" if m_.startswith("wait") else "PHP"), lab)
need_7 = COST - fund_now + run_day * 7
print(f"  on pick-up after the usual 7 days the fund needs {ps(need_7)} more to come in: "
      f"{need_7 / openb.bal.sum():.0%} of what buyers owe now ({ps(openb.bal.sum())}), or "
      f"{need_7 / (openb.bal.sum() + pods_left * 34000):.0%} with the {pods_left} pods left ({ps(pods_left * 34000)})")
print(f"  had the payout been held: {ps(fund_now + PAYOUT)} now, {ps(fund_now + PAYOUT - COST)} more than the order")
put("short_today_at_order", (COST - fund_now) / P, "PHP", "cost - fund now")
put("needed_in_by_pickup_7d", need_7 / P, "PHP", "cost - fund + 7 days of running costs")

# ---------------------------------------------------------------------------------------------
# 5. SENSITIVITY: pace, collections, credit, delivery, order size, order day (pick-up unless stated)
# ---------------------------------------------------------------------------------------------
h("5a. Pace of the pods left x collection speed (pay on pick-up, ₱5,664, 3,000 trials each)")
grid = []
paces = [("none sold", 0.0), (f"half the usual ({pace / 2:.1f}/day)", pace / 2), (f"usual ({pace:.1f}/day)", pace),
         (f"Batch 3 so far ({b3_pods_pace:.1f}/day)", b3_pods_pace)]
slows = [("twice as fast", 0.5), ("as recorded", 1.0), ("1.5 x slower", 1.5), ("twice as slow", 2.0)]
print(f"  {'pace of the pods left':30s}" + "".join(f"{s:>16s}" for s, _ in slows))
for pl, pv in paces:
    cells = []
    for sl, sv in slows:
        r = summ(simulate(n=3000, pace_=pv, slow=sv, seed=5))
        cells.append(r["p_short"]); grid.append(dict(pace=pl, collections=sl, p_short=r["p_short"]))
        put(f"sens_pickup_pace{pv:.2f}_slow{sv}", r["p_short"], "share", f"{pl}, collections {sl}")
    print(f"  {pl:30s}" + "".join(f"{c:16.1%}" for c in cells))

h("5b. Other drivers, one at a time (pay on pick-up unless stated, 3,000 trials each)")
rows_ = [("base: pick-up, ₱5,664, credit as to date, 5-7-10 days", {}),
         (f"credit share {credit_b3:.0%} (Batch 3 so far)", dict(credit=credit_b3)),
         ("credit share 50%", dict(credit=0.5)),
         ("delivery 5 days", dict(L_fixed=5)), ("delivery 7 days (measured)", dict(L_fixed=7)),
         ("delivery 10 days", dict(L_fixed=10)),
         ("order ₱7,214 (a repeat of Batch 3)", dict(cost=721400.0)),
         ("order ₱8,000 (the reserve the owners set on 29 Nov)", dict(cost=800000.0)),
         ("payout held, order ₱8,000, pick-up", dict(cost=800000.0, start=fund_now + PAYOUT)),
         ("ordered 3 days from now, pay at order", dict(pay="order", order_in=3.0)),
         ("ordered 7 days from now, pay at order", dict(pay="order", order_in=7.0)),
         ("pay at order now, ₱8,000", dict(pay="order", cost=800000.0))]
for lab, kw in rows_:
    r = summ(simulate(n=3000, seed=5, **kw)); line(lab, r)
    put("sens_" + lab.split(" (")[0].replace(" ", "_").replace("₱", "").replace(",", "").replace(":", ""), r["p_short"], "share", lab)

# ---------------------------------------------------------------------------------------------
# 6. WHAT CHANGED SINCE THE 26-27 NOV RUN
# ---------------------------------------------------------------------------------------------
h("6. Against the 26-27 Nov run (cash branch's simulator at ₱5,664; analysis/empty-shelf-causes-check.py section 13)")
OLD = dict(order=0.984, pickup=0.072, held_order=0.001, held_pickup=0.0)
for k_, lab in [("order", "pay at order"), ("pickup", "pay on pick-up"), ("held_order", "payout held, pay at order"),
                ("held_pickup", "payout held, pay on pick-up")]:
    print(f"  {lab:30s} then {OLD[k_]:6.1%}   now {MAIN[k_]['p_short']:6.1%}")
print("  then: fund ₱340 after Batch 3 paid at order on 25 Nov, Batch 3 still to come (5-7-10 days), order at the 18th sale")
print(f"  now: Batch 3 paid on pick-up on 28 Nov and in; fund {ps(fund_now)}; the order point has passed, so the order is now")

if not args.no_json:
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "batch4-odds_metrics.json")
    with open(path, "w") as f:
        json.dump(dict(as_of=NOW.strftime("%Y-%m-%dT%H:%M:%S Manila"), trials=args.n, metrics=METRICS,
                       checks=[dict(what=w, mine=float(m), finance=float(t), ok=bool(o)) for w, m, t, o in CHECKS]),
                  f, indent=1, ensure_ascii=False)
    print(f"\nwrote {path}")
print(f"{sum(c[3] for c in CHECKS)} of {len(CHECKS)} checks against Finance agree")
