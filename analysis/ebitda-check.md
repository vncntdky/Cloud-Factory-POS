# Do we need EBITDA? (6 Dec 2026)

Live data, read-only, 6 Dec 2026 at 20:37 Manila. Every figure comes from `ebitda-check.py`, which rebuilds Finance's
operating profit and net profit from the shop's own records and checks they match exactly.

## Bottom line

**No, don't add it.** For this shop EBITDA is the same number as Net profit: **₱14,807.80 since opening**
(₱10,148.60 in November). While the tax rate is 0% it is also the same as Operating profit; once a percentage tax
rate is set, EBITDA stays equal to Net profit, because the percentage tax is a tax on sales and is never added back. The shop has no loan, no interest, no income tax and no equipment that
needs spreading over years. A third line showing the same number tells you nothing new. It could also be misread
as money you can pay out: Safe to distribute is **₱0** today, because ₱9,214 is still owed for Batch 4.
**Decision needed:** none now. Agree on the four triggers below that would change this answer.

- **Situation:** Finance already shows Gross profit, Operating profit, Net profit, Cash flow, Balance and Safe to
  distribute.
- **Complication:** lenders and investors ask for EBITDA ("earnings before interest, taxes, depreciation and
  amortisation", a business's profit before its loan costs, income tax, and the cost of wear on equipment spread
  over its life). Batch payments can come from an "Investment", so somebody might ask.
- **Resolution:** EBITDA = Net profit + interest + income tax + depreciation. All three add-backs are ₱0 here.
  Write that in the guide. Build something only when a trigger happens, and even then build the loan or
  equipment record first.

## Issue tree

- Does EBITDA differ from what Finance shows?
  - **Interest: ₱0.** No loan in the records (the database has no loans table). The ₱9,214 owed for Batch 4 is
    paid on pick-up, with no interest. Batch 1 was paid with the owner's money: that is owner capital, never paid back.
  - **Income tax: ₱0.** None is recorded. The only tax line is the percentage tax estimate (0% now). That is a
    tax on sales, a cost of selling, so EBITDA keeps it in.
  - **Depreciation: ₱0.** Both expense rows (₱740) are running costs. Every batch fee (₱1,111) is shipping, which
    is already in the landed cost. No shelf, fridge, phone, sign or deposit was recorded.
- **Would showing EBITDA change a decision?** (prioritised)
  - Payouts: no. Restock size: no. Pricing: no. Investor or loan: only as a figure to quote (details below).

## The numbers

| | Oct | Nov | Dec 1–6 | Since opening |
|---|---|---|---|---|
| Net sales | ₱7,680.00 | ₱22,760.00 | ₱2,040.00 | ₱32,480.00 |
| Gross profit | ₱3,648.80 | ₱10,888.60 | ₱1,010.40 | ₱15,547.80 (47.9%) |
| Operating expenses | ₱0.00 | ₱740.00 | ₱0.00 | ₱740.00 |
| **Operating profit = Net profit** | ₱3,648.80 | ₱10,148.60 | ₱1,010.40 | **₱14,807.80** (45.6%) |
| + interest + income tax + depreciation | ₱0.00 | ₱0.00 | ₱0.00 | ₱0.00 |
| **EBITDA** | ₱3,648.80 | ₱10,148.60 | ₱1,010.40 | **₱14,807.80** |
| Cash from running the shop | ₱2,240.00 | ₱5,442.00 | ₱2,690.00 | ₱10,372.00 |
| Profit kept (end of period) | ₱3,648.80 | ₱9,565.40 | ₱10,575.80 | ₱10,575.80 |

Cash from running the shop = Cash flow's customer receipts − paid for stock − operating expenses − taxes paid. It
is ₱4,435.80 below EBITDA since opening. Buyers owe ₱8,660 more, and stock on the shelf and on the way is up
₱10,028.80. Against that, ₱9,214 is still owed to the supplier, and Batch 1's ₱5,039 was paid with the owner's
money. Cash flow and Balance already show all of this.

**What each decision actually uses:**

| Decision | What it uses today | Would EBITDA change it? |
|---|---|---|
| Payout | Safe to distribute = the lower of profit kept (₱10,575.80) and spare cash (−₱4,060) = ₱0 | No. It would show ₱14,807.80 when ₱0 is safe |
| Restock size | Pace, waiting buyers, fund on pick-up (Next batch) | No |
| Pricing | Gross profit a piece | No |
| Investor or loan | Profit, cash flow, what is owed | Only as a figure to quote: "EBITDA = Net profit, ₱14,807.80 since opening" |

Who would read EBITDA: not the owner on the phone and not the manager (their shares come from net profit and
payouts). A lender or investor would read it, once, when asked.

## Recommendation

1. **Now: one line in the Finance guide and Help (Profit & loss), no app change.** For example: *"EBITDA (lenders
   and investors ask for it) = Net profit while the shop has no loan, no equipment spread over years and no income
   tax. Don't add the percentage tax back: it is a tax on sales."* Owner to approve the line; it takes 5 minutes
   to add.
