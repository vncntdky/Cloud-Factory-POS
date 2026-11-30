#!/usr/bin/env python3
"""Batch 4: how many pieces of what? One batch, sized on its own, on the shop's records of 30 Nov 2026.

Every number in analysis/batch4-order-size.md comes from this script:  python3 analysis/batch4-order-size.py
Options: --n 10000 (money trials), --no-json (don't write analysis/batch4-order-size_metrics.json).
Runs offline in about a minute with numpy and pandas.

Data: two read-only statements on the live database, run as the owner inside begin ... rollback, at 30 Nov 2026
17:28:58 and 17:36:50 Manila. Nothing was changed. The sales, buyers' payments and stock movements are the same as
the 08:24:29 pull embedded in analysis/batch4-odds.py: the last entry is the sale of 30 Nov 08:14:05, and the
script checks them again against Finance (completed sales, net sales, money collected, owed by buyers, the company
fund, paid by the fund) and against every product's pieces on the shelf. This pull adds the products, the Restock
tab's own sales_pace(28) rows, the low-stock alert levels and a buyer number per sale.

Privacy: no buyer names. A buyer is a number (1, 2, 3 ... in order of first purchase), given inside the database;
names never left it. Finance's list of balances, which carries names, is not copied.

Owner's decision (30 Nov): size each batch on its own for now. The pace x 24 days plan is for later, once there is
enough history (the rule is in section 7). So Batch 4 is sized from the batches' own sell-through: what the shop
sells from Batch 4's arrival until the next batch arrives, plus the buyers who wait while the shelf is empty, plus a
little spare for the delivery, less what is left on the shelf; then cut to what the company fund can pay.
"""
import argparse
import json
import math
import os

import numpy as np
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--n", type=int, default=10000)
ap.add_argument("--no-json", action="store_true")
args = ap.parse_args()

P = 100.0
NOW = pd.Timestamp("2026-11-30 17:28:58")       # Manila, the moment of the live pull
TODAY = pd.Timestamp("2026-11-30")
FIRST_DAY = pd.Timestamp("2026-10-27")
DAY = pd.Timedelta(days=1)
HOUR = pd.Timedelta(hours=1)

# ---------------------------------------------------------------------------------------------
# 1. DATA (live, read-only, as the owner, 30 Nov 2026 17:28:58 Manila; rolled back)
# ---------------------------------------------------------------------------------------------
# finance_report('2026-10-01', '2026-11-30'): the figures used here (centavos)
FIN = dict(cash=175000, receivables=995000, net=2908000, cogs=1521620, collected=1913000, opex=74000,
           distributions=423200, paid_company=1240800, paid_owner=503900, owed_suppliers=0, tax_payable=0,
           tax_rate_bp=0, inventory=223080, on_the_way=0, sales=66, inventory_reserve=800000, safe_to_distribute=0,
           spare_cash=-625000, receivables_listed=17)
SETTINGS = dict(lead=7, buffer=3, cover=14)       # settings.restock_lead_days, _buffer_days, _cover_days

# products: id (first 8 characters) | line | flavour | price | cost | on hand | low-stock alert (reorder_at)
PRODUCTS = """
2e030261|Black TEO|Bacteria Monster|34000|16500|0|2
ad408d7d|Black TEO|Blue Freeze|34000|16500|0|2
65d35d2b|Black TEO|Ice Monkey|34000|16500|0|2
9264016b|Black TEO|Red Pulp|34000|16500|0|2
7bf8f43d|Black TEO|Sparkle Squeeze|34000|16500|0|2
ac41e6b0|Black TEO|Trouble Purple|34000|16500|0|2
c9eef57f|Black TEO|Very Baguio|34000|16500|0|2
d13c34c9|Black TEO|Very Chill|34000|16500|0|2
b705f1ae|Black TEO|Very More|34000|16500|0|2
cbb3b973|Black TEO|Yellow Summer|34000|16500|0|2
a98e9345|BLXCK Signature|Banana|34000|16500|1|14
f79721dd|BLXCK Signature|Black|34000|16500|1|14
04a2b3c7|BLXCK Signature|Bubblegum|34000|16500|0|20
038946f7|BLXCK Signature|Grapes|34000|16500|1|7
c77fdb3e|BLXCK Signature|Mango|34000|16500|1|14
1c8ad5e7|BLXCK Signature|Melon|34000|16500|2|7
04adcf96|BLXCK Signature|Mix Berries|34000|16500|2|7
bffb3bca|BLXCK Signature|Strawberry|34000|16500|3|5
e8fc0ba3|BLXCK Signature|Watermelon|34000|16500|1|14
c1650427|BLXCK Signature|Yakult|34000|16500|1|7
da86a284|XBLACK device|Transparent Device V5|35000|20000|0|54
fb0565c1|XBLACK MAX|Banana|32000|16000|0|1
b36ffe23|XBLACK MAX|Blackcurrant|32000|16000|0|5
7838a1a6|XBLACK MAX|Blueberry|32000|16000|0|1
a776106d|XBLACK MAX|Gummy Bear|32000|16000|0|5
2fe96e7c|XBLACK MAX|Lactic Acid Bacteria|32000|16000|0|5
b11f39a1|XBLACK MAX|Lychee Ice|32000|16000|0|1
6b9844dc|XBLACK MAX|Mango|32000|16000|0|5
51b10437|XBLACK MAX|Mixed Berries|32000|16000|0|5
708718fb|XBLACK MAX|Strawberry Ice|32000|16000|0|5
11c368aa|XBLACK MAX|Watermelon|32000|16000|0|1
"""
# the Restock tab's input, sales_pace(28) at 17:28:58: id, pieces sold in the last 28 days, days (since first stocked,
# 1..28, rounded to 0.1). No reservations are active and nothing is on the way.
APP_PACE = """
a776106d 0 28|6b9844dc 0 28|b36ffe23 0 28|2fe96e7c 0 28|bffb3bca 0 1.9|51b10437 0 28|708718fb 0 28
2e030261 3 20.9|ad408d7d 3 20.9|9264016b 3 20.9|ac41e6b0 3 20.9|c9eef57f 3 20.9|cbb3b973 3 20.9
a98e9345 2 1.9|f79721dd 2 1.9|04a2b3c7 3 1.9|65d35d2b 3 20.9|7bf8f43d 3 20.6|d13c34c9 3 20.9|b705f1ae 3 20.9
c77fdb3e 2 1.9|1c8ad5e7 1 1.9|04adcf96 1 1.9|e8fc0ba3 2 1.9|fb0565c1 1 28|7838a1a6 2 28|b11f39a1 2 28
11c368aa 1 28|038946f7 2 1.9|c1650427 2 1.9|da86a284 10 1.9
"""
RESERVED = 0
ON_THE_WAY = 0

