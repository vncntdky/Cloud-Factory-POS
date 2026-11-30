#!/usr/bin/env python3
"""Risk and opportunity cost: the two owner pages, and the per-batch plan as an SQL rule (30 Nov 2026).

Every number in analysis/risk-and-opportunity.md comes from this script:  python3 analysis/risk-and-opportunity.py
Options: --no-json (don't write analysis/risk-and-opportunity_metrics.json). Runs offline in a few seconds with numpy
and pandas. No Monte Carlo: every probability is exact (a Poisson-binomial over what buyers owe, by dynamic
programming), so the app can compute the same thing in SQL.

Data: the shop's records as embedded in analysis/batch4-order-size.py (pulled read-only as the owner at 30 Nov 17:28:58
Manila), re-checked live, read-only, inside begin ... rollback, at 18:25 and 18:45: nothing was entered after the last
sale of 30 Nov 08:14:05. The approved scorecard's own queries (ops v5, gaps v2, owed; analysis/scorecard/queries.json)
were run live for the Quarter at 18:45; their outputs are embedded below and the script recomputes them (checks).

Privacy: no buyer names. A buyer is a number given inside the database; the live list of balances per buyer is amounts
only, grouped inside the database by the app's buyer key.
"""
import numpy as np
import pandas as pd

P = 100.0
NOW = pd.Timestamp("2026-11-30 18:45:30")       # Manila, the live run (run_at 18:45; +-30 s)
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

# The same records were re-checked live at 30 Nov 18:25 and 18:45 Manila: no sale, buyer payment, stock movement,
# batch, supplier payment, expense, payout, reserve, capital or setting was entered after 30 Nov 08:14:05 (the last
# sale), so the 17:28:58 data above is still the shop's whole record. Finance at 18:45 gave the same FIN figures.

# The approved scorecard (queries.json: ops v5 and gaps v2, owed), run live at 30 Nov 18:45 as the owner for the
# Quarter (1 Oct to 30 Nov = everything since opening), read-only inside begin ... rollback. No names in any field.
LIVE_OPS_Q = dict(period_from="2026-10-01", period_to="2026-11-30", days=35, full_shelf=11, on_shelf_avg=5.0,
                  shelf_pct=46, empty_days=5.4, thin_days=7.1, full_days=12.3, usual_full_pcs_per_day=5.2,
                  usual_open_pcs_per_day=3.0, pcs=87, lost_pcs_low=16, lost_pcs_high=92, credit_pct=80, gp_per_pc=159,
                  cost_per_empty_day=478, profit_per_full_day=828, lost_profit_low=2565, lost_profit_high=14608,
                  lead_days=7.0, lead_guess=False, cost_of_ordering_at_sellout=3343, empty_now=False,
                  empty_late_days=2.03, empty_money_days=0.0, empty_unknown_days=3.06, empty_supplier_days=0.28,
                  lost_profit_late=970, lost_profit_money=0, lost_profit_unknown=1461, lost_profit_supplier=135,
                  plan_saved_low=970, plan_saved_high=2430, run_at="2026-11-30T18:45")
LIVE_GAPS_Q = [
    dict(started_at="2026-11-06T18:31", ended_at="2026-11-09T19:55", ended_by="batch", batch_no=2, ordered_on=None,
         latest_on_time="2026-10-30T18:31", days_late=None, lead_days=7.0, lead_guess=True, days=3.06, late_days=0.0,
         money_days=0.0, unknown_days=3.06, supplier_days=0.0, cost=1461, late_cost=0, money_cost=0,
         unknown_cost=1461, supplier_cost=0, due_at=None),
    dict(started_at="2026-11-26T11:16", ended_at="2026-11-28T18:45", ended_by="batch", batch_no=3,
         ordered_on="2026-11-21", order_time_known=False, latest_on_time="2026-11-19T11:16", days_late=2.0,
         lead_days=7.0, lead_guess=True, days=2.31, late_days=2.03, money_days=0.0, unknown_days=0.0,
         supplier_days=0.28, cost=1104, late_cost=970, money_cost=0, unknown_cost=0, supplier_cost=135,
         due_at="2026-11-28T12:00")]
LIVE_OWED = dict(paid_count=34, usual_days=9, late_after=11, very_late_after=20, owed=9950, owed_sales=17,
                 usual=9610, late=340, very_late=0, late_sales=1, oldest_days=20)
# what each buyer owes, largest first (grouped inside the database by the app's buyer key; names never left it)
LIVE_OWED_BY_BUYER = [138000, 69000, 69000, 69000, 69000, 69000, 69000, 69000, 68000, 68000,
                      34000, 34000, 34000, 34000, 34000, 34000, 34000]
LIVE_NOW = dict(cash=175000, retained=889180, spare_cash=-625000, tax_reserve=0, supplier_reserve=0,
                inventory_reserve=800000, safe_to_distribute=0)
LIVE_SUPPLIERS_DISTINCT = 1       # distinct supplier names on stock_batches
TAX_RATE_IF_CONFIRMED = 0.03      # [A6] NIRC sec. 116 percentage tax for non-VAT sellers (1% from Jul 2020 to Jun 2023)

# ---------------------------------------------------------------------------------------------
# 2. PARSE AND CHECK AGAINST FINANCE (as batch4-order-size.py)
# ---------------------------------------------------------------------------------------------
import argparse, json, math, os
from collections import defaultdict
ap = argparse.ArgumentParser()
ap.add_argument("--no-json", action="store_true")
args = ap.parse_args()


def rows(block):
    return [r.split() for line in block.strip().splitlines() for r in line.split("|") if r.strip()]


prod = pd.DataFrame([dict(pid=a, line=b, flavour=c, price=int(d), cost=int(e), on_hand=int(f), alert=int(g))
                     for a, b, c, d, e, f, g in (l.split("|") for l in PRODUCTS.strip().splitlines())]).set_index("pid")
sales = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), ok=r[3] == "c",
                           pm=r[4], tot=int(r[5]), pcs=int(r[6]), dev=int(r[7])) for r in rows(SALES)])
# business day = the day the sale was entered here (checked: every sale was entered on its own business day)
buyer = {int(a): int(b) for a, b in (x.split(":") for x in BUYER.split())}
pays = pd.DataFrame([dict(k=int(r[0]), bd=pd.Timestamp(r[1]), ts=pd.Timestamp(f"{r[1]} {r[2]}"), amt=int(r[3]))
                     for r in rows(PAYS)])
moves = pd.DataFrame([dict(pid=p, d=3, ts=pd.Timestamp("2026-10-27 09:15:05.219")) for p in OPEN_B1.split()] +
                     [dict(pid=r[0], d=int(r[1]), ts=pd.Timestamp(f"{r[2]} {r[3]}")) for r in rows(MOVES)])
moves = moves.sort_values("ts", kind="stable").reset_index(drop=True)
done = sales[sales.ok].copy()
done["buyer"] = done.k.map(buyer)
paid_by = pays.groupby("k").amt.sum()
done["bal"] = done.tot - done.k.map(paid_by).fillna(0).astype(int)
done.loc[done.pm != "unpaid", "bal"] = 0

CHECKS = []


def check(what, mine, theirs, tol=0.5):
    ok = abs(mine - theirs) <= tol
    CHECKS.append((what, mine, theirs, ok))
    assert ok, f"{what}: {mine} vs {theirs}"