2. **Triggers. When one happens, build the record it needs first; EBITDA then follows by itself:**
   - **First loan, or an investor's money that must be paid back.** Today the app would record it as owner capital,
     which is never paid back. That is wrong for a loan. Build a loan record (owed on Balance, repayments held back
     before Safe to distribute, like money owed to suppliers) and an "Interest" expense type below Operating profit.
   - **First purchase that lasts more than a year and costs over ₱5,000** (half of November's operating profit,
     ₱5,074.30, rounded). Add a "lasts more than a year" tick on expenses that spreads the cost over the months it
     lasts. Example: ₱5,000 over 36 months is ₱138.89 a month, not ₱5,000 in one month. Payouts are safe either
     way, because spare cash drops by the full amount on the day it is paid. The tick keeps month-to-month profit
     comparable.
   - **The accountant confirms how the shop pays income tax.** One possible choice is the 8% income tax on sales
     above ₱250,000, which replaces both the graduated income tax and the 3% percentage tax. If you take it, the
     tax line becomes an income tax, and EBITDA adds it back. At 3%, the percentage tax would be ₱974.40 since
     opening (₱682.80 in November). It stays inside EBITDA either way.
   - **An investor or lender asks for EBITDA.** Quote the line from step 1. Build nothing more until one of the
     first three happens.
3. **Better use of the effort: record the missing running costs.** Rent, pay and the owners' time are ₱0 in the
   records, so every profit line is overstated, EBITDA included. Each ₱1,000 a month is 9.9% of November's profit.

**What would make this wrong:** one of the two expense rows bought something that lasts (the owner can confirm), or
the supplier charges interest on what is owed. Either would make EBITDA and Net profit differ by that amount.

## Assumptions

- [A1] EBITDA = net profit + interest + income tax + depreciation and amortisation. Taxes on sales (percentage
  tax, VAT, excise) stay in as costs.
- [A2] The two expenses are running costs: a ₱640 one-off cost on 9 Nov whose note names people but no item, and
  ₱100 of gas on 24 Nov.
- [A3] Shipping is part of the stock's cost (landed cost), not an asset.
- [A4] What is owed to the supplier carries no interest.
- [A5] Owner's money and Investment payments are owner capital, never paid back.
- [A6] The equipment trigger (₱5,000) and the 36-month life are judgment calls, picked to illustrate.

## Open questions and sources

- Owner: did either expense buy something that lasts? Does the shop use equipment the owners paid for that is
  not in the app? Is any money coming that must be paid back?
- Accountant: the business form and how its income tax is paid (8% option or graduated rates plus 3% percentage tax).
- Shop data: `finance_report` for Oct, Nov and 1–6 Dec run as the owner and rolled back; `expenses`,
  `stock_batches`, `batch_payments`, `capital_contributions`, `fund_releases`, `sales`, `sale_payments` and
  `batch_matches()`, read 6 Dec 2026 at 20:37 Manila.
- Percentage tax back to 3% from 1 Jul 2023: [KPMG Philippines, InTax July 2023](https://kpmg.com/ph/en/home/insights/2023/07/intax-july-2023-issue1-volume1.html).
  The 8% option on sales above ₱250,000, in place of graduated income tax and percentage tax:
  [PwC Philippines, Taxwise or Otherwise, 2022](https://pwc.com/ph/en/tax/tax-publications/taxwise-or-otherwise/2022/convenience-vs-tax-savings-weighing-individual-tax-rate-options.html).
  Both read 6 Dec 2026. Confirm with the accountant.

## Checked (7 Dec 2026)

- **Independent recompute:** every figure rebuilt from the raw tables with separate SQL and a separate script,
  and against `finance_report`. No difference over ₱1. The balance ties at 26 Oct, 31 Oct, 30 Nov and 6 Dec.
- **Devil's advocate** (argued "add EBITDA now"): agrees with no EBITDA line, with these changes, now made above:
  - EBITDA = **Net profit**, not Operating profit, once a percentage tax rate is set (at 3%: ₱13,833.40 since
    opening, ₱974.40 under Operating profit).
  - Two questions matter more than EBITDA:
    1. **Accountant, before the first BIR return (about 25 Jan 2027):** which income-tax route. The 8% option is
       chosen on the first return of the year and only for sole traders with sales of ₱3M or less. The app's tax line
       (rate × net sales) cannot show the 8% option's ₱250,000 yearly deduction.
    2. **Owner:** is the manager a co-owner or paid by profit share? A co-owned business is taxed as a corporation;
       a profit share paid as pay is a running cost that would lower profit (and EBITDA).
  - The ₱100 "gas" on 24 Nov is charged to Batch 2 and may be fuel for a pick-up (a restocking fee, not utilities).
    No effect on totals: all of Batch 2 sold in November.