# sales: k (order of entry), business day, entered, c(ompleted) / v(oided), payment method, total, pieces, of which devices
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
# buyer number of each completed sale, k:buyer (numbers given inside the database, in order of first purchase)
BUYER = """
1:1 2:2 3:3 4:4 5:5 6:6 7:7 8:8 9:9 10:10 11:11 12:12 13:13 14:14 15:15 16:16 17:16 18:17 19:10 20:18 21:1 22:19
23:20 24:13 25:15 26:21 27:10 28:22 29:1 30:2 31:12 32:13 33:23 34:16 35:24 36:8 37:25 38:26 39:27 40:16 41:15
42:28 43:29 44:30 45:5 46:13 47:22 48:31 50:23 51:16 52:5 53:32 54:33 55:22 56:34 57:5 58:14 59:10 60:30 61:35
62:36 63:32 64:37 65:38 66:39 67:40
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
# stock movements: product, change, entered (to the millisecond). Batch 1 opened 27 Oct 09:15:05.219 with 3 of each.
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
# batches: order day (None = recorded on arrival only), arrival day, restocking fees, pieces, goods at cost
BATCHES = {1: dict(ordered=None, received="2026-10-27", fees=23900, pieces=30, line="XBLACK MAX"),
           2: dict(ordered=None, received="2026-11-09", fees=24400, pieces=30, line="Black TEO"),
           3: dict(ordered="2026-11-21", received="2026-11-28", fees=26400, pieces=40, goods=695000,
                   line="BLXCK Signature + XBLACK device")}
BPAY = [(1, 503900, "2026-10-27", "owner"), (2, 519400, "2026-11-09", "company"), (3, 721400, "2026-11-28", "company")]
RESERVE = 800000          # the owners' inventory reserve, set 29 Nov 09:06:30 (a decision, not money in the fund)
WACC_MONTH = 0.03         # analysis/MEMORY.md: 3% a month, the owners' opportunity cost (1% to 20% tested before)
TODAY_ORDER = "2026-11-30"

# ---------------------------------------------------------------------------------------------
# 2. PARSE AND CHECK AGAINST FINANCE
# ---------------------------------------------------------------------------------------------
def rows(block):
    return [r.split() for line in block.strip().splitlines() for r in line.split("|") if r.strip()]

prod = pd.DataFrame([dict(pid=a, line=b, flavour=c, price=int(d), cost=int(e), on_hand=int(f), alert=int(g))
                     for a, b, c, d, e, f, g in (l.split("|") for l in PRODUCTS.strip().splitlines())]).set_index("pid")
sales = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), ok=r[3] == "c",
                           pm=r[4], tot=int(r[5]), pcs=int(r[6]), dev=int(r[7])) for r in rows(SALES)])
buyer = {int(a): int(b) for a, b in (x.split(":") for x in BUYER.split())}
pays = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), amt=int(r[3]))
                     for r in rows(PAYS)])
moves = pd.DataFrame([dict(pid=p, d=3, ts=pd.Timestamp("2026-10-27 09:15:05.219")) for p in OPEN_B1.split()] +
                     [dict(pid=r[0], d=int(r[1]), ts=pd.Timestamp(f"{r[2]} {r[3]}")) for r in rows(MOVES)])
moves = moves.sort_values("ts", kind="stable").reset_index(drop=True)
done = sales[sales.ok].copy()
done["buyer"] = done.k.map(buyer)
assert done.buyer.notna().all() and len(buyer) == len(done)
paid_by = pays.groupby("k").amt.sum()
done["bal"] = done.tot - done.k.map(paid_by).fillna(0).astype(int)
done.loc[done.pm != "unpaid", "bal"] = 0

CHECKS = []
def check(what, mine, theirs):
    ok = abs(mine - theirs) < 0.5
    CHECKS.append((what, mine, theirs, ok))
    assert ok, f"{what}: {mine} vs {theirs}"

check("completed sales", len(done), FIN["sales"])
check("net sales", done.tot.sum(), FIN["net"])
cash_in = done[done.pm != "unpaid"].tot.sum() + pays.amt.sum()
check("money collected", cash_in, FIN["collected"])
check("owed by buyers", done.bal.sum(), FIN["receivables"])
check("sales still owed (Finance's list, counted only)", int((done.bal > 0).sum()), FIN["receivables_listed"])
company_paid = sum(a for _, a, _, s in BPAY if s == "company")
fund_now = cash_in - company_paid - FIN["opex"] - FIN["distributions"]
check("company fund now (Finance's cash)", fund_now, FIN["cash"])
check("paid by the company fund", company_paid, FIN["paid_company"])
level = moves.groupby("pid").d.sum()
for pid, r in prod.iterrows():
    check(f"on the shelf: {r.line} {r.flavour}", int(level.get(pid, 0)), r.on_hand)
landed3 = 16500 + BATCHES[3]["fees"] / BATCHES[3]["pieces"]
check("inventory at landed cost (13 BLXCK pods)", prod[prod.line == "BLXCK Signature"].on_hand.sum() * landed3,
      FIN["inventory"])

def ps(c, signed=False):
    v = c / P
    s = f"₱{abs(v):,.0f}"
    return (f"({s})" if v < 0 else s) if signed else s

def h(t):
    print(f"\n=== {t} ===")

METRICS = {}
def put(k, v, unit, how):
    if isinstance(v, (np.floating, np.integer)):
        v = v.item()
    METRICS[k] = dict(value=round(v, 4) if isinstance(v, float) else v, unit=unit, how=how)

LINE_OF = prod.line.to_dict()
POD_LINES = ("XBLACK MAX", "Black TEO", "BLXCK Signature")
DEV = "da86a284"
pods_pids = [p for p in prod.index if p != DEV]

# ---------------------------------------------------------------------------------------------
# 3. THE RESTOCK TAB'S 383, REPRODUCED (lib/restock.ts planProduct, app/(staff)/restock/data.ts, sales_pace)
# ---------------------------------------------------------------------------------------------
h("3. The Restock tab's suggestion, reproduced")
app_pace = {r[0]: (int(r[1]), float(r[2])) for r in rows(APP_PACE)}
# sales_pace again from the movements: pieces of completed sales in the 28 days to now; days since first stocked
first_in = moves[moves.d > 0].groupby("pid").ts.min()
sold28 = {}
for r in done[done.ts > NOW - pd.Timedelta(days=28)].itertuples():
    for m in moves[(moves.ts.dt.floor("s") == r.ts) & (moves.d < 0)].itertuples():
        sold28[m.pid] = sold28.get(m.pid, 0) - m.d
for pid in prod.index:
    days_ = round(max(1.0, min(28.0, (NOW - first_in[pid]) / DAY)), 1)
    assert app_pace[pid] == (sold28.get(pid, 0), days_), (pid, app_pace[pid], sold28.get(pid, 0), days_)

def app_plan(on_hand, sold, days, lead=SETTINGS["lead"], buffer=SETTINGS["buffer"], cover=SETTINGS["cover"],
             on_order=0, exact=False):
    """lib/restock.ts planProduct; exact=True drops the rounding up (Math.ceil) of the target."""
    if sold <= 0 or days <= 0:
        return 0.0, "idle"
    per = sold / days
    rop = math.ceil(per * (lead + buffer))
    target = per * (lead + buffer + cover)
    target = target if exact else math.ceil(target)
    pos = max(0, on_hand) + on_order
    status = "order" if pos <= rop else ("soon" if pos - 7 * per <= rop else "ok")
    return (0.0 if status == "ok" else max(0.0, target - pos)), status

prod["app"] = [app_plan(r.on_hand - 0, *app_pace[p], on_order=ON_THE_WAY)[0] for p, r in prod.iterrows()]
prod["app_status"] = [app_plan(r.on_hand, *app_pace[p])[1] for p, r in prod.iterrows()]
app_by_line = prod.groupby("line").app.sum()
app_cost = (prod.app * prod.cost).sum()
print("  pace = pieces sold in 28 days / days since first stocked (1..28); order = ceil(pace x (7 + 3 + 14)) - on hand")
for ln in ("Black TEO", "BLXCK Signature", "XBLACK device", "XBLACK MAX"):
    g = prod[prod.line == ln]
    print(f"  {ln:16s} {int(g.app.sum()):4d} pcs  {ps((g.app * g.cost).sum()):>8s}   "
          + ", ".join(f"{r.flavour} {int(r.app)}" for r in g.itertuples() if r.app > 0))
print(f"  total {int(prod.app.sum())} pieces, {ps(app_cost)} at cost (goods only, no fees)")
assert int(prod.app.sum()) == 383 and app_cost == 6761000
assert dict(app_by_line.astype(int)) == {"Black TEO": 40, "BLXCK Signature": 210, "XBLACK device": 127, "XBLACK MAX": 6}
dev_app = app_pace[DEV][0] / app_pace[DEV][1]
print(f"  e.g. the device: {app_pace[DEV][0]} sold / {app_pace[DEV][1]} days = {dev_app:.2f} a day x 24 = "
      f"{dev_app * 24:.1f} -> {int(prod.app[DEV])}")
put("app_pieces", int(prod.app.sum()), "pieces", "Restock tab, reproduced")
put("app_cost", app_cost / P, "PHP", "goods at cost")
for ln, v in app_by_line.items():
    put(f"app_{ln}", int(v), "pieces", "Restock tab by line")

# ---------------------------------------------------------------------------------------------
# 4. EACH BATCH'S SELL-THROUGH (pieces, days on the shelf, the first-hour rush, per flavour)
# ---------------------------------------------------------------------------------------------
h("4. Each batch's sell-through")
# a sale's pieces by product (stock movements of that sale, matched on the second it was entered)
moves["s"] = moves.ts.dt.floor("s")
sale_moves = moves[moves.d < 0].merge(done[["k", "ts", "buyer", "pm"]], left_on="s", right_on="ts",
                                       how="left", suffixes=("", "_sale"))
voids = sale_moves[sale_moves.k.isna()]
assert len(voids) == 1 and voids.pid.iloc[0] == "ad408d7d"     # the 22 Nov sale, voided on 25 Nov
sale_moves = sale_moves[sale_moves.k.notna()].copy()
sale_moves["q"] = -sale_moves.d
assert sale_moves.q.sum() == done.pcs.sum() == 87
assert sale_moves[sale_moves.pid == DEV].q.sum() == done.dev.sum() == 10

# every moment the shop had nothing on the shelf, and when each product was in stock
lvl, tot_lvl, steps = {}, 0, []
for t, g in moves.groupby("ts", sort=True):
    for pid, d in zip(g.pid, g.d):
        lvl[pid] = lvl.get(pid, 0) + d
    steps.append((t, sum(v for v in lvl.values()), sum(v for p, v in lvl.items() if p != DEV), lvl.get(DEV, 0)))
st = pd.DataFrame(steps, columns=["s", "all", "pods", "dev"])
st["e"] = st.s.shift(-1).fillna(NOW)
st["d"] = (st.e - st.s) / DAY
in_stock_days = st[st["all"] > 0].d.sum()
empty_days = st[st["all"] <= 0].d.sum()
shop_pace = done.pcs.sum() / in_stock_days
gp_pc = (FIN["net"] - FIN["cogs"]) / P / done.pcs.sum()
empty_day = shop_pace * gp_pc
print(f"Since opening ({(NOW - moves.ts.min()) / DAY:.2f} days): {done.pcs.sum()} pieces in {in_stock_days:.2f} days "
      f"with stock = {shop_pace:.2f} a day; {empty_days:.2f} days with nothing on the shelf; profit a piece "
      f"₱{gp_pc:.2f} (Finance); an empty day ≈ ₱{empty_day:,.0f}")
put("shop_pace_with_stock", shop_pace, "pieces/day", "87 pieces / days with anything on the shelf")
put("gp_per_piece", gp_pc, "PHP", "Finance landed gross profit / pieces")
put("empty_day_value", empty_day, "PHP/day", "usual pace x profit a piece")

B = {}
arrivals = {1: moves.ts.min(),
            2: moves[(moves.d > 0) & (moves.ts.dt.date == pd.Timestamp("2026-11-09").date())].ts.min(),
            3: moves[(moves.d > 0) & (moves.ts >= pd.Timestamp("2026-11-28"))].ts.min()}
batch_pids = {1: OPEN_B1.split(),
              2: sorted(moves[(moves.d == 3) & (moves.ts >= arrivals[2]) & (moves.ts < arrivals[2] + DAY)].pid),
              3: sorted(moves[(moves.d > 0) & (moves.ts >= arrivals[3])].pid)}
ends = {1: arrivals[2], 2: arrivals[3], 3: NOW}

def cluster(sm):
    """The first burst after a batch came: sales from the first one on, while each next sale is < 60 minutes later."""
    ts = sorted(sm.ts_sale.unique())
    end = ts[0]
    for a, b in zip(ts, ts[1:]):
        if (b - a) < HOUR:
            end = b
        else:
            break
    return ts[0], end

for b in (1, 2, 3):
    a0, a1 = arrivals[b], ends[b]
    sm = sale_moves[(sale_moves.ts_sale >= a0) & (sale_moves.ts_sale < a1)]
    got = int(moves[(moves.d > 0) & moves.pid.isin(batch_pids[b]) & (moves.ts >= a0) & (moves.ts < a0 + DAY)].d.sum())
    sold = int(sm.q.sum())
    last = sm.ts_sale.max()
    out = sold >= got
    life = ((last if out else NOW) - a0) / DAY
    # the empty stretch just before the batch came
    before = st[(st.s < a0)]
    empty_before = 0.0
    if len(before):
        z = before[before["all"] <= 0]
        if len(z) and before.iloc[-1]["all"] <= 0:
            empty_before = (a0 - before.iloc[-1].s) / DAY
    c0, c1 = cluster(sm)
    rush = sm[(sm.ts_sale >= c0) & (sm.ts_sale <= c1)]
    after = sm[sm.ts_sale > c1]
    after_days = ((last if out else NOW) - c1) / DAY
    pods_sm, dev_sm = sm[sm.pid != DEV], sm[sm.pid == DEV]
    cum = sm.sort_values("ts_sale").q.cumsum().values
    half_t = sm.sort_values("ts_sale").ts_sale.values[np.searchsorted(cum, got / 2)] if cum[-1] >= got / 2 else None
    B[b] = dict(arrived=a0, got=got, sold=sold, left=got - sold, sold_out=out, last=last, life=life,
                pace=sold / life, empty_before=empty_before, rush_pcs=int(rush.q.sum()),
                rush_pods=int(rush[rush.pid != DEV].q.sum()), rush_dev=int(rush[rush.pid == DEV].q.sum()),
                rush_min=(c1 - c0) / pd.Timedelta(minutes=1), rush_start=c0, rush_end=c1,
                after_pcs=int(after.q.sum()), after_pods=int(after[after.pid != DEV].q.sum()),
                after_days=after_days, half_days=(pd.Timestamp(half_t) - a0) / DAY if half_t is not None else None,
                pods_sold=int(pods_sm.q.sum()), dev_sold=int(dev_sm.q.sum()),
                buyers=sm.buyer.nunique(), new_buyers=int(sum(1 for x in sm.buyer.unique()
                                                              if done[done.buyer == x].ts.min() >= a0)),
                cal_days=(ends[b] - a0) / DAY if b < 3 else (NOW - a0) / DAY)
    r = B[b]
    print(f"Batch {b} ({BATCHES[b]['line']}): in {a0:%a %d %b %H:%M}, {got} pieces; sold {sold}"
          + (f", sold out {last:%a %d %b %H:%M} after {life:.2f} days" if out else f" in {life:.2f} days, {got - sold} left")
          + f"; {r['pace']:.2f} a day {'over its life' if out else 'so far'}; half gone after {r['half_days']:.2f} days")
    print(f"   shelf empty {empty_before:.2f} days before it came; first burst {r['rush_pcs']} pieces "
          f"({r['rush_pods']} pods, {r['rush_dev']} devices) in {r['rush_min']:.0f} minutes from {c0:%d %b %H:%M}; "
          f"after it {r['after_pcs']} pieces ({r['after_pods']} pods) in {after_days:.2f} days = "
          f"{r['after_pcs'] / after_days:.2f} a day; {r['buyers']} buyers, {r['new_buyers']} new to the shop")
    for k_ in ("got", "sold", "life", "pace", "empty_before", "rush_pcs", "rush_pods", "rush_dev", "after_pcs",
               "after_days", "half_days", "buyers", "new_buyers"):
        put(f"b{b}_{k_}", r[k_], "", f"Batch {b} sell-through")

# per flavour: days from the batch's arrival to that flavour's last piece (or pieces left)
h("4b. Per flavour: days from the batch's arrival until its pieces were gone")
FLAV = {}
for b in (1, 2, 3):
    out_ = []
    for pid in batch_pids[b]:
        sm = sale_moves[(sale_moves.pid == pid) & (sale_moves.ts_sale >= arrivals[b]) & (sale_moves.ts_sale < ends[b])]
        got = int(moves[(moves.pid == pid) & (moves.d > 0) & (moves.ts >= arrivals[b]) & (moves.ts < arrivals[b] + DAY)].d.sum())
        sold = int(sm.q.sum())
        days_out = (sm.ts_sale.max() - arrivals[b]) / DAY if sold >= got else None
        out_.append(dict(pid=pid, flavour=prod.flavour[pid], line=prod.line[pid], got=got, sold=sold, left=got - sold,
                         days_out=days_out))
    FLAV[b] = pd.DataFrame(out_).sort_values(["days_out", "left", "sold"], ascending=[True, True, False],
                                              na_position="last")
    print(f"Batch {b}: " + "; ".join(
        f"{r.flavour} {r.days_out:.1f} d" if r.days_out is not None and not pd.isna(r.days_out)
        else f"{r.flavour} {r.sold} sold, {r.left} left" for r in FLAV[b].itertuples()))
xmax_fast = FLAV[1][FLAV[1].line == "XBLACK MAX"].head(4)
print(f"XBLACK MAX's 4 fastest flavours (for the line test): {', '.join(xmax_fast.flavour)}")
put("xblack_max_fastest4", ", ".join(xmax_fast.flavour), "", "Batch 1, days to sell 3")

# Batch 3's buyers: who bought the devices
b3 = sale_moves[sale_moves.ts_sale >= arrivals[3]]
first_buy = done.groupby("buyer").ts.min()
b3_buyers = b3.buyer.unique()
new_b3 = [x for x in b3_buyers if first_buy[x] >= arrivals[3]]
dev_buyers = b3[b3.pid == DEV].buyer.unique()
new_dev = [x for x in dev_buyers if first_buy[x] >= arrivals[3]]
pods_new = int(b3[(b3.pid != DEV) & b3.buyer.isin(new_b3)].q.sum())
pods_old = int(b3[(b3.pid != DEV) & ~b3.buyer.isin(new_b3)].q.sum())
dev_with_pod = int(done[(done.ts >= arrivals[3]) & (done.dev > 0) & (done.pcs > done.dev)].dev.sum())
buyers_before = int((first_buy < arrivals[3]).sum())
print(f"Batch 3 buyers: {len(b3_buyers)}, of whom {len(new_b3)} new to the shop; devices went to {len(dev_buyers)} "
      f"buyers ({len(new_dev)} new); {dev_with_pod} of 10 devices were bought with a pod; pods to new buyers "
      f"{pods_new}, to earlier buyers {pods_old}; buyers before Batch 3 {buyers_before}, now {len(first_buy)}")
put("b3_new_buyers", len(new_b3), "buyers", "first purchase after Batch 3 came")
put("b3_device_buyers_new", len(new_dev), "buyers", "of the device buyers")
put("buyers_now", len(first_buy), "buyers", "distinct buyers to date")

# ---------------------------------------------------------------------------------------------
# 5. BATCH 4's PACE, FROM THE BATCHES (pods and devices apart; Batch 3 leaned on Batches 1-2 while it is young)
# ---------------------------------------------------------------------------------------------
h("5. Batch 4's pace, from the batches' sell-through")
K = 7.0                                            # days of history weight (the adopted engine's k, design v2)
hist_pods = B[1]["pods_sold"] + B[2]["pods_sold"]
hist_days = B[1]["life"] + B[2]["life"]
mu_pods = hist_pods / hist_days                    # Batches 1-2: pods a day while on the shelf
t3 = B[3]["life"]                                  # Batch 3's pods have been on the shelf since it came
dev_in = moves[(moves.pid == DEV) & (moves.d > 0)].ts.min()
dev_out = st[(st.s > dev_in) & (st.dev <= 0)].s.min()
t3_dev = (dev_out - arrivals[3]) / DAY
pent = B[3]["empty_before"] * mu_pods              # buyers who waited through the empty days, at the usual pods pace
# new buyers a day in Batch 2's life (before devices; Batch 1 had the opening)
nb2 = sum(1 for x, t in first_buy.items() if arrivals[2] <= t < arrivals[3])
mu_dev = nb2 / B[2]["life"]
post_t_pods = (NOW - B[3]["rush_end"]) / DAY
post_t_dev = (dev_out - B[3]["rush_end"]) / DAY
post_pods = B[3]["after_pods"]
post_dev = B[3]["after_pcs"] - B[3]["after_pods"]

def shrink(x, t, mu, k=K):
    return (x + k * mu) / (t + k)

PACES = dict(
    app=(B[3]["pods_sold"] / app_pace["04a2b3c7"][1], dev_app),
    raw=(B[3]["pods_sold"] / t3, B[3]["dev_sold"] / t3_dev),
    less_waiting=((B[3]["pods_sold"] - pent) / t3, B[3]["dev_sold"] / t3_dev),
    base=(shrink(B[3]["pods_sold"] - pent, t3, mu_pods), shrink(post_dev, post_t_dev, mu_dev)),
    all_in=(shrink(B[3]["pods_sold"] - pent, t3, mu_pods), shrink(B[3]["dev_sold"], t3_dev, mu_dev)),
    after_rush=(post_pods / post_t_pods, post_dev / post_t_dev),
    low=(shrink(post_pods, post_t_pods, mu_pods), shrink(post_dev, post_t_dev, mu_dev)),
    history=(mu_pods, mu_dev),
)
cross_buyers = mu_pods * len(first_buy) / buyers_before
cal_pods = done.pcs.sum() - done.dev.sum()
cal_rate = cal_pods / ((NOW - moves.ts.min()) / DAY)
LAB = dict(app="Restock tab: sold since first stocked ÷ 1.9 days",
           raw="Batch 3 as sold, per day on the shelf (to the minute)",
           less_waiting="less the buyers who waited through 2.3 empty days",
           base="BASE: that, leaned on Batches 1–2 (pods); after the first hour, leaned on the new-buyer flow (devices)",
           all_in="devices with the first hour kept",
           after_rush="after the first hour only (raw)",
           low="after the first hour only, leaned on Batches 1–2",
           history="Batches 1–2 only (pods); new buyers a day in Batch 2 (devices)")
print(f"History: Batches 1-2 sold {hist_pods} pods in {hist_days:.2f} days on the shelf = {mu_pods:.2f} a day; "
      f"{nb2} new buyers came in Batch 2's {B[2]['life']:.2f} days = {mu_dev:.2f} a day")
print(f"Batch 3: {B[3]['pods_sold']} pods in {t3:.3f} days; {B[3]['dev_sold']} devices in {t3_dev:.3f} days (sold out "
      f"{dev_out:%d %b %H:%M}); waited through the empty days: {B[3]['empty_before']:.2f} x {mu_pods:.2f} = {pent:.1f} pods")
for k_, (p_, d_) in PACES.items():
    print(f"  {LAB[k_]:100s} pods {p_:5.2f}  devices {d_:5.2f}")
    put(f"pace_{k_}_pods", p_, "pieces/day", LAB[k_]); put(f"pace_{k_}_dev", d_, "pieces/day", LAB[k_])
print(f"Cross-checks: pods at the history pace x the buyers now / before Batch 3 = {mu_pods:.2f} x "
      f"{len(first_buy)}/{buyers_before} = {cross_buyers:.2f} a day; pods per calendar day since opening "
      f"(empty days included: waiting buyers came back) = {cal_pods}/{(NOW - moves.ts.min()) / DAY:.2f} = {cal_rate:.2f}")
put("pods_cross_buyers", cross_buyers, "pieces/day", "history x buyer base growth")
back2 = B[2]["rush_pcs"] / (B[2]["empty_before"] * mu_pods)
back3 = B[3]["rush_pods"] / (B[3]["empty_before"] * mu_pods)
print(f"Waiting buyers come back: Batch 2's first burst {B[2]['rush_pcs']} pieces against {B[2]['empty_before']:.2f} empty "
      f"days x {mu_pods:.2f} = {B[2]['empty_before'] * mu_pods:.1f} ({back2:.0%}); Batch 3's {B[3]['rush_pods']} pods against "
      f"{B[3]['empty_before'] * mu_pods:.1f} ({back3:.0%}, with new buyers and devices)")
put("waiting_back_b2", back2, "share", "first burst / pods missed while empty"); put("waiting_back_b3", back3, "share", "")
put("pods_per_calendar_day", cal_rate, "pieces/day", "all pods / days since opening")
LAM_P, LAM_D = PACES["base"]

# ---------------------------------------------------------------------------------------------
# 6. DELIVERY, ORDER RHYTHM, SPARE STOCK, FEES (measured; the adopted engine's rules, design v2)
# ---------------------------------------------------------------------------------------------
h("6. Delivery, order rhythm, spare stock, fees")
od = sorted(pd.Timestamp(v["ordered"] or v["received"]) for v in BATCHES.values())
gaps = [(b - a).days for a, b in zip(od, od[1:])]
R = min(30.0, max(7.0, float(np.mean(gaps))))
gaps_today = gaps + [(pd.Timestamp(TODAY_ORDER) - od[-1]).days]
arr = sorted(pd.Timestamp(v["received"]) for v in BATCHES.values())
gaps_arr = [(b - a).days for a, b in zip(arr, arr[1:])]
dl = [(pd.Timestamp(v["received"]) - pd.Timestamp(v["ordered"])).days for v in BATCHES.values() if v["ordered"]]
n_l = len(dl)
L = max(1.0, (sum(dl) + 7) / (n_l + 1))
SIG_L = max(0.25, math.sqrt((sum((g - L) ** 2 for g in dl) + 2 * (L / 4) ** 2) / (n_l + 1)))
pod_q = sale_moves[sale_moves.pid != DEV].q
dev_q = sale_moves[sale_moves.pid == DEV].q
LUMP_P = (pod_q ** 2).sum() / pod_q.sum()
LUMP_D = (dev_q ** 2).sum() / dev_q.sum()
x_ = np.array([v["pieces"] for v in BATCHES.values()], float)
y_ = np.array([v["fees"] for v in BATCHES.values()], float)
FEE_B, FEE_A = np.polyfit(x_, y_, 1)
def fee(n):
    return FEE_A + FEE_B * n if n > 0 else 0.0
print(f"Order days (order day, else arrival): {', '.join(f'{d:%d %b}' for d in od)} -> gaps {gaps} -> rhythm R = "
      f"{R:.1f} days (with today's order: {gaps_today}, {np.mean(gaps_today):.1f}); arrival to arrival {gaps_arr}")
print(f"Delivery: measured {dl} (Batch 3 only) blended with the 7-day guess -> L = {L:.1f} days, spread {SIG_L:.2f}")
print(f"Pieces per sale line: pods {LUMP_P:.3f}, devices {LUMP_D:.3f} (spare-stock lumpiness)")
print(f"Restocking fees: {', '.join(ps(v) for v in y_)} for {', '.join(str(int(v)) for v in x_)} pieces -> "
      f"₱{FEE_A / P:,.0f} an order + ₱{FEE_B / P:.2f} a piece")
put("rhythm_R", R, "days", "mean gap between order days (order day, else arrival), 7..30")
put("delivery_L", L, "days", "measured deliveries + one 7-day guess"); put("delivery_sigma", SIG_L, "days", "v2 rule")
put("fee_fixed", FEE_A / P, "PHP/order", "least squares on 3 batches"); put("fee_per_piece", FEE_B / P, "PHP/piece", "")

def spare(lam, days, lump, z=1.645):
    return z * math.sqrt(days * lam * lump + lam ** 2 * SIG_L ** 2)

def batch_need(lam, pos, lump, defer, R_=R, L_=L, z=1.645):
    """What ONE batch must hold: sales from its arrival until the next batch arrives (lam x R), the buyers who wait
    while the shelf is empty (defer x the shortfall during the delivery), spare stock for the delivery's doubt,
    less what is still on the shelf when it comes."""
    waiting = max(0.0, lam * L_ - pos)
    left = max(0.0, pos - lam * L_)
    ss = spare(lam, L_ + R_, lump, z)
    return dict(cycle=lam * R_, waiting=defer * waiting, spare=ss, left=left,
                need=lam * R_ + defer * waiting + ss - left)

POS_P = int(prod.loc[pods_pids].on_hand.sum())
POS_D = int(prod.on_hand[DEV])

# ---------------------------------------------------------------------------------------------
# 7. THE COMPANY FUND: at order and on pick-up (the cash branch's simulator, as in batch4-odds.py, from 17:28:58)
# ---------------------------------------------------------------------------------------------
h(f"7. The company fund, from {NOW:%a %d %b %H:%M}")
openb = done[done.bal > 0].copy()
openb["age"] = (TODAY - openb.bd).dt.days
credit_share = done[done.pm == "unpaid"].tot.sum() / done.tot.sum()
last_pay = pays.groupby("k").bd.max()
paid_full = done[(done.pm == "unpaid") & (done.bal == 0)]
d_paid = np.array([(last_pay[k] - b).days for k, b in zip(paid_full.k, paid_full.bd)])
med = np.median(d_paid)
DELAYS = np.concatenate([d_paid, openb[openb.age > med].age.values]).astype(float)
run_day = FIN["opex"] / ((TODAY - FIRST_DAY).days + 1)
FRAC = (NOW - TODAY) / DAY
def END(D):
    return D + 1 - FRAC - 1 / 86400
HORIZON = 75.0
pods_left_now = POS_P
print(f"Fund {ps(fund_now)}; buyers owe {ps(openb.bal.sum())} on {len(openb)} sales "
      f"({ps(openb[openb.age <= 1].bal.sum())} from 29-30 Nov); credit {credit_share:.1%} of sales; collected a median "
      f"{med:.0f} days after the sale ({len(d_paid)} paid in full); running costs {ps(run_day * 30)} a month")

def sim(n=args.n, pace_=LAM_P, L_fixed=None, seed=7):
    """Each trial: the fund from now, as money comes in (owed balances, the pods left) less running costs.
    Returns the pick-up time and each trial's money-in events."""
    rng = np.random.default_rng(seed)
    out = []
    ob_age, ob_amt = openb.age.values, openb.bal.values.astype(float)
    for _ in range(n):
        Lk = float(L_fixed) if L_fixed is not None else rng.triangular(5, 7, 10)
        t_ob = []
        for a in ob_age:
            pool = DELAYS[DELAYS >= a]
            dd = rng.choice(pool) if len(pool) else a + 7
            t_ob.append(END(dd - a))
        lam = pace_ * rng.lognormal(0.0, 0.35)
        t_s = np.cumsum(rng.exponential(1 / lam, pods_left_now))
        on_credit = rng.random(pods_left_now) < credit_share
        dd_new = rng.choice(DELAYS, pods_left_now)
        t_in = np.where(on_credit, END(np.floor(t_s + FRAC) + dd_new), t_s)
        ev_t = np.concatenate([t_ob, t_in]); ev_a = np.concatenate([ob_amt, np.full(pods_left_now, 34000.0)])
        o = np.argsort(ev_t)
        ev_t, cum = ev_t[o], np.cumsum(ev_a[o])
        out.append((Lk, ev_t, cum, fund_now + cum - run_day * ev_t))    # the fund just after each money-in event
    return out