check("completed sales", len(done), FIN["sales"])
check("net sales", done.tot.sum(), FIN["net"])
cash_in = done[done.pm != "unpaid"].tot.sum() + pays.amt.sum()
check("money collected", cash_in, FIN["collected"])
check("owed by buyers", done.bal.sum(), FIN["receivables"])
check("owed by buyers = the scorecard's owed (pesos)", done.bal.sum() / P, LIVE_OWED["owed"])
check("open credit sales", int((done.bal > 0).sum()), LIVE_OWED["owed_sales"])
company_paid = sum(a for _, a, _, s in BPAY if s == "company")
fund_now = cash_in - company_paid - FIN["opex"] - FIN["distributions"]
check("company fund now (Finance's cash)", fund_now, FIN["cash"])
check("company fund now (finance_now at 18:45)", fund_now, LIVE_NOW["cash"])
level = moves.groupby("pid").d.sum()
for pid, r in prod.iterrows():
    check(f"on the shelf: {r.line} {r.flavour}", int(level.get(pid, 0)), r.on_hand)
bal_by_buyer = sorted(done[done.bal > 0].groupby("buyer").bal.sum().tolist(), reverse=True)
check("owed per buyer, largest first (same list as the database's)", float(np.abs(np.array(bal_by_buyer) -
                                                                                   np.array(LIVE_OWED_BY_BUYER)).sum()), 0)

DEV = "da86a284"
LANDED = {"XBLACK MAX": 16000 + 23900 / 30, "Black TEO": 16500 + 24400 / 30,
          "BLXCK Signature": 16500 + 26400 / 40, "XBLACK device": 20000 + 26400 / 40}   # cost + batch fees / pieces
moves["s"] = moves.ts.dt.floor("s")
sm_ = moves[moves.d < 0].merge(done[["k", "ts", "bd", "tot", "pm", "pcs"]], left_on="s", right_on="ts", how="left",
                               suffixes=("", "_sale"))
sm_ = sm_[sm_.k.notna()].copy()
sm_["q"] = -sm_.d
sm_["cogs"] = sm_.q * sm_.pid.map(prod.line).map(LANDED)
check("pieces sold (stock movements of completed sales)", sm_.q.sum(), 87)
check("cost of goods sold at landed cost (Finance)", sm_.cogs.sum(), FIN["cogs"], tol=1)
sale_at = sm_.groupby("k").ts.min()                          # the sale's moment, to the millisecond
done["mt"] = done.k.map(sale_at)
done["cogs"] = done.k.map(sm_.groupby("k").cogs.sum())
assert done.mt.notna().all()


def ps(c, signed=False):
    v = c / P
    s = f"₱{abs(v):,.0f}"
    return (f"({s})" if v < 0 else s) if signed else s


def peso(v):
    return f"₱{v:,.0f}"


def h(t):
    print(f"\n=== {t} ===")


METRICS = {}


def put(k, v, unit, how):
    if isinstance(v, (np.floating, np.integer)):
        v = v.item()
    METRICS[k] = dict(value=round(v, 4) if isinstance(v, float) else v, unit=unit, how=how)


# ---------------------------------------------------------------------------------------------
# 3. OPPORTUNITY COST: the shelf by the clock and the empty stretches (the scorecard's rules, recomputed)
# ---------------------------------------------------------------------------------------------
h("3. Opportunity cost: the shelf by the clock")
lvl, steps = {}, []
for t, g in moves.groupby("ts", sort=True):
    for pid, d in zip(g.pid, g.d):
        lvl[pid] = lvl.get(pid, 0) + d
    steps.append((t, sum(1 for v in lvl.values() if v > 0)))
st = pd.DataFrame(steps, columns=["s", "n"])
st["e"] = st.s.shift(-1).fillna(NOW)
st = st[st.e > st.s].reset_index(drop=True)
emp = st[st.n == 0]
# join consecutive empty pieces (the scorecard's groups; no void or count separates any today)
stretches = []
for r in emp.itertuples():
    if stretches and stretches[-1][1] == r.s:
        stretches[-1][1] = r.e
    else:
        stretches.append([r.s, r.e])
assert len(stretches) == 2, stretches
print("Empty stretches: " + "; ".join(f"{a:%d %b %H:%M:%S} to {b:%d %b %H:%M:%S} ({(b - a) / DAY:.2f} days)"
                                      for a, b in stretches))
# why each empty minute was empty (empty-shelf-causes.md, Final rules; D1-D8):
#  stretch 1, ended by Batch 2's restock: Batch 2 has no order day -> "no order day" (no order was in, the money test
#    passes: the live gaps row has money_days 0);
#  stretch 2, ended by Batch 3's restock: ordered Sat 21 Nov, entered 25 Nov -> counts from noon; usual delivery 7 days
#    (a guess: no batch with both days had arrived when it began) -> due 28 Nov 12:00. Before that "ordered late",
#    after it "supplier slower than usual". Paid on pick-up; the fund held the bill (live money_days 0).
due3 = pd.Timestamp("2026-11-21 12:00") + 7 * DAY
CAUSES = [(stretches[0][0], stretches[0][1], "unknown"),
          (stretches[1][0], due3, "late"), (due3, stretches[1][1], "supplier")]
for (a, b, c), lab in zip(CAUSES, ("no order day", "ordered late", "supplier slower than usual")):
    print(f"  {a:%d %b %H:%M} to {b:%d %b %H:%M}: {lab}, {(b - a) / DAY:.2f} days")


def overlap(a, b, lo, hi):
    return max(0.0, (min(b, hi) - max(a, lo)) / DAY)


def period(f, e, label):
    """One period, exactly as the scorecard's ops query: usual pace and full-shelf pace over the 90 days to the period's
    last day (records as of now), profit a piece from Finance over the same business days, the period's empty, thin and
    full time, the low and high estimates, and the empty time by cause."""
    f, e = pd.Timestamp(f), pd.Timestamp(e)
    rs = max(e - 89 * DAY, FIRST_DAY)
    re_ = min(e + DAY, NOW)
    cs = f
    S = st.copy()
    S["recent"] = [overlap(a, b, rs, re_) for a, b in zip(S.s, S.e)]
    S["cur"] = [overlap(a, b, cs, re_) for a, b in zip(S.s, S.e)]
    rng_ = max(1, int(S[(S.s < re_) & (S.e > rs)].n.max()))
    S["full"] = S.n * 10 >= rng_ * 7
    S["thin"] = (S.n > 0) & (S.n * 10 <= rng_ * 3)
    # each sale in the stretch just before it (the shelf as the buyer found it)
    idx = np.searchsorted(S.s.values, done.mt.values, side="left") - 1
    sl = done.assign(full=S.full.values[idx], n=S.n.values[idx])
    rec = sl[(sl.mt >= rs) & (sl.mt < re_)]
    cur = sl[(sl.mt >= cs) & (sl.mt < re_)]
    open_rate = rec.pcs.sum() / S[S.n > 0].recent.sum()
    full_rate = rec[rec.full].pcs.sum() / S[S.full].recent.sum() if S[S.full].recent.sum() > 0 else float("nan")
    fin = done[(done.bd >= rs.normalize()) & (done.bd <= e)]
    gpp = (fin.tot.sum() - fin.cogs.sum()) / P / fin.pcs.sum()
    empty_t, thin_t = S[S.n == 0].cur.sum(), S[S.thin].cur.sum()
    full_t, short_t = S[S.full].cur.sum(), S[~S.full].cur.sum()
    short_pcs = cur[~cur.full].pcs.sum()
    low = empty_t * open_rate
    high = max(short_t * full_rate - short_pcs, low) if not math.isnan(full_rate) else low
    by = defaultdict(float)
    for a, b, c in CAUSES:
        by[c] += overlap(a, b, cs, re_)
    day_val = open_rate * gpp
    out = dict(label=label, f=f.date().isoformat(), e=e.date().isoformat(), range=rng_, pace=open_rate,
               full_pace=full_rate, gpp=gpp, empty_day=day_val, empty_days=empty_t, thin_days=thin_t,
               full_days=full_t, lost_low=round(low * gpp), lost_high=round(high * gpp),
               late_days=by["late"], unknown_days=by["unknown"], supplier_days=by["supplier"], money_days=0.0,
               late=round(by["late"] * day_val), unknown=round(by["unknown"] * day_val),
               supplier=round(by["supplier"] * day_val), money=0,
               saved_low=round(by["late"] * day_val), saved_high=round((by["late"] + by["unknown"]) * day_val),
               sellout=round(7.0 * day_val), pcs=int(cur.pcs.sum()))
    return out


