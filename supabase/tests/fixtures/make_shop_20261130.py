#!/usr/bin/env python3
"""The golden test shop: Cloud Factory's records as they stood on Mon 30 Nov 2026 18:45 (Manila).

Writes supabase/tests/fixtures/shop_20261130.sql, which supabase/tests/golden_test.sql loads after
pg_temp.clean_shop() to check the Finance, Opportunity cost, Risk and per-batch plan figures against the strategy
consultant's numbers (analysis/risk-and-opportunity.md).

    python3 supabase/tests/fixtures/make_shop_20261130.py           # check, then write the .sql next to this file
    python3 supabase/tests/fixtures/make_shop_20261130.py --check   # only the self-checks

Source. The record blocks below (FIN, PRODUCTS, SALES, BUYER, PAYS, OPEN_B1, MOVES, BATCHES, BPAY, RESERVE,
LIVE_OWED_BY_BUYER) are copied unchanged from analysis/risk-and-opportunity.py, the consultant's oracle (pulled
read-only as the owner at 30 Nov 17:28:58 and re-checked live at 18:25 and 18:45: nothing was entered between the last
sale at 08:14:05 and 18:45), so this script runs on main without analysis/. Added below them, with no names in any of
them: when each batch, supplier payment, expense, payout and reserve decision was entered (analysis/batch4-odds.py and
analysis/empty-shelf-causes.py, milliseconds from a read-only look at the live shop on 30 Nov), the buyers' payments to
the millisecond, the voided sale of 22 Nov (analysis/baseline.py) and the product catalogue as the app holds it
(category, brand, name, variant).

Privacy. No real names. A buyer is a number given inside the database in order of first purchase; here buyers become
the made-up "Buyer 01" .. "Buyer 40". The live batches have no supplier name, so none is set. Staff are the test
profiles (1111... owner, 3333... manager, 2222... cashier) that the test suite creates.

How the records are rebuilt (the app's own rules, entered as postgres with session_replication_role = replica and
explicit created_at, as supabase/tests/report_helpers.sql describes):
  * a sale = one SALES row; its items are the stock movements entered in the same second (the oracle's rule); its
    moment (created_at) is that movement's millisecond; business day as recorded; no discounts; cash sales were
    paid exactly (tendered = total); a credit sale ("unpaid") owes its total less the buyers' payments (PAYS).
  * sale 49 was voided on 25 Nov 07:05:27.449 (the +1 'void' movement) and re-rung as sale 51.
  * Batch 1's starting pieces are 'opening' movements, Batches 2 and 3 'restock'; each carries its batch and cost a
    piece. Batch 3 was entered on 25 Nov (its order lines keep that moment), ordered 21 Nov, Arrived 28 Nov.
  * restocking fees are shipping; Batch 1 was paid by the owners (owner capital), Batches 2 and 3 by the company fund.
So Finance gives: cash ₱1,750, profit kept ₱8,891.80, owed by buyers ₱9,950, inventory ₱2,230.80, owner capital
₱5,039, inventory reserve ₱8,000, safe to distribute ₱0 (checked below and again in golden_test.sql).

Stdlib only. The script stops if any figure differs from the consultant's.
"""
import argparse
import os
from collections import defaultdict
from datetime import datetime, timedelta

# ---------------------------------------------------------------------------------------------
# 1. THE CONSULTANT'S RECORD BLOCKS (copied unchanged from analysis/risk-and-opportunity.py, section 1)
# ---------------------------------------------------------------------------------------------
# finance_report('2026-10-01', '2026-11-30'): the figures used here (centavos)
FIN = dict(cash=175000, receivables=995000, net=2908000, cogs=1521620, collected=1913000, opex=74000,
           distributions=423200, paid_company=1240800, paid_owner=503900, owed_suppliers=0, tax_payable=0,
           tax_rate_bp=0, inventory=223080, on_the_way=0, sales=66, inventory_reserve=800000, safe_to_distribute=0,
           spare_cash=-625000, receivables_listed=17)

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
# what each buyer owes, largest first (grouped inside the database by the app's buyer key; names never left it)
LIVE_OWED_BY_BUYER = [138000, 69000, 69000, 69000, 69000, 69000, 69000, 69000, 68000, 68000,
                      34000, 34000, 34000, 34000, 34000, 34000, 34000]