def fund_at(tr, t):
    _, ev_t, cum, _ = tr
    i = np.searchsorted(ev_t, t, side="right")
    return fund_now + (cum[i - 1] if i > 0 else 0.0) - run_day * max(0.0, t)

def money(paths, cost, extra_days=(4, 7)):
    """Short on pick-up?, top-up, days waiting for the money if nobody tops up, and the fund for the next batch
    (after paying this one; any gap topped up by the owners) a few days after pick-up. Excludes the new batch's own
    sales (most are on credit and come in about 9 days later), so the next-batch figures are on the low side."""
    short, top, wait, never, nxt = [], [], [], [], {d: [] for d in extra_days}
    for tr in paths:
        tp = tr[0]
        f = fund_at(tr, tp)
        short.append(f < cost); top.append(max(0.0, cost - f))
        if f >= cost:
            wait.append(0.0)
        else:
            ok = np.flatnonzero((tr[1] > tp) & (tr[3] >= cost))
            wait.append((tr[1][ok[0]] if len(ok) else HORIZON) - tp)
            never.append(len(ok) == 0)
        for d in extra_days:
            nxt[d].append(fund_at(tr, tp + d) - f + max(0.0, f - cost))
    short, top, wait = np.array(short), np.array(top), np.array(wait)
    return dict(p_short=short.mean(), topup_p50=np.median(top[short]) if short.any() else 0.0,
                wait_mean=wait.mean(), p_never=float(np.sum(never)) / len(short),
                nxt={d: np.array(v) for d, v in nxt.items()})

