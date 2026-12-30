# What the 3 repos offer this shop, tested on its own data

25 Dec 2026, on the shop as it stood at 08:38 Manila. Every number comes from `methods.py` (all tests, 3 seconds) and
`methods.sql` (the keepers as plain SQL). My own code; only ideas were taken from the repos. No names.

## Bottom line

- **Show three things:** the day to order with its two chances, this batch against earlier batches, and the money
  likely in from buyers in 7 days.
- **Fix one number underneath:** the app's "4 times in 5" money figure came true only about 6 times in 10.
- **Leave out the rest.** The Kalman filter and the portfolio maths lose to, or tie with, what the app does already.

**The finding that matters:** the app says order Batch 6 by **Sun 3 Jan**. Ordered that day, the pods run out before
the batch comes about **1 time in 2** (47%). The safest day is **Tue 29 Dec**: 1 in 8 that the pods run out first, 1 in
12 that the fund is short on pick-up. That is worth ₱100 to ₱615 a batch, after ₱54 for paying 5 days earlier. It needs
the same cash as the ₱3,799.50 payout the app suggests today, so the payout should wait for the pick-up.

## Verdicts

| Question | Method (where from) | The app now | Tested on past days | Verdict |
|---|---|---|---|---|
| When does the shelf run out, and when to order? | First time a level is reached (cantaro86 6.1), with lumpy random sales (Grzelak 5) | One date, no spare, no chance | Error score "runs out within 7 days?": 0.162, against 0.250 for the date alone. Also better at 3 and 10 days, level at 5 | **Show** |
| Will the money be there, how bad can it get? | Simulation (Grzelak 9, quantstats), replaced by 3 exact runs: a slow, a usual and a fast week | Exact odds, but one speed for all buyers and sales | "4 in 5" figure reached 65% → **91%**; the 1-in-20 bad case happened 22% → **4%** (23 mornings) | **Behind the number**, and the 2nd chance on the order card |
| How much of what is owed comes in, and when? | The same 3 runs | Only used inside other numbers | 7 days ahead: "4 in 5" reached 59% → **92%**; average miss ₱1,146 → **₱952** (39 mornings) | **Show** |
| Is this week better, or luck? | Ranges and tests (cantaro86 1.2), the cone (pyfolio) | "% a day against the week before" | A weekly change under ±101% can be luck (month: ±49%). 6 of the 8 changes so far were under it. By batch day, the spread falls from 33% to 21% | **Show by batch**, drop the weekly % |
| How fast do we sell, is it changing? | Kalman filter, EWMA, AR(1) (cantaro86 5.1, 5.2) | This batch blended with 7 days of history | Its own best setting is "the pace does not move". Misses 11.2 pods a week, the app 7.5 | **Leave out** |
| The same | Burst, then tail (jumps, Grzelak 5) | One flat pace | Next 7 days: misses 5.0 pods against 7.5. Run-out day: off by 3.5 days against 2.6 | **Not yet:** test again when Batches 5 and 6 have sold out |
| How to split a batch across flavours? | Portfolio weights (cantaro86 7.1) | Split by speed, pulled to equal | Flavours differ no more than luck does (65% of the time luck gives as much). Fast in Batch 1 did not mean fast in Batch 4 | **Leave out** |
| Simulation at run time | Grzelak 9 | None | Same answer as the 3 exact runs, within 5 points | **Leave out** |

## The three to show

**1. Day to order Batch 6: Tue 29 Dec**

| Ordered on | Pods run out first | Fund short on pick-up | Together |
|---|---|---|---|
| Mon 28 Dec | 8% | 14% | 22% |
| **Tue 29 Dec** | **12%** | **9%** | **21%** |
| Wed 30 Dec | 18% | 4% | 22% |
| Sun 3 Jan (the app's order-by) | 47% | 0% | 47% |

- *Formula:* chance that at least 44 pods are wanted before the delivery (4.5, 6.5 or 9.5 days). Wanted = pace × days
  (2.76 a day), with the shop's real lumpiness (day-to-day swings 3.4 times what pure luck gives). Best day = the day
  when the two chances add up to least. 28 to 30 Dec are nearly equal.
- *Decision:* when to order, and holding the payout. By the app's own payout rule, the suggestion becomes **₱0** if the
  order goes in on 29 Dec, and ₱3,367 if on 3 Jan. Paying out ₱3,799.50 today lifts the chance of a short fund on
  29 Dec's order from 9% to 34%.
- *Devices run out sooner:* 8 left, about 3 Jan. The app's order-by looks at pods only.

**2. This batch against earlier ones: Usual**

- *Today:* Batch 5 has sold 6 pods in 1.7 days. Earlier batches by the same moment: 2 to 17.
- *Formula:* pods sold since the batch came, against the lowest and highest of the batches before at the same age.
  Reseller orders are left out.
- *Decision:* whether to act on a slow or fast start. Outside the range, look at price, flavours or credit. Inside it,
  do nothing.
- *Limit:* fair for about the first 7 days. After that the 30-pod batches were nearly empty.

**3. Money likely in from buyers by Thu 31 Dec: about ₱4,900**

- *Today:* of ₱9,850 owed, at least **₱2,700** 4 times in 5 (range ₱1,990 to ₱7,530). The app's own odds say ₱3,950.
- *Formula:* each open sale's chance to be paid by then, from how long paid sales took, added up exactly for slow,
  usual and fast payers (1.5, 1 and 0.75 times the usual days), then averaged.
- *Decision:* who to chase before the pick-up, and whether the order needs the owner's money.

## In Postgres

- Batch comparison 2 ms, money from buyers 10 to 27 ms. Order day about 0.4 to 0.6 s for five days' money odds, of
  which `batch_plan_at` is 0.13 s; show two days only and it falls to roughly half. No extensions, no Python.
- The money fix calls the app's `fund_odds` and `collection_odds_at` three times with the `scale` they already take.

## One page, from the tear sheets (pyfolio, quantstats)

A few key numbers first, then one line against its usual range, then the worst spells, then detail on other pages. Take
that order. Leave their ratios (Sharpe, drawdown): they rate investments, not a shop.

## How sure is this

- **Little data:** 59 days, 5 deliveries, 3 times sold out. The 7-day tests hold only 5 or 6 separate weeks.
- **The 47% may be too high.** The app's run-out date came 2.1 days too early on average. If sales slow after the first
  4 days, as they have so far, 3 Jan carries 18%, not 47%. 29 Dec is safe either way (12% or 5%).
- **The three speeds are my choice,** set once and not tuned. They lean cautious (92% where 80% was promised).
- **What would prove it wrong:** Batch 5 still has pods after about 17 Jan, or the "4 in 5" figure is missed more than
  1 time in 4 over the next 8 weeks.
- **Ask the owner:** does the supplier ship on 30 Dec to 1 Jan (holidays)? Is a short fund on pick-up covered by the
  owner, or does the batch wait?