# ---------------------------------------------------------------------------------------------
# 2. ADDED HERE (no names): entry moments, the voided sale, the catalogue
# ---------------------------------------------------------------------------------------------
AS_OF = "2026-11-30 18:45:00"            # Manila: the moment the golden checks read the shop at

# categories as the app holds them: name, sort order (a product is a device when its category name contains "device")
CATEGORIES = [("Device", 0), ("TRANSPARENT V2 PODS", 1), ("Black TEO", 2), ("BLXCK Signature 88000", 3)]
# product catalogue: id (first 8 characters, as PRODUCTS) | category | brand | name | variant (- = none) | created (Manila)
CATALOG = """
2e030261|Black TEO|Black TEO|Bacteria Monster|-|2026-11-07 11:09:41.172
ad408d7d|Black TEO|Black TEO|Blue Freeze|-|2026-11-07 11:09:41.172
65d35d2b|Black TEO|Black TEO|Ice Monkey|-|2026-11-07 11:09:41.172
9264016b|Black TEO|Black TEO|Red Pulp|-|2026-11-07 11:09:41.172
7bf8f43d|Black TEO|Black TEO|Sparkle Squeeze|-|2026-11-07 11:09:41.172
ac41e6b0|Black TEO|Black TEO|Trouble Purple|-|2026-11-07 11:09:41.172
c9eef57f|Black TEO|Black TEO|Very Baguio|-|2026-11-07 11:09:41.172
d13c34c9|Black TEO|Black TEO|Very Chill|-|2026-11-07 11:09:41.172
b705f1ae|Black TEO|Black TEO|Very More|-|2026-11-07 11:09:41.172
cbb3b973|Black TEO|Black TEO|Yellow Summer|-|2026-11-07 11:09:41.172
a98e9345|BLXCK Signature 88000|BLXCK Signature|Banana|-|2026-11-23 16:24:32.785
f79721dd|BLXCK Signature 88000|BLXCK Signature|Black|-|2026-11-23 16:24:32.785
04a2b3c7|BLXCK Signature 88000|BLXCK Signature|Bubblegum|-|2026-11-23 16:24:32.785
038946f7|BLXCK Signature 88000|BLXCK Signature|Grapes|-|2026-11-23 16:24:32.785
c77fdb3e|BLXCK Signature 88000|BLXCK Signature|Mango|-|2026-11-23 16:24:32.785
1c8ad5e7|BLXCK Signature 88000|BLXCK Signature|Melon|-|2026-11-23 16:24:32.785
04adcf96|BLXCK Signature 88000|BLXCK Signature|Mix Berries|-|2026-11-23 16:24:32.785
bffb3bca|BLXCK Signature 88000|BLXCK Signature|Strawberry|-|2026-11-23 16:24:32.785
e8fc0ba3|BLXCK Signature 88000|BLXCK Signature|Watermelon|-|2026-11-23 16:24:32.785
c1650427|BLXCK Signature 88000|BLXCK Signature|Yakult|-|2026-11-23 16:24:32.785
da86a284|Device|XBLACK|Transparent Device|V5|2026-11-23 16:35:33.609
fb0565c1|TRANSPARENT V2 PODS|XBLACK MAX|Banana|Sweet Smoothie|2026-10-27 08:07:05.931
b36ffe23|TRANSPARENT V2 PODS|XBLACK MAX|Blackcurrant|Black Tsunami|2026-10-27 08:07:05.931
7838a1a6|TRANSPARENT V2 PODS|XBLACK MAX|Blueberry|Blue Seal|2026-10-27 08:07:05.931
a776106d|TRANSPARENT V2 PODS|XBLACK MAX|Gummy Bear|Gummy Taste|2026-10-27 08:07:05.931
2fe96e7c|TRANSPARENT V2 PODS|XBLACK MAX|Lactic Acid Bacteria|Good Bacteria|2026-10-27 08:07:05.931
b11f39a1|TRANSPARENT V2 PODS|XBLACK MAX|Lychee Ice|Sweet Mogu Mogu|2026-10-27 08:07:05.931
6b9844dc|TRANSPARENT V2 PODS|XBLACK MAX|Mango|Juicy Mist|2026-10-27 08:07:05.931
51b10437|TRANSPARENT V2 PODS|XBLACK MAX|Mixed Berries|Very Medley|2026-10-27 08:07:05.931
708718fb|TRANSPARENT V2 PODS|XBLACK MAX|Strawberry Ice|Deep Red|2026-10-27 08:07:05.931
11c368aa|TRANSPARENT V2 PODS|XBLACK MAX|Watermelon|Red Essence|2026-10-27 08:07:05.931
"""
OPEN_B1_AT = "2026-10-27 09:15:05.219"   # Batch 1's starting pieces (the MOVES note above)
# when each batch was entered: Batches 1 and 2 after their stock (when batches came to the app); Batch 3 on 25 Nov
# (received that day, put back on the way on 26 Nov, its order day corrected to 21 Nov, Arrived 28 Nov 18:45:34)
BATCH_ENTERED = {1: "2026-11-07 13:25:13.631", 2: "2026-11-10 02:04:49.123", 3: "2026-11-25 07:34:58.144"}
# each supplier payment was entered with its batch (Batch 3's was re-dated to its pick-up day later; BPAY has the day)
BPAY_ENTERED = dict(BATCH_ENTERED)
# expenses: day, category, centavos, batch charged, entered (Manila)
EXPENSES = [("2026-11-09", "other", 64000, 1, "2026-11-09 17:59:20.219"),
            ("2026-11-24", "utilities", 10000, 2, "2026-11-24 01:59:03.101")]