PATHS = sim()
f_pick = np.array([fund_at(tr, tr[0]) for tr in PATHS])
q = {c: np.percentile(f_pick, 100 - c) for c in (50, 75, 80, 90)}
print(f"Fund on pick-up (delivery 5-7-10 days, {args.n:,} trials): P5 {ps(np.percentile(f_pick, 5))}, "
      f"P20 {ps(q[80])}, P50 {ps(q[50])}, P95 {ps(np.percentile(f_pick, 95))}")
print(f"  so the fund alone pays, on pick-up: {ps(q[50])} half the time, {ps(q[75])} 3 times in 4, {ps(q[80])} 4 times "
      f"in 5, {ps(q[90])} 9 times in 10; at order (today): {ps(fund_now)}")
for c, v in q.items():
    put(f"fund_pickup_p{100 - c}", v / P, "PHP", f"the fund pays this on pick-up {c}% of the time")
put("fund_now", fund_now / P, "PHP", "Finance cash at 17:28:58")
put("owed_by_buyers", openb.bal.sum() / P, "PHP", "receivables")
put("credit_share", credit_share, "share", "credit / net sales to date")
put("collection_median_days", med, "days", "credit sales paid in full")

# ---------------------------------------------------------------------------------------------
# 8. BATCH 4: what one batch must hold, what the fund pays, and the order (per line and flavour)
# ---------------------------------------------------------------------------------------------
h("8. Batch 4")
DEFER_P, DEFER_D = 1.0, 0.0     # pods: buyers waited and came back (rushes of 8 and 18 pieces); devices: new buyers
need_p = batch_need(LAM_P, POS_P, LUMP_P, DEFER_P)
need_d = batch_need(LAM_D, POS_D, LUMP_D, DEFER_D)
NEED_P, NEED_D = need_p["need"], need_d["need"]
print(f"Pace: pods {LAM_P:.2f} a day, devices {LAM_D:.2f} a day. Delivery {L:.0f} days; next batch {R:.1f} days later.")
for nm, nd, lam, pos in (("pods", need_p, LAM_P, POS_P), ("devices", need_d, LAM_D, POS_D)):
    print(f"  {nm:8s}: sales until the next batch {nd['cycle']:5.1f} + waiting buyers {nd['waiting']:4.1f} + spare "
          f"{nd['spare']:4.1f} - left on arrival {nd['left']:4.1f} = {nd['need']:5.1f} pieces "
          f"(on the shelf now {pos}; {lam * L:.1f} would sell during the delivery)")
