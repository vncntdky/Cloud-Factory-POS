# Opportunity cost and Risk: two owner pages, the per-batch plan and the scorecard in the app (30 Nov)

As of **Monday 30 Nov 2026, 18:45 Manila**. I read the live records as the owner, read-only, inside begin … rollback, at
18:25 and 18:45. Nothing was changed. Nothing has been entered since the last sale at 08:14:05, so the records embedded
in `batch4-order-size.py` (17:28:58) are still the shop's complete record. The approved scorecard's own queries were
run live for the Quarter, which covers everything since opening:

- `ops` v5 and `gaps` v2, from `analysis/scorecard/queries.json`;
- `owed`;
- `finance_report`, with only its numeric fields kept.

**Every number below comes from `analysis/risk-and-opportunity.py`.**

- `python3 analysis/risk-and-opportunity.py` runs offline in a few seconds with numpy and pandas. It writes
  `analysis/risk-and-opportunity_metrics.json`.
- It checks itself 60 ways, and all 60 agree. The checks cover Finance (sales, collections, owed, fund, cost of goods),
  every product's stock, the database's list of balances per buyer, and every figure of the live scorecard. That last
  set is reproduced by an independent re-implementation of the `ops` rules.
- **It uses no Monte Carlo.** Every probability is exact: a Poisson-binomial over what buyers owe, worked out by
  dynamic programming. So the app can compute the same numbers in Postgres.
- **No buyer names.** The live list of balances is amounts only, grouped inside the database.

The owner's decision of 30 Nov applies: plan one batch at a time until Batch 7 has sold out.

## Bottom line

1. **Opportunity cost page: what empty shelves cost, and why.**
   - Since opening, the shelf was empty for 5.37 days. That cost **about ₱2,565 of profit** (₱478 a day: 3.0 pieces a
     day × ₱159.35 a piece).
   - **Ordering on time would have saved ₱970** (2.03 days). Up to **₱2,430** if you add the 3.06 days when Batch 2 had
     no order day (₱1,461).
   - The supplier being slower than usual cost ₱135. Waiting for money cost ₱0.
   - If thin shelves lose sales too, the cost is up to ₱14,608.
   - This week: ₱0. Last week: ₱1,058.
2. **Risk page: what could go wrong next, in pesos.** Seven risks, ranked by expected loss, add up to about ₱2,992.
   - **The top risk is now:** Batch 4 is not ordered, and its order-by day passed on Sat 28 Nov. The 13 pods last until
     about the night of Fri 4 Dec (4.3 days). Ordered today, the shelf is empty for about 2.7 days, which is **₱1,305**.
     **Each further day of delay adds ₱478.**
   - **Money for Batch 4** (₱5,639).
     - The fund holds ₱1,750. **Paying at order is ₱3,889 short.**
     - Paying on pick-up, the fund is short **23.8% of the time** (exact). That is about ₱186 of expected profit lost to
       waiting.
     - With a 5-day delivery it is short 90% of the time. With collections 1.5 times slower, 92%.
   - **Credit.** Buyers owe ₱9,950, which is 13.9 days of sales.
     - ₱340 is **Very late** under the recommended rule (Late after 11 days, Very late after 18). The scorecard's
       current rule calls it Late (it uses 20 days).
     - 93% of the last week's sales were on credit.
3. **Per-batch plan in the app.** The SQL rule says **30 pieces, ₱5,472**: 22 BLXCK pods and 8 devices. The analysis
   said 31 pieces, ₱5,639.
   - The difference is one Mango pod and ₱167 (3%).
   - It comes entirely from the money estimate: the exact formula gives ₱5,508 against the simulator's ₱5,667, both at 4
     in 5 confidence.
   - Fed the simulator's collection times, the rule gives exactly 31 pieces and ₱5,639.
   - Order Batch 5 by about **Sat 5 Dec**.
4. **Scorecard in the app.** Keep its six sections as the Week / Month / Quarter report: bottom line, profit, shelf,
   collections, cash and payouts, products.
   - The scorecard shows only the headline peso figure for empty shelves and the top risk. Each links to its page, so no
     number is shown twice.
   - The README's five rule items, six page items and D7 go into the build.

**Decisions needed (owner):**

- Approve both pages: their metrics, thresholds and actions (below).
- Approve replacing the Restock tab's suggested order (383 pieces, ₱67,610 today) with the per-batch rule.
- Today:
  - record the Batch 4 order (30 or 31 pieces);
  - ask the supplier to accept payment on pick-up;
  - have the manager chase the ₱8,590 of 29–30 Nov credit from 6 Dec (day 7).

## Situation, complication, resolution

- **Situation.** The owner asked where the opportunity-cost and risk pages are.
  - The analysis exists: `empty-shelf-causes.md` and the approved scorecard for the cost; `batch4-odds`,
    `cash-and-capital` and `credit-and-collections` for the money risk.
  - None of it is in the app. The scorecard is a claude.ai preview.
- **Complication.**
  - The scorecard's rules are exact, but they live in two 30–37 kB read-only queries.
  - The money odds come from a 10,000-trial Monte Carlo that the database can't run.
  - The Restock tab still suggests 383 pieces.
- **Resolution.**
  - Build two owner pages from security-definer RPCs: the scorecard's rules, plus an exact SQL formula for the money
    odds.
  - Build a per-batch plan from the same RPCs, capped by the money.
  - Have the scorecard link to both pages.

## Issue tree (MECE by time and question)

