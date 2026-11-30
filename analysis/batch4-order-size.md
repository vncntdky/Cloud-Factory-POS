# Batch 4: how many pieces of what? (30 Nov)

As of **Monday 30 Nov 2026, 17:28:58 Manila**, on the shop's live records. I read them as the owner, read-only, in two
statements inside begin … rollback; nothing was changed. There were no new sales or payments after 30 Nov 08:14.

Every number below comes from `analysis/batch4-order-size.py`:

- `python3 analysis/batch4-order-size.py` runs offline in about 7 seconds, with numpy and pandas only. It writes
  `analysis/batch4-order-size_metrics.json`.
- The data is embedded in the script. It checks itself 39 ways, all of which agree:
  - against Finance: completed sales, net sales, money collected, what buyers owe, the company fund, what the fund
    paid suppliers, and inventory;
  - against every product's pieces on the shelf;
  - against the Restock tab's own pace rows.
- **No buyer names.** Inside the database, each buyer was given a number in order of first purchase. Finance's list of
  balances carries names, so it was not copied.

**Owner's decision (30 Nov): plan each batch on its own for now.** The "pace × 24 days" method waits until there is
enough history (the rule is under [One batch or a month?](#one-batch-or-a-month)). So Batch 4 is sized from the
batches' own sell-through, then cut to what the company fund can pay.

## Bottom line

**Order 31 pieces today: 23 BLXCK Signature pods and 8 XBLACK devices. That is ₱5,395 of goods plus about ₱244 of
fees, ₱5,639 in all, paid on pick-up (about Mon 7 Dec).** It is 8% of the Restock tab's 383 pieces (₱67,610).

| Line | Flavour | Pieces | Cost |
|---|---|---|---|
| BLXCK Signature | Bubblegum | 5 | ₱825 |
| | Banana, Black, Mango, Watermelon | 3 each (12) | ₱1,980 |
| | Grapes, Yakult | 2 each (4) | ₱660 |
| | Melon, Mix Berries | 1 each (2) | ₱330 |
| | Strawberry | 0 (3 still on the shelf, none sold) | ₱0 |
| XBLACK device | Transparent Device V5 | 8 | ₱1,600 |
| Black TEO, XBLACK MAX | none in Batch 4 | 0 | ₱0 |
| **Total** | | **31** | **₱5,395 + ₱244 fees = ₱5,639** |

- **Why 31.** The fund pays it on pick-up 4 times in 5.
  - Today the fund holds ₱1,750. Paying at order, it buys only 9 pieces.
  - By pick-up, the money buyers owe (₱9,950, of which ₱8,590 is from 29–30 Nov) brings the fund to at least ₱5,667
    in 80% of 10,000 trials.
  - Short 1 time in 5, with a median gap of ₱643. Without a top-up, that is about 0.2 days of waiting on average (₱76).
- **One batch would really need about 85 pieces (₱15,145).** That covers sales until the next batch at the steady
  pace, the buyers who wait while the shelf is empty, and spare stock for the 7-day delivery. The fund pays 37% of it.
  So the shop has to order again soon, not stock up now:
  - At the steady pace, the 13 pods last until about Fri 4 Dec. Batch 4 arrives about Mon 7 Dec and its pods last
    about 5 days after the waiting buyers.
  - **So order Batch 5 by about Sat 5 Dec.** Four days after Batch 4's pick-up, the fund holds another ₱5,639 in 81%
    of trials; seven days after, in 100%.
- **Why not 383.** The 24 days were not the problem: at the steady pace they come within 2 pieces of what one batch
  needs. The 383 came from four other things:
  - a 2-day rush pace (−244 pieces, ₱43,838);
  - two lines that aren't on the shelf, planned as well (−40 pieces, ₱6,515);
  - rounding up each flavour (−12 pieces, ₱2,050);
  - no money check (−54 pieces, ₱9,385).
- **Decision needed (owner):**
  1. Approve the 31.
  2. Ask the supplier for payment on pick-up. If not, paying at order needs ₱3,889 of owner money today.
  3. Optionally, put in money up to the ₱8,000 reserve the owners set on 29 Nov. That buys 44 pieces (below), but the
     fund is short on pick-up in 65% of trials, with a median top-up of ₱1,883.

## One batch or a month?

**The owner chose per batch for now.** In short:

1. **The Restock tab's 24 days = 7 delivery + 3 spare + 14 cover.** Today's shelf is meant to carry the shop through
   the delivery. So the order itself covers about 14 days after it arrives, plus 3 spare days.
   - **That is one batch of about two weeks, not a month.**
   - At the steady pace it would say 87 pieces (₱15,206), close to the 85 that one batch needs. The 383 is the rush.
2. **What one batch should cover:** from its arrival until the next batch arrives, plus the buyers who waited, plus
   a little spare for the delivery. Measured so far:
   - **Order rhythm 12.5 days.** Gaps of 13 and 12 days between order days. Batches 1 and 2 have only arrival days, so
     those stand in. With today's order the rhythm is 11.3 days, ±31% (90% range). Two of the three gaps use arrival
     days.
   - **Delivery 7 days, measured once** (Batch 3). Its spread of ±1.75 days is the starting guess.
   - **Pace ±45% to ±55%** after 3 batches.
3. **Batches a month at the steady pace (4.15 pieces a day):** 4.3 if weekly, 2.4 at the measured rhythm, 1 if
   monthly.
   - **A month of stock is 125 pieces, ₱21,689 at cost.**
   - The fund holds ₱1,750 and will pay about ₱5,667 on pick-up. About 80% of sales are on credit, paid a median 9
     days later.
   - So a month's order can never be paid from the fund alone, and even a two-week batch can't be paid now.

| Plan | Orders a month | Pieces an order, once running | Fees a month | Average stock at cost | Its cost at 3% a month | Batch 4 at that size (today) |
|---|---|---|---|---|---|---|
| Weekly (7 days) | 4.3 | 29 | ₱1,026 | ₱6,385 | ₱192 | 59 pcs, ₱10,616. Short 92% on pick-up, median top-up ₱3,839, or 2.3 days waiting for money (₱1,081) |
| Measured rhythm (12.5 days) | 2.4 | 52 | ₱698 | ₱8,868 | ₱266 | 85 pcs, ₱15,145. Short 100%, top-up ₱8,071, or 11.2 days waiting (₱5,359) |
| Monthly (30 days) | 1.0 | 125 | ₱454 | ₱16,484 | ₱495 | 165 pcs, ₱29,266. Short 100%, top-up ₱22,193, never from the fund alone |
| **Recommended: what the fund pays** | about weekly | 31 | | | | **31 pcs, ₱5,639. Short 20%, top-up ₱643, 0.2 days (₱76)** |

4. **Recommendation: plan per batch, about weekly, while the fund is thin.**
   - Fees: about ₱174 an order plus ₱2.25 a piece, fitted to the three batches' ₱239, ₱244 and ₱264. Ordering weekly
     costs ₱328 a month more than the 12.5-day rhythm, and ₱572 more than monthly.
   - One empty day costs ₱479 of profit. So one day of waiting for money each month already wipes out the fee saving,
     and a bigger batch now means 2 to 11 days of waiting, or owner money.
   - Bigger, less frequent orders win only once the fund holds about two weeks of stock (₱8,868 on average). That
     takes either collections catching up or the owners leaving profit in.

**Enough data to switch to the pace-based plan.** The rule:

- Plan per batch until **Batch 7 has sold out**, with every order day and arrival day recorded.
- Then switch if the batch paces' 90% range is within ±25%.
- At weekly batches that is about **4 Jan 2027, the first monthly review.**

How the spread shrinks with each batch:

- **Pace.** Batches 1 and 2 sold 2.89 and 1.80 pods a day over their lives: they differ by 33% batch to batch. With
  Batch 3's steady estimate (3.06) it is 26%. A 30-piece batch alone is ±30% by chance.

  | Sold-out batches | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 10 |
  |---|---|---|---|---|---|---|---|---|
  | 90% range of the pace, at 33% spread | ±146% | ±55% | ±38% | ±31% | ±27% | **±24%** | ±22% | ±19% |
  | At 26% spread | ±118% | ±45% | ±31% | **±25%** | ±22% | ±19% | ±18% | ±15% |

- **What ±25% means.** On a 12.5-day batch it is ±13 pieces: about 3 days of sales, or ₱1,495 of profit.
- **Rhythm.** Within ±25% after 4 real order-to-order gaps, which means order days for Batches 3 to 7.
- **Delivery.** Within ±25% after 5 measured deliveries (Batches 3 to 7), at the starting-guess spread.
- **All three meet at Batch 7.** That is about 6 to 7 weeks at weekly batches, or 12 to 14 weeks at the old 13.5-day
  batch life.

## Situation, complication, resolution

- **Situation.** Batch 3 (30 BLXCK pods and 10 devices) arrived 28 Nov 18:45. It sold 27 pieces in 1.95 days.
  13 pods are left on 9 flavours, the devices are sold out, and nothing is on the way. The reorder point passed on
  29 Nov.
- **Complication.** The Restock tab says 383 pieces (₱67,610). That is 38.6 times the fund and 11.9 times what it can
  pay on pick-up 4 times in 5. It also asks for 40 Black TEO pods (the slowest line) and 127 devices.
- **Resolution.** Plan one batch from the batches' own sell-through, then cut it to the fund: 31 pieces, ₱5,639, on
  pick-up. Order the next batch about a week later, and keep doing so until the fund can carry a two-week batch.

## Issue tree

- How many pieces of what should Batch 4 be?
  - ★ **What will sell before the next batch?**
    - ★ Pace: the 2-day rush against the steady flow, pods and devices apart.
    - Cover: delivery, order rhythm and spare stock.
    - ★ Buyers who wait while the shelf is empty, and come back.
  - ★ **What can the fund pay?**
    - At order (now) against on pick-up.
    - Collections from the ₱8,590 of credit from 29–30 Nov.
  - **Which lines and flavours?**
    - ★ BLXCK flavours by speed; devices (yes, how many).
    - Black TEO; XBLACK MAX (the line test).
  - Left out on purpose: price changes, other suppliers, and a delivery-time study. Each moves the answer by less than
    the pace or the money.

## Analysis

### Each batch's sell-through

| | Batch 1 (XBLACK MAX) | Batch 2 (Black TEO) | Batch 3 (BLXCK + device) |
|---|---|---|---|
| In | Tue 27 Oct 09:15, 30 pods | Mon 9 Nov 19:55, 30 pods | Sat 28 Nov 18:45, 30 pods + 10 devices |
| Shelf empty just before | 0 days (opening) | 3.06 days | 2.31 days |
| First burst | 5 pieces in 4 minutes | 8 pieces in 11 minutes | **18 pieces (12 pods, 6 devices) in 53 minutes** |
| After the burst | 2.43 a day | 1.40 a day | 6.83 a day (5 pods and 4 devices in 1.32 days) |
| Half gone after | 2.17 days | 6.08 days | 1.09 days |
| Sold out after | 10.39 days (6 Nov) | 16.64 days (26 Nov) | not yet: 13 pods left; devices out after 1.56 days |
| Pace over its life | 2.89 a day | 1.80 a day | 13.87 a day so far |
| Buyers (new to the shop) | 20 (20) | 20 (11) | 14 (9) |

- **Every batch opens with a burst.** After an empty shelf, the burst is the buyers who waited:
  - Batch 2's 8 pieces against 6.8 pods missed while empty (118%).
  - Batch 3's 12 pods against 5.1 missed (234%).
  - So the buyers who wait do come back [A1].
- **Batch 3's extra came from new buyers and the device.**
  - 9 of its 14 buyers were new to the shop, and 7 of the 9 device buyers were new.
  - All 10 devices were bought together with a pod.
  - New buyers took 11 of the 17 pods; earlier buyers took 6.

**Per flavour, days from the batch's arrival until its 3 pieces were gone:**

| Batch 1, XBLACK MAX | Days | Batch 2, Black TEO | Days | Batch 3, BLXCK so far | Sold / left |
|---|---|---|---|---|---|
| Mixed Berries | 1.4 | Red Pulp | 3.5 | Bubblegum | 3 / 0 (gone in 0.6 days) |
| Strawberry Ice | 2.2 | Yellow Summer | 7.1 | Banana, Black, Grapes, Mango, Watermelon, Yakult | 2 / 1 each |
| Gummy Bear | 3.3 | Ice Monkey | 7.1 | Melon, Mix Berries | 1 / 2 each |
| Mango | 3.4 | Trouble Purple | 7.7 | Strawberry | 0 / 3 |
| Blackcurrant | 3.4 | Very Baguio | 9.5 | Device (10) | 10 / 0 (gone in 1.6 days) |
| Lactic Acid Bacteria | 4.5 | Very Chill | 11.0 | | |
| Blueberry, Banana | 7.4 each | Bacteria Monster, Very More | 13.1 each | | |
| Watermelon | 8.2 | Blue Freeze | 15.5 | | |
| Lychee Ice | 10.4 | Sparkle Squeeze | 16.6 | | |

### Batch 4's pace

| Way of measuring | Pods a day | Devices a day |
|---|---|---|
| Restock tab: sold since first stocked ÷ 1.9 days | 8.95 | 5.26 |
| Batch 3 as sold, per day on the shelf | 8.73 | 6.40 |
| Less the buyers who waited through the 2.31 empty days (5.1 pods) | 6.10 | 6.40 |
| **Base: that, leaned on Batches 1–2 (pods); after the first hour, leaned on the new-buyer flow (devices)** [A2] [A3] | **3.06** | **1.09** |
| Devices with the first hour kept | 3.06 | 1.71 |
| After the first hour only, raw | 3.79 | 4.29 |
| After the first hour only, leaned on Batches 1–2 | 2.47 | 1.09 |
| Batches 1–2 only; new buyers a day in Batch 2 | 2.22 | 0.66 |

- **Leaning on the batches before.** The pace is (Batch 3's pieces + 7 days × the earlier pace) ÷ (Batch 3's days on
  the shelf + 7). This is the adopted engine's k = 7. With 1.95 days on the shelf, Batch 3 gets 22% of the weight.
- **Cross-checks for the pods' base of 3.06.**
  - The history pace grown with the buyer base (31 buyers before Batch 3, 40 now) gives 2.86 a day.
  - Pods per calendar day since opening, empty days included, give 2.24.
- **Devices are counted apart.** A device is bought once, and the first-hour devices were a one-off for buyers who had
  wanted one. So devices lean on the shop's flow of new buyers before devices existed (0.66 a day in Batch 2).

### What one batch must hold, and what the fund pays

| | Pods | Devices |
|---|---|---|
| Sales from arrival to the next batch (12.5 days × pace) | 38.3 | 13.6 |
| Buyers who wait while the shelf is empty (21.4 would sell in the 7-day delivery, 13 on the shelf) | +8.4 [A1] | 0 (new buyers don't wait) [A4] |
| Spare stock, 95%, for the delivery's doubt (7 ± 1.75 days) | +15.6 | +8.9 |
| **One batch needs** | **62.3** | **22.5** |

- **84.8 pieces, ₱15,145 with fees.**
- **The fund** (the cash branch's simulator, 10,000 trials) [A5]:
  - Now ₱1,750.
  - On pick-up (5–7–10 days): P5 ₱4,352, P20 **₱5,667**, P50 ₱7,073, P95 ₱11,147.
- **The order.**
  - The most pieces ₱5,667 buys, with fees, filling pods and devices to the same share of what each needs: 31 (37%).
  - BLXCK flavours are split by Batch 3's own speed, leaned on the line's average. Then each flavour is filled to its
    share less what it still has. A tie goes to the flavour that sold sooner.
  - Speeds: Bubblegum 1.26 a day; Banana, Black, Grapes, Mango, Watermelon and Yakult 0.96; Melon and Mix Berries
    0.85; Strawberry 0.73.
- **Gross profit when sold:** ₱5,225, 88% on the money.

**Other orders, for the owner's choice:**

| Option | Pieces | Cost with fees | Money | Pods last after the waiting buyers |
|---|---|---|---|---|
| Pay at order today, fund only | 9 (7 pods, 2 devices) | ₱1,749 | Fund now | about 0 |
| **Recommended: pay on pick-up** | **31 (23 + 8)** | **₱5,639** | Short 20%, median top-up ₱643 | 4.8 days; Batch 5 by about Sat 5 Dec |
| The owners' ₱8,000 reserve, on pick-up | 44 (32 + 12) | ₱7,953 | Short 65%, median top-up ₱1,883 | 7.7 days (2.9 more); Batch 5 by about Tue 8 Dec |
| Supplier sells only 3 of a flavour [A7] | 21 pods (3 each of Bubblegum, Banana, Black, Mango, Watermelon, Grapes, Yakult) + 8 devices | ₱5,304 | as recommended | |
| Line test add-on, if the supplier still has XBLACK MAX | + 8 (Mixed Berries, Strawberry Ice, Gummy Bear, Mango × 2) | + ₱1,280 + ₱18 | owner money, or put in Batch 5 | |

- The ₱8,000 split: Bubblegum 6; Banana, Black, Mango and Watermelon 4 each; Grapes and Yakult 3 each; Melon and Mix
  Berries 2 each; Strawberry 0; devices 12.
- **Black TEO: none.** It was the slowest batch (16.6 days, 1.80 a day), and the products study found ₱50 a day per
  flavour against XBLACK MAX's ₱88.
- **XBLACK MAX: in Batch 5, not 4** (a change from the 26 Nov advice to put it in Batch 4).
  - Its availability from the supplier is still unconfirmed.
  - A clean test needs depth next to BLXCK, and ₱5.7k can't buy both.
  - Batch 3's buyers came for BLXCK and the device.

## The Restock tab's 383 against 31, factor by factor

Each step starts from the one before. Pesos are goods at cost, without fees, as the Restock tab shows them.

| Step | What changes | Pieces | Goods | Change |
|---|---|---|---|---|
| Restock tab today | pace × 24 days − on the shelf, rounded up, for every product with a sale in 28 days | 383.0 | ₱67,610 | |
| 1. Rounding up per flavour | the same sum without rounding each of 21 products up | 370.7 | ₱65,560 | −12.3, (₱2,050) |
| 2. No line decision | Black TEO (40) and XBLACK MAX (6) are off the shelf. The shop's pod buyers are one pool, served by the line that is there | 331.1 | ₱59,045 | −39.6, (₱6,515) |
| 3a. Pace window: the first hour | pods less the 5 who waited (8.95 → 6.10 a day); devices after the first hour (5.26 → 4.29) | 236.2 | ₱42,570 | −94.9, (₱16,475) |
| 3b. Pace window: under a week of history | lean on Batches 1–2 (pods 6.10 → 3.06) and the new-buyer flow (devices 4.29 → 1.09) | 86.6 | ₱15,206 | −149.6, (₱27,363) |
| 4. Cover: one batch, not 24 days | pods: 12.5 days until the next batch + 8.4 waiting buyers; devices: 12.5 days | 60.3 | ₱10,430 | −26.3, (₱4,776) |
| 5. Spare stock | 95%, delivery 7 ± 1.75 days: pods +15.6, devices +8.9 | 84.8 | ₱14,780 | +24.5, ₱4,349 |
| 6. No money check | what the fund pays on pick-up 4 times in 5 | **31.0** | **₱5,395** | −53.8, (₱9,385) |
| Plus fees | ₱174 an order + ₱2.25 a piece | | **₱5,639** | |

- **The pace window is the big factor:** −244.4 pieces, (₱43,838), 69% of the 352-piece gap.
- **The 24 days barely matter.** Cover and spare stock together move it by only −1.8 pieces, (₱427).
- **Then the money check halves what one batch needs.**

## Sensitivity: rush pace against steady pace

| Pace (pods / devices a day) | One batch needs | Fund pays on pick-up (P20) | Order it buys | The recommended 31 then lasts |
|---|---|---|---|---|
| Rush, the Restock tab's (8.95 / 5.26) | 285 pcs, ₱50,951 | ₱5,722 | 21 pods + 10 devices, ₱5,709 | pods gone on arrival (27 waiting buyers left over); devices 1.5 days |
| Batch 3 as sold (8.73 / 6.40) | 298 pcs, ₱53,750 | ₱5,721 | 19 + 11, ₱5,576 | pods gone on arrival (25 left over); devices 1.2 days |
| Devices with the first hour kept (3.06 / 1.71) | 95 pcs, ₱17,248 | ₱5,692 | 20 + 10, ₱5,542 | pods 4.8 days, devices 4.7 |
| **Base (3.06 / 1.09)** | **85 pcs, ₱15,145** | **₱5,667** | **23 + 8, ₱5,639** | **pods 4.8 days, devices 7.4** |
| After the first hour only (2.47 / 1.09) | 71 pcs, ₱12,866 | ₱5,396 | 20 + 9, ₱5,339 | pods 7.6 days, devices 7.4 |
| Batches 1–2 only (2.22 / 0.66) | 58 pcs, ₱10,398 | ₱5,384 | 21 + 8, ₱5,304 | pods 9.2 days, devices 12.1 |

**So what:** the money sets the size: ₱5.3k to ₱5.7k, 29 to 31 pieces, at every pace. The pace only moves the split
between pods and devices, and how soon Batch 5 is needed. At the rush pace, 31 pieces is far too few and Batch 5 would
be due at once. At the history pace it lasts 9 days.

**One driver at a time** (base otherwise):

| Change | One batch needs | Order the fund pays |
|---|---|---|
| History weight k = 3.5 / 14 days | 102.9 / 72.9 pcs | 23 + 8, ₱5,639 (both) |
| Rhythm 7 / 11.3 / 16 days | 59.2 / 79.4 / 100.9 pcs | 23 + 8, ₱5,639 (all) |
| Waiting pods: half / none come back | 80.6 / 76.4 pcs | 22 + 8, ₱5,472 / 21 + 9, ₱5,506 |
| Device buyers wait too | 92.4 pcs | 20 + 10, ₱5,542 |
| No spare stock / spare at 90% | 60.3 / 79.4 pcs | 24 + 7, ₱5,604 / 23 + 8, ₱5,639 |
| Fund pays it 50% / 90% of the time (₱7,073 / ₱4,997) | 84.8 pcs | 29 + 10, ₱7,047, short 47% / 20 + 7, ₱4,935, short 10% |
| Delivery exactly 5 / 7 / 10 days | | 14 + 5, ₱3,527 / 21 + 8, ₱5,304 / 41 + 13, ₱9,660 |

**A fast delivery is the money risk.** At 5 days, the bill comes before most of the 29–30 Nov credit is in.

## Recommendations

| # | What | Pesos | Owner | When | First step | KPI |
|---|---|---|---|---|---|---|
| 1 | **Order Batch 4: 23 BLXCK pods (Bubblegum 5; Banana, Black, Mango, Watermelon 3; Grapes, Yakult 2; Melon, Mix Berries 1) + 8 devices, on pick-up** | ₱5,639; ₱5,225 of gross profit when sold; avoids a ₱67.6k over-order | Owner | Today | Record it as an order in the app (Batch 4, ordered 30 Nov) | Arrives by about 7 Dec; paid from the fund on pick-up |
| 2 | **Ask the supplier:** pick-up payment; selling by the piece; XBLACK MAX still at ₱160; which pods fit the V5 device | Pick-up avoids ₱3,889 of owner money today | Owner | Today, with the order | One message | Answers written in the batch note |
| 3 | **Chase the ₱8,590 of 29–30 Nov credit** | It pays Batches 4 and 5. At 1.5 times slower collections, pick-up odds fall sharply (batch4-odds) | Manager | From 6 Dec (day 7) | Collections list, oldest first | ₱4,037 in by 7 Dec (41% of what buyers owe) |
| 4 | **Order Batch 5 about 4–5 Dec,** sized the same way, with the XBLACK MAX line test (+8 pods, ₱1,298) if available | About ₱5.6k; the fund holds it 4 days after Batch 4's pick-up in 81% of trials | Owner | 4–5 Dec | Look at what is left of the 13 pods | No empty shelf between Batches 4 and 5 |
| 5 | Optional: top up to the ₱8,000 reserve, for 44 pieces | Median ₱1,883 of owner money; 2.9 more days of pods | Owner | Before pick-up | Decide by 6 Dec | |
| 6 | App, later: no pace from under a week on the shelf; a money check; reset the alerts set from the rush (BLXCK 5–20, device 54) | Prevents the next 383 | Engineering | After the owner's review | Plan it under the pace-based plan (Batch 7) | Suggested ÷ ordered between 0.8 and 1.25 |

The low-stock alerts on the BLXCK flavours (5 to 20) and the device (54) were set from the rush, about 1.5 days after
Batch 3 came. For example, Bubblegum is 3 sold ÷ 1.5 days × 10 = 20. They make every product read Low.

## Risks, and what would prove this wrong

- **The steady pace is higher than 3.06 pods a day.** The 13 pods would then be gone before Thu 3 Dec (at the base
  they last until Fri 4 Dec). If so, order Batch 5 that day and consider the ₱8,000 top-up.
- **It is lower.** If the 13 pods are still on the shelf on 7 Dec, the pace is under 1.86 a day. Batch 4 then
  lasts about 9 days or more: delay Batch 5.
- **Devices.** If buyers ask for devices before 7 Dec, device demand is real: raise devices in Batch 5. If 4 or more of
  the 8 are still on the shelf after 14 days, stop ordering devices.
- **Delivery in 5 days.** Expect a top-up of about ₱2k on pick-up (P20 ₱3,694).
- **The supplier sells only 3 of a flavour** [A7]. Use the "only 3s" row (₱5,304).
- **Which pods fit the V5 device is unknown.** All 10 devices sold with a BLXCK pod, which suggests they fit. If only
  XBLACK MAX pods fit, move the line test into Batch 4.

## Next 30 / 60 / 90 days

- **30 days:**
  - Batch 4 today; Batch 5 about 4–5 Dec; then about weekly, each sized from what the fund pays on pick-up.
  - Record every order day and arrival day.
  - Read the line test (XBLACK MAX against BLXCK, ₱ a day per flavour on the shelf).
- **60 days (about 4 Jan, the first monthly review):**
  - Batch 7 sold out. Check the switch rule: 7 sold-out batches, 5 measured deliveries, 4 order-to-order gaps, and the
    pace within ±25%.
  - Decide between weekly and fortnightly from the fund's level.
- **90 days:** if the rule is met, move the Restock tab to pace × (delivery + rhythm) + spare, with the money check.

## Assumptions, open questions and sources

- **[A1]** Pod buyers who find the shelf empty come back on arrival. Evidence: the first bursts (118% and 234%). With
  half or none coming back, the order changes by 1 to 2 pieces.
- **[A2]** History weight k = 7 days, the adopted engine's. Tested at 3.5 and 14 days.
- **[A3]** Steady device demand leans on Batch 2's new-buyer flow (0.66 a day). Batch 1 had the opening.
- **[A4]** Device buyers, mostly new, don't wait. If they did: 20 pods + 10 devices.
- **[A5]** Delivery 5–7–10 days (triangular) for the money, and 7 ± 1.75 days for spare stock. Collections are drawn
  from the shop's own 34 paid-in-full credit sales.
- **[A6]** Fees ₱174 an order + ₱2.25 a piece, a straight line through the three batches.
- **[A7]** The supplier sells any number of a flavour. Unconfirmed: every batch so far came as 3 a flavour.
- **[A8]** Cost of money 3% a month (MEMORY's WACC assumption).
- **Open:**
  - The supplier's terms (pick-up payment, smallest order, by the piece, XBLACK MAX).
  - Which pods fit the V5 device.
  - Will the owners top up?
- **Sources:**
  - The shop's live records at 30 Nov 17:28:58 and 17:36:50 Manila (`finance_report('2026-10-01', '2026-11-30')`,
    `sales_pace(28)`, products, sales, payments, stock movements, batches, supplier payments, the reserve, and a buyer
    number per sale), embedded in the script.
  - The money method is the cash branch's simulator, as re-run in `analysis/batch4-odds.py`.
  - Line evidence is from `analysis/products-pricing-mix.md`.
  - This is planning arithmetic, not accounting or financial advice.