# owner distributions (payouts): day, centavos, owner part, manager part (2 : 1), entered
RELEASES = [("2026-11-25", 423200, 282133, 141067, "2026-11-25 07:48:29.251")]
# inventory-reserve decisions in order (the latest counts: RESERVE above, 29 Nov 09:06:30)
SET_ASIDES = [(0, "2026-11-10 04:46:58.276"), (719400, "2026-11-13 08:37:44.383"), (519400, "2026-11-20 02:04:41.532"),
              (725000, "2026-11-20 02:04:56.968"), (701400, "2026-11-25 02:04:25.229"),
              (721400, "2026-11-29 09:05:53.092"), (800000, "2026-11-29 09:06:30.822")]
CAPITAL = []                             # no capital entries: owner capital is Batch 1's owner payment
# the voided sale: its total and buyer (analysis/baseline.py), voided when its piece came back (the +1 in MOVES)
VOIDED = {49: dict(total=34000, buyer=16, at="2026-11-25 07:05:27.449", reason="Rung up again on 25 Nov")}
# the buyers' payments to the millisecond, in the order they were entered (PAYS has the seconds)
PAY_MS = """045 457 161 708 762 840 566 856 561 769 210 569 701 245 743 988 843 075 837 735 202 293 827 304 344 526
862 428 078 665 537 255 275 057 435 865 958 415 433"""

# ---------------------------------------------------------------------------------------------
# 3. REBUILD AND CHECK
# ---------------------------------------------------------------------------------------------
OWNER = "11111111-1111-1111-1111-111111111111"
CASHIER = "22222222-2222-2222-2222-222222222222"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "shop_20261130.sql")


def rows(block):
    return [r.split() for line in block.strip().splitlines() for r in line.split("|") if r.strip()]


def at(s):
    return datetime.fromisoformat(s)


def uid(prefix, n):
    return f"{prefix}-0000-4000-8000-{n:012d}"


def q(v):
    """An SQL literal."""
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, datetime):
        return "'" + v.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3] + "+08'"
    return "'" + str(v).replace("'", "''") + "'"


CHECKS = []


def check(what, mine, theirs, tol=0):
    ok = abs(mine - theirs) <= tol
    CHECKS.append((what, mine, theirs, ok))
    if not ok:
        raise SystemExit(f"check failed: {what}: {mine} vs {theirs}")


# products
prod, order = {}, []
for i, line in enumerate(PRODUCTS.strip().splitlines(), 1):
    pid, ln, fl, price, cost, oh, alert = line.split("|")
    prod[pid] = dict(n=i, line=ln, flavour=fl, price=int(price), cost=int(cost), on_hand=int(oh), alert=int(alert),
                     id=uid(pid, i))
    order.append(pid)
