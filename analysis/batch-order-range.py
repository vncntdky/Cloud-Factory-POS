#!/usr/bin/env python3
"""Per-batch restock: the minimum and the maximum order, and where the suggestion sits (30 Nov - 1 Dec 2026).

Every number in analysis/batch-order-range.md comes from this script:  python3 analysis/batch-order-range.py
Options: --no-json (don't write analysis/batch-order-range_metrics.json). Runs offline in a few seconds with numpy and
pandas. No Monte Carlo: the money odds are exact (a Poisson-binomial over what buyers owe, by dynamic programming), the
same rule as batch_plan() (analysis/risk-and-opportunity.md, Page 3; build design M2), and the chance a batch sells out
before the next one arrives is exact too (compound Poisson by Panjer's recursion, delivery on its triangle).
range_calc() below is the SQL function batch_range_at(p jsonb), input for input (the build delta: RANGE.md).

Revised 1 Dec after the independent check (the .md, "What changed after the check"):
- the suggestion is the order the fund pays on pick-up 4 times in 5 (the owner's 30 Nov rule: size it, then cut it to
  what the fund pays). When that is below the minimum the status is 'short', and the minimum's top-up is given as odds;
- the maximum is one batch's need rounded up per kind: the same box the plan reports as its need;
- the minimum bridges to a batch ordered max(7 days, the delivery) later; guards for SQL (numeric rounding, the fee
  floor, the next order-by, a first batch).

Data:
- the records embedded in analysis/risk-and-opportunity.py (read live at 30 Nov 17:28:58 Manila, unchanged at 18:45);
- plus every row entered after them, read live, read-only, as the owner inside begin ... rollback, at 30 Nov 19:40:10
  and 20:39:00 and 1 Dec 02:25:48 and 03:38:47 Manila: 3 cash sales (4 BLXCK pods), 1 buyer payment (P340 on a 29 Nov
  sale), the 4 stock movements of those sales, the inventory reserve set again at 19:37:12 (P7,214), and Batch 4,
  recorded 1 Dec 03:18:19 (ordered 1 Dec, on the way: the 10 BLXCK flavours x 3 + 10 devices, fees P264, P7,214,
  nothing paid yet). Nothing else was entered after 19:37:12.
- checked against Finance at 18:45, 20:39 and 03:38 (finance_report's numeric fields only) and every product's pieces.

Privacy: no buyer names. A buyer is a number given inside the database, in order of first purchase; the list of
balances is amounts and ages only.
"""
import argparse
import json
import math
from collections import defaultdict

import numpy as np
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--no-json", action="store_true")
args = ap.parse_args()

P = 100.0
DAY = pd.Timedelta(days=1)
HOUR = pd.Timedelta(hours=1)
FIRST_DAY = pd.Timestamp("2026-10-27")
T_ORACLE = pd.Timestamp("2026-11-30 18:45:30")   # risk-and-opportunity.py's run: the regression point
T_LIVE = pd.Timestamp("2026-11-30 20:39:00")     # this run: the live read of 30 Nov (no row entered after 19:37:12)
T_REREAD = pd.Timestamp("2026-12-01 02:25:48")   # re-read: still nothing new (70 sales, 40 payments, 122 movements)
T_B4 = pd.Timestamp("2026-12-01 03:18:19")       # Batch 4 recorded: its order moment (entered on its order day)
T_CHECK = pd.Timestamp("2026-12-01 03:30:00")    # the independent check's moment for the live state B
T_NOW = pd.Timestamp("2026-12-01 03:38:47")      # this run: live, read-only, as the owner (Batch 4 on the way)
T_GOLD_B = pd.Timestamp("2026-11-30 18:47:00")   # the golden test's state B (Batch 4 as advised, entered 18:46)

