# Memory: Cloud Factory engagement

Last updated: 29 Nov 2026 (Batch 3's real dates in the empty-shelf cost by cause). Keep this file short. No personal
data: buyers and staff are never named here.

## Company profile

- **What:** a small vape shop in the Philippines (Manila time, pesos). Opened 27 Oct 2026.
- **Who runs it:** an owner and a manager, who split profit 2 : 1, plus staff at the till.
- **Model:**
  - One supplier delivers a batch of 30 to 40 pieces: one line of 10 flavours × 3 each, plus 10 devices in Batch 3.
  - Everything sells at list price.
  - 73% of sales are on credit ("Not paid yet"), collected in a median of 9 days.
  - Batches 1 and 2 were paid on arrival (Batch 1 with the owner's money). Batch 3 was too: ordered 21 Nov, paid in
    full on pick-up 28 Nov (corrected 29 Nov; "paid at order on 25 Nov" was a placeholder).
- **Lines** (price / cost):
  - XBLACK MAX pods ₱320 / ₱160
  - Black TEO ₱340 / ₱165
  - BLXCK Signature ₱340 / ₱165
  - XBLACK device ₱350 / ₱200
- **Systems:** the shop's own POS app (Next.js + Supabase; every rule enforced in Postgres). The owner uses it daily
  on a phone.

## Baseline metrics (27 Oct to 26 Nov 2026; data as of 26 Nov 18:59, unchanged at 20:16 Manila)

| Metric | Value |
|---|---|
| Net sales | ₱19,800 (60 pieces, ₱330 average, ₱0 discounts) |
| Gross margin | 48.3% at landed cost (₱159.45 a piece); 50.8% at unit cost |
| Net margin | 44.6% (₱8,827). Overstated: no rent, pay or owner time recorded; tax rate 0% |
| Running costs ("burn") | ₱716 a month recorded |
| Balance | Cash ₱340, receivables ₱2,080, stock on the way ₱7,214 (Batch 3), inventory ₱0. On the corrected records (29 Nov): cash ₱7,554, with ₱7,214 owed to the supplier |
| Owner capital / distributions | ₱5,039 / ₱4,232 (25 Nov) |
| Safe to distribute | ₱340 |
| Pace | 2.22 pieces a day with stock; 3.61 with 7–10 flavours on the shelf. Shop fully empty 3.38 of 31 days |
| Cash conversion cycle | 10.6 days (DSO 6.2 + DIO 4.4); 17.6 when the supplier is paid at order |
| Return on money tied up | 150% per 31 days on ₱5,884 (44.6% margin × 3.37 turnover) |
| Cost of money (WACC assumption) | 3% a month, the BSP card-rate ceiling, as the owners' opportunity cost. 1% to 20% tested; the conclusion holds |
| Value of an empty shop-day | ₱354 (average pace) to ₱576 (full shelf) of gross profit |
| Collections | Late after 11 days, Very late after 18 (31 paid in full); expected bad debt ₱58 |

## Key findings (26 Nov)

1. **Empty shelves limit profit.** Ordering on a reorder-point date in whatever size the cash buys lifts gross profit
   from about ₱6.7k to ₱10.7k–11.1k a month (+₱4.0k–4.5k; +₱3.2k–4.7k in every test).
2. **The 25 Nov payout emptied the fund.** It took 100% of Safe to distribute 14 minutes after Batch 3 used up the
   reserve. Batch 4 falls short in 100% of trials (median owner top-up ₱2,598), against 2% had the payout been held and
   17% on pick-up terms. These are at the rejected ₱6,224; at the adopted ₱5,664 they are 98.4%, 0.1% and 7.2% (27 Nov
   below).
3. **Credit costs timing, not bad debt.** It costs about ₱1,588 of profit on Batch 4 when the supplier is paid at
   order, against ₱58 of expected bad debt.
4. **Line test.** XBLACK MAX earned ₱88 a day per flavour on the shelf, against ₱50 for Black TEO. Unproven: it was
   the opening batch and ₱20 cheaper.
5. **Price is a weak lever.** 1% on price is about ₱192 a month. Pass-through matters: −₱479 a month per 5% cost rise
   not passed on.

## Key decisions and why

**Recommended 26 Nov, waiting for the owner:**

- **Build the planning engine as design v2 (top-down) with 15 changes.** v1 suggested 497 pieces. The adopted engine
  says: Order by about 7 Dec (5 Dec for pods only), next order about 33 pieces ≈ ₱5,660, the cash buys about 14.
- **Order rhythm from recorded order days, kept to 7–30 days.** Estimating old order days gave an 18-day rhythm. That
  bakes in the late Batch 3 order and makes orders larger than the shop really buys.
- **Delivery time blended with the 7-day guess as one pretend order.** One odd first delivery shouldn't swing the
  date; each day of error costs about ₱354 a cycle.
- **Collections learned from sales paid in full only.** v2 let stuck balances set their own bar, so they could never
  become Very late.
- **The payout suggestion holds the next order** (the part unpaid sales won't cover) plus a month of running costs.
  v2's rule would still have pre-filled ₱3,492 on 25 Nov; this one gives ₱0.
- **Size the next-order estimate from the reorder point.** Don't scale it by a historical company-paid share: Batch 1
  was owner-paid at start-up.
- **No spare stock by flavour class.** It has no economic basis at this volume, and classes are unstable at 3 pieces a
  flavour.
- **The profit bridge and Dashboard fixes go in release 2,** before the first monthly review (first week of January).

**Already decided by the owner** (from `docs/HISTORY.md`):

- Profit split 2 : 1.
- The inventory reserve is set by the owners.
- Owner capital is never paid back.
- Batch 1 was owner-paid.
- Tax rate set to 0% on 10 Nov, to be confirmed with an accountant.
- Stock is recorded at order, then Arrived.

## Empty-shelf cost by cause (27 Nov)

- **Question** (owner): should the opportunity cost count only the days with no stock on the shelf caused by poor
  restock planning?
- **Decision: two named numbers.** Yes for judging the ordering, no for the shop's cost. The owner sees it in the
  scorecard preview before anything is built in the app.
  - **Profit lost to empty shelves:** every hour with nothing on the shelf, whatever the cause, × the usual pace ×
    profit a piece (the scorecard's `lost_profit_low`, now the headline). Called "about", not "at least": some buyers
    wait for the next batch, and some may be lost. Thin shelves stay as "up to … if thin shelves lose sales too".
  - **Ordering on time would have saved:** only the hours an order placed on time would have saved, shown with its
    days. Its top end adds the hours with no order day.
  - One plain line per empty stretch says why. Each empty minute takes the first cause that applies: supplier slower
    than usual, waiting for money, no order day, ordered late. The rules are the last section of
    `empty-shelf-causes.md`.
- **November** (to 27 Nov 12:04 Manila): 4.09 days with nothing on the shelf, about ₱1,449 at ₱354 a day.
  - Ordering on time would have saved ₱352 (1.0 day). Up to ₱1,435 with the 3.06 days of 6–9 Nov (₱1,083), for
    which Batch 2 has no order day.
  - Waiting for money ₱14 (0.04 day: money buyers still owed, not a payout); supplier ₱0. Up to ₱8,275 if thin
    shelves lose sales too.
  - Empty again since 26 Nov 11:16. Batch 3 went in on 25 Nov, 5.8 days after the fund could pay for it (19 Nov
    12:11): about ₱2,070 by 2 Dec on the 7-day guess, ₱2,056 of it ordering late. It grows ₱14.75 an hour.
    *(Superseded 29 Nov, below.)*
- **Open questions for the owner:** when was Batch 2 ordered? Could the supplier have taken the Batch 3 order on
  19 Nov? *(29 Nov: the Batch 3 half is answered, below.)*
- **Known limits:**
  - the 7-day delivery is the starting guess, not measured yet (Batch 3's arrival is the first) *(29 Nov: measured,
    7 days)*;
  - the money test uses the order as placed, so a bigger order makes waiting for money longer;
  - typing times set the minute boundaries (the 25 seconds and 55 minutes of waiting for money).
- **Corrected by the math check:** pick-up terms alone wouldn't have saved the plan's 12–14 Nov date on its own
  5-day delivery (the fund was about ₱1,300 to ₱2,700 short on 17–18 Nov). The scorecard SQL first handed over had
  seven edge-case defects; the final rules fix them.
- **29 Nov, Batch 3's real dates:** ordered Sat 21 Nov (its time isn't recorded, so it counts from noon), and the
  ₱7,214 paid from the company fund on pick-up, Sat 28 Nov. "25 Nov" was a placeholder for both. It arrived 28 Nov
  18:45: the first measured delivery, 7 days by dates. The scorecard's usual delivery is 7.0 days, no longer a guess.
- **29 Nov, one rule changed, the payment moment:** a payment dated the arrival day counts at the arrival (when
  entered, if entered that day before it); otherwise when entered, if entered on its day; otherwise at the end of its
  day. So Batch 3 was paid on pick-up, not ahead. Batches 1 and 2 don't change. *(The exception was dropped that
  afternoon, below.)*
- **29 Nov afternoon, the rules settled:**
  - A, the payment moment, changed again. A payment dated the arrival day (its received day or its first restock's
    day) counts at the arrival, whenever it was entered: the Arrived form saves it a moment before the stock. One
    dated the order day and entered on another day counts at the order moment: an order entered late dates its
    payment on the order day. Otherwise when entered, if entered on its day; otherwise at the end of its day. Batches
    1, 2 and 3 don't change (checked live at 13:20).
  - B, a group ended by a void or a count takes the earliest batch on the way, as the SQL already did.
  - C, profit a piece comes from Finance by business day. So a replay inside a day with later sales gives approximate
    pesos; the days stay exact. Open for the app: work it out as of the moment.
- **29 Nov, November live at 11:41:33 Manila:** 5.37 days with nothing on the shelf, about ₱2,411 at ₱449 a day (the
  pace rose to about 2.8 pieces a day after 11 sales that morning).
  - Ordering on time would have saved about ₱911 (2.0 days). Up to ₱2,284 with the 3.06 days of 6–9 Nov (₱1,373),
    for which Batch 2 has no order day.
  - Supplier slower than usual ₱126 (0.28 day); waiting for money ₱0. Up to ₱13,636 if thin shelves lose sales too.
- **29 Nov, the 26–28 Nov stretch:** 26 Nov 11:16 to 28 Nov 18:45, 2.31 days, ₱1,038.
  - It had to be ordered by 19 Nov 11:16, so it went in 2.0 days late: ordered late ₱911 (2.03 days).
  - Then the supplier took 6¾ hours past the usual 7 days (₱126), only because the order counts from noon.
  - No waiting for money: paid on pick-up, and the fund held exactly the ₱7,214 bill when the shelf emptied.
- **29 Nov, no longer true:** 5.8 days late; money enough from 19 Nov 12:11; ₱2,070 by 2 Dec; 55 minutes of waiting
  for money on that stretch; the 3-day delivery the placeholder showed; "Batch 3 went in on 25 Nov". At 27 Nov 12:04
  on the corrected records the headline is still ₱1,449; ordered late ₱366, money ₱0, top end ₱1,448.
  `empty-shelf-causes.py` and its metrics are a 27 Nov snapshot, left as they were. The Batch 4 odds were not re-run.
- **29 Nov, still holds:** the two named numbers.

## Open questions

1. How many days does delivery really take? Batch 3's arrival is the first real figure. *(29 Nov: 7 days by dates,
   21 to 28 Nov; one delivery so far.)*
2. The supplier: smallest order, pay on pick-up, shipping per piece, XBLACK MAX still available, January excise.
3. Payout policy: soft or hard hold, monthly, and the maximum share of profit.
4. Rent, pay and owner time to record; the tax status and rate (accountant).
5. The credit rule (who, one open tab, Very late stops credit) and a write-off policy.
6. Line strategy (rotate or re-order the fastest), and devices (do they fit the pods? plan them on their own?).
7. Batch 2's order day, and whether the supplier could have taken the Batch 3 order on 19 Nov (empty-shelf entry).
   *Half answered 29 Nov:* Batch 3 was ordered on 21 Nov, not 25 Nov, and paid on arrival (28 Nov), so at most
   2.0 days could be the supplier's, not 5.8. Batch 2's order day is still open.

## Files

- `analysis/baseline.md` and `baseline.py`: the fact base.
- `analysis/stock-and-ordering.*`, `cash-and-capital.*`, `credit-and-collections.*`, `products-pricing-mix.*`: the four
  branch studies.
- `analysis/strategy-review.md`, `strategy-review.py`, `strategy-review_metrics.json`: the synthesis, build list and
  Planning page.
- `analysis/empty-shelf-causes.md`, `.py`, `_metrics.json`: the empty-shelf cost by cause, corrected 27 Nov, with the
  scorecard's final rules. Its first section brings it to Batch 3's real dates (29 Nov); the `.py` and metrics are the
  27 Nov snapshot. `empty-shelf-causes-check.*` is its math check; `empty-shelf-causes-review.md` its review.