cats = {name: dict(id=uid("ca7e0000", n + 1), sort=s) for n, (name, s) in enumerate(CATEGORIES)}
for line in CATALOG.strip().splitlines():
    pid, c, brand, name, variant, created = line.split("|")
    prod[pid].update(cat=c, brand=brand, name=name, variant=None if variant == "-" else variant, created=at(created))
assert all("cat" in p for p in prod.values()), "every product needs a catalogue row"
for p in prod.values():
    assert p["name"] == p["flavour"] or p["line"] == "XBLACK device", p
    p["label"] = f"{p['brand']} {p['name']}" + (f" · {p['variant']}" if p["variant"] else "")   # complete_sale's name

# sales, buyers, payments
sales = {}
for r in rows(SALES):
    k = int(r[0])
    sales[k] = dict(k=k, bd=r[1], sec=at(f"{r[1]} {r[2]}"), ok=r[3] == "c", pm=r[4], tot=int(r[5]), pcs=int(r[6]),
                    dev=int(r[7]), id=uid("5a1e0000", k), ref=uid("c1e40000", k))
buyer = {int(a): int(b) for a, b in (x.split(":") for x in BUYER.split())}
for k, v in VOIDED.items():
    assert not sales[k]["ok"]
    sales[k].update(tot=v["total"], voided_at=at(v["at"]), reason=v["reason"])
    buyer[k] = v["buyer"]
assert set(buyer) == set(sales), "every sale has a buyer number"
pays = sorted(([int(r[0]), r[1], at(f"{r[1]} {r[2]}"), int(r[3])] for r in rows(PAYS)), key=lambda x: x[2])
ms = PAY_MS.split()
assert len(ms) == len(pays)
for p, m in zip(pays, ms):
    p[2] = p[2] + timedelta(milliseconds=int(m))

# stock movements: what each one is
moves = [(pid, 3, at(OPEN_B1_AT)) for pid in OPEN_B1.split()] + \
        [(r[0], int(r[1]), at(f"{r[2]} {r[3]}")) for r in rows(MOVES)]
moves.sort(key=lambda m: m[2])
by_second = {s["sec"]: k for k, s in sales.items()}
assert len(by_second) == len(sales), "two sales in one second"
void_at = {v["at"]: k for k, v in VOIDED.items()}
recs = []
for pid, d, t in moves:
    r = dict(pid=pid, d=d, t=t, sale=None, batch=None, kind=None)
    if d < 0:
        r.update(kind="sale", sale=by_second[t.replace(microsecond=0)])
    elif t == at(OPEN_B1_AT):
        r.update(kind="opening", batch=1)
    elif t.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3] in void_at:
        r.update(kind="void", sale=void_at[t.strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]])
    elif t.date().isoformat() in ("2026-11-09", "2026-11-10"):
        r.update(kind="restock", batch=2)
    elif t.date().isoformat() == "2026-11-28":
        r.update(kind="restock", batch=3)
    else:
        raise SystemExit(f"unknown stock movement {pid} {d} {t}")
    recs.append(r)

# each sale's items and moment
items = defaultdict(lambda: defaultdict(int))
when = defaultdict(set)
for r in recs:
    if r["kind"] == "sale":
        items[r["sale"]][r["pid"]] -= r["d"]
        when[r["sale"]].add(r["t"])
for k, s in sales.items():
    assert len(when[k]) == 1, f"sale {k} has movements at different moments"
    s["at"] = next(iter(when[k]))
    pcs = sum(items[k].values())
    dev = sum(v for pid, v in items[k].items() if prod[pid]["line"] == "XBLACK device")
    check(f"sale {k}: pieces", pcs, s["pcs"])
    check(f"sale {k}: devices", dev, s["dev"])
    check(f"sale {k}: total = its items at the shelf price", sum(prod[pid]["price"] * v for pid, v in items[k].items()), s["tot"])
paid_by = defaultdict(int)
for k, _, _, a in pays:
    paid_by[k] += a
