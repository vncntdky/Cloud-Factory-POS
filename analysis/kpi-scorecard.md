# The new KPIs: what the app should add (consultant v2, 6 Dec 2026)

Data read live and read-only on Mon 7 Dec 2026 at 06:21 Manila. Nothing was entered after Sun 6 Dec 12:07, so
"December to date" is 1–6 Dec. **Every number comes from `analysis/kpi-scorecard.py`** (standard library, offline). It
rebuilds Finance from the shop's own records and checks itself 350 ways. Finance's net sales, cost of goods, operating
profit, net profit, cash, owed by buyers and stock match to the centavo on 12 days. So do the Scorecard's periods and
the Risk page's days of sales. No buyer or staff names are used.

## Bottom line

**Add two numbers, not eighteen.** The library in my section F has 18 KPIs. For this shop:

- **5 are already in the app** (cash balance included).
- **9 don't matter yet.** Each one has a trigger, below.
- **1 is a yearly habit,** not a number on screen.
- **3 become 2 numbers to add to the Scorecard.** Operating and free cash flow are the same number here, and DSO is
  already on Risk but only as of today. Both numbers answer the question the owner keeps asking: "I made a profit, so
  why is Safe to distribute ₱0?"

1. **Cash from running the shop**, new, under Cash and payouts. This is money in from sales minus the stock and
   running costs paid. The library's operating cash flow and free cash flow are the same number here, because the shop
   has no equipment and no loan.
   - November: **₱5,442**, while net profit was ₱10,148.60. ₱4,170 of that profit was still with buyers.
   - December so far: **₱2,690**. It turns into **−₱6,524 when Batch 4's ₱9,214 is paid on pick-up**, unless buyers pay
     ₱6,524 more this month. They owe ₱8,660.
2. **Owed in days of sales**, already on Risk "as of now". It goes onto the Scorecard for each week and month, so you
   can see the trend.
   - It is **11.35 days today (Watch)**. It was 12.67 days at the end of November and 3.54 at the end of October.
   - The target is **9 days or less**, how long buyers usually take to pay. Getting back there frees about **₱1,796**
     of cash at today's sales.

**EBITDA: don't add it.** It is the same number as net profit here: ₱14,807.80 since opening. The shop has no loan, no
interest, no income tax and no equipment to spread over years. This agrees with `ebitda-check.md`.

**Decision needed (owner):** approve the two additions and their status rules. The targets get confirmed at the first
monthly review, 4 Jan 2027.

- **Situation:** Finance and the Scorecard already show sales, gross margin, profit, the cash walk, what buyers owe,
  empty shelves and Safe to distribute.
- **Complication:** most of v2's library assumes a company with debt, equipment, a budget or subscriptions. This shop has
  none of those. What it does have is three-quarters of its sales on credit and batches paid on pick-up. So profit and
  cash drift apart, and nothing on the Scorecard says by how much, or why.
- **Resolution:** add the two cash numbers that explain the gap. Leave the rest out, each with a trigger that brings it
  back.

## Issue tree (MECE)

- Is the shop earning? **Profit:** net sales a day, gross margin, net profit and margin. *Already shown.*
- Is profit turning into cash? **Cash:**
  - **Cash from running the shop.** *Add (priority 1).*
  - Cash balance and Safe to distribute. *Already shown.*
  - Runway. *Not now: no burn.*
- Where is the cash tied up? **Working capital:**
  - **Owed in days of sales.** *Add to the Scorecard (priority 2).*
  - Owed by age. *Already shown.*
  - Days to pay the supplier, and the cash cycle. *Not now.*
- Can the shop carry debt, and is it worth more money? **Returns and debt:** net debt ÷ EBITDA, interest cover, ROIC.
  *Not now.*
- Is it on plan? **Planning:** budget vs actual, forecast accuracy, targets. *Not now.* Targets are set once a year.

## 1. Every library KPI: add, already shown, or not now