UNIT_P, UNIT_D = 16500, 20000

def compose(np_need, nd_need, budget, unit_p=UNIT_P, unit_d=UNIT_D):
    """The most pieces the budget buys with fees, pods and devices filled to the same share of what each needs."""
    tot_need = np_need + nd_need
    best = (0, 0, 0.0)
    for T in range(1, int(math.ceil(tot_need)) + 1):
        p_ = int(round(T * np_need / tot_need)); d_ = T - p_
        c = p_ * unit_p + d_ * unit_d + fee(T)
        if c <= budget:
            best = (p_, d_, c)
    return best

def flavour_split(n_pods):
    """BLXCK flavours by Batch 3's own speed per day on the shelf, leaned on the line's average (k = 7 days); each
    flavour is filled to its share of (order + on the shelf), less what it has; largest remainder."""
    g = prod[prod.line == "BLXCK Signature"].copy()
    days_on = {}
    for pid in g.index:
        z = sale_moves[(sale_moves.pid == pid) & (sale_moves.ts_sale >= arrivals[3])]
        out_t = z.ts_sale.max() if g.on_hand[pid] == 0 else NOW
        days_on[pid] = (out_t - arrivals[3]) / DAY
    g["sold"] = [int(sale_moves[(sale_moves.pid == p) & (sale_moves.ts_sale >= arrivals[3])].q.sum()) for p in g.index]
    g["last_sale"] = [sale_moves[(sale_moves.pid == p) & (sale_moves.ts_sale >= arrivals[3])].ts_sale.max() for p in g.index]
    g["days_on"] = pd.Series(days_on)
    rbar = g.sold.sum() / g.days_on.sum()
    g["speed"] = (g.sold + K * rbar) / (g.days_on + K)
    g["share"] = g.speed / g.speed.sum()
    target = g.share * (n_pods + g.on_hand.sum())
    want = (target - g.on_hand).clip(lower=0)
    want = want * n_pods / want.sum() if want.sum() > 0 else want
    base = np.floor(want).astype(int)
    rem = n_pods - base.sum()
    # largest remainder; a tie goes to the flavour that reached its sales sooner
    order_ = sorted(g.index, key=lambda p: (-round(want[p] - base[p], 9), g.last_sale[p] if pd.notna(g.last_sale[p]) else NOW))
    for pid in order_[:rem]:
        base[pid] += 1
    g["order"] = base
    return g

budget80 = q[80]
rec_p, rec_d, rec_c = compose(NEED_P, NEED_D, budget80)
REC = rec_p + rec_d
fill = REC / (NEED_P + NEED_D)
split = flavour_split(rec_p)
print(f"Unlimited by money: {NEED_P:.1f} pods + {NEED_D:.1f} devices = {NEED_P + NEED_D:.1f} pieces, "
      f"{ps(NEED_P * UNIT_P + NEED_D * UNIT_D + fee(NEED_P + NEED_D))} with fees")
print(f"RECOMMENDED (what the fund pays on pick-up 4 times in 5, {ps(budget80)}): {REC} pieces = {rec_p} BLXCK pods + "
      f"{rec_d} devices, {ps(rec_p * UNIT_P + rec_d * UNIT_D)} goods + {ps(fee(REC))} fees = {ps(rec_c)}; "
      f"{fill:.0%} of what one batch needs")
print("  per flavour: " + ", ".join(f"{r.flavour} {int(r.order)}" for r in split.sort_values("order", ascending=False).itertuples())
      + f"; device {rec_d}")
print("  BLXCK speed (pods a day on the shelf, leaned): " + ", ".join(
    f"{r.flavour} {r.sold} sold/{r.days_on:.2f} d -> {r.speed:.2f}" for r in split.itertuples()))
m_rec = money(PATHS, rec_c)
print(f"  on pick-up: short {m_rec['p_short']:.1%} (median top-up {ps(m_rec['topup_p50'])}); at order today it is "
      f"{ps(rec_c - fund_now)} short")
gp_rec = rec_p * (34000 - UNIT_P) + rec_d * (35000 - UNIT_D)
print(f"  gross profit when sold {ps(gp_rec)}; {(gp_rec - fee(REC)) / rec_c:.0%} on the money")
for k_, v_ in dict(rec_pieces=REC, rec_pods=rec_p, rec_devices=rec_d, rec_cost=rec_c / P, rec_goods=(rec_c - fee(REC)) / P,
                   rec_fee=fee(REC) / P, need_pods=NEED_P, need_devices=NEED_D, rec_fill=fill,
                   rec_p_short_pickup=m_rec["p_short"], rec_topup_p50=m_rec["topup_p50"] / P,
                   rec_gross_profit=gp_rec / P).items():
    put(k_, v_, "", "Batch 4 recommendation")
put("rec_flavours", {r.flavour: int(r.order) for r in split.itertuples()}, "pieces", "BLXCK split")