for k, s in sales.items():
    s["bal"] = s["tot"] - paid_by[k] if s["ok"] and s["pm"] == "unpaid" else 0
    assert s["bal"] >= 0 and (s["pm"] == "unpaid" or paid_by[k] == 0) and (s["ok"] or paid_by[k] == 0), s

# batches
batches = {}
for no, b in BATCHES.items():
    batches[no] = dict(no=no, id=uid("ba7c0000", no), ordered=b["ordered"], received=b["received"], fees=b["fees"],
                       entered=at(BATCH_ENTERED[no]))
pieces_in = defaultdict(int)
goods_in = defaultdict(int)
batch_of = {}
for r in recs:
    if r["batch"]:
        pieces_in[r["batch"]] += r["d"]
        goods_in[r["batch"]] += r["d"] * prod[r["pid"]]["cost"]
        batch_of.setdefault(r["pid"], r["batch"])
        assert batch_of[r["pid"]] == r["batch"], "a product in two batches"
for no, b in BATCHES.items():
    check(f"Batch {no}: pieces", pieces_in[no], b["pieces"])
    if "goods" in b:
        check(f"Batch {no}: goods at cost", goods_in[no], b["goods"])
for no, a, day, src in BPAY:
    check(f"Batch {no}: paid in full", a, goods_in[no] + BATCHES[no]["fees"])

# the books (Finance's arithmetic, as finance_totals + finance_derive)
done = [s for s in sales.values() if s["ok"]]
landed = {pid: prod[pid]["cost"] + BATCHES[batch_of[pid]]["fees"] / pieces_in[batch_of[pid]] for pid in batch_of}
net = sum(s["tot"] for s in done)
collected = sum(s["tot"] for s in done if s["pm"] != "unpaid") + sum(a for _, _, _, a in pays)
cogs = sum(v * landed[pid] for s in done for pid, v in items[s["k"]].items())
arrived = sum(goods_in.values()) + sum(b["fees"] for b in BATCHES.values())
opex = sum(e[2] for e in EXPENSES if e[1] != "tax")
dist = sum(r[1] for r in RELEASES)
paid_company = sum(a for _, a, _, s in BPAY if s == "company")
paid_owner = sum(a for _, a, _, s in BPAY if s != "company")
capital = sum(c[0] for c in CAPITAL)
cash = capital + collected - paid_company - opex - dist
retained = net - round(cogs) - opex - dist
reserve = SET_ASIDES[-1][0]
check("reserve decision = RESERVE", reserve, RESERVE)
for what, mine, key, tol in (("completed sales", len(done), "sales", 0), ("net sales", net, "net", 0),
                             ("money collected", collected, "collected", 0), ("owed by buyers", net - collected, "receivables", 0),
                             ("owed by buyers, sale by sale", sum(s["bal"] for s in done), "receivables", 0),
                             ("cost of goods sold at landed cost", cogs, "cogs", 1), ("running costs", opex, "opex", 0),
                             ("payouts", dist, "distributions", 0), ("paid from the company fund", paid_company, "paid_company", 0),
                             ("paid with the owners' money", paid_owner, "paid_owner", 0), ("cash", cash, "cash", 0),
                             ("inventory at landed cost", arrived - cogs, "inventory", 1),
                             ("spare cash", cash - reserve, "spare_cash", 0),
                             ("open credit sales", sum(1 for s in done if s["bal"] > 0), "receivables_listed", 0)):
    check(f"Finance: {what}", mine, FIN[key], tol)
check("Finance: profit kept", retained, 889180)
level = defaultdict(int)
for r in recs:
    level[r["pid"]] += r["d"]
for pid, p in prod.items():
    check(f"on the shelf: {p['line']} {p['flavour']}", level[pid], p["on_hand"])
owed = defaultdict(int)
for s in done:
    owed[buyer[s["k"]]] += s["bal"]
check("owed per buyer, largest first", sum(abs(a - b) for a, b in
                                            zip(sorted((v for v in owed.values() if v), reverse=True), LIVE_OWED_BY_BUYER)), 0)
check("buyers owing", sum(1 for v in owed.values() if v), len(LIVE_OWED_BY_BUYER))
check("credit sales paid in full", sum(1 for s in done if s["pm"] == "unpaid" and s["bal"] == 0), 34)
check("buyers", len(set(buyer.values())), 40)
assert all(r[2] <= at(AS_OF) for r in pays) and all(m[2] <= at(AS_OF) for m in moves)