| KPI (library) | Decision | Where, or why not | Value now | What would bring it back |
|---|---|---|---|---|
| Revenue growth | Already shown | Scorecard → Profit, **Net sales** tile: change a day against the period before | Nov −51% a day vs Oct; the week to 6 Dec −31% | Same month last year exists: from **Nov 2027** add "vs last year" (Oct 2026 had only 5 days) |
| Gross margin | Already shown | Finance → Overview tile and P&L; Scorecard tile with the change in points | Nov 47.8%; Dec 49.5%; to date 47.9% | — |
| EBITDA / EBITDA margin | **Not now** | Same as net profit and net margin (Nov 44.6%). Add the one guide line from `ebitda-check.md` | ₱14,807.80 to date | First loan; first item over ₱5,000 that lasts over a year; the accountant picks the 8% income-tax option; a lender or investor asks |
| Net profit margin | Already shown | Finance → Overview, **Net profit** tile ("x% of net sales"); P&L also shows operating margin | Nov 44.6%; to date 45.6% | — |
| Cash balance and runway | Cash shown; **runway not now** | Cash: Finance (Closing cash, Should be in the register); Scorecard cash walk. Runway needs a burn, and every month made profit and cash | Cash ₱6,140 | A month with a net loss, or Cash from running the shop below ₱0 two months running. Then runway = cash ÷ monthly burn, checked weekly |
| Operating cash flow | **Add** | As **Cash from running the shop** (spec below) | ₱10,372 to date | — |
| Free cash flow | **Add, merged with operating cash flow** | No equipment, so it is the same number | ₱10,372 to date | First equipment: then show cash from running the shop − equipment bought |
| Current ratio | **Not now** | The only bill is Batch 4. Safe to distribute and Risk's pick-up odds already answer "can we pay it?" | 2.69 (₱24,829 ÷ ₱9,214); cash alone covers 67% | A loan, or supplier credit beyond one batch |
| Unpaid invoices, by age | Already shown | Finance → Receivables by age; Scorecard → Collections (Usual / Late / Very late); Risk → Credit; Collectibles has the names | ₱8,660, all Usual; oldest 12 days | — |
| DSO | Already on Risk (now); **add to the Scorecard by period** | Same formula as Risk's **Owed in days of sales**, taken at each period's last day (spec below) | 11.35 days (Watch) | — |
| DPO | **Not now** | The supplier is paid on pick-up, so it is 0 by the terms. The ₱9,214 owed is for stock not yet on the shelf | 0 days | The supplier offers pay-later terms |
| Cash conversion cycle | **Not now** | DSO + 1.30 days of stock − 0. The stock part is run by Restock → Next batch. Left out on purpose in the dashboard design (`spec/1_information_architecture.md`, D16) | 12.65 days (16.57 at 30 Nov) | Supplier terms (days to pay above 0), or stock that sits over 30 days once the pace-based plan runs |
| Net debt ÷ EBITDA | **Not now** | No debt | Net cash ₱6,140 | First loan |
| Interest coverage | **Not now** | No interest | — | First loan |
| ROIC | **Not now** | Returns are not what limits the shop: 115% a month on ₱8,801 of money tied up in November, against a 3% a month cost of money | Economic profit Nov ₱9,885 | Owner money or a loan to fund bigger batches, an investor, or rent and pay recorded. Then show it every quarter |
| Budget vs actual | **Not now** | There is no budget to compare against | — | The owners set a monthly budget, likely when rent and pay start |
| Forecast accuracy | **Not now** | The switch rule already checks in SQL that batch paces are within 25% | — | The pace-based plan switches on (about end of Jan 2027). Then track pace forecast vs actual for each batch |
| Budget and KPI targets | **A yearly habit** | Not a number on screen. Confirm the targets below at the 4 Jan 2027 review, then each January | — | — |

The SaaS add-ons (ARR, churn, net revenue retention, CAC payback) don't apply: the shop has no subscriptions.

## 2. The two KPIs to add

### A. Cash from running the shop (operating cash flow = free cash flow)

- **Formula, on this shop's data** (cash basis, from `finance_totals` at the day before the period and the period's
  last day):
  - Cash from running the shop = customer receipts − paid for stock from the company fund (plus stock from before
    batches) − operating expenses − taxes paid.
  - The same number = change in cash − owner capital put in + payouts.
  - On the Scorecard it is Collected − Stock − Expenses in the cash walk. Owner-money batch payments are not cash; they
    are owner capital.