q4 = period("2026-10-01", "2026-11-30", "Quarter: 1 Oct to 30 Nov (all since opening)")
# against the live scorecard (Quarter): every figure
for k_, lk in (("empty_days", "empty_days"), ("thin_days", "thin_days"), ("full_days", "full_days")):
    check(f"scorecard {lk} (1 decimal)", round(q4[k_], 1), LIVE_OPS_Q[lk], tol=0.051)
check("scorecard usual pace (1 decimal)", round(q4["pace"], 1), LIVE_OPS_Q["usual_open_pcs_per_day"], tol=0.051)
check("scorecard full-shelf pace (1 decimal)", round(q4["full_pace"], 1), LIVE_OPS_Q["usual_full_pcs_per_day"], tol=0.051)
check("scorecard profit a piece", round(q4["gpp"]), LIVE_OPS_Q["gp_per_pc"])
check("scorecard an empty day", round(q4["empty_day"]), LIVE_OPS_Q["cost_per_empty_day"], tol=1)
check("scorecard profit lost to empty shelves (about)", q4["lost_low"], LIVE_OPS_Q["lost_profit_low"], tol=2)
check("scorecard up to, if thin shelves lose sales too", q4["lost_high"], LIVE_OPS_Q["lost_profit_high"], tol=10)
check("scorecard ordered late", q4["late"], LIVE_OPS_Q["lost_profit_late"], tol=2)
check("scorecard no order day", q4["unknown"], LIVE_OPS_Q["lost_profit_unknown"], tol=2)
check("scorecard supplier slower than usual", q4["supplier"], LIVE_OPS_Q["lost_profit_supplier"], tol=2)
check("scorecard ordering on time would have saved, top end", q4["saved_high"], LIVE_OPS_Q["plan_saved_high"], tol=2)
check("scorecard ordering at sell-out costs", q4["sellout"], LIVE_OPS_Q["cost_of_ordering_at_sellout"], tol=3)
for k_, lk in (("late_days", "empty_late_days"), ("unknown_days", "empty_unknown_days"),
               ("supplier_days", "empty_supplier_days")):
    check(f"scorecard {lk}", round(q4[k_], 2), LIVE_OPS_Q[lk], tol=0.006)
print(f"Quarter recomputed: about {peso(q4['lost_low'])} ({q4['empty_days']:.2f} empty days x {q4['pace']:.3f} a day x "
      f"₱{q4['gpp']:.2f}); ordered late {peso(q4['late'])}, no order day {peso(q4['unknown'])}, supplier "
      f"{peso(q4['supplier'])}, money ₱0; up to {peso(q4['lost_high'])}; matches the live scorecard")

PER = [q4,
       period("2026-11-01", "2026-11-30", "Month: November (to date)"),
       period("2026-10-01", "2026-10-31", "Month: October (27 to 31 Oct)")]
for f_ in pd.date_range("2026-10-26", "2026-11-30", freq="7D"):
    e_ = min(f_ + 6 * DAY, TODAY)
    PER.append(period(f_, e_, f"Week of {f_:%a %d %b}"))
print(f"{'period':40s} {'pace':>5s} {'₱/pc':>6s} {'₱/day':>6s} {'empty':>6s} {'about':>7s} {'late':>6s} {'no day':>7s} "
      f"{'supplr':>7s} {'saved hi':>8s} {'up to':>8s}")
for p_ in PER:
    print(f"{p_['label']:40s} {p_['pace']:5.2f} {p_['gpp']:6.1f} {p_['empty_day']:6.0f} {p_['empty_days']:6.2f} "
          f"{peso(p_['lost_low']):>7s} {peso(p_['late']):>6s} {peso(p_['unknown']):>7s} {peso(p_['supplier']):>7s} "
          f"{peso(p_['saved_high']):>8s} {peso(p_['lost_high']):>8s}")
put("opportunity_by_period", PER, "", "scorecard ops rules per period; pace and profit a piece as of each period's end")

# per stretch (the gaps rows), with the plain line
print("Per stretch (live gaps rows):")
for g in LIVE_GAPS_Q:
    print(f"  {g['started_at']} to {g['ended_at']}: Batch {g['batch_no']}, {g['days']} days, ₱{g['cost']:,}: late "
          f"₱{g['late_cost']}, no order day ₱{g['unknown_cost']}, supplier ₱{g['supplier_cost']}, money ₱{g['money_cost']}")

# ---------------------------------------------------------------------------------------------
# 3b. OTHER OPPORTUNITY COSTS (one line each)
# ---------------------------------------------------------------------------------------------
h("3b. Other opportunity costs")
# receivables at the end of each day, last 30 days (1 to 30 Nov)
days30 = pd.date_range(TODAY - 29 * DAY, TODAY)
cr = done[done.pm == "unpaid"]


def owed_at(dday):
    sold = cr[cr.bd <= dday].tot.sum()
    paid = pays[(pays.bd <= dday) & pays.k.isin(cr.k)].amt.sum()
    return (sold - paid) / P


avg_owed = float(np.mean([owed_at(d) for d in days30]))
owed_now = done.bal.sum() / P
fin_cost_month = avg_owed * WACC_MONTH
print(f"Money tied up in what buyers owe: {peso(owed_now)} now, {peso(avg_owed)} on average over the last 30 days -> "
      f"{peso(fin_cost_month)} a month at the owners' 3% a month ({peso(owed_now * WACC_MONTH)} on today's balance)")
put("owed_avg_30d", avg_owed, "PHP", "receivables at the end of each day, 1-30 Nov, averaged")
put("owed_cost_month", fin_cost_month, "PHP/month", "average owed x 3% a month (WACC assumption)")
inv_now = FIN["inventory"] / P
print(f"Money tied up in stock: {peso(inv_now)} at landed cost now -> {peso(inv_now * WACC_MONTH)} a month at 3%")
# payout made before the next order was covered: 25 Nov, ₱4,232. Held, the fund would hold ₱5,982 now.
REC_COST = 563900                    # Batch 4, per batch4-order-size.md: 31 pieces, ₱5,395 + ₱244 fees
held = fund_now + FIN["distributions"]
print(f"Payout of {ps(FIN['distributions'])} on 25 Nov before the next order was covered: held, the fund would hold "
      f"{ps(held)} now and pay Batch 4 ({ps(REC_COST)}) at order; as it is, paying at order is {ps(REC_COST - fund_now)} short")