# when the recommended batch runs out (base pace), and when the one after it is needed
arr4 = NOW.normalize() + pd.Timedelta(days=L) + pd.Timedelta(hours=18, minutes=45)
pods_out_now = NOW + pd.Timedelta(days=POS_P / LAM_P)
pods_after = rec_p - need_p["waiting"] + need_p["left"]
dev_days = rec_d / LAM_D
lasts = pods_after / LAM_P
print(f"  at the base pace: the 13 pods last until about {pods_out_now:%a %d %b}; Batch 4 comes about {arr4:%a %d %b}; "
      f"{need_p['waiting']:.1f} waiting pods go first; the rest last {lasts:.1f} days (pods) and {dev_days:.1f} days "
      f"(devices): order Batch 5 by about {(arr4 + pd.Timedelta(days=lasts - L)):%a %d %b}")
put("b4_pods_last_days", lasts, "days", "after the waiting buyers, base pace")

# variants: what today's fund buys at order; the owners' ₱8,000 reserve; the line test add-on
at_p, at_d, at_c = compose(NEED_P, NEED_D, fund_now)
res_p, res_d, res_c = compose(NEED_P, NEED_D, RESERVE)
m_res = money(PATHS, res_c)
split_res = flavour_split(res_p)
xm_n = 2 * len(xmax_fast)
xm_c = xm_n * 16000
print(f"At order today the fund buys {at_p + at_d} pieces ({at_p} pods, {at_d} devices) for {ps(at_c)}")
print(f"With the owners' reserve ({ps(RESERVE)}): {res_p + res_d} pieces = {res_p} pods + {res_d} devices, {ps(res_c)}; "
      f"on pick-up the fund is short {m_res['p_short']:.1%} of the time, median top-up {ps(m_res['topup_p50'])}")
print("  per flavour: " + ", ".join(f"{r.flavour} {int(r.order)}" for r in split_res.sort_values("order", ascending=False).itertuples()))
# if the supplier sells only 3 of a flavour (every batch so far came as 3 a flavour): 3 each of the fastest flavours
# (by the split's order, then speed) that fit the same budget, devices as recommended
ranked = split.sort_values(["order", "speed"], ascending=False)
n3 = 0
while n3 < len(ranked) and (3 * (n3 + 1)) * UNIT_P + rec_d * UNIT_D + fee(3 * (n3 + 1) + rec_d) <= budget80:
    n3 += 1
c3 = 3 * n3 * UNIT_P + rec_d * UNIT_D + fee(3 * n3 + rec_d)
print(f"If only 3s: 3 each of {', '.join(ranked.flavour[:n3])} = {3 * n3} pods + {rec_d} devices, {ps(c3)} with fees")
put("threes_pods", 3 * n3, "pieces", "3 a flavour, fastest first"); put("threes_cost", c3 / P, "PHP", "with fees")
lasts_res = (res_p - need_p["waiting"] + need_p["left"]) / LAM_P
print(f"  at the base pace its pods last {lasts_res:.1f} days after the waiting buyers ({lasts_res - lasts:.1f} more), "
      f"devices {res_d / LAM_D:.1f} days; Batch 5 by about {(arr4 + pd.Timedelta(days=lasts_res - L)):%a %d %b}")
put("reserve_pods_last_days", lasts_res, "days", "base pace")
print(f"Line test add-on (if the supplier still has it): XBLACK MAX {', '.join(xmax_fast.flavour)} x 2 = {xm_n} pods, "
      f"{ps(xm_c)} + {ps(fee(REC + xm_n) - fee(REC))} more fees")
for k_, v_ in dict(at_order_pieces=at_p + at_d, reserve_pieces=res_p + res_d, reserve_pods=res_p, reserve_devices=res_d,
                   reserve_cost=res_c / P, reserve_p_short=m_res["p_short"], reserve_topup_p50=m_res["topup_p50"] / P,
                   linetest_cost=xm_c / P).items():
    put(k_, v_, "", "variants")
put("reserve_flavours", {r.flavour: int(r.order) for r in split_res.itertuples()}, "pieces", "BLXCK split at ₱8,000")

# Batch 5: the fund a few days after Batch 4's pick-up (Batch 4 paid, any gap topped up; its own sales left out)
for d_ in (4, 7):
    v = m_rec["nxt"][d_]
    print(f"Batch 5's money {d_} days after Batch 4's pick-up: P20 {ps(np.percentile(v, 20))}, P50 {ps(np.percentile(v, 50))}; "
          f"holds another {ps(rec_c)} {np.mean(v >= rec_c):.0%} of the time")
    put(f"b5_fund_p50_plus{d_}", np.percentile(v, 50) / P, "PHP", "after paying Batch 4; its own sales left out")
    put(f"b5_pays_same_plus{d_}", np.mean(v >= rec_c), "share", "fund >= another recommended batch")

# ---------------------------------------------------------------------------------------------
# 9. 383 -> THE RECOMMENDATION, FACTOR BY FACTOR (each step from the one before)
# ---------------------------------------------------------------------------------------------
h("9. The Restock tab's 383 against Batch 4, factor by factor")
steps_ = []
cur = prod[["line", "cost", "on_hand"]].copy()
cur["n"] = prod.app.astype(float)
def snap(label, why):
    pcs = cur.n.sum(); cost = (cur.n * cur.cost).sum()
    steps_.append(dict(step=label, why=why, pieces=pcs, cost=cost))
snap("Restock tab today", "pace × 24 days − on the shelf, rounded up, for every product with a sale")
cur["n"] = [app_plan(r.on_hand, *app_pace[p], exact=True)[0] for p, r in prod.iterrows()]
snap("1. No rounding up per flavour", "the same sum without Math.ceil on each of 21 products")
cur.loc[cur.line.isin(["Black TEO", "XBLACK MAX"]), "n"] = 0.0
snap("2. Line decision", "Black TEO (slowest line) and XBLACK MAX (sold out since 6 Nov) are not on the shelf; the shop's "
     "pod buyers are one pool, served by the line that is")
bl = cur.line == "BLXCK Signature"
def set_pods(total):
    cur.loc[bl, "n"] = 0.0
    cur.loc["04a2b3c7", "n"] = total                # one pooled figure for the line (cost is the same per pod)
set_pods(PACES["less_waiting"][0] * 24 - POS_P); cur.loc[DEV, "n"] = PACES["after_rush"][1] * 24 - POS_D
snap("3a. Pace: take out the first hour", f"pods less the {pent:.0f} who waited through the empty days "
     f"({PACES['app'][0]:.2f} → {PACES['less_waiting'][0]:.2f} a day); devices after the first hour "
     f"({PACES['app'][1]:.2f} → {PACES['after_rush'][1]:.2f})")
set_pods(LAM_P * 24 - POS_P); cur.loc[DEV, "n"] = LAM_D * 24 - POS_D
snap("3b. Pace: lean on the batches before while Batch 3 is 2 days old",
     f"pods {PACES['less_waiting'][0]:.2f} → {LAM_P:.2f} a day; devices {PACES['after_rush'][1]:.2f} → {LAM_D:.2f}")
set_pods(need_p["cycle"] + need_p["waiting"] - need_p["left"] - 0 * POS_P); cur.loc[DEV, "n"] = need_d["cycle"]
snap("4. Cover: one batch, not 24 days", f"pods: {R:.1f} days until the next batch + the {need_p['waiting']:.1f} who wait "
     f"while the shelf is empty; devices: {R:.1f} days (new buyers don't wait)")
set_pods(NEED_P); cur.loc[DEV, "n"] = NEED_D
snap("5. Spare stock for the delivery's doubt", f"pods +{need_p['spare']:.1f}, devices +{need_d['spare']:.1f} "
     f"(95%, delivery {L:.0f} ± {SIG_L:.2f} days)")
set_pods(rec_p); cur.loc[DEV, "n"] = rec_d
snap("6. Money check", f"what the fund pays on pick-up 4 times in 5 ({ps(budget80)} with {ps(fee(REC))} of fees)")
prev = None
for s_ in steps_:
    dp = "" if prev is None else f"{s_['pieces'] - prev['pieces']:+7.1f} pcs {ps(s_['cost'] - prev['cost'], True):>10s}"
    print(f"  {s_['step']:58s} {s_['pieces']:7.1f} pcs {ps(s_['cost']):>9s}  {dp}")
    prev = s_
assert abs(steps_[-1]["pieces"] - REC) < 1e-9
gap = steps_[0]["pieces"] - REC
pace_drop = steps_[2]["pieces"] - steps_[4]["pieces"]
pace_drop_c = steps_[2]["cost"] - steps_[4]["cost"]
cover_net = steps_[6]["pieces"] - steps_[4]["pieces"]
print(f"  pace window {-pace_drop:+.1f} pcs, {ps(-pace_drop_c, True)} = {pace_drop / gap:.0%} of the {gap:.0f}-piece gap; "
      f"cover + spare together {cover_net:+.1f} pcs, {ps(steps_[6]['cost'] - steps_[4]['cost'], True)}")
print(f"  Batch 4 is {REC / steps_[0]['pieces']:.0%} of the Restock tab's pieces; the Restock tab's ₱ is "
      f"{steps_[0]['cost'] / fund_now:.1f} x the fund now and {steps_[0]['cost'] / budget80:.1f} x what it pays on pick-up "
      f"4 times in 5; steady pace {LAM_P + LAM_D:.2f} pieces a day; Batch 3's weight in the pods' pace {t3 / (t3 + K):.0%}")