# ---------------------------------------------------------------------------------------------
# 4. WRITE THE SQL
# ---------------------------------------------------------------------------------------------
def insert(table, cols, values):
    out = [f"insert into public.{table} ({', '.join(cols)}) values"]
    out.append(",\n".join("  (" + ", ".join(q(v) for v in row) + ")" for row in values) + ";")
    return "\n".join(out)


def build():
    parts = []
    parts.append("update public.settings set tax_rate_bp = 0, restock_lead_days = 7, restock_buffer_days = 3, "
                 "restock_cover_days = 14,\n  split_owner_parts = 2, split_manager_parts = 1, allow_negative_stock = false "
                 "where id = 1;")
    parts.append(insert("categories", ["id", "name", "sort_order", "active"],
                        [(c["id"], name, c["sort"], True) for name, c in cats.items()]))
    last_move = {}
    for r in recs:
        last_move[r["pid"]] = r["t"]
    parts.append(insert("products", ["id", "category_id", "brand", "name", "variant", "price_cents", "on_hand", "reorder_at",
                                     "active", "created_at", "updated_at"],
                        [(p["id"], cats[p["cat"]]["id"], p["brand"], p["name"], p["variant"], p["price"], p["on_hand"],
                          p["alert"], True, p["created"], last_move.get(pid, p["created"])) for pid, p in
                         ((pid, prod[pid]) for pid in order)]))
    costed_at = {r["pid"]: r["t"] for r in recs if r["batch"]}          # the restock that set the cost a piece
    parts.append(insert("product_costs", ["product_id", "cost_cents", "updated_at"],
                        [(prod[pid]["id"], prod[pid]["cost"], costed_at[pid]) for pid in order]))
    parts.append(insert("stock_batches", ["id", "batch_no", "supplier", "ordered_on", "received_on", "note", "created_by",
                                          "created_at", "shipping_cents", "tax_cents", "mooe_cents", "other_cents"],
                        [(b["id"], b["no"], None, b["ordered"], b["received"], None, OWNER, b["entered"], b["fees"], 0, 0, 0)
                         for b in batches.values()]))
    # Batch 3's order: its lines kept the moment it was first entered; Arrived took them in line order
    b3 = [r for r in recs if r["batch"] == 3]
    parts.append(insert("batch_order_lines", ["id", "batch_id", "product_id", "qty", "unit_cost_cents", "created_at"],
                        [(uid("ba7c11e0", n), batches[3]["id"], prod[r["pid"]]["id"], r["d"], prod[r["pid"]]["cost"],
                          batches[3]["entered"]) for n, r in enumerate(b3, 1)]))
    parts.append(insert("batch_payments", ["id", "batch_id", "amount_cents", "paid_on", "source", "note", "created_by",
                                           "created_at"],
                        [(uid("ba7c9a70", n), batches[no]["id"], a, day, src, None, OWNER, at(BPAY_ENTERED[no]))
                         for n, (no, a, day, src) in enumerate(BPAY, 1)]))
    srows = []
    for k in sorted(sales):
        s = sales[k]
        cash_sale = s["pm"] == "cash"
        srows.append((s["id"], s["ref"], k, s["bd"], "completed" if s["ok"] else "voided", s["tot"], 0, s["tot"], s["pm"],
                      s["tot"] if cash_sale else None, 0 if cash_sale else None, True, CASHIER, s["at"],
                      s.get("voided_at"), None if s["ok"] else OWNER, s.get("reason"), f"Buyer {buyer[k]:02d}", s["bal"]))
    parts.append(insert("sales", ["id", "client_ref", "sale_number", "business_date", "status", "subtotal_cents",
                                  "discount_cents", "total_cents", "payment_method", "tendered_cents", "change_cents",
                                  "age_verified", "created_by", "created_at", "voided_at", "voided_by", "void_reason",
                                  "customer_name", "balance_cents"], srows))
    irows, n = [], 0
    for k in sorted(sales):
        for pid, v in sorted(items[k].items(), key=lambda x: prod[x[0]]["label"]):
            n += 1
            p = prod[pid]
            irows.append((uid("5a1e17e0", n), sales[k]["id"], p["id"], p["label"], p["price"], p["cost"], v, p["price"] * v))
    parts.append(insert("sale_items", ["id", "sale_id", "product_id", "name", "unit_price_cents", "unit_cost_cents",
                                       "quantity", "line_total_cents"], irows))
    parts.append(insert("sale_payments", ["id", "sale_id", "amount_cents", "payment_method", "business_date", "created_by",
                                          "created_at"],
                        [(uid("5a1e9a70", n), sales[k]["id"], a, "cash", bd, CASHIER, t)
                         for n, (k, bd, t, a) in enumerate(pays, 1)]))
    lv, mrows = defaultdict(int), []
    for n, r in enumerate(sorted(recs, key=lambda r: (r["t"], prod[r["pid"]]["id"])), 1):
        lv[r["pid"]] += r["d"]
        p = prod[r["pid"]]
        mrows.append((uid("30000000", n), p["id"], r["kind"], r["d"], lv[r["pid"]],
                      sales[r["sale"]]["id"] if r["sale"] else None,
                      p["cost"] if r["kind"] in ("opening", "restock") else None,
                      "Sale voided" if r["kind"] == "void" else None,
                      CASHIER if r["kind"] == "sale" else OWNER, r["t"],
                      batches[r["batch"]]["id"] if r["batch"] else None))
    parts.append(insert("stock_movements", ["id", "product_id", "kind", "delta", "on_hand_after", "sale_id",
                                            "unit_cost_cents", "note", "created_by", "created_at", "batch_id"], mrows))
    parts.append(insert("expenses", ["id", "spent_on", "category", "amount_cents", "note", "created_by", "created_at",
                                     "batch_id"],
                        [(uid("e4be0000", n), d, c, a, None, OWNER, at(t), batches[b]["id"])
                         for n, (d, c, a, b, t) in enumerate(EXPENSES, 1)]))
    parts.append(insert("fund_releases", ["id", "amount_cents", "owner_cents", "manager_cents", "note", "released_on",
                                          "created_by", "created_at"],
                        [(uid("f0d00000", n), a, o, m, None, d, OWNER, at(t)) for n, (d, a, o, m, t) in enumerate(RELEASES, 1)]))
    parts.append(insert("fund_set_asides", ["id", "amount_cents", "note", "created_by", "created_at"],
                        [(uid("a5de0000", n), a, None, OWNER, at(t)) for n, (a, t) in enumerate(SET_ASIDES, 1)]))
    if CAPITAL:
        raise SystemExit("capital entries are not rebuilt here")
    head = f"""-- The golden test shop: Cloud Factory's records as they stood on Mon 30 Nov 2026 18:45 (Manila).
-- GENERATED by supabase/tests/fixtures/make_shop_20261130.py from the strategy consultant's anonymised records
-- (analysis/risk-and-opportunity.py). Do not edit by hand: change the script and run it again.
-- Loaded by supabase/tests/golden_test.sql after pg_temp.clean_shop(), as postgres (the app's rules are skipped with
-- session_replication_role = replica; every row has its real entry moment). Buyers are made up ("Buyer 01".."Buyer 40").
-- {len(prod)} products, {len(sales)} sales ({len(done)} completed), {len(irows)} sale lines, {len(pays)} buyer payments,
-- {len(mrows)} stock movements, {len(batches)} batches, {len(EXPENSES)} expenses, {len(RELEASES)} payout, {len(SET_ASIDES)} reserve decisions.
-- Finance on 30 Nov: cash 175000, profit kept 889180, owed by buyers 995000, inventory 223080 (centavos);
-- on the shelf: 13 pods (BLXCK Signature), no devices.
"""
    return head + "begin;\nset local session_replication_role = replica;\n\n" + "\n\n".join(parts) + "\n\ncommit;\n"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="only run the self-checks; write nothing")
    args = ap.parse_args()
    sql = build()
    print(f"{sum(c[3] for c in CHECKS)} of {len(CHECKS)} checks agree with the consultant's records")
    if not args.check:
        with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(sql)
        print(f"wrote {os.path.relpath(OUT)} ({len(sql.splitlines())} lines)")