put("payout_uncovered", min(FIN["distributions"], max(0, REC_COST - fund_now)) / P, "PHP",
    "min(payout, next order - fund now): the part of the 25 Nov payout the next order now lacks")

# ---------------------------------------------------------------------------------------------
# 4. RISK: money for the next batch, exactly (Poisson-binomial over what buyers owe)
# ---------------------------------------------------------------------------------------------
h("4a. Money for the next batch (exact, SQL-computable)")
openb = done[done.bal > 0].copy()
openb["age"] = (TODAY - openb.bd).dt.days
last_pay = pays.groupby("k").bd.max()
paid_full = done[(done.pm == "unpaid") & (done.bal == 0)]
D_PAID = np.array(sorted((last_pay[k] - b).days for k, b in zip(paid_full.k, paid_full.bd)))
check("paid-in-full credit sales (the scorecard's paid_count)", len(D_PAID), LIVE_OWED["paid_count"])
med = float(np.median(D_PAID))
D_V2 = np.concatenate([D_PAID, openb[openb.age > med].age.values])     # the simulator's pool (paid + open past median)
credit_share = done[done.pm == "unpaid"].tot.sum() / done.tot.sum()
run_day = FIN["opex"] / ((TODAY - FIRST_DAY).days + 1)
FRAC = (NOW - TODAY) / DAY
LAM_P_NOW = None   # set in section 5 (steady pods pace now); the 13 pods left sell at it


def p_paid(age, j, pool, min_pool=1, max_age=None):
    """P(a balance aged `age` days is paid by the end of day j from today | not paid yet): the share of the shop's
    collection times that are >= its age and <= age + j. With fewer than `min_pool` such times, 0 (conservative)."""
    pl = pool[pool >= age]
    if (max_age is not None and age > max_age) or len(pl) < min_pool:
        return 0.0
    return float(np.sum(pl <= age + j)) / len(pl)