need_in = rec_c - fund_now + run_day * 7
print(f"  For Batch 4 on a 7-day pick-up, {ps(need_in)} must come in ({need_in / openb.bal.sum():.0%} of what buyers owe); "
      f"if the 13 pods are still on the shelf after the 7-day delivery, the pods' pace is under {POS_P / L:.2f} a day")
put("pace_share_of_gap", pace_drop / gap, "share", ""); put("need_in_by_pickup", need_in / P, "PHP", "7-day pick-up")
put("factor_steps", [dict(step=s_["step"], pieces=round(s_["pieces"], 1), cost=round(s_["cost"] / P)) for s_ in steps_],
    "", "goods at cost, each step from the one before")

# ---------------------------------------------------------------------------------------------
# 10. SENSITIVITY
# ---------------------------------------------------------------------------------------------
h("10. Sensitivity")
SC = [("Rush (the Restock tab's pace)", "app"), ("Batch 3 as sold, per day on the shelf", "raw"),
      ("Devices with the first hour kept", "all_in"), ("BASE", "base"), ("After the first hour only", "low"),
      ("Batches 1-2 only", "history")]
SENS = []
print(f"  {'pace (pods / devices a day)':44s} {'one batch needs':>22s}  {'fund pays (P20)':>15s}  {'order':>22s}  pods last")
for lab, key in SC:
    lp, ld = PACES[key]
    np_ = batch_need(lp, POS_P, LUMP_P, DEFER_P)["need"]; nd_ = batch_need(ld, POS_D, LUMP_D, DEFER_D)["need"]
    paths = PATHS if key == "base" else sim(n=3000, pace_=lp, seed=5)
    bud = np.percentile([fund_at(tr, tr[0]) for tr in paths], 20)
    p_, d_, c_ = compose(np_, nd_, bud)
    w_ = max(0.0, lp * L - POS_P)
    last_ = (p_ - w_ + max(0.0, POS_P - lp * L)) / lp
    SENS.append(dict(scenario=lab, pods_pace=lp, dev_pace=ld, need=np_ + nd_,
                     need_cost=np_ * UNIT_P + nd_ * UNIT_D + fee(np_ + nd_), budget=bud, pods=p_, devices=d_, cost=c_,
                     pods_last=last_))
    print(f"  {lab:32s} {lp:5.2f} / {ld:4.2f}  {np_ + nd_:6.1f} pcs {ps(np_ * UNIT_P + nd_ * UNIT_D + fee(np_ + nd_)):>9s}  "
          f"{ps(bud):>15s}  {p_:3d} pods + {d_:2d} dev {ps(c_):>7s}  {last_:5.1f} d")
put("sensitivity_pace", [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in s_.items()} for s_ in SENS], "", "")

print("  The recommended order under each pace (is it short or long?):")
for s_ in SENS:
    lp, ld = s_["pods_pace"], s_["dev_pace"]
    w_ = max(0.0, lp * L - POS_P)
    pl = (rec_p - w_ + max(0.0, POS_P - lp * L)) / lp
    s_["rec_pods_last"] = pl; s_["rec_dev_last"] = rec_d / ld
    print(f"    {s_['scenario']:36s} " + (f"pods last {pl:5.1f} days after arrival" if pl > 0 else
          f"pods gone on arrival ({-pl * lp:.0f} waiting buyers left over)") + f", devices {rec_d / ld:5.1f} days")

ONE = []
print("  One driver at a time (base otherwise): what one batch needs, and the order the fund pays")
for lab, kw in [("history weight k = 3.5 days", dict(k=3.5)), ("history weight k = 14 days", dict(k=14.0)),
                ("rhythm 7 days (weekly)", dict(R_=7.0)), (f"rhythm {np.mean(gaps_today):.1f} (with today's order)",
                                                           dict(R_=float(np.mean(gaps_today)))),
                (f"rhythm {np.mean(gaps_arr):.0f} (arrival to arrival)", dict(R_=float(np.mean(gaps_arr)))),
                ("waiting pods: half come back", dict(dp=0.5)), ("waiting pods: none come back", dict(dp=0.0)),
                ("devices: waiting buyers come back", dict(dd=1.0)), ("no spare stock", dict(z=0.0)),
                ("spare stock at 90%", dict(z=1.2816))]:
    k_ = kw.get("k", K)
    lp = shrink(B[3]["pods_sold"] - pent, t3, mu_pods, k_); ld = shrink(post_dev, post_t_dev, mu_dev, k_)
    Rx = kw.get("R_", R); z = kw.get("z", 1.645)
    np_ = batch_need(lp, POS_P, LUMP_P, kw.get("dp", DEFER_P), R_=Rx, z=z)["need"]
    nd_ = batch_need(ld, POS_D, LUMP_D, kw.get("dd", DEFER_D), R_=Rx, z=z)["need"]
    p_, d_, c_ = compose(np_, nd_, budget80)
    ONE.append(dict(change=lab, need=round(np_ + nd_, 1), pods=p_, devices=d_, cost=round(c_ / P)))
    print(f"    {lab:40s} pace {lp:4.2f}/{ld:4.2f}  needs {np_ + nd_:5.1f} pcs  -> order {p_} pods + {d_} devices {ps(c_)}")
for c in (50, 75, 90):
    p_, d_, c_ = compose(NEED_P, NEED_D, q[c])
    m_ = money(PATHS, c_)
    ONE.append(dict(change=f"fund pays it {c}% of the time", need=round(NEED_P + NEED_D, 1), pods=p_, devices=d_,
                    cost=round(c_ / P), p_short=round(m_["p_short"], 3)))
    print(f"    fund pays it {c}% of the time ({ps(q[c])}): {p_} pods + {d_} devices {ps(c_)}; short {m_['p_short']:.0%}")
for Lf in (5, 7, 10):
    paths = sim(n=3000, L_fixed=Lf, seed=5)
    bud = np.percentile([fund_at(tr, tr[0]) for tr in paths], 20)
    nb = batch_need(LAM_P, POS_P, LUMP_P, DEFER_P, L_=Lf)["need"]; nbd = batch_need(LAM_D, POS_D, LUMP_D, DEFER_D, L_=Lf)["need"]
    p_, d_, c_ = compose(nb, nbd, bud)
    ONE.append(dict(change=f"delivery {Lf} days", need=round(nb + nbd, 1), pods=p_, devices=d_, cost=round(c_ / P)))
    print(f"    delivery exactly {Lf} days: fund P20 {ps(bud)} -> {p_} pods + {d_} devices {ps(c_)}")
put("sensitivity_one_at_a_time", ONE, "", "")

# ---------------------------------------------------------------------------------------------
# 11. ONE BATCH OR A MONTH? And when is there enough history for the pace-based plan?
# ---------------------------------------------------------------------------------------------
h("11. One batch or a month?")
d24 = SETTINGS["lead"] + SETTINGS["buffer"] + SETTINGS["cover"]
app_at_base = (LAM_P * d24 - POS_P, LAM_D * d24 - POS_D)
print(f"The Restock tab's {d24} days = {SETTINGS['lead']} delivery + {SETTINGS['buffer']} spare + {SETTINGS['cover']} "
      f"cover: today's shelf covers the delivery, so the order itself covers {SETTINGS['cover']} days after it arrives + "
      f"{SETTINGS['buffer']} spare: one batch of about 2 weeks, not a month.")
print(f"  At the base pace it would say {app_at_base[0]:.0f} pods + {app_at_base[1]:.0f} devices = "
      f"{sum(app_at_base):.0f} pieces, {ps(app_at_base[0] * UNIT_P + app_at_base[1] * UNIT_D)} (vs 383 at the rush pace)")
day_cost = LAM_P * UNIT_P + LAM_D * UNIT_D
day_pcs = LAM_P + LAM_D
RH = []
print(f"  {'plan':28s} {'orders/mo':>9s} {'pcs/order':>9s} {'fees/mo':>8s} {'avg stock':>9s} {'at 3%/mo':>8s}   "
      f"{'Batch 4 at that size: pieces, cost, short on pick-up, median top-up, days waiting for money without one':s}")
for lab, Rx in [("weekly (7 days)", 7.0), (f"measured rhythm ({R:.1f} days)", R), ("monthly (30 days)", 30.0)]:
    np_ = batch_need(LAM_P, POS_P, LUMP_P, DEFER_P, R_=Rx)["need"]; nd_ = batch_need(LAM_D, POS_D, LUMP_D, DEFER_D, R_=Rx)["need"]
    per_order = (LAM_P + LAM_D) * Rx                       # once running: each order replaces what sold since the last
    per_mo = 30.0 / Rx
    fees_mo = per_mo * fee(per_order)
    ss_cost = spare(LAM_P, L + Rx, LUMP_P) * UNIT_P + spare(LAM_D, L + Rx, LUMP_D) * UNIT_D
    avg_stock = (LAM_P * UNIT_P + LAM_D * UNIT_D) * Rx / 2 + ss_cost
    first_cost = np_ * UNIT_P + nd_ * UNIT_D + fee(np_ + nd_)
    m_ = money(PATHS, first_cost)
    never = m_["p_never"] > 0.5
    RH.append(dict(plan=lab, R=Rx, orders_month=per_mo, pieces_order=per_order, fees_month=fees_mo / P,
                   avg_stock=avg_stock / P, money_cost_month=avg_stock * WACC_MONTH / P, first_order_pieces=np_ + nd_,
                   first_order_cost=first_cost / P, p_short=m_["p_short"], topup_p50=m_["topup_p50"] / P,
                   wait_days=None if never else m_["wait_mean"], wait_cost=None if never else m_["wait_mean"] * empty_day))
    print(f"  {lab:28s} {per_mo:9.1f} {per_order:9.1f} {ps(fees_mo):>8s} {ps(avg_stock):>9s} {ps(avg_stock * WACC_MONTH):>8s}   "
          f"{np_ + nd_:5.1f} pcs {ps(first_cost):>8s}, short {m_['p_short']:.0%}, top-up {ps(m_['topup_p50'])}, "
          + ("never from the fund alone" if never else f"{m_['wait_mean']:.1f} days (₱{m_['wait_mean'] * empty_day:,.0f})"))