- **Why profit and cash differ:** net profit − more owed by buyers − more stock (shelf and on the way) + more owed to
  the supplier + tax still to pay + stock the owners paid with their own money. These lines add up exactly; the script
  checks it every period.
- **Period:** the Scorecard's Week / Month / Quarter × This / Last.

| Period | Cash from running the shop | Net profit | Payouts | Status | Why they differ (largest first) |
|---|---|---|---|---|---|
| Oct | ₱2,240 | ₱3,648.80 | ₱0 | On track | −₱5,440 owed by buyers; +₱5,039 Batch 1 paid with the owners' money; −₱1,008 stock |
| Nov | ₱5,442 | ₱10,148.60 | ₱4,232 | On track | −₱4,170 more owed by buyers; −₱537 more stock |
| Dec 1–6 | ₱2,690 | ₱1,010.40 | ₱0 | On track | +₱9,214 owed for Batch 4, not paid yet; −₱8,484 more stock; +₱950 collected from buyers |
| Since opening (= this quarter) | ₱10,372 | ₱14,807.80 | ₱4,232 | On track | −₱10,029 stock; +₱9,214 owed to the supplier; −₱8,660 owed by buyers; +₱5,039 owners' money |
| Week 9–15 Nov | −₱1,934 | ₱2,029.87 | ₱0 | Watch | −₱2,424 more stock (Batch 2 paid); −₱1,540 more owed by buyers |
| Week 16–22 Nov | ₱5,840 | ₱2,002.40 | ₱0 | On track | +₱7,214 owed for Batch 3; −₱5,136 more stock; +₱1,760 collected |
| Week 23–29 Nov | −₱4,004 | ₱3,595.13 | ₱4,232 | Watch | −₱7,214 Batch 3 paid; −₱4,580 more owed by buyers; +₱4,195 stock sold down |
| Week 30 Nov–6 Dec | ₱4,390 | ₱2,619.40 | ₱0 | On track | +₱9,214 owed for Batch 4; −₱6,663 more stock; −₱780 more owed by buyers |

- **Target:** each month and quarter, at least ₱0 and at least the payouts made in it. **Reason:** the shop should pay
  for its own stock and payouts without owner money. November passed: ₱5,442 against ₱4,232 paid out.
- **Status rule (computed in SQL):**
  - **Week:** On track at ₱0 or more. Watch below ₱0. A week is never Act now, because a pick-up week is usually below ₱0.
  - **Month and Quarter:** On track at or above both ₱0 and the period's payouts. Watch from ₱0 up to the payouts.
    Act now below ₱0.
- **Owner:** the owner (payouts, owner money). **Review:** check every Monday (Week → Last); judge at the monthly review
  (Month → Last).
- **Decision it informs:**
  - Watch: pay out no more than Safe to distribute. Check that the next pick-up is covered (Risk).
  - Act now: hold payouts, and chase buyers when "owed by buyers" is the biggest reason.
  - If "more stock" is the biggest reason, it is planned (a bigger batch). Read it together with Restock → Next batch.
- **Hint (one line):** "Money in from sales minus stock and running costs paid, before owner money and payouts."
- **Leave out:** a "% of profit turned into cash" figure. Supplier timing swings it from −111% to 292% in a week (266%
  in December), so it would mislead.

### B. Owed in days of sales (DSO), by period

- **Formula** (Risk's `collection_stats_at` days of sales, taken at the period's last day instead of only now):
  - owed by buyers at the end of the period's last day ÷ (net sales of the 30 days to that day ÷ days open in those
    30 days, at most 30).
  - Owed is Finance's receivables (accrual sales − collections). This Week / Month = now, so it equals Risk's figure.
- **Status:** the same as Risk. On track at or below the usual days to collect (9 now, learned from 39 sales paid in
  full). Watch up to 14 days. Act now over 14.

| Last day of | Owed | Sales a day (30 days) | Owed in days of sales | Usual | Status |
|---|---|---|---|---|---|
| Oct (31 Oct) | ₱5,440 | ₱1,536 | 3.54 | 7 | On track |
| Nov (30 Nov) | ₱9,610 | ₱759 | 12.67 | 9 | Watch |
| Dec to date (6 Dec) | ₱8,660 | ₱763 | 11.35 | 9 | Watch |
| Week to 15 Nov | ₱5,060 | ₱752 | 6.73 | 9 | On track |
| Week to 22 Nov | ₱3,300 | ₱708 | 4.66 | 9 | On track |
| Week to 29 Nov | ₱7,880 | ₱655 | 12.03 | 9 | Watch |
| Week to 6 Dec | ₱8,660 | ₱763 | 11.35 | 9 | Watch |

