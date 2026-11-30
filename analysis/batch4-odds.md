# Batch 4: will the company fund have the money? (re-run 30 Nov)

As of **Monday 30 Nov 2026, 08:24:29 Manila**, on the shop's live records, read-only, as the owner (one statement inside
begin … rollback). Nothing new had been entered by 10:46 (re-checked read-only; the fund and what buyers owe
unchanged). It replaces the 26–27 Nov odds (98.4% short when paying at order, 7.2% on pick-up, 0.1% had the
payout been held), which were worked out before Batch 3 came.

Every number below comes from `analysis/batch4-odds.py`:

- `python3 analysis/batch4-odds.py` runs offline in about 20 seconds, with numpy and pandas only. It writes
  `analysis/batch4-odds_metrics.json`.
- The data is embedded in the script. It checks itself against Finance's own report: completed sales, net sales, money
  collected, what buyers owe, the company fund and what the fund paid suppliers all agree (6 of 6).
- I wrote a new script rather than re-running `math-check.py`. The old simulator starts on 26 Nov with Batch 3 still to
  come, so it can't start from today. The new script keeps the cash branch's method and changes only the starting
  point (the table under [Method](#method)).
- No buyer names: Finance's list of balances carries names, so it isn't copied. The balances are worked out again from
  the sales and payments.

## Bottom line

- **Paying Batch 4 at order is no longer a chance. It is ₱3,914 short today.** The fund holds ₱1,750 against the
  adopted ₱5,664 order. *(Was 98.4%.)* Without an owner top-up, the money comes in about 6.6 days later (median). That
  delays the batch by the same days and costs about (₱2,953) to (₱5,223) of profit.
- **On pick-up, the fund is short in 26.5% of trials: about 1 in 4.** When short, the median top-up is ₱960. *(Was
  7.2%.)* If the delivery takes exactly the measured 7 days, it is 21.4%.
- **Had the 25 Nov payout (₱4,232) been held, the fund would hold ₱5,982 now.** That pays the order today, at order,
  with ₱318 to spare: 0%. *(Was 0.1%.)*
- **Why pick-up got worse.** Batch 3 sold 27 of its 40 pieces in 1.6 days, 93% of it on credit. So the reorder point
  came 15 hours after it arrived (29 Nov 09:50), long before the money for those sales comes in (median 9 days). The old
  run let Batch 3 sell like Batches 1 and 2, so the order came days later, with more money in.
- **What decides it is collections.** By the usual 7-day pick-up (about 7 Dec), ₱4,062 more must come in: **41% of the
  ₱9,950 buyers owe now.** Collected twice as fast as usual: 0% short. 1.5 times slower: 89%.

**Decision needed (owner):** order Batch 4 now, because the reorder point has passed, 13 pods are left, and the devices
are sold out. Then choose one of these:

1. Ask the supplier for payment on pick-up, and chase the ₱8,590 of credit from 29–30 Nov. This is the cheapest route.
2. Pay at order, with ₱3,914 of owner money. It counts as owner capital.
3. Wait for collections. Each extra day the shelf is empty costs about (₱485) of profit.

## Method

The cash branch's Monte Carlo (`analysis/cash-and-capital.py` §7): 10,000 trials, the same seed. Each trial plays the
fund forward from now and asks whether it holds the order's cost when the supplier must be paid. "Short" means it
holds less.

| Step | 26–27 Nov run | 30 Nov run |
|---|---|---|
| Starting fund | ₱340, after Batch 3 was paid at order on 25 Nov (the placeholder records) | **₱1,750**, Finance's cash. Batch 3's ₱7,214 left on pick-up, 28 Nov 18:45 |
| Batch 3 | Still to come, in 5–7–10 days, then selling like Batch 1 or 2 | **In** on 28 Nov 18:45. 27 of 40 sold, 13 pods on the shelf, devices sold out |
| When Batch 4 is ordered | When the 18th of Batch 3's 40 pieces sold (reorder point 22.5) | That moment was **29 Nov 09:50:22**. No order yet, so **now** |
| Paid at order | At the order moment | Now |
| Paid on pick-up | Order + delivery, triangular 5–7–10 days | The same. Batch 3's delivery measured 7 days, the mode |
| What buyers owe | Each balance comes in on a day drawn from the shop's collection times, at least its age | The same, on 35 collection times. A balance can still come in later today |
| New sales | Batch 3's 40 pieces | The 13 pods left, at the usual pace × a random factor (lognormal, σ 0.35) per trial, on credit at the shop's share |
| Running costs | ₱716 a month | ₱634 a month (₱740 over 35 days) |
| Order cost | ₱5,664 (adopted) | ₱5,664 (adopted) |

A credit sale's money counts at the end of the day it comes in. Cash sales count when they are rung up.

## Inputs, at 30 Nov 08:24:29

| Input | Value | From |
|---|---|---|
| Company fund | ₱1,750 | Finance's cash; checked against sales, payments, expenses and the payout |
| Owed to suppliers; tax rate | ₱0; 0% | Finance |
| Reserve the owners set for the next order | ₱8,000 (29 Nov 09:06) | It is a decision, not money: the fund holds ₱1,750 |
| Owed by buyers | ₱9,950 on 17 sales: ₱8,590 from 29–30 Nov, ₱340 five days old, ₱680 eight days, ₱340 twenty days | Sales less payments |
| Since Batch 3 came | Sales ₱9,280, of which ₱690 cash; buyers paid ₱720 | Sales and payments |
| Credit share | 79.5% of sales to date; 92.6% since Batch 3 came | Sales |
| Collection time | Median 9 days (P25 7, P75 10), 34 credit sales paid in full, plus the 20-day balance at its age. 34% come in within 7 days | Payments |
| Usual pace with stock | 3.04 pieces a day (87 pieces in 28.59 days with stock); pods only 2.69; Batch 3's pods so far 10.8 a day | Stock movements, to the minute, as the scorecard does it |
| Profit a piece | ₱159.35 (Finance's landed gross profit ÷ 87 pieces) | `finance_report` |
| An empty day costs | ₱485 at the usual pace, ₱858 at the full-shelf pace (5.38 a day) | Pace × profit a piece |
| Usual delivery | 7.0 days, measured once (Batch 3, 21 to 28 Nov) | Batch dates |

## Results (₱5,664, ordered now)

| Paid | Short | Median top-up when short | Fund when paid, P5 / P50 / P95 | Profit lost by waiting |
|---|---|---|---|---|
| At order (now) | **100%**, a fact | ₱3,914 | ₱1,750 | (₱2,953) to (₱5,223) |
| On pick-up | **26.5%** | ₱960 | ₱4,026 / ₱6,708 / ₱10,473 | (₱94) to (₱166) |
| Payout held, at order | **0%** | none | ₱5,982 | ₱0 |
| Payout held, on pick-up | **0%** | none | ₱8,258 / ₱10,940 / ₱14,705 | ₱0 |

Profit lost by waiting: the extra empty days while the fund waits for the money, at the usual pace (low) and at the
full-shelf pace (high). It is an average over all trials.

## Sensitivity

**Pace of the 13 pods left × collection speed** (on pick-up, ₱5,664, 3,000 trials each):

| Pace of the pods left | Collected twice as fast | As recorded | 1.5 times slower | Twice as slow |
|---|---|---|---|---|
| None sold | 0% | 53% | 99% | 100% |
| Half the usual, 1.5 a day | 0% | 32% | 92% | 99% |
| Usual, 3.0 a day | 0% | 25% | 89% | 98% |
| Batch 3 so far, 10.8 a day | 0% | 20% | 88% | 98% |

- **Collections move the answer most.** Pace matters less: 13 pods are ₱4,420 at most, and four in five are sold on
  credit.
- The grid's "as recorded, usual pace" cell (25%) differs from the main 26.5% only through its smaller run and its
  own random numbers.

**One driver at a time** (on pick-up unless stated, 3,000 trials each):

| Change | Short | Median top-up when short |
|---|---|---|
| Base | 25% | ₱969 |
| Credit share 93% (Batch 3 so far) | 35% | ₱986 |
| Credit share 50% | 7% | ₱636 |
| Delivery 5 days | 83% | ₱1,290 |
| Delivery 7 days (measured) | 21% | ₱652 |
| Delivery 10 days | 0% | none |
| Order ₱7,214 (a repeat of Batch 3) | 60% | ₱1,495 |
| Order ₱8,000 (the reserve set on 29 Nov) | 71% | ₱1,951 |
| Order ₱8,000, payout held | 3% | ₱115 |
| Pay at order, but order in 3 days | 99% | ₱2,277 |
| Pay at order, but order in 7 days | 21% | ₱652 |
| Pay at order now, ₱8,000 | 100% | ₱6,250 |

- **A fast delivery is the risk on pick-up terms.** At 5 days the bill comes before most of the 29 Nov credit is in.
- **Waiting a week to order, so as to pay at order, gives about the same odds as pick-up now** (21% against 21%
  at 7 days), but the batch comes a week later. Pick-up terms are better.
- **Conventions:**
  - A balance counted only from the day after its age, as the cash branch did: 27.9%.
  - Buyers' money counted at 19:00 rather than at the end of the day: 22.2%.
  - So the answer is 22% to 28%: about 1 in 4.

## What changed since 27 Nov

| | 26–27 Nov run | 30 Nov run |
|---|---|---|
| Pay at order | 98.4% short, median top-up ₱2,050 | 100% (₱3,914 short today) |
| Pay on pick-up | 7.2% short, median top-up ₱529 | 26.5% short, median top-up ₱960 |
| Payout held, pay at order | 0.1% | 0% (₱318 to spare) |

The direction holds: the 25 Nov payout is why Batch 4's money is short, and pick-up terms are the cheaper fix. What
changed is the size. Batch 3 sold so fast on credit that the order point now comes before its money. Selling fast on
credit pulls the bill forward and leaves the money behind.

## Limits

- **Buyers are drawn independently.** If they pay together (paydays, friends), both tails are wider than shown.
- **One delivery has been measured.** The 5–7–10 spread is the cash branch's assumption around it.
- **The reorder point (22.5 pieces) was set for the old pace.** At Batch 3's pace, the shelf was below it within a
  day. Re-deriving it is the planning engine's job, not done here.
- **The order is for pods.** Devices sold out. A different mix changes the cost, which the ₱7,214 and ₱8,000 rows
  cover.
- **No owner top-up is assumed unless stated.** Owner money paid to the supplier counts as owner capital and is never
  tested against the fund.
- This is planning arithmetic, not accounting or financial advice.

**Sources.** The shop's live records at 30 Nov 08:24:29 Manila (`finance_report('2026-10-01', '2026-11-30')`, sales,
payments, stock movements, batches, supplier payments, expenses, the payout and the reserve), embedded in
`analysis/batch4-odds.py`. The method is the cash branch's simulator (`analysis/cash-and-capital.py` §7). The old odds
are from `analysis/empty-shelf-causes-check.py` §13, re-run on 30 Nov with the same output.