# ---------------------------------------------------------------------------------------------
# 1. DATA. Blocks copied unchanged from analysis/risk-and-opportunity.py (live 17:28:58, same at 18:45)
# ---------------------------------------------------------------------------------------------
# products: id (first 8 characters) | line | flavour | price | cost | on hand at 17:28 | low-stock alert
PRODUCTS_1728 = """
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

# --- rows entered after those blocks: live, read-only, as the owner, 30 Nov 19:40:10 (re-read 20:39:00, unchanged)
# sales (k = order of entry), same layout as SALES; buyer numbers from the same in-database numbering (all returning)
LATE_SALES = "68 2026-11-30 18:54:53 c cash 68000 2 0|69 2026-11-30 19:09:18 c cash 34000 1 0|70 2026-11-30 19:25:25 c cash 34000 1 0"
LATE_BUYER = "68:4 69:28 70:27"
LATE_PAYS = "63 2026-11-30 18:53:53 34000"          # pays the 29 Nov sale k=63 in full (1 day to collect)
LATE_MOVES = ("c1650427 -1 2026-11-30 18:54:53.936|f79721dd -1 2026-11-30 18:54:53.936|"
              "04adcf96 -1 2026-11-30 19:09:18.593|bffb3bca -1 2026-11-30 19:25:25.223")
# batches (order day, arrival day, restocking fees, pieces) and supplier payments: unchanged since 29 Nov
BATCHES = {1: dict(ordered=None, received="2026-10-27", fees=23900, pieces=30),
           2: dict(ordered=None, received="2026-11-09", fees=24400, pieces=30),
           3: dict(ordered="2026-11-21", received="2026-11-28", fees=26400, pieces=40)}
BPAY = [(1, 503900, "2026-10-27", "owner"), (2, 519400, "2026-11-09", "company"), (3, 721400, "2026-11-28", "company")]
OPEX = 74000                      # running costs to date (2 expenses, entered by 24 Nov)
DISTRIBUTIONS = 423200            # the 25 Nov payout
# fund_set_asides (the owners' inventory reserve; the latest row counts). The 19:37 row's note names a pod line.
RESERVES = [(pd.Timestamp("2026-11-29 09:06:30"), 800000), (pd.Timestamp("2026-11-30 19:37:12"), 721400)]
# Finance (finance_report's numeric fields) at each run
FIN = {T_ORACLE: dict(cash=175000, receivables=995000, net=2908000, cogs=1521620, collected=1913000, sales=66,
                      inventory=223080, open_sales=17),
       T_LIVE: dict(cash=345000, receivables=961000, net=3044000, cogs=1590260, collected=2083000, sales=69,
                    inventory=154440, open_sales=16, paid_company=1240800, paid_owner=503900,
                    inventory_reserve=721400, spare_cash=-376400)}
# products.on_hand at 20:39 (every product not listed is 0)
ONHAND_LIVE = {"038946f7": 1, "04adcf96": 1, "1c8ad5e7": 2, "a98e9345": 1, "bffb3bca": 2, "c77fdb3e": 1, "e8fc0ba3": 1}
# collection times of credit sales paid in full, and open balances as cents@age (live at 20:39)
LIVE_PAID_DAYS = "0 1 2 4 5 5 6 6 7 7 7 7 7 8 8 8 9 9 9 9 9 9 9 9 9 9 10 11 11 12 13 13 13 18 21"
LIVE_OPEN = ("34000@20 68000@8 34000@5 69000@1 34000@1 34000@1 69000@1 69000@1 68000@1 34000@1 69000@1 69000@1 "
             "34000@1 69000@1 69000@0 138000@0")
# the oracle's figures at 18:45 (analysis/risk-and-opportunity_metrics.json), reproduced below as a regression
ORACLE = dict(pace_pods=3.0453, pace_dev=1.0875, need=84.3954, p20=5508.28, p20_app=5574.34, p_short_5639=0.2383,
              order=(22, 8, 30, 547150), empty_day=478)
# --- Batch 4, recorded 1 Dec 03:18:19 (read live at 03:38:47): ordered 1 Dec, on the way, nothing paid. Its order lines:
# the 10 BLXCK Signature flavours x 3 at P165 and the device x 10 at P200; fees P264. No other row since 30 Nov 19:37:12.
B4_LINES = dict.fromkeys("038946f7 04a2b3c7 04adcf96 1c8ad5e7 a98e9345 bffb3bca c1650427 c77fdb3e e8fc0ba3 f79721dd".split(), 3)
B4_LINES["da86a284"] = 10
B4_FEES = 26400
# Finance at 03:38:47: the reserve was used up by Batch 4's order (the next order the company fund pays uses it up)
FIN[T_NOW] = dict(cash=345000, receivables=961000, net=3044000, cogs=1590260, collected=2083000, sales=69,
                  inventory=154440, paid_company=1240800, paid_owner=503900, inventory_reserve=0, spare_cash=-376400,
                  on_the_way=721400, owed_suppliers=721400, supplier_reserve=721400, safe_to_distribute=0)
COUNTS_NOW = dict(sales=70, pays=40, moves=122, order_lines=22, reservations=0)   # rows in the live tables at 03:38:47
RESERVE_USED_AT = [T_B4]   # orders entered after the latest reserve that use it up
PRICE_D = 35000

# ---------------------------------------------------------------------------------------------
# 2. PARSE, SNAPSHOT AS OF A MOMENT, CHECK AGAINST FINANCE
# ---------------------------------------------------------------------------------------------
CHECKS = []


def check(what, mine, theirs, tol=0.5):
    ok = abs(float(mine) - float(theirs)) <= tol
    CHECKS.append((what, float(mine), float(theirs), ok))
    assert ok, f"{what}: {mine} vs {theirs}"


def rows(block):
    return [r.split() for line in block.strip().splitlines() for r in line.split("|") if r.strip()]


prod = pd.DataFrame([dict(pid=a, line=b, flavour=c, price=int(d), cost=int(e), oh1728=int(f))
                     for a, b, c, d, e, f, g in (l.split("|") for l in PRODUCTS_1728.strip().splitlines())]
                    ).set_index("pid")
prod["kind"] = np.where(prod.line.str.contains("device", case=False), "device", "pod")   # product_kind()
DEV = "da86a284"
assert list(prod.index[prod.kind == "device"]) == [DEV]
LANDED = {"XBLACK MAX": 16000 + 23900 / 30, "Black TEO": 16500 + 24400 / 30,
          "BLXCK Signature": 16500 + 26400 / 40, "XBLACK device": 20000 + 26400 / 40}   # cost + batch fees / pieces
UNIT_P = 16500      # the current pod line's unit cost (BLXCK Signature; Black TEO is the same, XBLACK MAX P160)
UNIT_D = 20000      # XBLACK device
PRICE_P = 34000

SALES_ALL = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), ok=r[3] == "c",
                               pm=r[4], tot=int(r[5]), pcs=int(r[6]), dev=int(r[7]))
                          for r in rows(SALES + "\n" + LATE_SALES)])
BUYER_ALL = {int(a): int(b) for a, b in (x.split(":") for x in (BUYER + " " + LATE_BUYER).split())}
PAYS_ALL = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), amt=int(r[3]))
                         for r in rows(PAYS + "\n" + LATE_PAYS)])
MOVES_ALL = pd.DataFrame([dict(pid=p, d=3, ts=pd.Timestamp("2026-10-27 09:15:05.219")) for p in OPEN_B1.split()] +
                         [dict(pid=r[0], d=int(r[1]), ts=pd.Timestamp(f"{r[2]} {r[3]}"))
                          for r in rows(MOVES + "\n" + LATE_MOVES)])
MOVES_ALL = MOVES_ALL.sort_values("ts", kind="stable").reset_index(drop=True)
FEE_B, FEE_A = np.polyfit([v["pieces"] for v in BATCHES.values()], [v["fees"] for v in BATCHES.values()], 1)
FEE_A, FEE_B = round(FEE_A, 6), round(FEE_B, 6)   # 17,400 cents an order + 225 cents a piece


def fee(n):
    return FEE_A + FEE_B * n if n > 0 else 0.0


def goods(pods, devs):
    return pods * UNIT_P + devs * UNIT_D


def cost(pods, devs):
    return goods(pods, devs) + fee(pods + devs)


def rhalf(x):
    """round half away from zero (SQL round())"""
    return int(math.floor(x + 0.5)) if x >= 0 else -int(math.floor(-x + 0.5))


class Shop:
    """The shop's records as they were at moment `at` (rows entered by then)."""

    def __init__(self, at):
        self.at, self.today = at, at.normalize()
        self.frac = (at - self.today) / DAY
        s = SALES_ALL[SALES_ALL.ts <= at]
        pays = PAYS_ALL[PAYS_ALL.ts <= at]
        mv = MOVES_ALL[MOVES_ALL.ts <= at].copy()
        done = s[s.ok].copy()
        done["buyer"] = done.k.map(BUYER_ALL)
        paid_by = pays.groupby("k").amt.sum()
        done["bal"] = done.tot - done.k.map(paid_by).fillna(0).astype(int)
        done.loc[done.pm != "unpaid", "bal"] = 0
        mv["s"] = mv.ts.dt.floor("s")
        sm = mv[mv.d < 0].merge(done[["k", "ts"]], left_on="s", right_on="ts", how="left", suffixes=("", "_sale"))
        sm = sm[sm.k.notna()].copy()
        sm["q"] = -sm.d
        sm["kind"] = sm.pid.map(prod.kind)
        sm["cogs"] = sm.q * sm.pid.map(prod.line).map(LANDED)
        sale_at = sm.groupby("k").ts.min()
        done["mt"] = done.k.map(sale_at)
        assert done.mt.notna().all()
        sm["mt"] = sm.k.map(sale_at)
        self.done, self.pays, self.mv, self.sm = done, pays, mv, sm
        self.pmf_pod = {int(q): float(w) for q, w in sm[sm.kind == "pod"].q.value_counts(normalize=True).items()}
        self.level = mv.groupby("pid").d.sum()
        self.on_hand = {k_: int(sum(self.level.get(p, 0) for p in prod.index[prod.kind == k_])) for k_ in ("pod", "device")}
        # money
        self.cash_in = int(done[done.pm != "unpaid"].tot.sum() + pays.amt.sum())
        self.company_paid = sum(a for _, a, d, src in BPAY if src == "company" and pd.Timestamp(d) <= self.today)
        self.fund0 = self.cash_in - self.company_paid - OPEX - DISTRIBUTIONS     # cash - tax 0 - supplier reserve 0
        t_res, v_res = [(t, v) for t, v in RESERVES if t <= at][-1]
        self.reserve = 0 if any(t_res < t_u <= at for t_u in RESERVE_USED_AT) else v_res
        self.net, self.cogs, self.pcs = int(done.tot.sum()), float(sm.cogs.sum()), int(sm.q.sum())
        self.gp_pc = (self.net - self.cogs) / self.pcs                                   # profit a piece (cents)
        self.credit_share = done[done.pm == "unpaid"].tot.sum() / done.tot.sum()
        self.run_day = OPEX / ((self.today - FIRST_DAY).days + 1)                       # running costs a day (cents)
        last_pay = pays.groupby("k").bd.max()
        pf = done[(done.pm == "unpaid") & (done.bal == 0) & done.k.isin(last_pay.index)]
        self.d_paid = np.array(sorted((last_pay[k] - b).days for k, b in zip(pf.k, pf.bd)
                                      if (self.today - b).days <= 180))
        n = len(self.d_paid)
        q = lambda f: int(self.d_paid[max(0, math.ceil(f * n) - 1)])                     # percentile_disc
        self.usual, self.late_after = q(.5), q(.8)
        self.vlate = max(q(.95), q(.8) + 7)
        ob = done[done.bal > 0].copy()
        ob["age"] = (self.today - ob.bd).dt.days
        self.open = ob
        self._coll = {}
        # the shelf by the clock: empty stretches (nothing at all on the shelf)
        lv, start, stretches = 0, None, []
        for t, g in mv.groupby("ts", sort=True):
            lv += g.d.sum()
            if lv <= 0 and start is None:
                start = t
            elif lv > 0 and start is not None:
                stretches.append((start, t))
                start = None
        if start is not None:
            stretches.append((start, at))
        self.stretches = stretches
        opened = mv.ts.min()
        empty = sum(((b - a) / DAY) for a, b in stretches)
        self.open_days = (at - opened) / DAY - empty
        self.usual_open_pcs = self.pcs / self.open_days
        self.empty_day = self.usual_open_pcs * self.gp_pc                               # cents an empty shop-day

    # --- money: buyers' money collected by the end of day j from today (exact, Poisson-binomial)
    def p_paid(self, age, j):
        pl = self.d_paid[self.d_paid >= age]
        if age > self.vlate or len(pl) == 0:
            return 0.0
        return float(np.sum(pl <= age + j)) / len(pl)

    def collections(self, j):
        if j in self._coll:
            return self._coll[j]
        dp = {0: 1.0}
        for a, amt in zip(self.open.age.values, self.open.bal.values // 100):
            p = self.p_paid(int(a), j)
            if p <= 0:
                continue
            nd = defaultdict(float)
            for s_, pr in dp.items():
                nd[s_] += pr * (1 - p)
                nd[s_ + int(amt)] += pr * p
            dp = nd
        v = np.array(sorted(dp))
        self._coll[j] = (v, np.array([dp[x] for x in v]))
        return self._coll[j]


def tri_pdf(x, a, c, b):
    x = np.asarray(x, float)
    return np.where(x < c, 2 * (x - a) / ((b - a) * (c - a)), 2 * (b - x) / ((b - a) * (b - c)))


def fund_on_pickup(sh, Ls, lines, due_first=0.0, fund0=None):
    """The fund on pick-up as a weighted list of values (pesos). Ls = [(days from now, weight)]. lines = [(start days
    from now, pieces, pace, burst pieces at start, price cents)]: the shelf's own sales, cash part at the till
    (expected), credit part by P(days to collect <= days left). Buyers' money counts at the end of its day."""
    f0 = sh.fund0 if fund0 is None else fund0
    cs = sh.credit_share
    vals, wts = [], []
    for x, w in Ls:
        hday = int(math.floor(sh.frac + x))
        j = hday - 1
        v, pr = sh.collections(j)
        till = 0.0
        for s0, n, lam, burst, price in lines:
            if x <= s0 or n <= 0:
                continue
            sold = min(n, burst + lam * (x - s0))
            till += sold * price * (1 - cs)
            times = [s0] * int(min(burst, n)) + [s0 + (i + 0.5) / lam for i in range(int(n - min(burst, n)))] \
                if lam > 0 else [s0] * int(min(burst, n))
            for t_i in times:
                if t_i >= x:
                    break
                d_max = j - int(math.floor(sh.frac + t_i))
                if d_max >= 0:
                    till += price * cs * float(np.mean(sh.d_paid <= d_max))
        base = (f0 + till - sh.run_day * x - due_first) / P
        vals.append(v + base)
        wts.append(pr * w)
    vals, wts = np.concatenate(vals), np.concatenate(wts)
    o = np.argsort(vals, kind="stable")
    return vals[o], wts[o] / wts.sum()


def pct(vals, wts, q):
    return float(vals[np.searchsorted(np.cumsum(wts), q * wts.sum())])


def p_short(vals, wts, c):
    return float(wts[vals < c].sum())


def e_short(vals, wts, c):
    return float((np.maximum(0, c - vals) * wts).sum())


def pickup_days(sh, off, lo, mode, hi, whole=True):
    """Pick-up moments (days from now) and weights: the delivery triangle (lo, mode, hi) counted from the order moment
    `off` days from now. whole=True: the app's version (whole pick-up days, weight at each day's middle)."""
    if whole:
        ks = [k for k in range(0, int(math.ceil(off + hi)) + 3) if lo < k + 0.5 - sh.frac - off < hi]
        xs = np.array([k + 0.5 - sh.frac for k in ks])
    else:
        xs = off + np.arange(lo + 0.005, hi, 0.01)
    w = tri_pdf(xs - off, lo, mode, hi)
    return list(zip(xs, w / w.sum()))

# ---------------------------------------------------------------------------------------------
# 3. THE PLAN'S INPUTS: batch_plan steps 1a-3 (build design M2), as of the snapshot
# ---------------------------------------------------------------------------------------------
K = 7.0              # days of history weight (the adopted engine's k)
Z = 1.645            # spare stock at 95%
GAP_MIN = 7.0        # [A1] the next batch no sooner than a week after this one, nor before this one arrives:
                     #      gap = max(7, L)
SHELF_CAP = 30.0     # [A2] no kind holds more than 30 days of its steady pace (the plan's ceiling on R)
FEE_SHARE = 0.10     # [A3] fees at most a tenth of a piece's profit
WACC_MONTH = 0.03    # MEMORY.md: 3% a month, the owners' cost of money
T95 = {1: 6.314, 2: 2.920, 3: 2.353, 4: 2.132, 5: 2.015, 6: 1.943, 7: 1.895, 8: 1.860, 9: 1.833, 10: 1.812}


def inputs(sh):
    mv, smp = sh.mv, sh.sm
    arr = {1: mv.ts.min(),
           2: mv[(mv.d > 0) & (mv.ts.dt.date == pd.Timestamp("2026-11-09").date())].ts.min(),
           3: mv[(mv.d > 0) & (mv.ts >= pd.Timestamp("2026-11-28"))].ts.min()}

    def life(b, end):
        z = smp[(smp.mt >= arr[b]) & (smp.mt < end) & (smp.kind == "pod")]
        return float(z.q.sum()), (z.mt.max() - arr[b]) / DAY

    q1, l1 = life(1, arr[2])
    q2, l2 = life(2, arr[3])
    mu = (q1 + q2) / (l1 + l2)                                   # 1a: pods a day over the sold-out batches' lives
    before = [(b - a) / DAY for a, b in sh.stretches if b == arr[3]]
    empty_before = before[0] if before else 0.0
    b3 = smp[smp.mt >= arr[3]]
    ts3 = sorted(b3.mt.unique())
    burst_end = ts3[0]
    for x, y in zip(ts3, ts3[1:]):
        if (y - x) < HOUR:
            burst_end = y
        else:
            break
    burst = b3[b3.mt <= burst_end]
    W = min(empty_before * mu, float(burst[burst.kind == "pod"].q.sum()))
    pods3 = float(b3[b3.kind == "pod"].q.sum())
    end_p = sh.at if sh.on_hand["pod"] > 0 else b3[b3.kind == "pod"].mt.max()
    t3 = (end_p - arr[3]) / DAY
    lam_p = (pods3 - W + K * mu) / (t3 + K)
    dev_after = float(b3[(b3.kind == "device") & (b3.mt > burst_end)].q.sum())
    lv, dev_out = 0, None
    for t, g in mv[mv.pid == DEV].groupby("ts", sort=True):
        lv += g.d.sum()
        if lv <= 0 and t > arr[3]:
            dev_out = t
            break
    t_dev = ((dev_out if dev_out is not None else sh.at) - burst_end) / DAY
    first_buy = sh.done.groupby("buyer").mt.min()
    nb2 = int(((first_buy >= arr[2]) & (first_buy < arr[3])).sum())
    nu = nb2 / l2
    lam_d = (dev_after + K * nu) / (t_dev + K)                    # 1b: devices, leaned on new buyers a day
    dl = [(pd.Timestamp(v["received"]) - pd.Timestamp(v["ordered"])).days for v in BATCHES.values() if v["ordered"]]
    L = max(1.0, (sum(dl) + 7) / (len(dl) + 1))                    # 2: delivery
    sigL = max(0.25, math.sqrt((sum((g - L) ** 2 for g in dl) + 2 * (L / 4) ** 2) / (len(dl) + 1)))
    order_days = [pd.Timestamp(v["ordered"] or v["received"]) for v in BATCHES.values()]
    pq, dq = smp[smp.kind == "pod"].q, smp[smp.kind == "device"].q
    paces = [q1 / l1, q2 / l2, lam_p]                              # batch paces: Batches 1-2 over their lives, 3 steady
    n = len(paces)
    spread = T95[n - 1] * float(np.std(paces, ddof=1) / np.mean(paces)) / math.sqrt(n)
    return dict(lam_p=lam_p, lam_d=lam_d, mu=mu, W=W, pods3=pods3, t3=t3, dev_after=dev_after, t_dev=t_dev, nu=nu,
                nb2=nb2, L=L, sigL=sigL, order_days=order_days, lump_p=float((pq ** 2).sum() / pq.sum()),
                lump_d=float((dq ** 2).sum() / dq.sum()), empty_before=empty_before, burst_pods=float(
                    burst[burst.kind == "pod"].q.sum()), paces=paces, spread=spread, arr3=arr[3],
                dev_out=dev_out)



# ---------------------------------------------------------------------------------------------
# 4. THE RANGE. range_calc() is the SQL function batch_range_at(p jsonb): the plan's own inputs in, the range out.
#    plan_range() is the part of batch_plan_at around it: step 8 (when the planned batch is ordered), step 5 (the money
#    on its pick-up: the cap), then the odds at the minimum's cost from the same money mixture (mix_v, mix_w).
# ---------------------------------------------------------------------------------------------
RAG = dict(short="red", at_min="amber", between="green", at_max="green")


def rhythm(days):
    d = sorted(days)
    gaps = [(y - x).days for x, y in zip(d, d[1:])]
    return min(30.0, max(7.0, float(np.mean(gaps)))) if gaps else 7.0


def up(x):
    """ceil, guarded against float noise (SQL: ceil(x::numeric - 0.000000001))"""
    return int(math.ceil(x - 1e-9))


def make_split(min_p, min_d, max_p, max_d):
    """split(T): T pieces as (pods, devices). Up to the minimum, in the minimum's shape (pods first: the waiting buyers
    are pod buyers); above it, from each kind's minimum towards its maximum. Each step adds one piece of one kind, so
    both kinds only grow; split(T_min) = the minimum and split(T_max) = the maximum."""
    T_min, T_max = min_p + min_d, max_p + max_d

    def split(T):
        if T <= T_min:
            q = rhalf(T * min_p / T_min) if T_min > 0 else 0
        elif T_max == T_min:
            q = min_p
        else:
            q = min_p + rhalf((T - T_min) * (max_p - min_p) / (T_max - T_min))
        return q, T - q
    return split


def range_calc(p):
    """batch_range_at(p jsonb), days counted from p_at. Inputs: lam_p, lam_d (step 1), L, sigma (step 2), R (step 3),
    lump_p, lump_d (step 4), on_p, on_d, otw [{pods, devices, due_in}], order_in (= greatest(now, the order-by) - now),
    unit_p, unit_d, price_p, price_d, fee_fixed, fee_pc (cents), cap (= greatest(0, P20)), p20, p5 (cents, of the fund on
    the planned pick-up), supplier_min (pieces or None), gap_min (7 days)."""
    lp, ld, L, sig, R = p["lam_p"], p["lam_d"], p["L"], p["sigma"], p["R"]
    t_o = max(0.0, p["order_in"])
    a = t_o + L
    otw = sorted(p.get("otw") or [], key=lambda o: o["due_in"])
    # pods at the planned arrival: their buyers wait [A4], so the negative part is the buyers waiting
    otw_p = sum(o["pods"] for o in otw if max(0.0, o["due_in"]) <= a)
    net_p = p["on_p"] + otw_p - lp * a
    wait_p, left_p = max(0.0, -net_p), max(0.0, net_p)
    # devices at the planned arrival: their buyers don't wait (lost sales), so the shelf is projected batch by batch
    lvl, prev = float(p["on_d"]), 0.0
    for o in otw:
        due = max(0.0, o["due_in"])
        if due > a:
            break
        lvl, prev = max(0.0, lvl - ld * (due - prev)) + o["devices"], due
    left_d = max(0.0, lvl - ld * (a - prev))
    spare = lambda lam, lump: Z * math.sqrt((L + R) * lam * lump + lam ** 2 * sig ** 2)
    spare_p, spare_d = spare(lp, p["lump_p"]), spare(ld, p["lump_d"])
    need_p = max(0.0, lp * R + wait_p + spare_p - left_p)          # step 4, at the planned arrival
    need_d = max(0.0, ld * R + spare_d - left_d)
    gap = max(p.get("gap_min", GAP_MIN), L)                        # [A1] a week, or the delivery if that is longer
    bridge_p, bridge_d = max(0.0, lp * gap + wait_p - left_p), max(0.0, ld * gap - left_d)
    shelf_p, shelf_d = lp * SHELF_CAP + wait_p - left_p, ld * SHELF_CAP - left_d       # [A2]
    min_p, min_d = up(bridge_p), up(bridge_d)
    n_p, n_d = up(need_p), up(need_d)                              # the need box, rounded up per kind
    lam = lp + ld
    margin = (lp * (p["price_p"] - p["unit_p"]) + ld * (p["price_d"] - p["unit_d"])) / lam if lam > 0 else None
    fee_floor = (up(p["fee_fixed"] / (FEE_SHARE * margin - p["fee_pc"]))
                 if margin is not None and FEE_SHARE * margin > p["fee_pc"] else None)   # [A3]
    floor = max(fee_floor or 0, p.get("supplier_min") or 0)
    if floor > min_p + min_d:                                      # a floor above the bridge: add in the need's shape
        extra = floor - (min_p + min_d)
        add = rhalf(extra * need_p / (need_p + need_d)) if need_p + need_d > 0 else extra
        min_p, min_d = min_p + add, min_d + extra - add
    max_p = max(min_p, min(n_p, up(shelf_p)))
    max_d = max(min_d, min(n_d, up(shelf_d)))
    T_min, T_max = min_p + min_d, max_p + max_d
    split = make_split(min_p, min_d, max_p, max_d)

    def fees(n):
        return rhalf(p["fee_fixed"] + p["fee_pc"] * n) if n > 0 else 0

    def box(pd_):
        q_p, q_d = pd_
        g = q_p * p["unit_p"] + q_d * p["unit_d"]
        f = fees(q_p + q_d)
        last = max(0.0, (q_p + net_p) / lp) if lp > 0 else None
        nob = max(t_o, a + (q_p + net_p) / lp - L) if lp > 0 else None     # the batch after it: clamped at this order
        return dict(pods=q_p, devices=q_d, pieces=q_p + q_d, goods=g, fees=f, cost=g + f, pods_last_days=last,
                    next_order_by_in=nob, next_before_arrival=(nob is not None and nob < a - 1e-9))

    T_f = max([T for T in range(0, T_max + 1) if box(split(T))["cost"] <= p["cap"]], default=0)
    status = ("short" if T_f < T_min else "at_max" if T_f == T_max else "at_min" if T_f == T_min else "between")
    mn, mx, sg = box(split(T_min)), box(split(T_max)), box(split(T_f))
    reasons = []
    if status == "short":
        reasons.append("fund_below_min")
    if any(max(0.0, o["due_in"]) > t_o + 1e-9 for o in otw):
        reasons.append("two_on_the_way")
    if sg["pieces"] > 0 and sg["next_before_arrival"]:
        reasons.append("next_before_arrival")
    if (up(shelf_p) < n_p and max_p < n_p) or (up(shelf_d) < n_d and max_d < n_d):
        reasons.append("max_30_days")
    if floor > n_p + n_d:
        reasons.append("floor_over_need")
    if p["on_d"] <= 0:
        reasons.append("devices_out")
    return dict(status=status, rag=RAG[status], reasons=reasons, order_in=t_o, arrive_in=a, gap=gap, R=R, L=L,
                lam_p=lp, lam_d=ld, on_hand=dict(pods=p["on_p"], devices=p["on_d"]),
                min=mn, max=mx, suggested=sg, need=box((n_p, n_d)), T_min=T_min, T_max=T_max, T_f=T_f,
                cap=p["cap"], top_up=dict(cover_80=max(0, mn["cost"] - p["p20"]), cover_95=max(0, mn["cost"] - p["p5"])),
                exact=dict(net_p=net_p, wait_p=wait_p, left_p=left_p, left_d=left_d, spare_p=spare_p, spare_d=spare_d,
                           need_p=need_p, need_d=need_d, bridge_p=bridge_p, bridge_d=bridge_d, shelf_p=shelf_p,
                           shelf_d=shelf_d),
                floors=dict(fee_pieces=fee_floor, supplier_pieces=p.get("supplier_min"), floor=floor, margin=margin),
                _split=split, _box=box)


def tail_cp(mean, pmf, S):
    """P(D >= S): D compound Poisson with `mean` pieces, pieces per sale line from pmf {q: share} (Panjer's recursion)."""
    if S <= 0:
        return 1.0
    eq = sum(q * w for q, w in pmf.items())
    lam = mean / eq
    f = np.zeros(S)
    f[0] = math.exp(-lam)
    for n in range(1, S):
        f[n] = lam / n * sum(q * w * f[n - q] for q, w in pmf.items() if q <= n)
    return float(max(0.0, 1.0 - f.sum()))


def run_out(lp, supply, start_in, L, pmf, step=0.02):
    """P(the pods sell out before a batch ordered `start_in` days from now arrives). That batch's delivery is on its
    triangle (L - 2, L, L + 3). Pod buyers wait, so the pods sell out before then exactly when the pod demand from now
    to then reaches the supply (on the shelf + on the way + this batch's pods). Exact, no simulation."""
    lo, hi = max(0.5, L - 2), L + 3
    xs = np.arange(lo + step / 2, hi, step)
    w = tri_pdf(xs, lo, L, hi)
    w = w / w.sum()
    return float(sum(wi * tail_cp(lp * (max(0.0, start_in) + x), pmf, int(supply)) for x, wi in zip(xs, w)))


def empty_days(lp, supply, start_in, L, pmf, step=0.05):
    """The expected days the pods are sold out before a batch ordered `start_in` days from now arrives:
    E[(arrival - sell-out)+] = E over the arrival of the integral of P(demand by t >= supply) up to it."""
    lo, hi = max(0.5, L - 2), L + 3
    xs = np.arange(lo + 0.01, hi, 0.02)
    w = tri_pdf(xs, lo, L, hi)
    w = w / w.sum()
    s0 = max(0.0, start_in)
    ts = np.arange(0.0, s0 + hi + step, step)
    g = np.array([tail_cp(lp * t, pmf, int(supply)) for t in ts])
    G = np.concatenate([[0.0], np.cumsum((g[1:] + g[:-1]) / 2 * step)])
    return float(sum(wi * np.interp(s0 + x, ts, G) for x, wi in zip(xs, w)))


def wait_days(sh, off, L, lines, due_first, fund0, c):
    """No top-up: the expected days the batch waits for its money after the pick-up day (as fund_on_pickup_at)."""
    tot_ = 0.0
    for j in range(0, 60):
        v_, w_ = fund_on_pickup(sh, [(off + L + j, 1.0)], lines, due_first, fund0)
        p_ = p_short(v_, w_, c / P)
        tot_ += p_
        if p_ < 1e-3:
            break
    return tot_


def plan_range(sh, inp, otw=None, fund0=None, supplier_min=None, extra_pods=0, lam_d=None, lam_p=None, b4_sales=False,
               whole=True, gap_min=None, lead=None, extras=True):
    lp = inp["lam_p"] if lam_p is None else lam_p
    ld = inp["lam_d"] if lam_d is None else lam_d
    L = inp["L"] if lead is None else lead
    R = rhythm(inp["order_days"] + ([otw["ordered_at"].normalize()] if otw else []))
    on_p, on_d = sh.on_hand["pod"] + extra_pods, sh.on_hand["device"]
    # step 8 (as built): order-by = now + (pods on hand + on the way) / pace - L; with a batch on the way, the batch
    # after it. The batch on the way is due at its order moment + L.
    due_in = (otw["ordered_at"] + L * DAY - sh.at) / DAY if otw else None
    order_by_in = (on_p + (otw["pods"] if otw else 0)) / lp - L
    off = max(0.0, order_by_in)
    # step 5: the money on the planned batch's pick-up, counted from its planned order moment
    lines = [(0.0, on_p, lp, 0, PRICE_P)] + ([(0.0, on_d, ld, 0, PRICE_D)] if on_d > 0 else [])
    if otw and b4_sales:                                           # change 3: the batch on the way's own sales
        d0 = max(0.0, due_in)
        lines += [(d0, otw["pods"], lp, max(0.0, lp * d0 - on_p), PRICE_P), (d0, otw["devices"], ld, 0, PRICE_D)]
    due_first = (otw["cost"] - otw.get("paid", 0)) if otw else 0
    Ls = pickup_days(sh, off, max(0.5, L - 2), L, L + 3, whole)
    V, Wt = fund_on_pickup(sh, Ls, lines, due_first, fund0)
    p20, p5, p50 = (round(pct(V, Wt, q) * P) for q in (0.20, 0.05, 0.50))
    pin = dict(lam_p=lp, lam_d=ld, L=L, sigma=inp["sigL"], R=R, lump_p=inp["lump_p"], lump_d=inp["lump_d"], on_p=on_p,
               on_d=on_d, otw=[dict(pods=otw["pods"], devices=otw["devices"], due_in=due_in)] if otw else [],
               order_in=off, unit_p=UNIT_P, unit_d=UNIT_D, price_p=PRICE_P, price_d=PRICE_D, fee_fixed=FEE_A,
               fee_pc=FEE_B, cap=max(0, p20), p20=p20, p5=p5, supplier_min=supplier_min,
               gap_min=GAP_MIN if gap_min is None else gap_min)
    r = range_calc(pin)
    r.update(state="B" if otw else "A", order_by_in=order_by_in, due_in=due_in, due_first=due_first, at=sh.at,
             money=dict(mean=float((V * Wt).sum()) * P, p5=p5, p20=p20, p50=p50, lowest=float(V[0]) * P),
             devices_out_since=(inp["dev_out"] if on_d <= 0 else None), _V=V, _W=Wt, _input=pin)
    c_min = r["min"]["cost"]
    pn = p_short(V, Wt, c_min / P)
    below = V < c_min / P
    r["top_up"].update(p_needed=pn, mean_if_needed=(e_short(V, Wt, c_min / P) * P / pn if pn > 0 else None),
                       median_if_needed=(c_min - pct(V[below], Wt[below] / Wt[below].sum(), 0.5) * P if pn > 0 else None),
                       worst=max(0.0, c_min - float(V[0]) * P))
    r["p_short"] = {nm: p_short(V, Wt, r[nm]["cost"] / P) for nm in ("min", "suggested", "max")}
    # the plan's step 6 as built today (the need's shape, up to the exact need): the regression against the oracle
    ex = r["exact"]
    tot = ex["need_p"] + ex["need_d"]
    v1 = (0, 0)
    for T in range(1, up(tot) + 1):
        q = rhalf(T * ex["need_p"] / tot)
        if r["_box"]((q, T - q))["cost"] <= r["cap"]:
            v1 = (q, T - q)
    r["plan_v1"] = r["_box"](v1)
    if extras:
        pmf = sh.pmf_pod
        sup0 = on_p + (otw["pods"] if otw else 0)
        sg = r["suggested"]
        r["run_out"] = dict(
            min_week=run_out(lp, sup0 + r["min"]["pods"], off + r["gap"], L, pmf),
            suggested_week=run_out(lp, sup0 + sg["pods"], off + r["gap"], L, pmf),
            max_rhythm=run_out(lp, sup0 + r["max"]["pods"], off + R, L, pmf),
            suggested_on_next=(run_out(lp, sup0 + sg["pods"], sg["next_order_by_in"], L, pmf)
                               if sg["pieces"] > 0 else None))
        if sg["pieces"] > 0:                                       # the next order-by keeps no spare (M2 step 8)
            sp_L = Z * math.sqrt(L * lp * inp["lump_p"] + lp ** 2 * inp["sigL"] ** 2)
            nob, early = sg["next_order_by_in"], sp_L / lp
            r["order_by_spare"] = dict(
                spare_pods=sp_L, days_earlier=early,
                p_on_day=r["run_out"]["suggested_on_next"],
                empty_days_on_day=empty_days(lp, sup0 + sg["pods"], nob, L, pmf),
                p_early=run_out(lp, sup0 + sg["pods"], nob - early, L, pmf),
                empty_days_early=empty_days(lp, sup0 + sg["pods"], nob - early, L, pmf))
        if r["status"] == "short":
            r["wait_days"] = dict(min=wait_days(sh, off, L, lines, due_first, fund0, c_min),
                                  suggested=wait_days(sh, off, L, lines, due_first, fund0, sg["cost"]))
        # candidates for each bound, for the record (the bounds not used)
        hi = range_calc(dict(pin, lam_p=lp * (1 + inp["spread"]), lam_d=ld * (1 + inp["spread"])))
        ob_p = max(0.0, lp * max(0.0, R - L) + ex["wait_p"] - ex["left_p"])
        ob_d = max(0.0, ld * max(0.0, R - L) - ex["left_d"])
        D_ = lp + ld
        H_ = (UNIT_P * lp + UNIT_D * ld) / D_ / P * WACC_MONTH / 30
        place = {}
        for q_ in (0.05, 0.50):
            c_ = max(0, round(pct(V, Wt, q_) * P))
            tq = max([T for T in range(0, r["T_max"] + 1) if r["_box"](r["_split"](T))["cost"] <= c_], default=0)
            place[str(q_)] = dict(cap=c_, pieces=tq, cost=r["_box"](r["_split"](tq))["cost"])
        r["cand"] = dict(
            high_pace=dict(spread=inp["spread"], lam_p=lp * (1 + inp["spread"]), lam_d=ld * (1 + inp["spread"]),
                           need=hi["need"]),
            orderby=dict(pods=up(ob_p), devices=up(ob_d), cost=r["_box"]((up(ob_p), up(ob_d)))["cost"],
                         empty_days=L),
            eoq=math.sqrt(2 * D_ * (FEE_A / P) / H_), money=place,
            fee_floor_5pct=(up(FEE_A / (0.05 * r["floors"]["margin"] - FEE_B)) if r["floors"]["margin"] else None))
    return r

# ---------------------------------------------------------------------------------------------
# 5. RUN: the records against Finance, the regressions, then every case and its self-checks
# ---------------------------------------------------------------------------------------------
METRICS = {}


def put(k, v):
    def clean(x):
        if isinstance(x, dict):
            return {str(a): clean(b) for a, b in x.items() if not str(a).startswith("_")}
        if isinstance(x, (list, tuple)):
            return [clean(y) for y in x]
        if isinstance(x, (np.floating, float)):
            return round(float(x), 4)
        if isinstance(x, (np.integer,)):
            return int(x)
        if isinstance(x, (np.bool_,)):
            return bool(x)
        if isinstance(x, pd.Timestamp):
            return x.isoformat()
        return x
    METRICS[k] = clean(v)


def ps(c):
    """pesos from cents, with commas"""
    return f"₱{c / P:,.0f}"


def ps2(c):
    return f"₱{c / P:,.2f}"


def when(days, base):
    return (base + days * DAY).strftime("%a %-d %b %H:%M")


def by_day(days, base):
    """the day to order by, for the owner: a deadline before 06:00 counts as the evening before"""
    return (base + days * DAY - pd.Timedelta(hours=6)).strftime("%a %-d %b")


def h(t):
    print(f"\n=== {t} ===")


def owed_suppliers(at):
    return sum(B4_LINES[p] * (UNIT_D if p == "da86a284" else UNIT_P) for p in B4_LINES) + B4_FEES if at >= T_B4 else 0


# --- the records against Finance at three moments (30 Nov 18:45 and 20:39, 1 Dec 03:38)
for at in (T_ORACLE, T_LIVE, T_NOW):
    sh_, f = Shop(at), FIN[at]
    tag = at.strftime("%-d %b %H:%M")
    check(f"{tag} company fund (Finance's cash)", sh_.fund0, f["cash"])
    check(f"{tag} owed by buyers", sh_.done.bal.sum(), f["receivables"])
    check(f"{tag} net sales", sh_.net, f["net"])
    check(f"{tag} cost of goods sold at landed cost", sh_.cogs, f["cogs"], tol=1)
    check(f"{tag} money collected", sh_.cash_in, f["collected"])
    check(f"{tag} completed sales", len(sh_.done), f["sales"])
    inv = sum(sh_.level.get(p, 0) * LANDED[r.line] for p, r in prod.iterrows())
    check(f"{tag} inventory at landed cost", inv, f["inventory"], tol=1)
    if "open_sales" in f:
        check(f"{tag} open credit sales", int((sh_.done.bal > 0).sum()), f["open_sales"])
    if at != T_ORACLE:
        check(f"{tag} paid from the company fund", sh_.company_paid, f["paid_company"])
        check(f"{tag} paid with the owners' money", sum(a for _, a, _, s in BPAY if s == "owner"), f["paid_owner"])
        check(f"{tag} inventory reserve", sh_.reserve, f["inventory_reserve"])
        check(f"{tag} spare cash (fund - owed to suppliers - reserve)", sh_.fund0 - owed_suppliers(at) - sh_.reserve,
              f["spare_cash"])
        for p in prod.index:
            check(f"{tag} on the shelf: {prod.line[p]} {prod.flavour[p]}", sh_.level.get(p, 0), ONHAND_LIVE.get(p, 0))
        check(f"{tag} collection times (paid in full), all 35 equal", float(np.abs(
            sh_.d_paid - np.array([int(x) for x in LIVE_PAID_DAYS.split()])).sum()), 0)
        shift = (sh_.today - T_LIVE.normalize()).days            # the same balances, a day older on 1 Dec
        mine = sorted(f"{b}@{a}" for b, a in zip(sh_.open.bal, sh_.open.age))
        theirs = sorted(f"{x.split('@')[0]}@{int(x.split('@')[1]) + shift}" for x in LIVE_OPEN.split())
        check(f"{tag} open balances by amount and age (same multiset)", float(mine != theirs), 0)
    else:
        check("18:45 on the shelf = the oracle's 17:28 records less nothing", float(sum(
            abs(sh_.level.get(p, 0) - prod.oh1728[p]) for p in prod.index)), 0)
f = FIN[T_NOW]
check("1 Dec 03:38 on the way = Batch 4's goods + fees (P7,214)", owed_suppliers(T_NOW), f["on_the_way"])
check("1 Dec 03:38 owed to suppliers = Batch 4, nothing paid", owed_suppliers(T_NOW), f["owed_suppliers"])
check("1 Dec 03:38 rows: sales 70, buyer payments 40, stock movements 122 (nothing after 30 Nov 19:37)",
      float((len(SALES_ALL), len(PAYS_ALL), len(MOVES_ALL)) == (COUNTS_NOW["sales"], COUNTS_NOW["pays"],
                                                                 COUNTS_NOW["moves"])), 1)
B4_PODS = sum(v for p, v in B4_LINES.items() if p != "da86a284")
B4_DEVS = B4_LINES["da86a284"]
check("Batch 4's order lines: 30 pods (3 of each of the 10 BLXCK flavours) + 10 devices",
      float((B4_PODS, B4_DEVS, len(B4_LINES)) == (30, 10, 11)), 1)
check("Batch 4's fees (P264) sit exactly on the fee line (P174 + P2.25 x 40)", fee(40), B4_FEES)
fa4 = np.polyfit([30, 30, 40, 40], [23900, 24400, 26400, B4_FEES], 1)
check("the fee line with Batch 4 counted is unchanged (P174 + P2.25 a piece)", abs(fa4[1] - FEE_A) + abs(fa4[0] - FEE_B), 0,
      tol=1e-6)

SH0, SH20, SH02, SHB4, SHC, SHN, SHG = (Shop(t) for t in (T_ORACLE, T_LIVE, T_REREAD, T_B4, T_CHECK, T_NOW, T_GOLD_B))
IN0, IN20, IN02, INB4, INC, INN, ING = (inputs(s) for s in (SH0, SH20, SH02, SHB4, SHC, SHN, SHG))
B4_REC = dict(no=4, pods=B4_PODS, devices=B4_DEVS, cost=cost(B4_PODS, B4_DEVS), ordered_at=T_B4, paid=0)
B4_GOLD = dict(no=4, pods=23, devices=8, cost=563900, ordered_at=pd.Timestamp("2026-11-30 18:46:00"), paid=0)
check("Batch 4 as recorded costs P7,214 (goods P6,950 + fees P264)", B4_REC["cost"], 721400)

h("Regression: the plan at 18:45 against analysis/risk-and-opportunity.py (the golden test's moment)")
R0 = plan_range(SH0, IN0)
R0c = plan_range(SH0, IN0, whole=False, extras=False)
check("18:45 pods' steady pace", IN0["lam_p"], ORACLE["pace_pods"], tol=5e-4)
check("18:45 devices' steady pace", IN0["lam_d"], ORACLE["pace_dev"], tol=5e-4)
check("18:45 one batch needs (exact pieces)", R0["exact"]["need_p"] + R0["exact"]["need_d"], ORACLE["need"], tol=0.01)
check("18:45 money cap P20, continuous delivery (pesos)", R0c["money"]["p20"] / P, ORACLE["p20"], tol=0.5)
check("18:45 money cap P20, whole pick-up days (pesos)", R0["cap"] / P, ORACLE["p20_app"], tol=0.5)
check("18:45 short at P5,639 (continuous)", p_short(R0c["_V"], R0c["_W"], 5639.0), ORACLE["p_short_5639"], tol=1e-3)
for nm, rr in (("continuous", R0c), ("whole days", R0)):
    v1 = rr["plan_v1"]
    check(f"18:45 the plan's order as built ({nm}): 22 + 8 = P5,471.50",
          float((v1["pods"], v1["devices"], v1["cost"]) == ORACLE["order"][:2] + (ORACLE["order"][3],)), 1)
check("18:45 the value of an empty shop-day (pesos)", SH0.empty_day / P, ORACLE["empty_day"], tol=2)

h("Regression: the independent check's figures (1 Dec, check_range.py)")
RA20 = plan_range(SH20, IN20, extras=False)
RA02 = plan_range(SH02, IN02, extras=False)
RCB = plan_range(SHC, INC, otw=B4_REC, extras=False)
for tag, rr, mn, mx, fo in (("20:39 state A", RA20, (40, 8, 848200), (76, 23, 1753675), (33, 6, 690675)),
                            ("02:25 state A", RA02, (39, 8, 831475), (74, 23, 1720225), (33, 7, 710900)),
                            ("03:30 state B", RCB, (24, 3, 479475), (56, 17, 1297825), (27, 5, 570100))):
    for nm, want in (("min", mn), ("max", mx), ("suggested", fo)):
        b = rr[nm]
        check(f"{tag}: {nm} {want[0]} + {want[1]} = {ps2(want[2])} as the check",
              float((b["pods"], b["devices"], b["cost"]) == want), 1)
check("03:30 state B: status 'between', as the check", float(RCB["status"] == "between"), 1)
check("03:30 state B: the cap within P25 of the check's P5,812.94 (till cash summed by pieces, not by the minute)",
      RCB["cap"] / P, 5812.94, tol=25)
check("03:30 state B: Batch 5's order-by within 15 minutes of the check's Sat 5 Dec 18:33",
      abs(((SHC.at + RCB["order_by_in"] * DAY) - pd.Timestamp("2026-12-05 18:33")) / pd.Timedelta(minutes=1)), 0, tol=15)
check("20:39 state A: the cap within P25 of the check's P7,103.85", RA20["cap"] / P, 7103.85, tol=25)


def b4_pickup(sh, inp):
    """Batch 4 (P7,214, ordered 1 Dec 03:18:19) on its own pick-up: the fund then, from the shelf's own sales."""
    off4 = (T_B4 - sh.at) / DAY
    Ls4 = pickup_days(sh, off4, max(0.5, inp["L"] - 2), inp["L"], inp["L"] + 3)
    V4, W4 = fund_on_pickup(sh, Ls4, [(0.0, sh.on_hand["pod"], inp["lam_p"], 0, PRICE_P)], 0)
    c = B4_REC["cost"]
    pn = p_short(V4, W4, c / P)
    bl = V4 < c / P
    return dict(p5=round(pct(V4, W4, 0.05) * P), p20=round(pct(V4, W4, 0.20) * P), p50=round(pct(V4, W4, 0.5) * P),
                mean=float((V4 * W4).sum()) * P, p_short=pn, cover_80=max(0, c - round(pct(V4, W4, 0.20) * P)),
                cover_95=max(0, c - round(pct(V4, W4, 0.05) * P)),
                median_if_short=(c - pct(V4[bl], W4[bl] / W4[bl].sum(), 0.5) * P) if pn > 0 else None,
                mean_if_short=(e_short(V4, W4, c / P) * P / pn) if pn > 0 else None,
                due=(T_B4 + inp["L"] * DAY), pickup_from=(sh.at.normalize() + int(math.floor(sh.frac + Ls4[0][0])) * DAY),
                pickup_to=(sh.at.normalize() + int(math.floor(sh.frac + Ls4[-1][0])) * DAY))


B4C, B4N = b4_pickup(SHC, INC), b4_pickup(SHN, INN)
check("03:30 Batch 4 on its pick-up: P20 within P25 of the check's P7,173.51", B4C["p20"] / P, 7173.51, tol=25)
check("03:30 Batch 4 on its pick-up: short about 20% at P7,214, as the check", B4C["p_short"], 0.20, tol=0.03)

# --- every case
CASES = {}


def run(key, label, sh, inp, base, n, **kw):
    CASES[key] = dict(label=label, r=plan_range(sh, inp, **kw), base=base, n=n)


run("now", "Live now (1 Dec 03:38): Batch 4 on the way (30 + 10, P7,214), planning Batch 5", SHN, INN, T_NOW, 5,
    otw=B4_REC)
run("now_b4_sales", "The same, counting Batch 4's own sales before Batch 5's pick-up (change 3)", SHN, INN, T_NOW, 5,
    otw=B4_REC, b4_sales=True)
run("b4_at_order", "Batch 4 itself, at its order moment (1 Dec 03:18, just before it was recorded)", SHB4, INB4, T_B4, 4)
CASES["golden_A"] = dict(label="Golden A: 30 Nov 18:45 (the oracle; the golden test's state A)", r=R0, base=T_ORACLE, n=4)
run("golden_B", "Golden B: 18:47, Batch 4 as advised (23 + 8, P5,639) entered 18:46, planning Batch 5", SHG, ING,
    T_GOLD_B, 5, otw=B4_GOLD)
run("A_2039", "State A at 30 Nov 20:39 (the first version's live moment)", SH20, IN20, T_LIVE, 4)
# stress: every status, every floor and guard (live now unless named)
_N = CASES["now"]["r"]
run("S_fund0", "Stress: fund P0 now", SHN, INN, T_NOW, 5, otw=B4_REC, fund0=0, extras=False)
run("S_fund_at_min", "Stress: fund set so the cap just pays the minimum", SHN, INN, T_NOW, 5, otw=B4_REC,
    fund0=SHN.fund0 + (_N["min"]["cost"] - _N["money"]["p20"]) + 5000, extras=False)
run("S_fund10k", "Stress: fund P10,000 now", SHN, INN, T_NOW, 5, otw=B4_REC, fund0=1000000, extras=False)
run("S_fund50k", "Stress: fund P50,000 now", SHN, INN, T_NOW, 5, otw=B4_REC, fund0=5000000, extras=False)
run("S_slow_pods", "Stress: pods at 0.3 a day (the fee floor binds)", SHN, INN, T_NOW, 5, otw=B4_REC, lam_p=0.3,
    extras=False)
run("S_slow_devices", "Stress: Batch 4 at its order moment, devices at 0.1 a day (the 30-day guard binds)", SHB4,
    INB4, T_B4, 4, lam_d=0.1, extras=False)
run("S_supplier_120", "Stress: a supplier minimum of 120 pieces (not in this build)", SHN, INN, T_NOW, 5, otw=B4_REC,
    supplier_min=120, extras=False)
run("S_no_devices", "Stress: devices stop selling (synthetic: the data can't produce it)", SHN, INN, T_NOW, 5,
    otw=B4_REC, lam_d=0.0, extras=False)
run("S_plus40", "Stress: 40 more pods on the shelf (the order-by further ahead)", SHN, INN, T_NOW, 5, otw=B4_REC,
    extra_pods=40, extras=False)
run("S_A_fund50k", "Stress: Batch 4 at its order moment with P50,000 in the fund", SHB4, INB4, T_B4, 4,
    fund0=5000000, extras=False)
run("S_A_fund0", "Stress: Batch 4 at its order moment with P0 in the fund", SHB4, INB4, T_B4, 4, fund0=0,
    extras=False)

h("Self-checks on every case")
for key, cs in CASES.items():
    r = cs["r"]
    mn, mx, sg, nd = r["min"], r["max"], r["suggested"], r["need"]
    for kind in ("pods", "devices", "pieces"):
        check(f"{key}: min <= max ({kind})", float(mn[kind] <= mx[kind]), 1)
        check(f"{key}: suggested <= max ({kind})", float(sg[kind] <= mx[kind]), 1)
        check(f"{key}: suggested >= min unless short ({kind})", float(r["status"] == "short" or sg[kind] >= mn[kind]), 1)
    check(f"{key}: suggested <= max (pesos)", float(sg["cost"] <= mx["cost"]), 1)
    check(f"{key}: the suggestion is below the minimum exactly when 'short'",
          float((sg["pieces"] < mn["pieces"]) == (r["status"] == "short")), 1)
    check(f"{key}: 'short' exactly when the minimum costs more than the cap",
          float((mn["cost"] > r["cap"]) == (r["status"] == "short")), 1)
    check(f"{key}: the suggestion never costs more than the cap", float(sg["cost"] <= r["cap"]), 1)
    check(f"{key}: the suggestion is the largest the cap pays on the path to the maximum",
          float(sg["pieces"] == mx["pieces"] or r["_box"](r["_split"](sg["pieces"] + 1))["cost"] > r["cap"]), 1)
    check(f"{key}: the path passes through the minimum and ends at the maximum",
          float(r["_split"](r["T_min"]) == (mn["pods"], mn["devices"]) and r["_split"](r["T_max"]) ==
                (mx["pods"], mx["devices"])), 1)
    check(f"{key}: the need box is the exact need rounded up per kind",
          float((nd["pods"], nd["devices"]) == (up(r["exact"]["need_p"]), up(r["exact"]["need_d"]))), 1)
    check(f"{key}: maximum = the need box, unless the 30-day guard cuts it or a floor lifts the minimum above it",
          float((mx["pods"], mx["devices"]) == (nd["pods"], nd["devices"]) or "max_30_days" in r["reasons"]
                or mn["pods"] > nd["pods"] or mn["devices"] > nd["devices"]), 1)
    for nm, b in (("min", mn), ("max", mx), ("suggested", sg), ("need", nd), ("plan as built", r["plan_v1"])):
        check(f"{key}: {nm} goods = pods x P165 + devices x P200", b["goods"], b["pods"] * UNIT_P + b["devices"] * UNIT_D)
        check(f"{key}: {nm} fees = P174 + P2.25 x pieces", b["fees"], (FEE_A + FEE_B * b["pieces"]) if b["pieces"] else 0)
        check(f"{key}: {nm} cost = goods + fees", b["cost"], b["goods"] + b["fees"])
        if b["next_order_by_in"] is not None:
            check(f"{key}: {nm} next order-by not before this order", float(b["next_order_by_in"] >= r["order_in"] - 1e-9), 1)
    check(f"{key}: at the minimum, the next batch is due no sooner than this one arrives (gap >= delivery)",
          float(mn["next_order_by_in"] >= r["arrive_in"] - 1e-9), 1)
    check(f"{key}: top-up to cover 4 times in 5 = minimum - P20", r["top_up"]["cover_80"],
          max(0, mn["cost"] - r["money"]["p20"]))
    check(f"{key}: top-up to cover 19 times in 20 = minimum - P5", r["top_up"]["cover_95"],
          max(0, mn["cost"] - r["money"]["p5"]))
    check(f"{key}: the 4-in-5 top-up falls short at most 1 time in 5 (to the centavo)", float(
        p_short(r["_V"], r["_W"], (mn["cost"] - r["top_up"]["cover_80"] - 1) / P) <= 0.2 + 1e-12), 1)
    check(f"{key}: the 19-in-20 top-up falls short at most 1 time in 20 (to the centavo)", float(
        p_short(r["_V"], r["_W"], (mn["cost"] - r["top_up"]["cover_95"] - 1) / P) <= 0.05 + 1e-12), 1)
    check(f"{key}: P5 <= P20 <= P50", float(r["money"]["p5"] <= r["money"]["p20"] <= r["money"]["p50"]), 1)
    check(f"{key}: weights add to 1", float(r["_W"].sum()), 1.0, tol=1e-9)
    check(f"{key}: P(short) at the minimum <= at the maximum", float(r["p_short"]["min"] <= r["p_short"]["max"] + 1e-12), 1)
    check(f"{key}: need >= bridge per kind whenever the rhythm is at least the gap", float(r["R"] < r["gap"] or (
        r["exact"]["need_p"] >= r["exact"]["bridge_p"] - 1e-9 and r["exact"]["need_d"] >= r["exact"]["bridge_d"] - 1e-9)), 1)
    check(f"{key}: 'next_before_arrival' exactly when the suggestion's next order-by is before it arrives",
          float(("next_before_arrival" in r["reasons"]) == (sg["pieces"] > 0 and sg["next_order_by_in"] < r["arrive_in"] - 1e-9)), 1)
STATUSES = sorted({cs["r"]["status"] for cs in CASES.values()})
REASONS = sorted({x for cs in CASES.values() for x in cs["r"]["reasons"]})
check("every status is tested (short, at_min, between, at_max)",
      float(set(STATUSES) >= {"short", "at_min", "between", "at_max"}), 1)
check("every reason code is tested", float(set(REASONS) >= {"fund_below_min", "two_on_the_way", "next_before_arrival",
                                                           "max_30_days", "floor_over_need", "devices_out"}), 1)
print(f"{len(CASES)} cases; statuses: {', '.join(STATUSES)}; reasons: {', '.join(REASONS)}")

# the hint lines' claims, on every case that has them: at the minimum the pods sell out before a batch ordered a week
# later arrives about 1 time in 2; at the maximum, before the next batch at the usual rhythm, about 1 time in 20
for key, cs in CASES.items():
    r_, ro = cs["r"], cs["r"].get("run_out")
    if ro and r_["floors"]["floor"] <= up(r_["exact"]["bridge_p"]) + up(r_["exact"]["bridge_d"]):
        check(f"{key}: at the minimum, sold out before a batch a week later about 1 time in 2 (45-62%)",
              float(0.45 <= ro["min_week"] <= 0.62), 1)
        check(f"{key}: at the maximum, sold out before the next batch at the rhythm about 1 time in 20 (2-8%)",
              float(0.02 <= ro["max_rhythm"] <= 0.08), 1)

# ---------------------------------------------------------------------------------------------
# 6. PRINT: each case, the card's words, Batch 4's pick-up, the stress cases, sensitivity, the build's test cases
# ---------------------------------------------------------------------------------------------
def times_in_10(p_):
    return "about 1 time in 20" if p_ < 0.075 else "about 1 time in 10" if p_ < 0.15 else \
        f"about {rhalf(p_ * 10)} times in 10"


def card(r, n, base):
    """The Next batch card's words (P8), for each status: the answer line, then one line per reason."""
    mn, mx, sg, tu = r["min"], r["max"], r["suggested"], r["top_up"]
    kit = lambda b: f"{b['pieces']} pcs: {b['pods']} pods, {b['devices']} devices"
    st = r["status"]
    if st == "at_max":
        head = (f"Order {ps(mx['cost'])} ({kit(mx)}) for Batch {n}: a whole batch. The fund pays it on pick-up "
                f"4 times in 5.")
    elif st == "between":
        head = (f"Order {ps(sg['cost'])} ({kit(sg)}) for Batch {n}: the most the fund pays on pick-up 4 times in 5. "
                f"The range is {ps(mn['cost'])} ({mn['pieces']} pcs) to {ps(mx['cost'])} ({mx['pieces']} pcs).")
    elif st == "at_min":
        head = (f"Order {ps(mn['cost'])} ({kit(mn)}) for Batch {n}: the minimum, and all the fund pays on pick-up "
                f"4 times in 5. Collect what's owed before the next order.")
    elif sg["pieces"] > 0:
        head = (f"The fund pays {ps(sg['cost'])} ({kit(sg)}) on pick-up 4 times in 5. That is below the minimum, "
                f"{ps(mn['cost'])} ({mn['pieces']} pcs). Choose one: order {ps(sg['cost'])} and order Batch {n + 1} by "
                f"{by_day(sg['next_order_by_in'], base)}; or order the minimum with owner money ready on pick-up: "
                f"{ps(tu['cover_80'])} covers it 4 times in 5, {ps(tu['cover_95'])} 19 times in 20 (any is needed "
                f"{times_in_10(tu['p_needed'])}). Owner money counts as owner capital.")
    else:
        head = (f"The fund can't pay for Batch {n} on pick-up 4 times in 5. The minimum is {ps(mn['cost'])} "
                f"({kit(mn)}): order it only with owner money ready on pick-up ({ps(tu['cover_80'])} covers it 4 times "
                f"in 5, {ps(tu['cover_95'])} 19 times in 20), or collect what's owed first.")
    lines = []
    if "two_on_the_way" in r["reasons"]:
        lines.append(f"Batch {n - 1} is still on the way when Batch {n} is due: two bills close together "
                     f"(Risk → Money).")
    if "next_before_arrival" in r["reasons"] and st != "short":
        lines.append(f"Batch {n + 1} would then be due by {by_day(sg['next_order_by_in'], base)}, before Batch {n} "
                     f"arrives.")
    if "devices_out" in r["reasons"]:
        since = r["devices_out_since"]
        lines.append("No devices on the shelf" + (f" since {since.strftime('%a %-d %b %H:%M')}." if since is not None
                                                  else "."))
    if "max_30_days" in r["reasons"]:
        lines.append("The maximum is cut to 30 days of sales.")
    if "floor_over_need" in r["reasons"]:
        lines.append(f"Fees make orders under {r['T_min']} pieces poor value, more than one batch needs: order less "
                     f"often.")
    wk = "a week" if abs(r["gap"] - 7) < 1e-9 else f"{r['gap']:.0f} days"
    hint_min = (f"Less than this is expected to run out before a batch ordered {wk} later arrives. Even at this amount "
                f"it does about 1 time in 2.")
    hint_max = ("One batch plus its safety stock: it lasts until the next batch at the usual rhythm about 19 times in "
                f"20. More is stock for the batch after. The fund pays {ps(r['cap'])} on pick-up 4 times in 5.")
    return dict(head=head, lines=lines, hint_min=hint_min, hint_max=hint_max)


def show(key):
    cs = CASES[key]
    r, base, n = cs["r"], cs["base"], cs["n"]
    h(cs["label"])
    print(f"Pace: pods {r['lam_p']:.4f} a day, devices {r['lam_d']:.4f}; delivery {r['L']:.2f} days; rhythm "
          f"{r['R']:.3f} days; gap for the minimum {r['gap']:.1f} days. On the shelf: {r['on_hand']['pods']} pods, "
          f"{r['on_hand']['devices']} devices.")
    print(f"Order-by {when(r['order_by_in'], base)}; planned order {when(r['order_in'], base)}; arrives about "
          f"{when(r['arrive_in'], base)}. At arrival: {r['exact']['wait_p']:.2f} pod buyers waiting, "
          f"{r['exact']['left_p']:.2f} pods and {r['exact']['left_d']:.2f} devices left.")
    print(f"Exact: bridge {r['exact']['bridge_p']:.2f} + {r['exact']['bridge_d']:.2f}; need {r['exact']['need_p']:.2f} + "
          f"{r['exact']['need_d']:.2f} = {r['exact']['need_p'] + r['exact']['need_d']:.2f} (spare "
          f"{r['exact']['spare_p']:.2f} + {r['exact']['spare_d']:.2f}); 30 days {r['exact']['shelf_p']:.1f} + "
          f"{r['exact']['shelf_d']:.1f}; fee floor {r['floors']['fee_pieces']} pcs (margin {ps2(r['floors']['margin'] or 0)})")
    print(f"{'':12s}{'pods':>6s}{'devices':>9s}{'pieces':>8s}{'goods':>12s}{'fees':>9s}{'cost':>12s}{'pods last':>11s}"
          f"{'short':>7s}  next order-by")
    for nm in ("min", "suggested", "max", "need", "plan_v1"):
        b = r[nm]
        sh_ = r["p_short"].get(nm, p_short(r["_V"], r["_W"], b["cost"] / P))
        print(f"{nm:12s}{b['pods']:6d}{b['devices']:9d}{b['pieces']:8d}{ps2(b['goods']):>12s}{ps2(b['fees']):>9s}"
              f"{ps2(b['cost']):>12s}{b['pods_last_days']:>9.1f} d{sh_:>7.0%}  "
              f"{when(b['next_order_by_in'], base)}{' (before it arrives)' if b['next_before_arrival'] else ''}")
    m = r["money"]
    print(f"Fund on pick-up: mean {ps(m['mean'])}, P5 {ps(m['p5'])}, P20 {ps2(m['p20'])} (cap {ps2(r['cap'])}), P50 "
          f"{ps(m['p50'])}, lowest {ps(m['lowest'])}; paid first {ps(r['due_first'])}")
    tu = r["top_up"]
    print(f"Status {r['status']} ({r['rag']}); reasons {', '.join(r['reasons']) or '-'}. Owner money for the minimum: "
          f"{ps(tu['cover_80'])} covers 4 in 5, {ps(tu['cover_95'])} 19 in 20, worst {ps(tu['worst'])}; any needed "
          f"{tu['p_needed']:.1%}" + (f", mean if needed {ps(tu['mean_if_needed'])}, median {ps(tu['median_if_needed'])}"
                                     if tu['p_needed'] > 0 else ""))
    if "run_out" in r:
        ro = r["run_out"]
        print(f"Sells out before the next batch: at the minimum (a batch {r['gap']:.0f} days later) {ro['min_week']:.1%}; "
              f"at the suggestion, same batch {ro['suggested_week']:.1%}"
              + (f", the batch on its next order-by {ro['suggested_on_next']:.1%}" if ro['suggested_on_next'] is not None
                 else "") + f"; at the maximum (the next at the rhythm) {ro['max_rhythm']:.1%}")
    if "order_by_spare" in r:
        o = r["order_by_spare"]
        print(f"The batch after, ordered on its order-by day: sold out before it arrives {o['p_on_day']:.1%}, for "
              f"{o['empty_days_on_day']:.2f} days on average ({ps(o['empty_days_on_day'] * SHN.empty_day)}); ordered "
              f"{o['days_earlier']:.1f} days earlier (a spare of {o['spare_pods']:.1f} pods for the delivery): "
              f"{o['p_early']:.1%}, {o['empty_days_early']:.2f} days ({ps(o['empty_days_early'] * SHN.empty_day)})")
    if "wait_days" in r:
        print(f"No top-up: waits for its money {r['wait_days']['min']:.2f} days at the minimum, "
              f"{r['wait_days']['suggested']:.2f} at the suggestion")
    w = card(r, n, base)
    print("Card: " + w["head"])
    for ln in w["lines"]:
        print("      " + ln)
    print("Hint (minimum): " + w["hint_min"])
    print("Hint (maximum): " + w["hint_max"])
    put(f"case_{key}", dict(label=cs["label"], **{k: v for k, v in r.items() if not k.startswith("_")}, card=w,
                            order_by=when(r["order_by_in"], base), order_at=when(r["order_in"], base),
                            arrives=when(r["arrive_in"], base), order_by_day=by_day(r["order_by_in"], base),
                            next_order_by_day={nm: by_day(r[nm]["next_order_by_in"], base)
                                               for nm in ("min", "suggested", "max")}))


for key in ("now", "now_b4_sales", "b4_at_order", "golden_A", "golden_B", "A_2039"):
    show(key)

h("Batch 4 on its own pick-up (P7,214, ordered 1 Dec 03:18, due about Tue 8 Dec 03:18)")
for tag, b in (("03:30 (the check's moment)", B4C), ("03:38 (now)", B4N)):
    print(f"{tag}: P5 {ps(b['p5'])}, P20 {ps2(b['p20'])}, P50 {ps(b['p50'])}, mean {ps(b['mean'])}; short at P7,214 "
          f"{b['p_short']:.1%}; owner money {ps(b['cover_80'])} covers 4 in 5, {ps(b['cover_95'])} 19 in 20; median if "
          f"short {ps(b['median_if_short'])}, mean {ps(b['mean_if_short'])}; pick-up days {b['pickup_from']:%a %-d %b} to "
          f"{b['pickup_to']:%a %-d %b}")
put("batch4_pickup", dict(at_0330=B4C, now=B4N, cost=B4_REC["cost"]))

rB4 = CASES["b4_at_order"]["r"]
print(f"Batch 4 as recorded (30 + 10 = {ps2(B4_REC['cost'])}) against its range at 03:18: minimum {rB4['min']['pods']} + "
      f"{rB4['min']['devices']} ({ps2(rB4['min']['cost'])}), the fund's order {rB4['suggested']['pods']} + "
      f"{rB4['suggested']['devices']} ({ps2(rB4['suggested']['cost'])}), cap {ps2(rB4['cap'])}, status {rB4['status']}")
b4box = rB4["_box"]((B4_PODS, B4_DEVS))
print(f"   its pods last {b4box['pods_last_days']:.1f} days after arrival; Batch 5 then due by "
      f"{when(b4box['next_order_by_in'], T_B4)} (before Batch 4 arrives: {b4box['next_before_arrival']})")
put("batch4_as_recorded", dict(box=b4box, min=rB4["min"], suggested=rB4["suggested"], cap=rB4["cap"],
                               status=rB4["status"], next_order_by=when(b4box["next_order_by_in"], T_B4)))

h("M2 as built (without D1-D3), now: device buyers treated as waiting while Batch 4 is on the way, the need's shape")
rN = CASES["now"]["r"]
pos_d = SHN.on_hand["device"] + B4_DEVS - rN["lam_d"] * rN["order_in"]          # M2 step 4 as built
need_d_built = max(0.0, rN["lam_d"] * rN["R"] + rN["exact"]["spare_d"] - max(0.0, pos_d - rN["lam_d"] * rN["L"]))
need_built = rN["exact"]["need_p"] + need_d_built
built = (0, 0)
for T in range(1, up(need_built) + 1):
    q = rhalf(T * rN["exact"]["need_p"] / need_built)
    if rN["_box"]((q, T - q))["cost"] <= rN["cap"]:
        built = (q, T - q)
bb = rN["_box"](built)
print(f"devices' need {need_d_built:.2f} (with lost sales {rN['exact']['need_d']:.2f}); need box {up(rN['exact']['need_p'])} + "
      f"{up(need_d_built)}; its order {bb['pods']} + {bb['devices']} = {bb['pieces']} pcs, {ps2(bb['cost'])} (the range's: "
      f"{rN['suggested']['pods']} + {rN['suggested']['devices']} = {ps2(rN['suggested']['cost'])})")
check("as built: Batch 5's order 22 + 9 = P5,673.75 against 27 + 5 = P5,701 with D1-D3",
      float((bb["pods"], bb["devices"], bb["cost"], rN["suggested"]["cost"]) == (22, 9, 567375, 570100)), 1)
put("as_built_now", dict(need_d=need_d_built, need_box=(up(rN["exact"]["need_p"]), up(need_d_built)), order=bb))

h("Stress cases (statuses, floors and guards)")
for key, cs in CASES.items():
    if not key.startswith("S_"):
        continue
    r = cs["r"]
    print(f"{cs['label'][8:]:62s} min {r['min']['pieces']:3d} {ps(r['min']['cost']):>8s} | sug "
          f"{r['suggested']['pieces']:3d} {ps(r['suggested']['cost']):>8s} | max {r['max']['pieces']:3d} "
          f"{ps(r['max']['cost']):>8s} | cap {ps(r['cap']):>8s} | {r['status']:7s} | {','.join(r['reasons'])}")
    put(f"case_{key}", dict(label=cs["label"], status=r["status"], reasons=r["reasons"], min=r["min"],
                            suggested=r["suggested"], max=r["max"], need=r["need"], cap=r["cap"], top_up=r["top_up"],
                            floors=r["floors"], order_in=r["order_in"]))

h("Sensitivity of the live range (Batch 5) to its drivers")
SENS = {}
for nm, kw in (("pods' pace 2.22 (Batches 1-2 only)", dict(lam_p=INN["mu"])),
               ("pods' pace 3.05 (the 18:45 value)", dict(lam_p=IN0["lam_p"])),
               ("pods' pace live", dict()),
               ("pods' pace 4.0", dict(lam_p=4.0)),
               ("next batch 5 days later (gap)", dict(gap_min=5.0)),
               ("next batch 10 days later (gap)", dict(gap_min=10.0)),
               ("delivery 5 days", dict(lead=5.0)),
               ("delivery 10 days (gap = 10)", dict(lead=10.0))):
    r = plan_range(SHN, INN, otw=B4_REC, extras=False, **kw)
    SENS[nm] = dict(min=r["min"]["pieces"], min_cost=r["min"]["cost"], max=r["max"]["pieces"], max_cost=r["max"]["cost"],
                    suggested=r["suggested"]["pieces"], suggested_cost=r["suggested"]["cost"], cap=r["cap"],
                    status=r["status"], order_by=by_day(r["order_by_in"], T_NOW), gap=r["gap"])
    print(f"{nm:36s} min {r['min']['pieces']:3d} {ps(r['min']['cost']):>8s} | sug {r['suggested']['pieces']:3d} "
          f"{ps(r['suggested']['cost']):>8s} | max {r['max']['pieces']:3d} {ps(r['max']['cost']):>8s} | cap "
          f"{ps(r['cap']):>8s} | {r['status']:7s} | order by {by_day(r['order_by_in'], T_NOW)}")
put("sensitivity_now", SENS)

h("Candidates for each bound (live now, Batch 5), and why the others are not the bound")
c, A = CASES["now"]["r"]["cand"], CASES["now"]["r"]
print(f"MIN  the bridge to a batch {A['gap']:.0f} days later (used): {A['min']['pieces']} pcs, {ps(A['min']['cost'])}")
print(f"     the fee floor (fees <= 10% of the profit a piece, {ps2(A['floors']['margin'])} before fees): "
      f"{A['floors']['fee_pieces']} pcs; at 5% {c['fee_floor_5pct']} pcs")
print(f"     keeps selling only until the next order-by day ({A['R']:.1f} - {A['L']:.0f} days): {c['orderby']['pods']} + "
      f"{c['orderby']['devices']} pcs, {ps(c['orderby']['cost'])}, then about {c['orderby']['empty_days']:.0f} empty "
      f"days ({ps(c['orderby']['empty_days'] * SHN.empty_day)})")
print(f"MAX  one batch's need, rounded up per kind (used): {A['max']['pieces']} pcs, {ps(A['max']['cost'])}")
print(f"     30 days of the steady pace: {A['exact']['shelf_p']:.1f} pods + {A['exact']['shelf_d']:.1f} devices (no bind)")
print(f"     the need at the high-end pace (+{c['high_pace']['spread']:.0%}): {c['high_pace']['need']['pieces']} pcs, "
      f"{ps(c['high_pace']['need']['cost'])}")
print(f"     cross-check, the economic order size (fees against 3% a month on stock): {c['eoq']:.0f} pieces")
for q_, m_ in c["money"].items():
    print(f"     the fund at P{int(float(q_) * 100)} ({ps(m_['cap'])}) places the order at {m_['pieces']} pcs "
          f"({ps(m_['cost'])})")
put("candidates_now", dict(c, empty_day=SHN.empty_day))

h("Flavour split (step 7) for the golden test: Batch 4 at 18:45 with the new compose (24 pods)")


def flavour_split(sh, inp, n_pods):
    """batch_plan step 7: BLXCK flavours by Batch 3's own speed, leaned on the line's average (k = 7 days); each flavour
    filled to its share of (order + on the shelf) less what it has; largest remainder, a tie to the one sold sooner."""
    g = prod[prod.line == "BLXCK Signature"].copy()
    z3 = sh.sm[sh.sm.mt >= inp["arr3"]]
    g["sold"] = [int(z3[z3.pid == p_].q.sum()) for p_ in g.index]
    g["oh"] = [int(sh.level.get(p_, 0)) for p_ in g.index]
    g["last"] = [z3[z3.pid == p_].mt.max() for p_ in g.index]
    g["days_on"] = [((z3[z3.pid == p_].mt.max() if g.oh[p_] == 0 else sh.at) - inp["arr3"]) / DAY for p_ in g.index]
    rbar = g.sold.sum() / g.days_on.sum()
    g["speed"] = (g.sold + K * rbar) / (g.days_on + K)
    tgt = g.speed / g.speed.sum() * (n_pods + g.oh.sum())
    want = (tgt - g.oh).clip(lower=0)
    want = want * n_pods / want.sum()
    base = np.floor(want).astype(int)
    order_ = sorted(g.index, key=lambda p_: (-round(want[p_] - base[p_], 9),
                                             g["last"][p_] if pd.notna(g["last"][p_]) else sh.at))
    for p_ in order_[: n_pods - int(base.sum())]:
        base[p_] += 1
    return {p_: int(base[p_]) for p_ in g.index}


ORACLE_SPLIT_22 = {"Banana": 3, "Black": 3, "Bubblegum": 5, "Grapes": 2, "Mango": 2, "Melon": 1, "Mix Berries": 1,
                   "Strawberry": 0, "Watermelon": 3, "Yakult": 2}
s22 = flavour_split(SH0, IN0, 22)
check("18:45 flavour split of 22 pods = the oracle's (and the golden test's)",
      float(sum(abs(s22[p_] - ORACLE_SPLIT_22[prod.flavour[p_]]) for p_ in s22)), 0)
gA = CASES["golden_A"]["r"]["suggested"]
s24 = flavour_split(SH0, IN0, gA["pods"])
check("18:45 flavour split of the new order adds up to its pods", sum(s24.values()), gA["pods"])
print(f"{gA['pods']} pods: " + ", ".join(f"{prod.flavour[p_]} ({p_}) {v}" for p_, v in
                                       sorted(s24.items(), key=lambda kv: (-kv[1], prod.flavour[kv[0]])))
      + f"; device (da86a284) {gA['devices']}; {ps2(gA['cost'])}")
put("golden_A_flavours_new_order", {p_: v for p_, v in s24.items()})

h("Test cases for batch_range_at (pure function, hand-checkable): inputs and expected outputs")
BASE_T = dict(lam_p=4.0, lam_d=1.0, L=7.0, sigma=1.5, R=9.0, lump_p=1.0, lump_d=1.0, on_p=0, on_d=0, otw=[],
              order_in=0.0, unit_p=16500, unit_d=20000, price_p=34000, price_d=35000, fee_fixed=17400, fee_pc=225,
              cap=1400000, p20=1400000, p5=300000, supplier_min=None, gap_min=7.0)
_t0 = range_calc(BASE_T)
TESTS = {"T1_between": dict(BASE_T),
         "T2_short": dict(BASE_T, cap=800000, p20=800000),
         "T3_at_min": dict(BASE_T, cap=_t0["min"]["cost"], p20=_t0["min"]["cost"]),
         "T4_at_max": dict(BASE_T, cap=2000000, p20=2000000),
         "T5_nothing_fits": dict(BASE_T, cap=0, p20=-50000, p5=-120000),
         "T6_fee_floor": dict(BASE_T, lam_p=0.5, lam_d=0.1, on_p=3, on_d=1, cap=400000, p20=400000),
         "T7_on_the_way": dict(BASE_T, lam_p=3.0, on_p=4, on_d=0, otw=[dict(pods=30, devices=15, due_in=5.0)],
                               order_in=3.0, cap=600000, p20=600000),
         "T8_slow_devices": dict(BASE_T, lam_d=0.03, cap=2000000, p20=2000000)}
TEST_OUT = {}
for key, tin in TESTS.items():
    r = range_calc(tin)
    ex = r["exact"]
    TEST_OUT[key] = dict(input=tin, status=r["status"], reasons=r["reasons"], gap=r["gap"],
                         exact={k_: round(v, 4) for k_, v in ex.items()}, fee_floor=r["floors"]["fee_pieces"],
                         min=r["min"], max=r["max"], suggested=r["suggested"], need=r["need"], top_up=r["top_up"])
    print(f"{key}: status {r['status']}, reasons {r['reasons']}; wait {ex['wait_p']:.2f}, left {ex['left_p']:.2f} pods / "
          f"{ex['left_d']:.2f} devices; spare {ex['spare_p']:.4f} + {ex['spare_d']:.4f}; need {ex['need_p']:.4f} + "
          f"{ex['need_d']:.4f}; bridge {ex['bridge_p']:.2f} + {ex['bridge_d']:.2f}; fee floor {r['floors']['fee_pieces']}")
    for nm in ("min", "suggested", "max"):
        b = r[nm]
        print(f"    {nm:10s} {b['pods']:3d} + {b['devices']:3d} = {b['pieces']:3d}  cost {b['cost']:8d}  next order-by "
              f"{b['next_order_by_in']:.4f} d{' (before arrival)' if b['next_before_arrival'] else ''}")
    print(f"    top-up: 4 in 5 {r['top_up']['cover_80']}, 19 in 20 {r['top_up']['cover_95']}")
check("T1: the base case is 'between'", float(TEST_OUT["T1_between"]["status"] == "between"), 1)
check("T2: below the minimum is 'short'", float(TEST_OUT["T2_short"]["status"] == "short"), 1)
check("T3: a cap of exactly the minimum's cost is 'at_min'", float(TEST_OUT["T3_at_min"]["status"] == "at_min"), 1)
check("T4: a cap above the maximum is 'at_max'", float(TEST_OUT["T4_at_max"]["status"] == "at_max"), 1)
check("T5: nothing fits: 0 pieces suggested, 'short'", float(TEST_OUT["T5_nothing_fits"]["suggested"]["pieces"] == 0 and
                                                              TEST_OUT["T5_nothing_fits"]["status"] == "short"), 1)
check("T6: the fee floor raises the minimum", float(TEST_OUT["T6_fee_floor"]["min"]["pieces"] ==
                                                     TEST_OUT["T6_fee_floor"]["fee_floor"]), 1)
check("T7: a batch on the way is due after this order: two on the way",
      float("two_on_the_way" in TEST_OUT["T7_on_the_way"]["reasons"]), 1)
check("T8: slow devices: the 30-day guard cuts the maximum", float("max_30_days" in TEST_OUT["T8_slow_devices"]["reasons"]), 1)
put("test_cases", TEST_OUT)

h("The range as the app returns it (live now): batch_plan().range")
rn = CASES["now"]["r"]


def iso(days, base):
    return (base + days * DAY).tz_localize("Asia/Manila").isoformat(timespec="seconds")


def jbox(b, base):
    return dict(pods=b["pods"], devices=b["devices"], pieces=b["pieces"], goods_cents=int(b["goods"]),
                fees_cents=int(b["fees"]), cost_cents=int(b["cost"]), pods_last_days=round(b["pods_last_days"], 1),
                next_order_by=iso(b["next_order_by_in"], base))


RANGE_JSON = dict(
    status=rn["status"], rag=rn["rag"], reasons=rn["reasons"], order_at=iso(rn["order_in"], T_NOW),
    arrives_about=iso(rn["arrive_in"], T_NOW), gap_days=round(rn["gap"], 2),
    min=jbox(rn["min"], T_NOW), max=jbox(rn["max"], T_NOW), suggested=jbox(rn["suggested"], T_NOW),
    top_up=dict(p_needed=round(rn["top_up"]["p_needed"], 4), cover_80_cents=int(rn["top_up"]["cover_80"]),
                cover_95_cents=int(rn["top_up"]["cover_95"]),
                mean_if_needed_cents=(int(round(rn["top_up"]["mean_if_needed"])) if rn["top_up"]["mean_if_needed"]
                                      else None)),
    exact=dict(waiting_pods=round(rn["exact"]["wait_p"], 2), left_pods=round(rn["exact"]["left_p"], 2),
               left_devices=round(rn["exact"]["left_d"], 2), bridge_pods=round(rn["exact"]["bridge_p"], 2),
               bridge_devices=round(rn["exact"]["bridge_d"], 2), need_pods=round(rn["exact"]["need_p"], 2),
               need_devices=round(rn["exact"]["need_d"], 2)),
    fee_floor_pieces=rn["floors"]["fee_pieces"],
    devices_out_since=(rn["devices_out_since"].tz_localize("Asia/Manila").isoformat(timespec="seconds")
                       if rn["devices_out_since"] is not None else None))
print(json.dumps(RANGE_JSON, ensure_ascii=False))
put("range_json_now", RANGE_JSON)

h("Live inputs")
print(f"Fund now {ps(SHN.fund0)}; owed by buyers {ps(SHN.done.bal.sum())} on {len(SHN.open)} sales; reserve "
      f"{ps(SHN.reserve)} (used up by Batch 4's order); profit a piece {ps2(SHN.gp_pc)}; an empty shop-day "
      f"{ps(SHN.empty_day)} ({SHN.usual_open_pcs:.2f} pieces a day with stock); credit share {SHN.credit_share:.0%}; "
      f"collection times: usual {SHN.usual}, late after {SHN.late_after}, very late after {SHN.vlate} days")
print(f"Pods: {INN['pods3']:.0f} sold since Batch 3 arrived ({INN['t3']:.2f} days), {INN['W']:.2f} waiting buyers, "
      f"history {INN['mu']:.3f} a day -> {INN['lam_p']:.4f}; devices {INN['lam_d']:.4f} (out since "
      f"{INN['dev_out']:%a %-d %b %H:%M}); pod sale lines {SHN.pmf_pod}; lumps {INN['lump_p']:.4f} / {INN['lump_d']:.4f}")
put("live_inputs", dict(run_at=T_NOW, fund=SHN.fund0, owed=int(SHN.done.bal.sum()), open_sales=len(SHN.open),
                        reserve=SHN.reserve, gp_pc=SHN.gp_pc, empty_day=SHN.empty_day, credit_share=SHN.credit_share,
                        usual=SHN.usual, late_after=SHN.late_after, very_late_after=SHN.vlate, lam_p=INN["lam_p"],
                        lam_d=INN["lam_d"], mu=INN["mu"], W=INN["W"], pods3=INN["pods3"], t3=INN["t3"], L=INN["L"],
                        sigL=INN["sigL"], lump_p=INN["lump_p"], lump_d=INN["lump_d"], pmf_pod=SHN.pmf_pod,
                        spread=INN["spread"], fee_fixed=FEE_A, fee_per_piece=FEE_B, on_hand=SHN.on_hand,
                        devices_out_since=INN["dev_out"], batch4=dict(B4_REC, lines=B4_LINES, fees=B4_FEES),
                        rules=dict(GAP_MIN=GAP_MIN, SHELF_CAP=SHELF_CAP, FEE_SHARE=FEE_SHARE, cap_quantile=0.2)))

h(f"Checks: {sum(ok for *_, ok in CHECKS)} of {len(CHECKS)} agree")
put("checks", dict(passed=sum(ok for *_, ok in CHECKS), total=len(CHECKS)))
if not args.no_json:
    with open(__file__.replace(".py", "_metrics.json"), "w") as fh:
        json.dump(METRICS, fh, indent=1, ensure_ascii=False)
    print("wrote " + __file__.replace(".py", "_metrics.json"))