- **Target:** 9 days or less. **Reason:** 77% of sales are on credit (100% so far in December), and half of the credit
  sales paid in full were paid within 9 days. Above 9, more cash is with buyers than their usual pace explains. Now that means ₱8,660 out while
  ₱9,214 is due to the supplier. Back to 9 days frees about ₱1,796.
- **Owner:** the manager (chases payments, runs the credit rule); the owner reviews. **Review:** check every Monday with
  Late / Very late; judge monthly.
- **Decision it informs: the credit rule.**
  - Watch: collect before the next pick-up. Give new credit only to buyers with nothing Late.
  - Act now: stop new credit until it is back under 14 days.
- **Hint:** "What buyers owe, counted in days of sales. Usual is 9 days or less."
- **Why it is high now while nothing is Late:** the 29–30 Nov batch-arrival sales (₱10,640, 81% on credit) are still
  within the 12 days before a sale counts as Late. The oldest balance is 12 days old, and Late plus Very late is ₱0.
  So it is a timing warning before the pick-up, not bad debt.

## 3. Where they go, and what to call them

| KPI | Placement | Name in the app |
|---|---|---|
| Cash from running the shop | **Scorecard → Cash and payouts**: one line with a status chip, right under the cash walk and above Safe to distribute now. Under it, one sentence naming the two biggest reasons profit and cash differ (e.g. "₱4,707 of November's profit isn't cash yet: ₱4,170 more owed by buyers, ₱537 more stock"). In the **Bottom line** only on Act now (Month or Quarter). Optional: the same subtotal on **Finance → Cash flow**, after Taxes paid | "Cash from running the shop" |
| Owed in days of sales | **Scorecard → Collections**: one line at the top with its status and the figure at the end of the period before ("12.7 days at the end of November"). In the Bottom line only on Act now | "Owed in days of sales" (the Risk page's label; a new name like "Days to collect" would be confused with the usual 9 days to collect) |

Build notes for the main session (CLAUDE.md order: migration, tests, then UI):

- **`period_report_at`** gains:
  - `cash.made_cents` and `cash.made_status`;
  - `profit_to_cash` {net_profit, buyers, stock, supplier, tax, owners}, from c0 / c1 already in the function;
  - `owed_days` {end, prev_end, usual_days, status}. The 30-day sales come straight from `sales`, so no buyer name is
    read. The usual days come from `collection_basis_at` at the period's end.
- **Tests:**
  - made = in − stock − costs;
  - the profit-to-cash lines add up to made;
  - `owed_days.end` now = `collection_stats_at(now).days_of_sales`;
  - the status boundaries;
  - the golden values at the 30 Nov 18:45 fixture.
- **App:**
  - the four `e2e/fixtures/period_report*.json` files get the new fields;
  - `lib/scorecard.ts` gets two pure functions;
  - Help: the Scorecard handbook lines, the status table (SOPs), and `docs/finance-guide.md` with the EBITDA line.

## The five to watch first (all on the Scorecard)

| # | KPI | Library name | Now | Why it is in the five |
|---|---|---|---|---|
| 1 | Net sales a day, against the period before | Revenue growth | Nov ₱759 a day (−51% vs Oct's 5 days); week to 6 Dec −31% | Whether sales grow. Judge on the month: weeks swing with batch arrival (+183%, −25%, +93%, −31%) |
| 2 | Gross margin | Gross margin | Nov 47.8%, Dec 49.5% | An early warning of supplier price or excise changes (January) |
| 3 | Profit lost to empty shelves | (shop-specific; replaces EBITDA margin) | Nov about ₱2,670 (up to ₱14,724); Dec ₱0 so far | The biggest profit lever. EBITDA margin = net margin = gross margin less ₱740 of recorded costs, so it tells nothing new until rent and pay are recorded |
| 4 | **Cash from running the shop** | Free cash flow | Nov ₱5,442; Dec ₱2,690 (−₱6,524 after pick-up) | Whether profit becomes cash that pays for stock and payouts |
| 5 | **Owed in days of sales** | DSO | 11.35 days (Watch) | Where the cash is stuck; three-quarters of sales are on credit |

## Risks, and what would prove this wrong

- **Weekly cash swings with pick-ups.** That is why a week can't be Act now. If the owner finds Watch weeks noisy, show
  the week's figure without a status.
- **Owed in days of sales jumps on batch-arrival days**, because big credit sales land on one day. Judge it on the
  month. If it stays above 14 days for two month-ends while Late stays ₱0, the 14-day line is too tight. Revisit it at
  the 4 Jan review.
- **What would make these two not worth adding:** the owner says he reads the cash walk and the Risk card and already
  knows the gap. Or the shop moves to cash-only sales, so DSO falls near 0.
- **Profit is overstated:** rent, pay and the owners' time are ₱0 in the records. That doesn't change these two
  numbers, which are cash. It does make every margin above too high.

## Next 30 / 60 / 90 days

- **30 (by 6 Jan):** the owner approves. Build A and B (migration, tests, Scorecard lines, help, guide), plus the EBITDA
  guide line. First monthly review on 4 Jan: confirm the targets (₱0 and the payouts; 9 days).
- **60 (by 5 Feb):** check whether December and January came out On track after Batch 4 and 5's pick-ups. Check the
  pace-based plan switch (about 29 Jan). If it switches, add forecast accuracy per batch.
- **90 (by 7 Mar):** first full quarter review (Q4 2026 → Last). If rent or pay are recorded by then, look at ROIC and
  break-even once as a quarterly appendix.

## Assumptions

- [A1] Operating cash flow = free cash flow while no equipment is bought. A batch is stock (working capital), not
  equipment.
- [A2] Owner-money and investment payments for a batch are owner capital, not cash from running the shop (Finance's rule).
- [A3] "Dec to date" = 1–6 Dec. The app's This month ran to 7 Dec 06:21 and counted 7 days, so its December change is
  −62% a day vs November (−55% on 6 days). Every other figure is the same.
- [A4] Cost of money 3% a month (`MEMORY.md`), used only for the ROIC comparison.
- [A5] The 14-day Act-now line for owed in days of sales is Risk's existing rule, kept so the two pages agree.

## Open questions, data gaps and sources

- **Owner:**
  - approve A and B and their status rules;
  - whether weekly Watch on Cash from running the shop is useful or noise;
  - the credit rule (who gets credit, one open tab, Very late stops credit).
- **Gaps:** rent, pay and owner time are not recorded; there is no budget; supplier terms are unknown.
- **Sources:** the shop's own records only. They were read on 7 Dec 2026, 06:21–06:24 Manila, as the owner inside
  begin … rollback: `finance_report` on 12 days, `period_report`, `opportunity_report`, `risk_report` and
  `collection_stats_at`, plus plain selects on the sales, payments, stock, batch, expense and payout tables. No external
  figures are used.

## Checked and built (7 Dec 2026)

**The recompute agrees with every number above.** An independent rebuild from the raw tables (its own first-in-first-out
matching at landed cost, plus a separate SQL-only path, read live on 7 Dec about 06:45–07:00 Manila) found no difference
over ₱1 or 0.1 point. It passed 62 checks: Finance to the centavo on 8 days, the balance on every day from 27 Oct to
6 Dec, `period_report` for October, November and the 4 weeks, `collection_stats_at` on 6 days, and November's
Opportunity cost. An app-fit review then checked where each number goes. Three things changed before the build:

1. **All stock counts, whoever paid it.** Cash from running the shop = collected − stock paid (the company fund, the
   owners' money or an investment, plus stock from before batches) − expenses − tax paid = change in cash − owner capital
   put in (capital entries + stock the owners paid) + payouts. Counting only fund payments, a batch the owners paid for
   made the figure look better: October read +₱2,240 although the owners paid all ₱5,039 of its stock. "Stock the owners
   paid" is no longer a reason in the profit-to-cash sentence; the Scorecard adds "The owners paid ₱X of stock, counted
   here as stock and as owner money" instead, and its cash walk shows that payment under both Owners in and Stock.

   | Period | Before | Built | Status (built) | Why it differs from profit (built) |
   |---|---|---|---|---|
   | Oct | ₱2,240 | **−₱2,799** | Watch | −₱5,440 more owed by buyers; −₱1,008 more stock. The owners paid ₱5,039 of stock |
   | Nov | ₱5,442 | ₱5,442 | On track (₱4,232 paid out) | −₱4,170 more owed by buyers; −₱537 more stock |
   | Dec 1–6 | ₱2,690 | ₱2,690 | On track | +₱9,214 not paid to the supplier yet; −₱8,484 more stock |
   | Since opening (= this quarter) | ₱10,372 | **₱5,333** | On track (₱4,232 paid out) | −₱10,029 stock; +₱9,214 owed to the supplier; −₱8,660 owed by buyers. The owners paid ₱5,039 of stock |
   | The 4 weeks from 9 Nov | −₱1,934 / ₱5,840 / −₱4,004 / ₱4,390 | the same | no colour | (no owner payments in them) |

2. **Watch at worst, and no colour on a week.** Month and Quarter: On track at ₱0 or more and at least the payouts made
   in the period; otherwise Watch; never Act now. A planned pick-up takes a month below ₱0 (December reads −₱6,524 if
   Batch 4's ₱9,214 is paid from the fund with nothing more collected: Watch), and Risk already warns about pick-ups.
   The two weeks that would have been Watch (9–15 and 23–29 Nov) were exactly the pick-up weeks of Batches 2 and 3, so a
   week shows its figure and reasons only. Also left out of this build: Bottom line items for these two numbers and a
   subtotal on Finance → Cash flow.
3. **Owed in days of sales keeps Risk's rule**, so the two pages agree, taken from what was owed at the end of the
   period's last day by payment date (16–22 Nov reads 4.66 live, the same as Risk's figure at that moment; on the 30 Nov
   test shop Risk's function reads 5.05 there, because the fixture keeps the voided 22 Nov sale's ₱340, which is ₱0
   live). For This week and This month it equals Risk's figure. **Open
   item for the owner:** the figure divides what is owed by *all* sales a day, while the usual 9 days is how long
   *credit* sales take to be paid, so at the usual pace it settles near 7.4 days, and batch-arrival days push it the
   wrong way (29 Nov Watch at 12.03 days with ₱7,880 owed against ₱7,888 expected at the usual pace; 22 Nov On track at
   4.66 with ₱680 Late and ₱240 Very late). The option is to keep the number on screen but rate it on "owed above the
   usual pace" plus Late / Very late. By that measure 6 Dec is about **₱990** slower than usual, so "back to 9 days frees
   about ₱1,796" above is arithmetic only: don't use it.

**Other caveats from the recompute** (no change to the build): Net sales a day, November against October (−51%), compares
a full month with October's 5 opening days, and This month counts today as a whole day (December −62% on 7 Dec at 06:21,
−55% on 6 full days); Month → Last compares two full months from January. ROIC moves with its base (115% on the
start-and-end average, 179% on a daily average, 87% on owner capital plus profit kept): far above 3% a month on every
base, but don't quote 115% as precise. The current ratio (2.69) is inflated by the ₱9,514 of stock on the way that exists
only because of the ₱9,214 owed for it; cash plus what buyers owe covers that bill 1.61 times.

**Built** (`supabase/migrations/20261207000000_scorecard_cash_and_owed_days.sql`, extending `period_report_at`; tests in
`supabase/tests/scorecard_test.sql` and `golden_test.sql`, database 0 | 640): on the 30 Nov 18:45 test shop, November
₱3,742 (Watch, below ₱4,232 of payouts: ₱1,700 was collected after 18:45), October −₱2,799, the weeks of 23–29 Nov
−₱4,004 and 16–22 Nov ₱5,840, the quarter ₱943; owed in days 13.95 for November at that moment (Watch, usual 9) and 3.54
at the end of October. Each adds up three ways: in − stock − owner stock − costs = change in cash − change in owner capital
+ payouts = the sum of the reasons. The Scorecard shows both rows (Collections; Cash and payouts); Help, the Finance guide
and `docs/HISTORY.md` (item 32) say the same. EBITDA got its guide and Help line and nothing on screen.