m_rec_w = money(PATHS, rec_c)
print(f"  {'recommended (the fund pays)':28s} {'':9s} {'':9s} {'':8s} {'':9s} {'':8s}   {REC:5d} pcs {ps(rec_c):>8s}, "
      f"short {m_rec_w['p_short']:.0%}, top-up {ps(m_rec_w['topup_p50'])}, {m_rec_w['wait_mean']:.1f} days "
      f"(₱{m_rec_w['wait_mean'] * empty_day:,.0f})")
put("rec_wait_days", m_rec_w["wait_mean"], "days", "mean days waiting for money on pick-up, no top-up")
fee_save = (RH[0]["fees_month"] - RH[1]["fees_month"])
print(f"  Fees: weekly costs {ps(fee_save * P)} a month more than the measured rhythm, "
      f"{ps((RH[0]['fees_month'] - RH[2]['fees_month']) * P)} more than monthly; one empty day costs ₱{empty_day:,.0f}")
put("fees_weekly_vs_rhythm", fee_save, "PHP/month", "")
month_stock = 30 * day_cost
print(f"  A month of stock at the base pace: {30 * day_pcs:.0f} pieces, {ps(month_stock)} at cost; the fund holds "
      f"{ps(fund_now)} and pays about {ps(q[80])} on pick-up 4 times in 5")
put("one_batch_or_month", RH, "", "base pace; avg stock = half the cycle + spare, at cost; money cost at 3% a month")
put("month_of_stock_cost", month_stock / P, "PHP", "30 days x base pace x cost")

# Enough history: how the spread of the estimates shrinks with each batch
h("11b. Enough history for the pace-based plan")
from math import sqrt
T95 = {1: 6.314, 2: 2.920, 3: 2.353, 4: 2.132, 5: 2.015, 6: 1.943, 7: 1.895, 8: 1.860, 9: 1.833, 10: 1.812,
       11: 1.796, 12: 1.782, 13: 1.771, 14: 1.761}           # Student t, 95th percentile, by degrees of freedom
batch_paces = [B[1]["pace"], B[2]["pace"]]
cv2 = float(np.std(batch_paces, ddof=1) / np.mean(batch_paces))
cv3_vals = batch_paces + [LAM_P]
cv3 = float(np.std(cv3_vals, ddof=1) / np.mean(cv3_vals))
cv_rhythm = float(np.std(gaps_today, ddof=1) / np.mean(gaps_today))
poisson_cv = 1 / sqrt(30)
def half_width(cv, n):
    return T95[n - 1] * cv / sqrt(n)
TOL = 0.25
def n_needed(cv):
    return next(n for n in range(2, 16) if half_width(cv, n) <= TOL)
print(f"Each batch's pace over its life: {', '.join(f'{v:.2f}' for v in batch_paces)} pods a day (Batches 1-2, sold "
      f"out); batch to batch they differ by {cv2:.0%} (coefficient of variation); with Batch 3's base pace {LAM_P:.2f}: "
      f"{cv3:.0%}. A 30-piece batch alone is ±{1.645 * poisson_cv:.0%} by chance (90%).")
print(f"  90% range of the shop's pace after n batches (± share of the middle):")
print("   n: " + "  ".join(f"{n:>4d}" for n in range(2, 11)))
print(f"   at {cv2:.0%}: " + "  ".join(f"{half_width(cv2, n):4.0%}" for n in range(2, 11)))
print(f"   at {cv3:.0%}: " + "  ".join(f"{half_width(cv3, n):4.0%}" for n in range(2, 11)))
n_pace = (n_needed(cv3), n_needed(cv2))
cv_deliv = SIG_L / L
print(f"  Now, with 3 batches: pace ±{half_width(cv3, 3):.0%} to ±{half_width(cv2, 3):.0%}; order rhythm "
      f"{np.mean(gaps_today):.1f} days ±{half_width(cv_rhythm, len(gaps_today)):.0%} ({len(gaps_today)} gaps, 2 of them "
      f"arrival days); delivery {L:.0f} days, measured once (spread {SIG_L:.2f} days is the starting guess)")
put("pace_halfwidth_now", [half_width(cv3, 3), half_width(cv2, 3)], "share", "90% range, 3 batches")
put("rhythm_halfwidth_now", half_width(cv_rhythm, len(gaps_today)), "share", "")
print(f"  Within ±{TOL:.0%} after {n_pace[0]} to {n_pace[1]} batches. Order rhythm (gaps {gaps_today}, {cv_rhythm:.0%}): "
      f"within ±{TOL:.0%} after {n_needed(cv_rhythm)} gaps; it now has {len(gaps_today)} (2 of them arrival days).")
# what ±25% means in pesos: a quarter of one batch's sales at the base pace
q_err = TOL * day_pcs * R
print(f"  ±{TOL:.0%} of {R:.1f} days of sales = ±{q_err:.0f} pieces a batch: about {q_err / day_pcs:.1f} days of sales, "
      f"₱{q_err / day_pcs * empty_day:,.0f} of profit at ₱{empty_day:,.0f} an empty day")
weeks = [n * np.mean([B[1]['life'], B[2]['life']]) / 7 for n in n_pace]
print(f"  At the batches' average life ({np.mean([B[1]['life'], B[2]['life']]):.1f} days) that is about "
      f"{weeks[0]:.0f} to {weeks[1]:.0f} weeks with stock on the shelf; at weekly batches about {n_pace[0]} to {n_pace[1]} weeks")
put("cv_batch_pace_b12", cv2, "share", "Batches 1-2 life pace"); put("cv_batch_pace_b123", cv3, "share", "with Batch 3 base")
put("batches_for_25pct", list(n_pace), "batches", "90% half-width <= 25%"); put("gaps_for_25pct", n_needed(cv_rhythm), "gaps", "")
put("cv_rhythm", cv_rhythm, "share", "order-day gaps incl. today")
n_deliv = n_needed(cv_deliv)
print(f"  Delivery (spread {cv_deliv:.0%} of {L:.0f} days until measured): within ±{TOL:.0%} after {n_deliv} measured deliveries")
put("deliveries_for_25pct", n_deliv, "deliveries", "at the starting-guess spread")
b_pace = n_pace[1]                          # sold-out batches (Batches 1-2 count)
b_deliv = 2 + n_deliv                       # deliveries are measured from Batch 3 on
b_gaps = 3 + n_needed(cv_rhythm)            # real order-to-order gaps, from Batch 3's order day on
b_switch = max(b_pace, b_deliv, b_gaps)
switch_day = arr4 + pd.Timedelta(days=7 * (b_switch - 4) + 7)
print(f"  RULE: plan per batch until Batch {b_switch} has sold out (pace: {b_pace} sold-out batches; delivery: Batches 3-{b_deliv} "
      f"= {n_deliv} measured; rhythm: {n_needed(cv_rhythm)} order-to-order gaps from Batch 3's order day), every order and "
      f"arrival day recorded, and the batch paces' 90% range then within ±{TOL:.0%}. Then switch to pace x (delivery + "
      f"rhythm) + spare. At weekly batches from {arr4:%d %b} that is about {switch_day:%d %b %Y}: the first monthly review.")
put("switch_batch", b_switch, "batch", "max of pace, delivery and rhythm needs"); put("switch_date_weekly", f"{switch_day:%Y-%m-%d}", "", "")

# ---------------------------------------------------------------------------------------------
# 12. THE REORDER POINT AND THE LOW-STOCK ALERTS (set from the rush on 30 Nov)
# ---------------------------------------------------------------------------------------------
h("12. Reorder point and alerts at the base pace")
rop_p = LAM_P * L + spare(LAM_P, L, LUMP_P)
rop_d = LAM_D * L + spare(LAM_D, L, LUMP_D)
print(f"Reorder point (delivery + spare): pods {rop_p:.1f}, devices {rop_d:.1f} (was 22.6 for the shop at 2.01 a day). "
      f"Pods on the shelf + on the way: {POS_P} -> order now.")
print("Alerts now: " + ", ".join(f"{r.flavour} {r.alert}" for r in prod[prod.line == "BLXCK Signature"].itertuples())
      + f"; device {prod.alert[DEV]} (the Restock tab's suggested alerts at the rush, about 1.5 days after Batch 3 came: "
      f"Bubblegum ceil(3 / 1.5 x 10) = {math.ceil(3 / 1.5 * 10)}, the device ceil(8 / 1.5 x 10) = {math.ceil(8 / 1.5 * 10)})")
put("rop_pods", rop_p, "pieces", "base pace"); put("rop_devices", rop_d, "pieces", "base pace")

if not args.no_json:
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "batch4-order-size_metrics.json")
    with open(path, "w") as f:
        json.dump(dict(as_of=NOW.strftime("%Y-%m-%dT%H:%M:%S Manila"), trials=args.n, metrics=METRICS,
                       checks=[dict(what=w, mine=float(m), source=float(t), ok=bool(o)) for w, m, t, o in CHECKS]),
                  f, indent=1, ensure_ascii=False, default=float)
    print(f"\nwrote {path}")
print(f"{sum(c[3] for c in CHECKS)} of {len(CHECKS)} checks agree")