- What should the owner see about lost and threatened profit?
  - ★ **Past: what did it cost? (Opportunity cost page)**
    - ★ Empty shelves, by cause: ordered late, supplier slower than usual, waiting for money, no order day.
    - Thin shelves: an upper bound only.
    - Other costs: money tied up in what buyers owe and in stock, and a payout made before the next order was covered.
  - ★ **Future: what could go wrong? (Risk page)**
    - ★ Stock: the shelf empties before the next batch.
    - ★ Money: the fund can't pay the next batch.
    - Credit: late payment, bad debt, concentration.
    - Payout: money taken that the next order needs.
    - Supplier and line concentration.
    - Tax, a compliance item.
  - ★ **Action: what to order, and when? (Restock → Next batch).** Size, money cap, flavours, next order-by day, and
    when to switch plans.
  - **Period performance (Reports: the scorecard):** profit, shelf, collections, cash, products. It links to the cost
    and risk pages.
- **Left out on purpose:**
  - price and mix (the products study: about ₱192 a month per 1% of price);
  - rent and pay (not recorded);
  - cash-register differences (₱0 count differences).

---

## Page 1: Opportunity cost ("What empty shelves cost, and why")

**Who sees it:** owner and manager, like Finance.

**Period control:** Week | Month | Quarter, This or Last, the same as the scorecard (`p_period`, `p_back`).

**RPC:** `opportunity_report(p_period text, p_back int) returns jsonb`.

- It is security definer, and checks `is_manager()`.
- Its body is the approved `ops` v5 and `gaps` v2 SQL, unchanged except for the five carried rules (below).

### Section A: the headline and the causes

| # | Metric (as on the page) | Plain definition | Formula / SQL sketch | Source | Amber / red | Owner action | Live, Quarter (= since opening; November is the same, since October had no empty time) |
|---|---|---|---|---|---|---|---|
| A1 | **Profit lost to empty shelves, about** | Every hour with nothing on the shelf × the usual pace × profit a piece | `round(empty_t × open_rate × gp_per_pc)`. `open_rate` = pieces sold in [rs, re) ÷ days in [rs, re) with ≥ 1 flavour on the shelf, where rs = greatest(e − 89, first day) and re = least(e + 1, now()). `gp_per_pc` = `finance_report(rs, e)` (Δnet − Δcogs) ÷ pieces on the same business days | `stock_movements` (the shelf by the clock), `sales`, `sale_items`, `finance_report` | Green ₱0. Amber when under 1 empty day a week (empty days < period days ÷ 7). Red at 1 empty day a week or more | Read the causes below and fix the largest | **₱2,565** (5.37 days × 3.00 a day × ₱159.35 = ₱478 a day). **Red** (1.07 empty days a week) |
| A2 | **Ordering on time would have saved** | The empty hours that an order placed by the order-by day would have avoided | `plan_saved_low` = Ordered late days × `open_rate` × `gp_per_pc`. Top end `plan_saved_high` adds the No order day part | `gaps` causes, `stock_batches.ordered_on`, `batch_payments` | Green ₱0. Red above ₱0 (more than 0.05 day, about an hour) | Order by the Order-by day (Risk page D2) | **₱970** (2.03 days); top end **₱2,430**. **Red** |
| A3 | Ordered late | Part of A1: an order placed by τ = t − usual delivery would have had stock on the shelf | First cause that applies, per minute (the Final rules in `empty-shelf-causes.md`) | as A2 | Red above ₱0 | as A2 | ₱970, 2.03 days (Batch 3, 26–28 Nov) |
| A4 | Supplier slower than usual | Part of A1: an order was in on time but hadn't arrived | as A3 | `stock_batches`, arrival = first restock | Amber at 0.5 day or more in a stretch. Red at 2 days or more, or a batch now past its due day by 2 days | Message the supplier. Record the time of each order | ₱135, 0.28 days. Green: Batch 3 came 6¾ hours after 28 Nov 12:00, because an order with no time recorded counts from noon |
| A5 | Waiting for money | Part of A1: the fund couldn't pay what was due when it was due | as A3 (the money test) | `batch_payments`, the fund (sales, payments, expenses, payouts) | Red above ₱0 | Hold payouts, ask for pick-up terms, size the order to the fund (Page 3) | ₱0. Green |
| A6 | No order day | Part of A1: the batch has no order day, so ordering late and a slow supplier can't be told apart | as A3 | `stock_batches.ordered_on` is null | Amber above ₱0 (a data gap) | Record every order on the order form with its day | ₱1,461, 3.06 days (Batch 2, 6–9 Nov). Amber. The owner left it unknown (closed) |
| A7 | Up to … if thin shelves lose sales too | Upper bound: time with less than 70% of a full shelf, at the full-shelf pace, less what sold | `greatest(short_t × full_rate − short_pcs, empty_t × open_rate) × gp_per_pc`. A hint line, no colour | as A1 | No colour: it is not decision-grade | Order earlier: thin days come before empty days | ₱14,608 (November alone ₱14,298) |
| A8 | Ordering only at sell-out costs | A yardstick: one delivery's worth of empty days | `lead_days × open_rate × gp_per_pc` | `stock_batches` (measured deliveries, blended with the 7-day guess) | No colour | Order on the Order-by day, not at sell-out | ₱3,343 a batch (7.0 days, measured once) |

### Section B: one plain line per empty stretch

From `gaps`. A cause under 0.05 day is left out of the sentence but counted in the totals.