def collections(j, pool=D_PAID, min_pool=1, max_age=None, scale=1.0):
    """Exact distribution of the money collected by the end of day j from today: each open balance comes in or not,
    independently (Poisson-binomial), by dynamic programming over whole pesos. Returns (values, probabilities)."""
    dp = {0: 1.0}
    for a, amt in zip(openb.age.values, (openb.bal.values // 100)):
        p = p_paid(int(a), j, np.ceil(pool * scale) if scale != 1.0 else pool, min_pool, max_age)
        if p <= 0:
            continue
        nd = defaultdict(float)
        for s, pr in dp.items():
            nd[s] += pr * (1 - p)
            nd[s + int(amt)] += pr * p
        dp = nd
    v = np.array(sorted(dp))
    return v, np.array([dp[x] for x in v])


def tri_pdf(x, a=5.0, c=7.0, b=10.0):
    return np.where(x < c, 2 * (x - a) / ((b - a) * (c - a)), 2 * (b - x) / ((b - a) * (b - c)))


def fund_on_pickup(pace_pods, pods_left, pool=D_PAID, min_pool=1, L_fixed=None, a=5.0, c=7.0, b=10.0, step=0.01,
                   new_sales=True, new_credit=True, max_age=None, scale=1.0, Ls=None):
    """The fund on pick-up as a weighted list of values: delivery L (triangular a-c-b, or fixed), pick-up = now + L;
    buyers' money counts at the end of the day it comes in, so only days before the pick-up day count; the pods left
    sell at the steady pace and the cash share is paid at the till (expected value); running costs a day."""
    if Ls is None and L_fixed is not None:
        Ls = [(float(L_fixed), 1.0)]
    if Ls is None:
        xs = np.arange(a + step / 2, b, step)
        w = tri_pdf(xs, a, c, b) * step
        Ls = list(zip(xs, w / w.sum()))
    cache, vals, wts = {}, [], []
    for L_, w_ in Ls:
        hday = int(math.floor(FRAC + L_))        # pick-up day, counted from today = 0
        j = hday - 1
        if j not in cache:
            cache[j] = collections(j, pool, min_pool, max_age, scale)
        v, pr = cache[j]
        cash_sales = (min(pods_left, pace_pods * L_) * 340 * (1 - credit_share)) if new_sales else 0.0
        if new_sales and new_credit:
            for i in range(int(pods_left)):
                t_i = (i + 0.5) / pace_pods                  # the i-th pod's sale, days from now
                if t_i >= L_:
                    break
                d_max = j - int(math.floor(FRAC + t_i))     # days after its sale day it must be paid by
                if d_max >= 0:
                    cash_sales += 340 * credit_share * float(np.mean(np.ceil(D_PAID * scale) <= d_max))
        base = fund_now / P + cash_sales - run_day / P * L_
        vals.append(v + base)
        wts.append(pr * w_)
    vals, wts = np.concatenate(vals), np.concatenate(wts)
    o = np.argsort(vals)
    return vals[o], wts[o]


def pct(vals, wts, q):
    cw = np.cumsum(wts)
    return float(vals[np.searchsorted(cw, q * cw[-1])])


def p_short(vals, wts, cost):
    return float(wts[vals < cost].sum() / wts.sum())


def e_short(vals, wts, cost):
    return float((np.maximum(0, cost - vals) * wts).sum() / wts.sum())


# ---------------------------------------------------------------------------------------------
# 5. PER-BATCH PLAN (the SQL rule) - pace first, the money uses it
# ---------------------------------------------------------------------------------------------
h("5. Per-batch plan, as an SQL-computable rule")
K = 7.0
arr = {1: moves.ts.min(),
       2: moves[(moves.d > 0) & (moves.ts.dt.date == pd.Timestamp("2026-11-09").date())].ts.min(),
       3: moves[(moves.d > 0) & (moves.ts >= pd.Timestamp("2026-11-28"))].ts.min()}
POD_PIDS = [p for p in prod.index if p != DEV]
smp = sm_.assign(mt=sm_.k.map(sale_at))


def life(b, pids, end):
    z = smp[(smp.mt >= arr[b]) & (smp.mt < end) & smp.pid.isin(pids)]
    return z


# pods pace of the sold-out pod batches (Batches 1-2): pieces / days from arrival to the last piece
b1 = life(1, POD_PIDS, arr[2]); b2 = life(2, POD_PIDS, arr[3])
life1 = (b1.mt.max() - arr[1]) / DAY; life2 = (b2.mt.max() - arr[2]) / DAY
mu_pods = (b1.q.sum() + b2.q.sum()) / (life1 + life2)
# the empty time just before Batch 3: buyers who waited, at the history pace, capped at the first burst's pods
empty_before3 = (stretches[1][1] - stretches[1][0]) / DAY
b3 = smp[smp.mt >= arr[3]]
ts3 = sorted(b3.mt.unique())
burst_end = ts3[0]
for x, y in zip(ts3, ts3[1:]):
    if (y - x) < HOUR:
        burst_end = y
    else:
        break
burst = b3[b3.mt <= burst_end]
waiting = min(empty_before3 * mu_pods, burst[burst.pid != DEV].q.sum())
pods3 = b3[b3.pid != DEV].q.sum()
t3 = (NOW - arr[3]) / DAY                                  # pods still on the shelf
pace_pods = (pods3 - waiting + K * mu_pods) / (t3 + K)
# devices: after the first burst, leaned on the flow of new buyers in the last sold-out batch (Batch 2)
dev_after = b3[(b3.pid == DEV) & (b3.mt > burst_end)]
lv_ = 0
dev_out = None
for t, g in moves[moves.pid == DEV].groupby("ts", sort=True):
    lv_ += g.d.sum()
    if lv_ <= 0 and t > arr[3]:
        dev_out = t
        break
t_dev = (dev_out - burst_end) / DAY
first_buy = done.groupby("buyer").mt.min()
nb2 = int(((first_buy >= arr[2]) & (first_buy < arr[3])).sum())
mu_dev = nb2 / life2
pace_dev = (dev_after.q.sum() + K * mu_dev) / (t_dev + K)
LAM_P_NOW = pace_pods
print(f"Pods: Batches 1-2 {b1.q.sum() + b2.q.sum()} pods in {life1 + life2:.2f} days = {mu_pods:.3f} a day; Batch 3 "
      f"{pods3} pods in {t3:.3f} days less {waiting:.2f} waiting buyers ({empty_before3:.2f} empty days x {mu_pods:.2f}) "
      f"-> steady {pace_pods:.3f} a day (was 3.06 at 17:28; it drifts down while no pod sells)")
print(f"Devices: {dev_after.q.sum()} after the first burst in {t_dev:.3f} days; new buyers in Batch 2 {nb2} / "
      f"{life2:.2f} days = {mu_dev:.3f} -> steady {pace_dev:.3f} a day")
put("pace_pods_steady", pace_pods, "pieces/day", "(Batch 3 pods - waiting buyers + 7 x Batches 1-2 pace) / (days + 7)")
put("pace_dev_steady", pace_dev, "pieces/day", "(devices after the first burst + 7 x new buyers a day) / (days + 7)")

# delivery, rhythm, spare, fees (design v2 rules)
od = sorted(pd.Timestamp(v["ordered"] or v["received"]) for v in BATCHES.values())
gaps_ = [(y - x).days for x, y in zip(od, od[1:])]
R = min(30.0, max(7.0, float(np.mean(gaps_))))
dl = [(pd.Timestamp(v["received"]) - pd.Timestamp(v["ordered"])).days for v in BATCHES.values() if v["ordered"]]
L = max(1.0, (sum(dl) + 7) / (len(dl) + 1))
SIG_L = max(0.25, math.sqrt((sum((g - L) ** 2 for g in dl) + 2 * (L / 4) ** 2) / (len(dl) + 1)))
pod_q = sm_[sm_.pid != DEV].q; dev_q = sm_[sm_.pid == DEV].q
LUMP_P = (pod_q ** 2).sum() / pod_q.sum(); LUMP_D = (dev_q ** 2).sum() / dev_q.sum()
xb = np.array([v["pieces"] for v in BATCHES.values()], float); yb = np.array([v["fees"] for v in BATCHES.values()], float)
FEE_B, FEE_A = np.polyfit(xb, yb, 1)


def fee(n):
    return FEE_A + FEE_B * n if n > 0 else 0.0


def spare(lam, days, lump, z=1.645):
    return z * math.sqrt(days * lam * lump + lam ** 2 * SIG_L ** 2)


def need(lam, pos, lump, defer, R_=R, L_=L, z=1.645):
    wait_ = max(0.0, lam * L_ - pos)
    left = max(0.0, pos - lam * L_)
    return lam * R_ + defer * wait_ + spare(lam, L_ + R_, lump, z) - left


POS_P = int(prod.loc[POD_PIDS].on_hand.sum()); POS_D = int(prod.on_hand[DEV])
NEED_P = need(pace_pods, POS_P, LUMP_P, 1.0); NEED_D = need(pace_dev, POS_D, LUMP_D, 0.0)
print(f"Rhythm R {R:.1f} days; delivery L {L:.1f} (spread {SIG_L:.2f}); fees {ps(FEE_A)} + ₱{FEE_B / P:.2f}/piece; "
      f"one batch needs {NEED_P:.1f} pods + {NEED_D:.1f} devices = {NEED_P + NEED_D:.1f} pieces")
put("one_batch_needs", NEED_P + NEED_D, "pieces", "pace x rhythm + waiting buyers + spare - left on arrival")
UNIT_P, UNIT_D = 16500, 20000


def compose(np_need, nd_need, budget):
    tot = np_need + nd_need
    best = (0, 0, 0.0)
    for T in range(1, int(math.ceil(tot)) + 1):
        p_ = int(round(T * np_need / tot)); d_ = T - p_
        c = p_ * UNIT_P + d_ * UNIT_D + fee(T)
        if c <= budget:
            best = (p_, d_, c)
    return best


# --- the money cap: the fund on pick-up, exactly (DP), against the simulator's P20 ₱5,667 (31 pieces, ₱5,639)
VLATE = max(int(np.sort(D_PAID)[max(0, math.ceil(.95 * len(D_PAID)) - 1)]),
            int(np.sort(D_PAID)[max(0, math.ceil(.8 * len(D_PAID)) - 1)]) + 7)      # Very late after (18 today)
VAL, WT = fund_on_pickup(pace_pods, POS_P, max_age=VLATE)          # THE RULE: paid-in-full times; Very late left out
VALP, WTP = fund_on_pickup(pace_pods, POS_P)                       # paid-in-full times, Very late counted
VAL2, WT2 = fund_on_pickup(pace_pods, POS_P, pool=D_V2)            # the simulator's pool (paid + open past median)
VAL3, WT3 = fund_on_pickup(pace_pods, POS_P, min_pool=5, max_age=VLATE)           # conservative: a balance needs >= 5 comparable times
VAL7, WT7 = fund_on_pickup(pace_pods, POS_P, L_fixed=7.0, max_age=VLATE)          # delivery exactly 7 days
VAL5, WT5 = fund_on_pickup(pace_pods, POS_P, L_fixed=5.0, max_age=VLATE)          # fast delivery
VALN, WTN = fund_on_pickup(pace_pods, POS_P, new_sales=False)      # no new sales counted
VALC, WTC = fund_on_pickup(pace_pods, POS_P, new_credit=False, max_age=VLATE)   # new sales' cash at the till only
# the app's whole-day version: pick-up on whole days from today, triangular weights at each day's middle
HS = [k_ for k_ in range(5, 12) if 5 < k_ + 0.5 - FRAC < 10]
LS_APP = [(k_ + 0.5 - FRAC, float(tri_pdf(np.array([k_ + 0.5 - FRAC]))[0])) for k_ in HS]
LS_APP = [(x, y / sum(z for _, z in LS_APP)) for x, y in LS_APP]
VALA, WTA = fund_on_pickup(pace_pods, POS_P, max_age=VLATE, Ls=LS_APP)
SENS_C = {}
for sc in (0.5, 1.5, 2.0):
    v_, w_ = fund_on_pickup(pace_pods, POS_P, max_age=VLATE, scale=sc)
    SENS_C[sc] = p_short(v_, w_, 5639.0)
print("Collection times, paid in full (days): " + " ".join(str(int(x)) for x in D_PAID))
P20 = {k_: pct(v, w, 0.20) for k_, (v, w) in dict(rule=(VAL, WT), paid_only=(VALP, WTP), app_days=(VALA, WTA), sim_pool=(VAL2, WT2), min5=(VAL3, WT3),
                                                   d7=(VAL7, WT7), d5=(VAL5, WT5), no_new=(VALN, WTN), till_only=(VALC, WTC)).items()}
COST = REC_COST / P
for k_, (v, w) in dict(rule=(VAL, WT), paid_only=(VALP, WTP), app_days=(VALA, WTA), sim_pool=(VAL2, WT2), min5=(VAL3, WT3), d7=(VAL7, WT7), d5=(VAL5, WT5),
                       no_new=(VALN, WTN), till_only=(VALC, WTC)).items():
    print(f"  fund on pick-up [{k_:8s}]: mean {peso(float((v * w).sum() / w.sum()))}, P5 {peso(pct(v, w, .05))}, "
          f"P20 {peso(pct(v, w, .20))}, P50 {peso(pct(v, w, .50))}; short of {peso(COST)}: {p_short(v, w, COST):.1%}, "
          f"expected gap {peso(e_short(v, w, COST))}")
    put(f"fund_pickup_{k_}", dict(mean=float((v * w).sum() / w.sum()), p5=pct(v, w, .05), p20=pct(v, w, .20),
                                  p50=pct(v, w, .50), p_short_5639=p_short(v, w, COST),
                                  e_short_5639=e_short(v, w, COST)), "PHP", "exact DP over open balances")
rp, rd, rc = compose(NEED_P, NEED_D, P20["rule"] * P)
print(f"SQL rule's order: budget P20 {peso(P20['rule'])} -> {rp} pods + {rd} devices = {rp + rd} pieces, {ps(rc)} "
      f"(the analysis: 23 + 8 = 31, ₱5,639 at P20 ₱5,667)")
put("plan_rule_order", dict(pods=rp, devices=rd, pieces=rp + rd, cost=rc / P, budget=P20["rule"]), "", "")


def flavour_split(n_pods):
    """BLXCK flavours by Batch 3's own speed on the shelf, leaned on the line's average (k = 7 days); each flavour is
    filled to its share of (order + on the shelf), less what it has; largest remainder, a tie to the one sold sooner."""
    g = prod[prod.line == "BLXCK Signature"].copy()
    z3 = smp[smp.mt >= arr[3]]
    g["sold"] = [int(z3[z3.pid == p_].q.sum()) for p_ in g.index]
    g["last"] = [z3[z3.pid == p_].mt.max() for p_ in g.index]
    g["days_on"] = [((z3[z3.pid == p_].mt.max() if g.on_hand[p_] == 0 else NOW) - arr[3]) / DAY for p_ in g.index]
    rbar = g.sold.sum() / g.days_on.sum()
    g["speed"] = (g.sold + K * rbar) / (g.days_on + K)
    tgt = g.speed / g.speed.sum() * (n_pods + g.on_hand.sum())
    want = (tgt - g.on_hand).clip(lower=0)
    want = want * n_pods / want.sum()
    base = np.floor(want).astype(int)
    order_ = sorted(g.index, key=lambda p_: (-round(want[p_] - base[p_], 9), g["last"][p_] if pd.notna(g["last"][p_]) else NOW))
    for p_ in order_[: n_pods - base.sum()]:
        base[p_] += 1
    return dict(zip(g.flavour, base))


split_rule = flavour_split(rp)
split_31 = flavour_split(23)
print("  per flavour, rule (" + str(rp) + " pods): " + ", ".join(f"{k_} {v}" for k_, v in split_rule.items() if v)
      + "; the analysis's 23: " + ", ".join(f"{k_} {v}" for k_, v in split_31.items() if v))
put("plan_rule_flavours", split_rule, "pods", "flavour split of the rule's order")
# normal approximation (pure SQL without a loop): mean and variance of the collections, Phi by erf-free table
from math import erf, sqrt as _sqrt


def normal_p_short(cost, Ls):
    tot = 0.0
    for L_, w_ in Ls:
        j = int(math.floor(FRAC + L_)) - 1
        mu = var = 0.0
        for a_, amt in zip(openb.age.values, openb.bal.values // 100):
            p_ = p_paid(int(a_), j, D_PAID, 1, VLATE)
            mu += p_ * amt; var += p_ * (1 - p_) * amt ** 2
        cash = min(POS_P, pace_pods * L_) * 340 * (1 - credit_share)
        for i in range(POS_P):
            t_i = (i + 0.5) / pace_pods
            if t_i >= L_:
                break
            d_max = j - int(math.floor(FRAC + t_i))
            if d_max >= 0:
                cash += 340 * credit_share * float(np.mean(D_PAID <= d_max))
        base = fund_now / P + cash - run_day / P * L_
        z = (cost - base - mu) / max(_sqrt(var), 1e-9)
        tot += w_ * 0.5 * (1 + erf(z / _sqrt(2)))
    return tot


xs_ = np.arange(5.005, 10, 0.01); ws_ = tri_pdf(xs_); ws_ = ws_ / ws_.sum()
pn = normal_p_short(COST, list(zip(xs_, ws_)))
print(f"  normal approximation of the same: short {pn:.1%} (exact {p_short(VAL, WT, COST):.1%})")
put("p_short_normal_approx", pn, "share", "Phi((cost - base - mean) / sd), mixed over the delivery")
# Batch 5 on Sat 5 Dec (pick-up about 12 Dec): does the fund pay Batch 4 AND Batch 5 by then? (owners top up B4 if short)
d5 = (pd.Timestamp("2026-12-05 12:00") - NOW) / DAY
LsB5 = [(x + d5, y) for x, y in zip(xs_, ws_)]
vB5, wB5 = fund_on_pickup(pace_pods, POS_P, max_age=VLATE, Ls=LsB5)
b4_cash = (rp * 340 + rd * 350) * (1 - credit_share)     # Batch 4's own sales paid at the till by then (all sold), upper end
p_b5 = 1 - p_short(vB5, wB5, 2 * COST)
p_b5_b4cash = 1 - p_short(vB5 + b4_cash, wB5, 2 * COST)
print(f"Batch 5 ordered Sat 5 Dec, picked up about {pd.Timestamp('2026-12-05') + 7 * DAY:%d %b}: the fund has Batch 4 + Batch 5 "
      f"({peso(2 * COST)}) in {p_b5:.0%} of cases from today's balances and the 13 pods; {p_b5_b4cash:.0%} if Batch 4's own "
      f"till sales ({peso(b4_cash)}) are in too")
put("p_fund_pays_b4_and_b5", [p_b5, p_b5_b4cash], "share", "")
rp2, rd2, rc2 = compose(NEED_P, NEED_D, P20["sim_pool"] * P)
print(f"  with the simulator's pool: P20 {peso(P20['sim_pool'])} -> {rp2} + {rd2} = {rp2 + rd2}, {ps(rc2)}")
put("plan_simpool_order", dict(pieces=rp2 + rd2, cost=rc2 / P, budget=P20["sim_pool"]), "", "")
print("  collections 2x as fast / 1.5x slower / 2x slower: short " + ", ".join(f"{v:.1%}" for v in SENS_C.values()))
put("p_short_collection_speed", {str(k_): v for k_, v in SENS_C.items()}, "share", "delays x 0.5 / 1.5 / 2")

# waiting for money if nobody tops up (paid on pick-up) and if paid at order today
def p_not_by(j, cost):
    v, pr = collections(j)
    return float(pr[(v + fund_now / P - run_day / P * (j + 1 - FRAC)) < cost].sum())


hP = int(math.floor(FRAC + 7.0))
wait_pick = 0.0
for k_ in range(0, 40):
    v_, w_ = fund_on_pickup(pace_pods, POS_P, max_age=VLATE, Ls=[(7.0 + k_, 1.0)])
    wait_pick += p_short(v_, w_, COST)
print(f"Paid on pick-up (usual 7 days), nobody tops up: about {wait_pick:.2f} days of waiting on average -> "
      f"{peso(wait_pick * q4['empty_day'])}")
put("wait_days_pickup", wait_pick, "days", "sum over days after pick-up of P(fund < cost), 7-day delivery")
wait_order = sum(p_not_by(j, COST) for j in range(0, 60))         # days from today until the fund reaches the cost
med_order = next(j for j in range(0, 60) if p_not_by(j, COST) <= 0.5)
print(f"Pay at order today: {ps(REC_COST - fund_now)} short now; without a top-up the money is there after "
      f"{wait_order:.1f} days on average (median: end of day {med_order}, without the 13 pods' cash) -> "
      f"about {peso(wait_order * q4['empty_day'])} of profit if the batch waits that long")
put("wait_days_pay_at_order", wait_order, "days", "sum over days of P(fund < cost)")

# ---------------------------------------------------------------------------------------------
# 4b. CREDIT RISK
# ---------------------------------------------------------------------------------------------
h("4b. Credit risk")


def pdisc(x, q):
    xs = np.sort(x)
    return int(xs[max(0, math.ceil(q * len(xs)) - 1)])


usual = pdisc(D_PAID, .5); late_after = pdisc(D_PAID, .8); very_late_after = max(pdisc(D_PAID, .95), late_after + 7)
grp = np.where(openb.age <= late_after, "usual", np.where(openb.age <= very_late_after, "late", "very_late"))
owed_g = openb.groupby(grp).bal.sum() / P
print(f"Collection times (paid in full, {len(D_PAID)}): median {usual}, Late after {late_after}, Very late after "
      f"{very_late_after} (paid-in-full only, Very late >= Late + 7). The scorecard's current rule (open balances past the "
      f"median added): {LIVE_OWED['usual_days']}/{LIVE_OWED['late_after']}/{LIVE_OWED['very_late_after']}")
print(f"  Owed {peso(owed_now)} on {len(openb)} sales: usual {peso(owed_g.get('usual', 0))}, late "
      f"{peso(owed_g.get('late', 0))}, very late {peso(owed_g.get('very_late', 0))}")
# expected bad debt, Jeffreys: PD = (0 + 1/2) / (paid sales that reached the group + 1), LGD 100%
n_reach = dict(usual=len(D_PAID), late=int((D_PAID > late_after).sum()), very_late=int((D_PAID > very_late_after).sum()))
pd_ = {g: 0.5 / (n + 1) for g, n in n_reach.items()}
el = sum(owed_g.get(g, 0) * pd_[g] for g in pd_)
print(f"  Expected bad debt (Jeffreys PD {', '.join(f'{g} {v:.1%}' for g, v in pd_.items())}): {peso(el)}")
net30 = done[done.bd >= TODAY - 29 * DAY].tot.sum() / P
days_owed = owed_now / (net30 / 30)
cr30 = done[(done.bd >= TODAY - 29 * DAY) & (done.pm == "unpaid")].tot.sum() / P / net30
cr7 = done[(done.bd >= TODAY - 6 * DAY) & (done.pm == "unpaid")].tot.sum() / P / (done[done.bd >= TODAY - 6 * DAY].tot.sum() / P)
top1 = LIVE_OWED_BY_BUYER[0] / P; top3 = sum(LIVE_OWED_BY_BUYER[:3]) / P
hhi = sum((x / sum(LIVE_OWED_BY_BUYER)) ** 2 for x in LIVE_OWED_BY_BUYER)
gp_to_date = (FIN["net"] - FIN["cogs"]) / P
print(f"  Owed = {days_owed:.1f} days of sales (net sales last 30 days {peso(net30)}); credit share 30 days {cr30:.1%}, "
      f"7 days {cr7:.1%}, to date {credit_share:.1%}")
print(f"  Largest buyer {peso(top1)} = {top1 / owed_now:.1%} of owed ({top1 / gp_to_date:.1%} of gross profit to date); "
      f"top 3 {peso(top3)} = {top3 / owed_now:.1%}; buyers owing {len(LIVE_OWED_BY_BUYER)}; HHI {hhi:.3f} "
      f"(1/HHI = {1 / hhi:.1f} equal buyers)")
put("credit", dict(owed=owed_now, usual_days=usual, late_after=late_after, very_late_after=very_late_after,
                   usual_amt=float(owed_g.get("usual", 0)), late_amt=float(owed_g.get("late", 0)),
                   very_late_amt=float(owed_g.get("very_late", 0)), expected_bad_debt=el, days_of_sales=days_owed,
                   credit_share_30d=cr30, credit_share_7d=cr7, credit_share_to_date=credit_share, top1=top1,
                   top1_share=top1 / owed_now, top3=top3, top3_share=top3 / owed_now, hhi=hhi), "", "")

# ---------------------------------------------------------------------------------------------
# 4c. STOCK-OUT RISK
# ---------------------------------------------------------------------------------------------
h("4c. Stock-out risk")
days_left = POS_P / pace_pods          # devices are sold out; pods are what is left
t_empty = NOW + days_left * DAY
order_by = t_empty - L * DAY
xs = np.arange(5.005, 10, 0.01); w = tri_pdf(xs); w = w / w.sum()
exp_empty_if_today = float((np.maximum(0, (NOW - t_empty) / DAY + xs) * w).sum())
exp_late_supplier = float((np.maximum(0, xs - 7) * w).sum())
exp_early = float((np.maximum(0, 7 - xs) * w).sum())
empty_usual = max(0.0, (NOW - t_empty) / DAY + 7.0)
print(f"On the shelf: {POS_P} pods, {POS_D} devices. At {pace_pods:.2f} pods a day they last {days_left:.2f} days: empty "
      f"about {t_empty:%a %d %b %H:%M}. Order-by (empty - {L:.0f}-day delivery): {order_by:%a %d %b %H:%M} "
      f"({(NOW - order_by) / DAY:.1f} days ago). Ordered now: empty about {exp_empty_if_today:.2f} days on average "
      f"(delivery 5-7-10) = {peso(exp_empty_if_today * q4['empty_day'])}; each day's delay adds {peso(q4['empty_day'])}")
print(f"Supplier slower than usual: on a 5-7-10 delivery, {exp_late_supplier:.2f} days past 7 on average = "
      f"{peso(exp_late_supplier * q4['empty_day'])} a batch while the shelf is empty")
print(f"  At the usual 7 days: empty {empty_usual:.2f} days = {peso(empty_usual * q4['empty_day'])}; a slower delivery adds "
      f"{exp_late_supplier:.2f} days on average, a faster one saves {exp_early:.2f}")
put("stockout", dict(empty_days_usual=empty_usual, days_left=days_left, empty_at=f"{t_empty:%Y-%m-%d %H:%M}", order_by=f"{order_by:%Y-%m-%d %H:%M}",
                     exp_empty_days_if_ordered_now=exp_empty_if_today,
                     exp_cost=exp_empty_if_today * q4["empty_day"]), "", "")

# ---------------------------------------------------------------------------------------------
# 4d. PAYOUT, 4e. CONCENTRATION, 4f. TAX
# ---------------------------------------------------------------------------------------------
h("4d-f. Payout, concentration, tax")
month_run = run_day / P * 30
hold = max(0.0, COST - (P20["rule"] - fund_now / P)) + month_run   # the part of the next order inflows won't cover 4 in 5
sugg = max(0.0, min(LIVE_NOW["safe_to_distribute"] / P, fund_now / P - hold))
print(f"Payout: Safe to distribute {ps(LIVE_NOW['safe_to_distribute'])} (spare cash {ps(LIVE_NOW['spare_cash'], True)} after "
      f"the {ps(LIVE_NOW['inventory_reserve'])} reserve); hold for Batch 4 {peso(hold)} (next order - fund P20 on pick-up + "
      f"a month of running costs {peso(month_run)}); suggested payout {peso(sugg)}")
put("payout", dict(safe=LIVE_NOW["safe_to_distribute"] / P, hold=hold, suggested=sugg), "PHP", "")
lines_90 = sm_.assign(line=sm_.pid.map(prod.line), gp=sm_.q * sm_.pid.map(prod.price) - sm_.cogs)
by_line = lines_90.groupby("line").gp.sum() / P
last30 = lines_90[lines_90.bd >= TODAY - 29 * DAY].groupby("line").gp.sum() / P
print("Gross profit by line, to date: " + ", ".join(f"{k_} {peso(v)}" for k_, v in by_line.items()))
print("  last 30 days: " + ", ".join(f"{k_} {peso(v)} ({v / last30.sum():.0%})" for k_, v in last30.items()))
shelf_line = prod[prod.on_hand > 0].groupby("line").on_hand.sum()
print(f"On the shelf by line: {shelf_line.to_dict()}; suppliers: {LIVE_SUPPLIERS_DISTINCT} (100% of goods bought)")
put("lines_gp_30d", last30.to_dict(), "PHP", "landed gross profit by line, last 30 days")
week_empty = 7 * q4["empty_day"]
print(f"A week without a delivery costs about {peso(week_empty)} ({peso(q4['empty_day'])} a day)")
tax_exp = TAX_RATE_IF_CONFIRMED * FIN["net"] / P
tax_month = TAX_RATE_IF_CONFIRMED * net30
print(f"Tax: rate 0% (to be confirmed). If 3% applies: {peso(tax_exp)} on net sales to date, about {peso(tax_month)} a month")
put("tax_exposure", tax_exp, "PHP", "3% x net sales to date"); put("tax_month", tax_month, "PHP/month", "3% x 30 days")

# ---------------------------------------------------------------------------------------------
# 4g. RISK REGISTER: likelihood x peso impact, ranked by expected loss
# ---------------------------------------------------------------------------------------------
h("4g. Risk register")
p_sh = p_short(VAL, WT, COST)
gap_sh = e_short(VAL, WT, COST) / max(p_sh, 1e-9)
# days waiting for money on pick-up if nobody tops up: expected over the same trials (sum over later days)
REG = [
    dict(id="R1", risk="Shelf empty before Batch 4 arrives, if ordered today (usual 7-day delivery)", likelihood=1.0,
         impact=empty_usual * q4["empty_day"], basis="computed: 13 pods at the steady pace vs a 7-day delivery"),
    dict(id="R2", risk="Company fund short on Batch 4's pick-up day (paid on pick-up)", likelihood=p_sh,
         impact=wait_pick / max(p_sh, 1e-9) * q4["empty_day"],
         basis=f"computed: exact over the 17 open balances; impact = days waiting for the money when short x an empty "
               f"day (or an average owner top-up of {peso(gap_sh)})"),
    dict(id="R3", risk="Percentage tax due at 3% (rate set to 0% until the accountant confirms)", likelihood=0.5,
         impact=tax_exp, basis="impact computed; likelihood [A7] an even chance until the accountant answers"),
    dict(id="R4", risk="Supplier slower than the usual 7 days on Batch 4", likelihood=float((xs > 7).astype(float) @ w),
         impact=exp_late_supplier / max(float((xs > 7).astype(float) @ w), 1e-9) * q4["empty_day"],
         basis="computed: 5-7-10 delivery; impact = average days past 7 when late x an empty day"),
    dict(id="R5", risk="Supplier can't supply the next batch for a week (one supplier, one line on the shelf)",
         likelihood=0.05, impact=week_empty, basis="impact computed; likelihood [A8] 1 in 20 batches, no data yet"),
    dict(id="R6", risk="A payout leaves the next order short (the reserve is used up by Batch 4's pick-up)",
         likelihood=0.10, impact=float((REC_COST - fund_now) / P),
         basis="impact = what the 25 Nov payout left Batch 4 short at order; likelihood [A9] 1 in 10 cycles"),
    dict(id="R7", risk="Bad debt on what buyers owe", likelihood=float(el / owed_now),
         impact=owed_now, basis="computed: Jeffreys PD by age group x balance; likelihood = expected loss / owed"),
]
for r in REG:
    r["expected"] = r["likelihood"] * r["impact"]
REG.sort(key=lambda r: -r["expected"])
for r in REG:
    print(f"  {r['id']} {r['risk'][:78]:78s} p={r['likelihood']:.0%} impact {peso(r['impact']):>7s} -> expected "
          f"{peso(r['expected']):>6s}  ({r['basis']})")
put("risk_register", REG, "", "ranked by expected peso loss")

# ---------------------------------------------------------------------------------------------
# 5b. SWITCH RULE and NEXT ORDER-BY
# ---------------------------------------------------------------------------------------------
h("5b. When to order the next batch, and the switch rule")
arr4 = NOW + L * DAY
left_at_arrival = max(0.0, POS_P - pace_pods * L)
waiting_at_arrival = max(0.0, pace_pods * L - POS_P)
b4_pods = rp
pods_after = b4_pods + left_at_arrival - waiting_at_arrival
order5_by = arr4 + pods_after / pace_pods * DAY - L * DAY
print(f"Batch 4 ordered now arrives about {arr4:%a %d %b}; its {b4_pods} pods less {waiting_at_arrival:.1f} waiting buyers "
      f"last {pods_after / pace_pods:.1f} days -> order Batch 5 by about {order5_by:%a %d %b}")
put("order5_by", f"{order5_by:%Y-%m-%d}", "", "B4 arrival + pods after waiting buyers / pace - delivery")
T95 = {1: 6.314, 2: 2.920, 3: 2.353, 4: 2.132, 5: 2.015, 6: 1.943, 7: 1.895, 8: 1.860, 9: 1.833}
paces = [b1.q.sum() / life1, b2.q.sum() / life2]
cv = float(np.std(paces, ddof=1) / np.mean(paces))
hw = T95[len(paces) - 1] * cv / math.sqrt(len(paces))
print(f"Switch rule today: sold-out batches with both days 0 (Batches 1-2 have no order day), measured deliveries "
      f"{len(dl)}, real order-to-order gaps 0; pace spread of the sold-out batches {cv:.0%} -> 90% range ±{hw:.0%}. "
      f"Not met (needs Batch 7 sold out and ±25%).")
put("switch_halfwidth_now", hw, "share", "t95(n-1) x CV / sqrt(n) over sold-out batches' paces")

# ---------------------------------------------------------------------------------------------
h("Checks")
print(f"{sum(c[3] for c in CHECKS)} of {len(CHECKS)} checks agree")
if not args.no_json:
    put("checks", len(CHECKS), "", "all agree")
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "risk-and-opportunity_metrics.json"), "w") as fh:
        json.dump(METRICS, fh, indent=1, default=str, ensure_ascii=False)
