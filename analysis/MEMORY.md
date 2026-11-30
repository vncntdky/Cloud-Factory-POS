# Memory: Cloud Factory engagement

Last updated: 30 Nov 2026 (Batch 4's money odds re-run on the current records; the scorecard's final rules D1 to D8).
Keep this file short. No personal data: buyers and staff are never named here.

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
   reserve. *Re-run 30 Nov 08:24 on the current records (`batch4-odds.md`):* at the adopted ₱5,664, paying at order is
   ₱3,914 short today (the fund holds ₱1,750), a fact rather than a chance. On pick-up the fund is short in 26.5% of
   trials (median top-up ₱960). Had the payout been held, it would hold ₱5,982 and pay the order today. *Was:* 98.4%,
   7.2% and 0.1% (27 Nov), and 100%, 17% and 2% at the rejected ₱6,224 (26 Nov).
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
  - The 26 Nov stretch's figures (5.8 days late, ₱2,070 by 2 Dec) used placeholder dates: superseded 29 Nov, below.
- **Open questions for the owner:** when was Batch 2 ordered? Could the supplier have taken the Batch 3 order on
  19 Nov? *(29 Nov: the Batch 3 half is answered, below. 30 Nov: Batch 2's order day is left unknown, by the owner.)*
- **Scorecard approved (30 Nov):** the owner confirmed the live scorecard's figures and causes ("That's correct").
  Round-3 fixes (D1–D8, ended_by, lines rate cut, no-sales wording) were published the same day.
- **Known limits:** the money test uses the order as placed (a bigger order waits longer for money); typing times
  set the minute boundaries. The 7-day delivery was a guess until Batch 3 measured 7 days (29 Nov).
- **Corrected by the math check:** pick-up terms alone wouldn't have saved the plan's 12–14 Nov date on its own
  5-day delivery. The first scorecard SQL had seven edge-case defects; the final rules fix them.
- **29 Nov, Batch 3's real dates:** ordered Sat 21 Nov (its time isn't recorded, so it counts from noon), and the
  ₱7,214 paid from the company fund on pick-up, Sat 28 Nov. "25 Nov" was a placeholder for both. It arrived 28 Nov
  18:45: the first measured delivery, 7 days by dates. The scorecard's usual delivery is 7.0 days, no longer a guess.
- **29 Nov afternoon, the rules settled** (a morning version of A was dropped):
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
- **29 Nov, no longer true:** 5.8 days late, money enough from 19 Nov 12:11, ₱2,070 by 2 Dec, 55 minutes waiting for
  money, "Batch 3 went in on 25 Nov". At 27 Nov 12:04 on the corrected records: headline ₱1,449, ordered late ₱366.
  `empty-shelf-causes.py` and its metrics stay a 27 Nov snapshot.
- **29 Nov, still holds:** the two named numbers.
- **30 Nov 08:24, Batch 4's money** (`batch4-odds.md`, `.py`: the cash branch's simulator from today's records).
  - Batch 3 sold 27 of 40 in 1.6 days, 93% on credit; 13 pods left, devices sold out. The reorder point passed on
    29 Nov 09:50; no Batch 4 order yet.
  - Fund ₱1,750; buyers owe ₱9,950 (₱8,590 of it from 29–30 Nov); owed to suppliers ₱0; the owners' reserve ₱8,000.
    Pace 3.04 a day with stock, ₱159.35 a piece, so an empty day is ₱485 (₱858 at the full-shelf pace).
  - At order: ₱3,914 short today. On pick-up: 26.5% (22% to 28% across conventions). Payout held: 0%.
  - Collections decide it: ₱4,062 must come in by about 7 Dec (41% of what buyers owe). Twice as fast: 0%; 1.5
    times slower: 89%. A 5-day delivery: 83%. An ₱8,000 order on pick-up: 71%.
  - Pick-up got worse than the 7.2% because fast credit sales brought the order point forward, ahead of their money.
- **30 Nov, final rules D1 to D8 (the main session's decisions; tests must pass, no results recorded here):**
  - D1, payment step 0: dated the order day and entered with the order counts at the order. D2, rule B exact: a
    group no batch restock ended gets the earliest batch on the way at its end, else none (RB-1 to RB-3). No live
    change for either.
  - D3: company due leaves out every owner or investment payment entered by the run. D4, rule C: profit a piece over
    the same business days' pieces (87 pieces, ₱159.35 at real now either way). D5: on-the-way cost from the order
    lines as they are now. D6: `run_at`, `due_at`, `counted_from_time_known` fields. D8: titles need 3 flavour-days.
  - D7 is an app item (open question 8).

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
   2.0 days could be the supplier's, not 5.8. *(30 Nov, closed: the owner left Batch 2's order day unknown. 6–9 Nov
   stays "No order day recorded"; the scorecard's "up to" figure is the what-if. Don't ask again.)*
8. *(30 Nov, D7, for the app.)* After "Put back on the way" and Arrived again, or an edited received or order day, a
   pick-up or at-order payment keeps the old day and can read as paid ahead. Should Arrived (again) and the date
   edits offer to move company payments dated the old day? Plus one SOP line: "If you paid on pick-up, check the
   payment's day after you change the batch's dates." No scorecard rule change; not built.
9. *(30 Nov.)* Batch 4: will the supplier take payment on pick-up, and will the owners top up ₱3,914 if not?

## Files

- `analysis/baseline.md` and `baseline.py`: the fact base.
- `analysis/stock-and-ordering.*`, `cash-and-capital.*`, `credit-and-collections.*`, `products-pricing-mix.*`: the four
  branch studies.
- `analysis/strategy-review.md`, `strategy-review.py`, `strategy-review_metrics.json`: the synthesis, build list and
  Planning page.
- `analysis/empty-shelf-causes.md`, `.py`, `_metrics.json`: the empty-shelf cost by cause, corrected 27 Nov, with the
  scorecard's final rules. Its first section brings it to Batch 3's real dates (29 Nov); the `.py` and metrics are the
  27 Nov snapshot. `empty-shelf-causes-check.*` is its math check; `empty-shelf-causes-review.md` its review. The
  final rules took decisions D1 to D8 on 30 Nov.
- `analysis/batch4-odds.md`, `.py`, `_metrics.json`: Batch 4's money odds on the records of 30 Nov 08:24 (data
  embedded, checked against Finance).