| Started | Ended | Batch | Days | ₱ | Why (the page's sentence) |
|---|---|---|---|---|---|
| Fri 6 Nov 18:31 | Mon 9 Nov 19:55 | 2 | 3.06 | ₱1,461 | No order day recorded, so ordering late and delivery time can't be told apart (usual delivery 7 days, a guess) |
| Thu 26 Nov 11:16 | Sat 28 Nov 18:45 | 3 | 2.31 | ₱1,104 | Ordered late, 2.0 days (it had to be ordered by 19 Nov 11:16): ₱970. Then the supplier was slower than usual, 0.3 days: ₱135. That second part only appears because the order counts from noon on Sat 21 Nov (its time isn't recorded) |

### Section C: by week, month and quarter

Each period uses its own usual pace and profit a piece, from the 90 days to its last day, as the scorecard does. So
the weeks don't add up to the quarter: ₱2,399 against ₱2,565.

| Period | Pace (a day) | ₱ a piece | An empty day | Empty days | About | Ordered late | No order day | Supplier | Money | Saved, top end | Up to |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Quarter (1 Oct to 30 Nov)** | 3.00 | 159.35 | ₱478 | 5.37 | **₱2,565** | ₱970 | ₱1,461 | ₱135 | ₱0 | ₱2,430 | ₱14,608 |
| Month, November | 3.00 | 159.35 | ₱478 | 5.37 | ₱2,565 | ₱970 | ₱1,461 | ₱135 | ₱0 | ₱2,430 | ₱14,298 |
| Month, October (27–31) | 5.20 | 152.0 | ₱791 | 0 | ₱0 | | | | | | ₱494 |
| Week of 26 Oct | 4.27 | 152.0 | ₱650 | 0 | ₱0 | | | | | | ₱1,391 |
| Week of 2 Nov | 2.89 | 152.0 | ₱439 | 2.23 | ₱978 | ₱0 | ₱978 | ₱0 | ₱0 | ₱978 | ₱5,372 |
| Week of 9 Nov | 2.78 | 157.2 | ₱437 | 0.83 | ₱363 | ₱0 | ₱363 | ₱0 | ₱0 | ₱363 | ₱496 |
| Week of 16 Nov | 2.46 | 159.2 | ₱392 | 0 | ₱0 | | | | | | ₱1,869 |
| Week of 23 Nov | 2.87 | 159.6 | ₱458 | 2.31 | ₱1,058 | ₱929 | ₱0 | ₱129 | ₱0 | ₱929 | ₱4,319 |
| Week of 30 Nov (today) | 3.00 | 159.35 | ₱478 | 0 | ₱0 | | | | | | ₱0 |

The weekly ₱929 and ₱129 differ from the Quarter's ₱970 and ₱135 only because the week's pace and profit a piece run to
29 Nov, before the sales of 30 Nov.

### Section D: other opportunity costs (one line each, only where the data supports it)

| # | Line | Formula / SQL sketch | Source | Amber / red | Action | Live |
|---|---|---|---|---|---|---|
| D1 | **A payout made before the next order was covered** | `least(latest release, greatest(0, next batch cost − finance_now.cash))`, shown only while no supplier payment has followed the release | `fund_releases`, `finance_now()`, the Page 3 plan | Red above ₱0 | Set the reserve for the next order before any payout | **₱3,889** of the ₱4,232 paid out on 25 Nov. Kept, the fund would hold ₱5,982 now and could pay Batch 4 at order. **Red** |
| D2 | Money tied up in what buyers owe | Average of the receivables at each day's end over the last 30 days × 3% a month (the owners' cost of money [A1]) | `sales` (Not paid yet) − `sale_payments` by business day | Info only | Chase from the Late day (the Risk page) | ₱123 a month on ₱4,095 average (₱298 a month at today's ₱9,950) |
| D3 | Money tied up in stock | Inventory at landed cost × 3% a month | `finance_report` end.inventory | Info only | | ₱67 a month on ₱2,231 |

I left one line out on purpose: **the profit lost so far to credit timing.** It is already measured: it is A5, ₱0. The
forward-looking cost of credit timing belongs on the Risk page (B4 and R2), so no cost is shown on both pages.

### Carried into the build (the scorecard README's status of 30 Nov)

None of these changes today's numbers: the live run matches the analysis.

1. **Step 0 only for a batch entered before it came.** Add `and (a.at is null or a.at > b.created_at)`, so that a
   Receive-form or back-filled payment can't read as paid ahead.
2. **Only a batch's arrival (its first restock) ends a stretch with that batch**, not a top-up restock.
3. **Profit a piece counts completed sales only.**
4. **`due_at` is empty only when there is no batch or no delivery-clock start.**
5. **The "nothing on order" money yardstick** is the latest company-paid batch booked by the stretch's end.
6. **Page items:**
   - Put the supplier sentence after "Ordered late", in the same paragraph.
   - Say "the shelf is empty now" at the top when it is.
   - Explain why a line with under 3 flavour-days isn't ranked.
   - The definition of "owed" counts open sales too.
   - "197% less" should read as a loss.
   - Replayed peso figures need `finance_report` with an as-of day.
7. **D7.** After "Put back on the way" or a date edit, offer to move the payments dated the old day. Add one SOP line:
   "If you paid on pick-up, check the payment's day after you change the batch's dates."

---

## Page 2: Risk ("What could go wrong next, in pesos, and what to do")

**Who sees it:** owner and manager.

**Timing:** live, as of now. It has no period control.

**RPCs:**

- `risk_report() returns jsonb`: security definer, `is_manager()`.
- `collection_odds(p_day int)`: plpgsql, exact; spec below.
- `review_risk(p_id text, p_likelihood_pct int, p_note text)`: owner only. It writes `risk_reviews` (id, likelihood,
  note, reviewed_by, reviewed_at). Likelihoods the data can't give (R3, R5, R6) are the owner's, entered at the weekly
  review.

### Section A: the risk register (top of the page; reviewed each Monday)

Expected loss = likelihood × peso impact. Ranked by expected loss. "Computed" rows come from the records. Rows marked
[A] have likelihoods that are assumptions until the owner sets them.

| Rank | Risk | Likelihood | Impact if it happens | **Expected ₱** | How it's worked out | Owner action this week |
|---|---|---|---|---|---|---|
| 1 | R1: the shelf goes empty before Batch 4 arrives (ordered today, 7-day delivery) | 100% | 2.73 empty days × ₱478 = ₱1,305 | **₱1,305** | Computed: 13 pods ÷ 3.045 a day = empty about Sat 5 Dec 01:12, against arrival 7 Dec 18:45 | Record the Batch 4 order today. Each day's delay adds ₱478 |
| 2 | R3: percentage tax is due at 3% (the rate is set to 0% until the accountant confirms) | 50% [A2] | ₱872 on net sales to date, then about ₱642 a month | **₱436** | Impact: 3% × ₱29,080 | Ask the accountant, then set the tax rate in Finance |
| 3 | R6: a payout leaves the next order short (Batch 4's pick-up uses up the ₱8,000 reserve) | 10% [A3] | ₱3,889 (what the 25 Nov payout left Batch 4 short at order) | **₱389** | Impact from the records | Set Batch 5's reserve right after Batch 4's pick-up. No payout while B2 is amber or red |
| 4 | R4: the supplier is slower than the usual 7 days on Batch 4 | 60% (5–7–10 delivery [A4]) | 1.0 day × ₱478 on average when late | **₱287** | Computed: E[max(0, L − 7)] = 0.60 day | Ask for the pick-up day when ordering. Record the order time |
| 5 | R7: bad debt on what buyers owe | 2.2% of owed | ₱9,950 owed | **₱222** | Computed: Σ balance × PD by age group. Jeffreys PD = ½ ÷ (paid sales that reached that age + 1): 1.4% / 7.1% / 25% | Chase the Very late ₱340 first |
| 6 | R2: the company fund is short on Batch 4's pick-up day (paid on pick-up) | 23.8% (exact) | 1.6 days of waiting × ₱478 = ₱779 (or an owner top-up of ₱752 on average) | **₱186** | Computed: B2 below | Ask for pick-up terms. Chase the 29–30 Nov credit from 6 Dec |
| 7 | R5: the supplier can't supply the next batch for a week (one supplier, one line on the shelf) | 5% [A5] | 7 × ₱478 = ₱3,343 | **₱167** | Impact from the records | Ask the supplier for availability (XBLACK MAX), and find a backup supplier |
| | **Total** | | | **₱2,992** | | |

**Thresholds for the register:**

- A row is **red** when its expected loss is ₱478 or more (one empty day).
- It is **amber** at ₱100 or more.
- It is otherwise green.
- Today: R1 is red. R3, R6, R4, R7, R2 and R5 are amber.

### Section B: money for the next batch

**The exact SQL formula.** It replaces the Monte Carlo.

For each open credit sale *i*:

- its age a<sub>i</sub> = today − business day;
- its balance b<sub>i</sub>;
- p<sub>i</sub>(j), the chance it is paid by the end of day j from today, given it isn't paid yet:

```
p_i(j) = count(d : a_i ≤ d ≤ a_i + j) / count(d : d ≥ a_i)
```

Here *d* runs over the days to collect of credit sales paid in full in the last 180 days: 34 today, median 9. A
balance past Very late (18 days) gets p = 0, as credit-and-collections recommendation 5 says.

`collection_odds(j)` is the exact distribution of Σ b<sub>i</sub> × Bernoulli(p<sub>i</sub>). It is a plpgsql loop
over the open sales, keeping one array indexed by ₱10 steps:

```
dp'[s] = dp[s] × (1 − p) + dp[s − b] × p
```

For 17 sales that is about 17 × 1,000 steps.

```
fund on pick-up day k = finance_now.cash − tax_reserve − supplier_reserve        -- the inventory reserve counts: it is for this order
                      + collected by the end of day k − 1                        -- buyers' money counts at the end of its day
                      + E[the shelf's own sales by pick-up]: min(on hand, pace × days) × price × cash share
                        + their credit part × P(days to collect ≤ days left)     -- expected values
                      − running costs a day × days
P(short) = Σ_k w_k × P(fund_k < next batch cost)
w_k      = the delivery triangle (L − 2, L, L + 3) evaluated at each whole pick-up day k (5–7–10 days today)
P20      = the fund the shop has on pick-up 4 times in 5 (the Page 3 money cap)
```

| # | Metric | Plain definition | Source | Amber / red | Action | Live |
|---|---|---|---|---|---|---|
| B1 | **Short if paid at order** | Next batch cost − what the fund can pay now | `finance_now()`, the Page 3 plan (or the order on the way: `batch_order_lines` + fees − `batch_payments`) | Red above ₱0 when the terms are at order. Amber above ₱0 while the terms are unknown | Ask for pick-up terms, or the owners top up (it counts as owner capital) | **₱3,889** (₱5,639 − ₱1,750). Amber, terms unknown. Without a top-up, the money arrives after 6.7 days on average, which costs about ₱3,197 of profit |
| B2 | **Chance the fund is short on pick-up** | P(short), formula above | `sales`, `sale_payments`, `finance_now()`, `stock_batches` (delivery) | Green under 10%. Amber 10–30%. Red over 30% | Size the order to P20 (Page 3). Chase from day 7. No payouts | **23.8%**. Amber. The whole-day app version gives 23.6%. A normal approximation in pure SQL gives 22.0% |
| B3 | Fund on pick-up, expected and 4 times in 5 | Mean and P20 of the same distribution | as B2 | Info only | | Mean ₱7,261; P20 ₱5,508; P5 ₱4,465 |
| B4 | Profit lost waiting for the money, if nobody tops up | Σ over the days after pick-up of P(fund < cost) × ₱ an empty day | as B2 | Amber at ₱100 or more. Red at ₱478 or more | as B2 | ₱186 (0.39 day). Amber |
| B5 | What-ifs (shown as two plain lines) | B2 with a 5-day delivery, and with collections 1.5 times slower | as B2 | Info only | A fast delivery brings the bill before the money comes in | 90.5% short with a 5-day delivery. 92.0% with collections 1.5× slower (0% at twice as fast) |

**Against the simulator:**

- `batch4-order-size.py` (17:28) gave 20.0% short at ₱5,639, with P20 ₱5,667.
- `batch4-odds.py` (08:24) gave 26.5% short at ₱5,664.
- The exact rule gives **23.8%**, between the two. It is a little more cautious because:
  - it leaves out Very late balances;
  - it treats the pods' own sales as an expected value, with no random pace.

| Variant (same records, 18:45) | P20 | Short at ₱5,639 |
|---|---|---|
| **Rule: paid-in-full times, Very late left out** | **₱5,508** | **23.8%** |
| The same, whole pick-up days (what the app computes) | ₱5,574 | 23.6% |
| Paid-in-full times, Very late counted (the 20-day balance is then sure to come, because only one paid sale is that old) | ₱5,848 | 17.7% |
| The simulator's pool (paid in full, plus open balances past the median at their age) | ₱5,726 | 19.5% |
| Delivery exactly 7 days (the pick-up at 18:45 on 7 Dec sees money only through 6 Dec) | ₱5,248 | 32.3% |
| Only the till cash of new sales (no new credit counted) | ₱5,235 | 32.7% |
| No new sales at all | ₱4,670 | 40.3% |

### Section C: credit

The recommended `collection_stats` v3 rule (from credit-and-collections):

- learn only from credit sales paid in full;
- Late after the 80th percentile;
- Very late after max(95th percentile, Late + 7).

Today that gives **usual 9 days, Late after 11, Very late after 18.** The scorecard's `owed` query adds open balances
past the median to the values, which gives 9 / 11 / **20**. That is the flaw credit-and-collections §4.4 describes. Use
v3.

| # | Metric | Formula / SQL sketch | Source | Amber / red | Action | Live |
|---|---|---|---|---|---|---|
| C1 | Owed by buyers | Σ `balance_cents` of completed sales | `sales` | Info only | | ₱9,950 on 17 sales, 17 buyers |
| C2 | **Usual / Late / Very late** | Age = today − business day, against v3's thresholds | `sales`, `sale_payments` | Amber when anything is Late. Red when anything is Very late | Chase it. No new credit for that buyer until it is paid | ₱9,610 / ₱0 / **₱340** (20 days). **Red** |
| C3 | Owed in days of sales | Receivables ÷ (net sales of the last 30 days ÷ 30) | `sales` | Green ≤ the usual days to collect (9). Amber 9–14. Red over 14 | Ask buyers in a batch's first week to pay at the till | 13.9 days (₱21,400 over 30 days). Amber |
| C4 | Share of sales on credit | Not paid yet ÷ net sales, over 7 and 30 days | `sales.payment_method` | Amber over 80% while the next batch is paid at order or the terms are unknown | Same as C3 | 93.1% (7 days), 82.7% (30 days), 79.5% to date. Amber |
| C5 | Largest buyer's share of what is owed | max over buyers of Σ balance ÷ owed, grouped by the app's buyer key **inside the RPC**; no name is returned | `sales.customer_name`, used only for grouping | Amber over 25%. Red over 50%, or when the largest balance is Late or Very late | One open tab per buyer (SOP 9) | 13.9% (₱1,380). Top 3: 27.7%. About 14 equal buyers (1 ÷ HHI). Green |
| C6 | Expected bad debt | Σ balance × Jeffreys PD of its age group | as C2 | Amber over 5% of owed. Red over 10% | A write-off rule later (credit-and-collections rec. 7) | ₱222 (2.2%). Green |

### Section D: stock-out

| # | Metric | Formula | Source | Amber / red | Action | Live |
|---|---|---|---|---|---|---|
| D1 | Days of stock left | Pieces on the shelf ÷ steady pace (Page 3, step 1) | `products.on_hand`, plan pace | Info only | | 13 pods ÷ 3.045 a day = 4.27 days: empty about Sat 5 Dec 01:12 |
| D2 | **Order-by** | Expected empty moment − usual delivery (L) | as D1; `stock_batches` for L | Green when it is more than 3 days away. Amber within 3 days. Red when it has passed and nothing is on the way | Record the order | **Sat 28 Nov 01:12, passed 2.7 days ago. Red** |
| D3 | Expected empty days if ordered today | max(0, now + L − empty moment) × ₱ an empty day. With the delivery's spread: E over the triangle | as D1 | Red at 1 day or more | Order today | 2.73 days, ₱1,305 (3.06 days and ₱1,464 with the 5–7–10 spread). Plus ₱478 for each day of delay |
| D4 | A batch on the way, past due | now − (order moment + L), for a batch with no arrival | `stock_batches` | Amber 1–2 days past due. Red more than 2 | Message the supplier | None on the way |

### Section E: payout

| # | Metric | Formula | Source | Amber / red | Action | Live |
|---|---|---|---|---|---|---|
| E1 | Safe to distribute | `finance_now().safe_to_distribute`, unchanged | Finance | Info only | | ₱0 (spare cash (₱6,250) after the ₱8,000 reserve) |
| E2 | **Hold for the next batch** | max(0, next batch cost − (P20 − fund now)) + a month of running costs | B3, `expenses` | Info only | | ₱2,515 (₱5,639 − ₱3,758 + ₱634) |
| E3 | **Suggested payout** | max(0, least(Safe to distribute, fund now − hold)) | E1, E2 | Amber when Safe to distribute is above the suggested payout: the database would allow a payout that the next order needs | Pay out no more than the suggestion | ₱0. Green |
| E4 | Reserve against the next batch | `funds_summary().kept` against the next batch cost | `fund_set_asides` | Amber when the reserve is below the next batch's cost (it drops to ₱0 once Batch 4's pick-up uses it up) | Set the next reserve | ₱8,000 ≥ ₱5,639. Green |

### Section F: supplier and line concentration; Section G: tax

| # | Metric | Formula | Amber / red | Action | Live |
|---|---|---|---|---|---|
| F1 | One supplier's share of goods bought (90 days) | Σ batch cost by `stock_batches.supplier` ÷ total | Amber over 80% with no second supplier on record | Find a backup supplier | 100% (1 supplier). Amber |
| F2 | Product lines on the shelf | Count of categories with stock | Amber when it is 1 and the next batch is the same line | Run the XBLACK MAX line test in Batch 5 | 1 (BLXCK, 13 pods). Amber |
| F3 | A week without a delivery | 7 × ₱ an empty day | Info only (R5's impact) | | ₱3,343 |
| G1 | Tax rate confirmed | `settings.tax_rate_bp`, plus a "confirmed by the accountant" flag | Amber while it is unconfirmed | Ask the accountant | 0%, unconfirmed. At 3%: ₱872 to date, ₱642 a month. Amber |

---

## Page 3: the per-batch plan in the app (Restock → Next batch)

**RPC:** `batch_plan() returns jsonb`. It is security definer and checks `is_manager()`. It replaces the Restock tab's
`pace × 24 days − on hand` suggestion while the per-batch rule applies. Every step below is SQL over existing tables.
The money cap uses `collection_odds`.

| Step | Rule | SQL sketch | Live |
|---|---|---|---|
| 1a | **Pods' steady pace** | μ = Σ pods of the sold-out pod batches ÷ Σ their lives (arrival to last piece). W (buyers who waited) = least(empty days just before this batch × μ, pods in its first burst). The first burst runs from the first sale after arrival while each next sale is under 60 minutes later (gaps-and-islands with `lag`). Pace = (pods sold since arrival − W + 7μ) ÷ (days on the shelf + 7) | `stock_movements` with `batch_id` and kind opening or restock, `sale_items`, `products.category_id` | μ = 60 ÷ 27.03 = 2.220; W = 2.31 × 2.22 = 5.13; pace = (17 − 5.13 + 15.54) ÷ (2.00 + 7) = **3.045** a day (3.06 at 17:28: it drifts down while no pod sells) |
| 1b | **Devices' steady pace** (a new line, bought once) | Devices after the first burst, leaned on the shop's new buyers a day in the last sold-out batch, counted by the buyer key's first purchase inside the RPC: (x + 7ν) ÷ (t + 7) | `sales` (buyer key, first purchase) | ν = 11 ÷ 16.64 = 0.661; (4 + 4.63) ÷ (0.93 + 7) = **1.088** a day |
| 2 | Delivery L and its spread | L = (Σ measured order-to-arrival days of the 10 most recent batches + 7) ÷ (n + 1). σ = √((Σ(d − L)² + 2(L/4)²) ÷ (n + 1)) | `stock_batches.ordered_on`, `received_on` | L 7.0 days; σ 1.75 (1 measured) |
| 3 | Order rhythm R | Mean gap between order days (the arrival day when there is no order day), kept between 7 and 30 | `stock_batches` | 12.5 days |
| 4 | **What one batch needs** | Per line: pace × R + waiting buyers (pods only: max(0, pace × L − on hand)) + spare 1.645 × √((L + R) × pace × lump + pace² × σ²) − left at arrival. Lump = Σq² ÷ Σq of the pieces per sale line | `sale_items` | 61.9 pods + 22.5 devices = 84.4 pieces (≈ ₱15,100) |
| 5 | **Money cap** | P20 of the fund on pick-up (Page 2, B3) | `collection_odds` | ₱5,508 |
| 6 | **Compose** | The largest T in `generate_series(1, ceil(need))` with pods = round(T × need_pods ÷ need), devices = T − pods, and pods × unit cost + devices × unit cost + fees(T) ≤ cap. fees(T) = `regr_intercept + regr_slope × T` of batch fees against pieces (2 or more batches) | `product_costs`, `stock_batches` fees | ₱174 + ₱2.25 a piece → **22 pods + 8 devices = 30 pieces, ₱5,472** |
| 7 | **Flavour split** | Speed per flavour = (sold since arrival + 7 × the line's average) ÷ (days on the shelf + 7). Target = share × (pods + on hand) − on hand, at least 0. Scale to the pods; largest remainder; a tie goes to the flavour that sold sooner. Lines with nothing on the shelf are left to the owner (the line test) | `sale_items`, `stock_movements` | Bubblegum 5; Banana, Black, Watermelon 3; Grapes, Mango, Yakult 2; Melon, Mix Berries 1; Strawberry 0; devices 8 |
| 8 | **Next order-by** | This batch's expected arrival + (its pods + pods left at arrival − waiting buyers) ÷ pace − L. Money check: P(fund on that order's pick-up ≥ this batch + the next) | as above | **Sat 5 Dec.** The fund pays Batches 4 and 5 (₱11,278) by about 12 Dec in 90% of cases (more once Batch 4's own till sales are in) |
| 9 | **When to switch** to pace × (L + R) + spare (still capped by the money) | Sold-out batches ≥ 7 (Batches 1–2 count), measured deliveries ≥ 5, real order-to-order gaps ≥ 4, **and** t₉₅(n − 1) × CV(batch paces) ÷ √n ≤ 25% (a 14-row t table in the RPC) | `stock_batches`, the batches' sell-through | Not met: 2 sold out, 1 delivery, 0 gaps; ±146% on 2 batches (±55% counting Batch 3's steady pace). About 4 Jan 2027 at weekly batches |

**What is simplified against `batch4-order-size.py`, and the result:**

| Python (simulator) | App (SQL) | Effect on today's answer |
|---|---|---|
| 10,000 trials: random sale times, pace × lognormal(σ 0.35), random collection day for each new credit sale | Exact Poisson-binomial over open balances. The shelf's own sales enter as an expected value | Most of the difference |
| Collection pool = paid in full + open balances past the median, at their age | Paid in full only. Very late balances are left out | Pool alone: P20 ₱5,726 → 31 pieces, ₱5,639 (identical to the analysis) |
| Delivery: continuous triangle 5–7–10 | The same triangle at whole pick-up days | P20 ₱5,574 (still 30 pieces) |
| Pace from the minute of the run | The same | 3.06 → 3.045 since 17:28 (no change in the order) |

- **Distance from the analysis.** 30 pieces and ₱5,472, against 31 and ₱5,639: one Mango pod and ₱167 (−3.0%).
- **The odds at ₱5,639.** 23.8% short, against the simulator's 20.0%.
- **So what.** The SQL rule is slightly more cautious, by one pod. Both answers sit inside the simulator's own range
  (22–28% from conventions alone). **Keep the 31 already advised for Batch 4.** Let the app's rule size Batch 5 on.

---

## Page 4: what of the scorecard goes in the app (Reports: Week | Month | Quarter, This or Last)

The approved preview's seven datasets become RPCs:

- `money` → `period_report`;
- `ops` and `gaps` → `opportunity_report`;
- `daily`, `flavours` and `lines` → `shelf_report`;
- `owed` → `collection_stats` v3.

| Section | Numbers (each against the period before, per day open) | Comes from | Not here (to avoid showing a number twice) |
|---|---|---|---|
| 1. Bottom line | Up to three sentences, chosen by the spec's answer rules (short for the next order; order due or late; profit moved; shop empty; late payers; payout) | All of the below + `risk_report` | |
| 2. Profit | Net profit and net margin, net sales, pieces, price a piece, landed cost a piece and gross margin, expenses, tax estimate. The profit bridge: volume, price, cost, expenses | `money` | |
| 3. Shelf | Share of the shelf in stock (46%), empty / thin / full days (5.4 / 7.1 / 12.3), usual pace (3.0) and full-shelf pace (5.2), the daily chart. **One line:** "Profit lost to empty shelves: about ₱2,565 → Opportunity cost" | `ops`, `daily` | Causes, stretches, "up to" (Page 1) |
| 4. Collections | Owed, Usual / Late / Very late on v3's thresholds, credit share (80%), "from 34 sales paid in full: half within 9 days" | `owed` (v3) | Concentration, odds, bad debt (Page 2) |
| 5. Cash and payouts | The cash waterfall, Safe to distribute, reserve, owner capital, payout ratio. **One line:** "Top risk: … → Risk" | `money` | Hold and suggested payout (Page 2, E) |
| 6. Products | Flavours by pieces a day on the shelf; lines by net a flavour-day. A flavour or line is named as leader only with 3 or more flavour-days (D8) | `flavours`, `lines` | |

**Rhythm.**

- **Weekly**, each Monday, about 10 minutes: Week → Last, then the Risk register.
- **Monthly** review, first week of the month: Month → Last.
- **Quarterly**, with the accountant: Quarter → Last (the BIR 2551Q).

---

## Build notes (migration and tests first, then the UI)

1. **Migration.** It adds:
   - `opportunity_report`, `shelf_report`, `period_report` (the scorecard SQL plus the five carried rules);
   - `collection_stats` v3;
   - `collection_odds`, `risk_report`, `batch_plan`;
   - the `risk_reviews` table and the `review_risk` RPC.

   All of them are security definer with role checks: `is_manager()` for the reports, `is_owner()` for
   `review_risk`. None returns a buyer name.
2. **`pos_test.sql`.**
   - Port the scorecard harness cases: P-a, P-a′, P-b, P-c, AF-1, AF-2, OL-1, D1-SD, RB-1 to RB-3, D3's two cases,
     D5's case, plus the 18 earlier cases.
   - New checks:
     - the collection distribution sums to 1 and rises with j;
     - a Very late balance has p = 0;
     - the plan's cost never exceeds the cap;
     - fees fall back to the last batch's fees with a single batch;
     - a cashier gets 42501 from every new RPC;
     - no RPC output contains `customer_name`.
3. **Live check.** Use the owner wrapper (CLAUDE.md step 4):
   - Quarter `opportunity_report` = ₱2,565 / ₱970 / ₱1,461 / ₱135 / ₱0 / ₱14,608 (at 18:45; pesos move slightly as the
     pace moves);
   - `batch_plan` = 30 pieces, ₱5,472, with B2 at 23.8% (both move with the clock and new sales).

## Recommendations (ranked by pesos × feasibility)

| # | What | ₱ | Owner | When | First step | KPI |
|---|---|---|---|---|---|---|
| 1 | **Record the Batch 4 order** (31 as advised; the rule says 30) | Avoids ₱478 for each day of delay; R1 is ₱1,305 even today | Owner | Today | The order form: Batch 4, ordered 30 Nov | Arrives by about 7 Dec |
| 2 | **Ask the supplier to accept payment on pick-up** | At order: ₱3,889 short, about ₱3,197 of profit lost to waiting. On pick-up: ₱186 expected | Owner | Today, with the order | One message | B2 under 30% |
| 3 | Build **Page 1** (scorecard rules as an RPC, plus the 5 rules and the page items) | Makes ₱970 a batch of late ordering visible | Engineering | This build | Migration + ported tests | A2 = ₱0 each week |
| 4 | Build **Page 2** with the register and its weekly review | Puts the ₱2,992 of expected loss in front of the owner each Monday | Engineering, owner reviews | This build | `collection_odds` + tests | Register reviewed every Monday |
| 5 | Replace the Restock suggestion with **Page 3** | Prevents a 383-piece, ₱67,610 order | Engineering | This build | `batch_plan` + tests | Ordered ÷ suggested between 0.8 and 1.25 |
| 6 | Switch the collections to **v3 thresholds** (11 / 18) | Shows the ₱340 as Very late, so it stops counting as money coming in | Engineering | This build | `collection_stats` v3 | Very late ₱0 |
| 7 | Ask the accountant about the tax rate | ₱872 so far, ₱642 a month | Owner | This week | One question | G1 confirmed |
| 8 | Set Batch 5's reserve right after Batch 4's pick-up | R6: ₱389 expected | Owner | On pick-up | Finance → Inventory reserve | E4 green |

## Risks, and what would prove this wrong

- **Waiting buyers come back.** The first bursts were 118% and 234% of the pods missed. If they do, "profit lost"
  overstates the true loss: some sales are only delayed. The page keeps the word "about", and A7 stays an upper bound.
- **Collections are not independent.** If buyers pay together (paydays, friends), both tails are wider than the exact
  formula shows. B5's "1.5 times slower" line is the stress test. Check B2 against what actually happens on Batch 4's
  pick-up day.
- **One delivery has been measured.** The 5–7–10 triangle is the cash branch's assumption. A 5-day delivery makes the
  pick-up 90% short.
- **The assumed likelihoods (R3, R5, R6) are not data.** The owner replaces them at the first weekly review. Together
  they are ₱992 of the ₱2,992.
- **The steady pace is young.** If the 13 pods are gone before Thu 3 Dec, the pace is higher: order Batch 5 sooner. If
  they are still there on 7 Dec, it is below 1.86 a day.

## Next 30 / 60 / 90 days

- **30 days:**
  - Batch 4 today, Batch 5 by 5 Dec.
  - Build the three RPCs with tests and the two pages.
  - The first weekly risk review on Mon 7 Dec.
  - Get the accountant's answer on tax.
- **60 days (about 4 Jan, the first monthly review):**
  - Check the switch rule (Batch 7 sold out).
  - Compare B2's forecasts with what happened on each pick-up day.
- **90 days:**
  - If the rule is met, switch to the pace-based plan.
  - Replace the assumed likelihoods with 3 months of records.

## Assumptions, open questions, sources

- **[A1]** The owners' cost of money is 3% a month (MEMORY's WACC assumption; 1% to 20% was tested before).
- **[A2]** R3's likelihood is 50% until the accountant answers. The 3% rate is NIRC section 116's percentage tax for
  non-VAT sellers. It was 1% from July 2020 to June 2023 (CREATE Act), and 3% again from 1 July 2023. An accountant
  should confirm the shop's status.
- **[A3]** R6's likelihood is 1 cycle in 10.
- **[A4]** Delivery is triangular 5–7–10 days (cash-and-capital).
- **[A5]** R5's likelihood is 1 batch in 20.
- **[A6]** The pods' own sales enter the money as an expected value: cash at the till plus credit collected by pick-up.
- **Open:**
  - The supplier's terms (pick-up payment, selling by the piece, XBLACK MAX availability).
  - A backup supplier.
  - The tax rate.
  - Whether staff should see the stock-out line (D1–D3 show no money, so they could).
- **Sources:**
  - The live records at 30 Nov 18:25 and 18:45 Manila: scorecard `ops`, `gaps` and `owed`; `finance_report`; balances
    per buyer, amounts only.
  - The records embedded in `analysis/batch4-order-size.py` (17:28:58, unchanged since).
  - The rules come from `empty-shelf-causes.md` (Final rules, D1–D8), `scorecard/README.md` (Status, 30 Nov),
    `credit-and-collections.md` (§4.4, §4.6, rec. 5), `cash-and-capital.md`, `batch4-odds.md` and
    `batch4-order-size.md`.
  - This is planning arithmetic, not accounting, tax or financial advice.
