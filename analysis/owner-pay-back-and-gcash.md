# Owner money: paid back or kept in? And where the money sits

8 Dec 2026, live data read-only at 05:00 Manila (as the owner, rolled back). Numbers: `owner-pay-back-and-gcash.py`
(31 checks). No buyer or staff names.

## 1. Bottom line

- **Record money the owner puts in to cover a pick-up as a debt: "Owed to the owner".** Pay it back before any profit
  payout. Batch 4's ₱1,244 is owed to the owner. Batch 1's ₱5,039 stays kept in (owner capital) until the owner says
  otherwise.
- **The shop can't pay anything back today.** Cash is ₱0, so Can pay back now is ₱0 and Safe to distribute is ₱0. If
  the owner sets Batch 5's reserve at its Suggested ₱12,646, the ₱1,244 can be paid back from about **20 Dec**, 9 times
  in 10. Do it before recording Batch 5's order: after that, Finance also holds Batch 6's reserve. At the Minimum
  (₱5,276) it is about **12 Dec**. Either way, Batch 5 is still paid in full on pick-up 4 times in 5.
- **Track two places: the register and GCash.** The fund = register + GCash. Add a **Cash out GCash** button (its fee
  is a Payment fees expense) and a **count** that sets the GCash balance. The money involved is small: ₱690 by GCash
  since opening, 2.7% of what came in. What it buys is a register figure the owner can trust: today the app says the
  drawer "should" hold −₱690.
- **Decisions needed from the owner:** Batch 1 kept in or paid back; how much shop money is in GCash now; and the rule
  "pay the owner back before profit payouts", which the manager should hear from the owner.

## 2. Situation, complication, resolution

- **Situation.** At Batch 4's pick-up (7 Dec) the fund paid ₱7,970 and the owner paid ₱1,244 of his own money. The
  app records all owner money as capital that is never paid back (the owner's decision on 26 Nov). Owner capital is
  ₱6,283: Batch 1's ₱5,039 and Batch 4's ₱1,244.
- **Complication.** The owner now sees Batch 4's money as owed back to him ("how much does the company owe to the
  owner") and wants a pay-back button. If the app keeps treating it as capital, the next profit payout gives the
  manager a third of cash that is really the owner's loan. The app also keeps one fund and doesn't know where the money
  is, so the register card can't be right once anything moves through GCash.
- **Resolution.** Each piece of owner money is marked "To be paid back" or "Kept in the shop". Owed to the owner is a
  debt, paid in a fixed order: tax, suppliers, next-order reserve, then the owner, then profit payouts. Two money
  places, register and GCash, with a cash-out and a count.

## 3. Issue tree (★ = prioritised)

- How should the shop treat and show owner money and where money sits?
  - ★ A. What is the owner's money: a debt or capital? (Q1)
    - A1 Money put in for a pick-up (Batch 4) ★
    - A2 The starting stock (Batch 1) ★ (owner decision)
    - A3 Investment money (from outside, later)
  - ★ B. Paying it back (Q2)
    - B1 From what: spare cash after tax, suppliers and the reserve ★
    - B2 In what order against profit payouts, and fairness to the manager ★
    - B3 Safe to distribute while the owner is owed ★
    - B4 Protecting the next pick-up ★
    - B5 How it shows on the Scorecard and in Risk
  - ★ C. Where the money sits (Q3)
    - C1 Places: register and GCash ★
    - C2 Which records need "paid from" ★
    - C3 Cash-out and its fee ★
    - C4 Opening balance and counts ★
    - C5 Maya, card and bank (₱0 so far; left out for now)
  - D. Rules to decide (Q4): interest, a lending cap, outside money, a separate GCash

Left out on purpose: interest calculations beyond a check (too small to matter), and multi-wallet tracking (no
Maya, card or bank money so far).

## 4. Analysis

### 4.1 The balance under each choice (8 Dec)

Total assets are ₱17,350.60: ₱0 cash, ₱7,820 owed by buyers, and ₱9,530.60 of stock. Paying back or keeping in only
moves money between two lines on the right-hand side. Cash and profit don't change.

| Choice | Owed to the owner | Owner capital | Profit kept |
|---|---|---|---|
| Today (all kept in) | ₱0 | ₱6,283 | ₱11,067.60 |
| **A: Batch 4 paid back, Batch 1 kept in (assumed)** | **₱1,244** | **₱5,039** | ₱11,067.60 |
| B: both paid back | ₱6,283 | ₱0 | ₱11,067.60 |

The new identity: cash + receivables + inventory + on the way (+ paid ahead) = tax payable + owed to suppliers + **owed
to the owner** + owner capital + profit kept. The script checks it under all three choices.

**So what:** the change is safe for the books. It only decides whether ₱1,244 or ₱6,283 comes back to the owner ahead
of profit payouts.

### 4.2 Why a debt (Q1)

- **It matches what the owner meant.** He covered a short fund at pick-up and asked how much the company owes him.
- **It is fair.** The profit split is 2 : 1 whatever capital each person puts in. Money kept in earns the owner
  nothing extra, so treating a pick-up top-up as capital moves value from the owner to the shared payout. The 26 Nov
  analysis already found this: a payout that the owner then tops up is "a transfer from the owner's own money to the
  shared payout" (`cash-and-capital.md` §4.9). Batch 4 did exactly that: ₱4,232 was paid out on 25 Nov, and the owner
  put in ₱1,244 on 7 Dec.
- **Batch 1: keep it in** (recommended; owner to confirm).
  - The shop needs working capital: ₱17,351 is tied up in stock and what buyers owe, against ₱0 cash. About 75% of
    sales are on credit.
  - Paying Batch 1 back would push profit payouts back by about ₱5,039 (about 4–6 days of the fund's growth) and make
    the next owner top-up more likely.
  - The 25 Nov payout took exactly the spare cash then (₱4,232). If Batch 1 had been owed, spare cash would have been
    −₱807 and the payout refused. The manager's ₱1,410.67 would have come before the owner's ₱5,039. Past payouts
    stand (no clawback), but this is another reason to leave Batch 1 as it was decided.
  - "Kept in" should still mean "the owner's money": it is returned to him first if the shop closes, or if he later
    decides to take it out (the same Pay back button, against capital).

### 4.3 Paying back: from what, in what order, and the cap (Q2)

**The order cash pays things in:**

1. Tax still to pay.
2. Owed to suppliers.
3. The inventory reserve: the next order.
4. **Owed to the owner.**
5. Profit payouts (split owner : manager 2 : 1).

**Can pay back now** = the lower of Owed to the owner and (cash − tax reserve − owed to suppliers − inventory reserve),
at least ₱0. It is not capped by profit kept, because a pay-back is not profit.

**Safe to distribute** = the lower of profit kept and spare cash, where spare cash now also takes off Owed to the owner.
So no profit payout happens while the owner is owed.

**Blocked when it would leave too little for the next pick-up?** Yes, through the reserve:

- The reserve comes before the owner, so the cap above already protects the next order.
- A pay-back is also refused while Finance is asking for a new reserve. That is the case today: Batch 4 used ₱8,270 of
  the 1 Dec ₱10,500, leaving ₱2,230 for Batch 5, whose Minimum is ₱5,276. Without this rule, the owner could be paid
  back from money that Batch 5 needs, and then have to lend it again at pick-up.
- Risk's hold (₱516 now: a month of running costs, because Batch 5 is covered on pick-up 4 times in 5) is looser than
  the reserve, so it adds nothing here.

**When it can be paid back** (the app's own money odds, 9 times in 10):

| Batch 5 reserve set at | Owed: Batch 4 only (₱1,244) | Owed: Batches 1 + 4 (₱6,283) |
|---|---|---|
| Minimum ₱5,276 | 12 Dec (needs ₱6,520) | 18 Dec (₱11,559) |
| **Suggested ₱12,646 (recommended)** | **20 Dec (₱13,890)** | 24 Dec (₱18,929) |

Batch 5's order-by day is 20 Dec, with pick-up about 25–29 Dec. On pick-up the fund is ₱20,452 4 times in 5. After a
₱1,244 pay-back that is ₱19,208; after ₱6,283 it is ₱14,169. Both still cover Batch 5's ₱12,646.

**The window.** Pay back just before Batch 5's order is recorded, about 19–20 Dec, when Can pay back now shows the
amount. Once the order is recorded, Finance holds two things: Batch 5's cost (owed to the supplier until pick-up) and
the reserve it then asks for, for Batch 6. That is the same rule Safe to distribute follows today. The pay-back then
waits for the next window, just before Batch 6's order (order-by about 6 Jan). With the reserve at the Minimum, the
window opens about 12 Dec, well before the order.

**Fairness to the manager.** A pay-back is never profit, so it never changes the manager's share of profit, only when
it is paid:

- Profit kept stays ₱11,067.60. The manager's third of it is ₱3,689.20 either way.
- Example: two payout rounds with ₱5,000 and ₱7,000 of spare cash.
  - Paying the owner back first leaves the manager ₱1,252 after round 1.
  - Paying profit first gives the manager ₱1,666.67 after round 1.
  - After both rounds the manager has ₱3,585.33 either way.
- Paying profit first only hands the manager a third of the debt early: ₱414.67 for Batch 4, or ₱2,094.33 if Batch 1
  is owed too. If the shop stopped before paying the owner back, that money would have gone to the manager. **Debt
  before profit is the fair order.**

**Interest: none** (recommended). At the owners' 3% a month, Batch 4's ₱1,244 for 13 days is ₱16.17 (₱5.39 of it the
manager's third). Even Batch 1's ₱5,039 for 58 days would be ₱292. Revisit the rule if a loan passes ₱10,000 or 60
days.

**Scorecard and Risk:**

- In the cash walk, Paid back to the owner is its own step: financing, like Payouts. Owner loans coming in count under
  Owners in, as today.
- Cash from running the shop, its "why" and its status don't change: owner money in and pay-backs are both left out,
  so the rule stays "made ≥ payouts".
- Under "now", show Owed to the owner beside Safe to distribute and Owner capital.
- Risk → Payout adds one line: "Pay the owner back first: owed ₱1,244, can pay back now ₱0". The Suggested payout is
  still never more than Safe to distribute, which now waits for the owner.
- Planning (`batch_plan`, the fund on pick-up) does **not** take off Owed to the owner, because the next order comes
  first.

### 4.4 Cash and GCash (Q3)

- **Is it worth it? Yes, the 80/20 version.**
  - The money is small. ₱690 came in by GCash since opening, 2.7% of ₱25,650. In 1–7 Dec it was 14.3%.
  - What tracking buys is accuracy. The register card says the drawer "should" hold **−₱690**, which is impossible, and
    the owner counted ₱0. Finance's cash (₱0) is right; only the split between places is unknown.
- **Two places.**
  - **GCash** is tracked: the last count, plus money in by GCash (sales, collections, owner money put in by GCash),
    less money paid from GCash, less cash-outs.
  - **Register** = fund − GCash. The two always add up to Finance's cash by construction.
  - Maya, card and bank count with GCash (labelled "GCash, also Maya, card, bank") until one of them passes ₱1,000 in a
    month.
- **Which records need "paid from":**

| Record | Paid from | Default |
|---|---|---|
| Supplier payment from the company fund | Register / GCash | Register |
| Expense (incl. Taxes paid) | Register / GCash | Register; **Payment fees default GCash** |
| Profit payout | Register / GCash | Register |
| Pay-back to the owner | Register / GCash | Register |
| Owner money put in as cash (capital or loan) | Into Register / GCash | Register |

  Supplier payments made with the owner's own money need no place: they never touch the fund.
- **Cash out GCash** (owner or manager): the amount taken out of GCash, the fee (default ₱0), the day and a note.
  - GCash goes down by the amount + fee; the register goes up by the amount.
  - The fee is an expense under Payment fees, paid from GCash. It is the only part that lowers the fund.
  - It is refused above the GCash balance in the records ("Count GCash first").
  - Fees from GCash's own fee page (updated 10 Mar 2026): 2% at partner outlets, so ₱13.80 on ₱690; ₱18 by RCBC Scan
    to Withdraw. A swap (the owner puts his own cash in the drawer and keeps the shop's GCash) is ₱0 and is recorded the
    same way.
  - At December's share, cashing out everything at 2% would cost about ₱53 in a November-sized month; at the
    since-opening share, about ₱10. Cheaper still: pay the supplier or expenses straight from GCash, now that it can be
    recorded.
- **Opening and counts.**
  - A **GCash count** sets the GCash balance. This is the opening, and any later check. It moves money between the two
    places, never into profit and loss.
  - A **register count** is a check. It shows the difference, with the usual reasons (the register card's list), and
    the owner records what is missing.
  - Opening today: GCash ₱0 and register ₱0 (counted), which matches the fund's ₱0.
  - If the owner says GCash holds ₱Y of shop money, then the owner paid ₱Y more of Batch 4 than recorded. Fix: company
    ₱7,970 − Y, owner ₱1,244 + Y, so Owed to the owner = ₱1,244 + Y. With Y = ₱690: ₱7,280 company and ₱1,934 owed.
- **What Finance shows** (Overview, top):
  - Where the money is: Register ₱0 · GCash ₱0 · Total ₱0 = Cash.
  - Owed to the owner ₱1,244 · Can pay back now ₱0, with a Pay back button (owner).
  - Buttons: Cash out GCash, Count.
  - The "In the register" card becomes exact: register = fund − GCash.

### 4.5 Rules to decide (Q4)

- **A cap on lending.** No hard cap: blocking the owner's own money would empty the shelf. Instead, Owed to the owner
  shows **Watch** when it is more than 30 days old, more than one batch's Suggested (₱12,646 now), or the owner lent at
  two pick-ups in a row. Lending twice in a row means payouts or orders are too big (finding 2: payouts compete with
  the next order).
- **Loan record before outside money.** "Investment" stays kept in (equity) until a loan record exists. Before any
  outside money comes in, record the lender, amount, interest, due date and whether it is paid before or after the
  owner. Equity from an investor changes the 2 : 1 split. Both need an accountant and a written agreement.
- **A shop GCash.** If GCash payments land in the owner's personal wallet, shop money and personal money mix. That is
  a counting risk and a tax-record risk. A separate wallet for the shop (or at least a weekly GCash count) keeps the
  places honest.
- **This reverses a written rule.** The 26 Nov decision and the Finance guide say "Owner money put in on pick-up is owner
  capital … not paid back". The Finance guide, Help/SOPs and HISTORY change in the same push.

## 5. Recommendations (ranked by pesos × feasibility)

| # | What | Owner | When | First step | KPI (target, review) |
|---|---|---|---|---|---|
| 1 | Mark owner money: Batch 4 ₱1,244 to be paid back, Batch 1 kept in | Owner (answer), build | This week | Confirm Batch 1 | Owed to the owner (₱0 within 30 days of each loan; Monday review) |
| 2 | Pay-back order and caps in SQL (Can pay back now; Safe to distribute takes off what is owed; refused while a reserve decision is due) | Build | With #1 | Migration + tests | Payouts made while the owner was owed: 0 |
| 3 | Set Batch 5's reserve at its Suggested ₱12,646 (at least ₱5,276), then pay back about 19–20 Dec, before recording Batch 5's order | Owner | Today; 19–20 Dec | Finance → Inventory reserve | Reserve status On track (Risk, weekly) |
| 4 | Two places, paid-from, Cash out GCash, Count; opening count | Build, then owner | With #1 | Owner: say ₱Y in GCash | Register difference at count: ₱0 (weekly) |
| 5 | Tell the manager the rule (debt before profit; totals unchanged) | Owner | Before the next payout | Help → Finance rule text | — |
| 6 | Avoid cash-out fees: pay from GCash, or swap | Owner | Ongoing | — | GCash fees a month (₱50 or less; monthly review) |

## 6. Risks and what would prove this wrong

- **Lending becomes a habit.** Mitigation: the Watch at 30 days or two pick-ups in a row; Risk's payout hold.
- **The manager reads it as a cut.** Mitigation: show that only timing moves (₱414.67 later for Batch 4); the totals
  are the same.
- **GCash records are incomplete or mixed with personal money.** Mitigation: count weekly; a separate wallet.
- **A low reserve lets a pay-back drain the next pick-up.** Mitigation: refused while a reserve decision is due; Risk
  shows the reserve against the Minimum.
- **Proves it wrong:**
  - The owner sees Batch 1 as a loan too (then use choice B: ₱6,283, about 24 Dec).
  - GCash keeps passing 20% of collections (then the separate wallet and Maya / bank places move up).
  - The owner lends again at Batch 5's pick-up (then payouts or order size need a hard hold).

## 7. Next 30 / 60 / 90 days

- **30 (to 7 Jan):**
  - Owner answers Batch 1 and ₱Y in GCash. Set Batch 5's reserve.
  - Build: migration, tests, Finance and batch-form changes, docs.
  - Pay back ₱1,244 about 19–20 Dec, before Batch 5's order is recorded. First profit payout after Batch 5's pick-up,
    once Batch 6's reserve is set.
- **60 (to 6 Feb):** at the 4 Jan review, confirm: no interest, the Watch rule, and whether to open a shop GCash.
  Check GCash fees a month.
- **90 (to 8 Mar):** with the accountant, before the first return (about 25 Jan): tax treatment of pay-backs and
  payouts, and a loan template before any outside money.

## 8. Open questions, data gaps, sources

- **Open:**
  - Batch 1 kept in or paid back.
  - Shop money in GCash now (₱Y).
  - Does GCash land in a personal wallet?
  - Is the manager a co-owner? This affects tax, and whether the manager could lend on the same terms.
- **Data gaps:**
  - Only one GCash receipt so far (₱690, 2 Dec), so the GCash share is noisy.
  - Pay-back dates rest on the app's collection odds: 75% credit share, Very late after 18 days.
- **Sources:**
  - The shop's records, 8 Dec 2026 05:00 Manila: `finance_report`, `batch_plan`, `risk_report`, `fund_odds`.
  - GCash fees, updated 10 Mar 2026: https://gcash.com/terms-and-conditions/fees
  - GCash Help, cash out at Partner Outlets (2% fee), read 8 Dec 2026:
    https://help.gcash.com/hc/en-us/articles/39566551006361

## 9. The rule set (for the build)

1. **Owner money is marked.**
   - Each supplier payment with Owner's money, and each capital entry, is "To be paid back" (the default) or "Kept in
     the shop". Only the owner changes the mark.
   - Investment is always kept in.
   - Batch 4's ₱1,244 is to be paid back; Batch 1's ₱5,039 is kept in until the owner answers.
2. **Owed to the owner** = owner money marked to be paid back − pay-backs. It is a debt on Balance.
   - Owner capital = the rest (kept in + investment).
   - Identity: cash + receivables + inventory + on the way (+ paid ahead) = tax payable + owed to suppliers + owed to
     the owner + owner capital + profit kept.
3. **Order of money:** tax → owed to suppliers → inventory reserve → owed to the owner → profit payouts (2 : 1).
4. **Can pay back now** = min(owed to the owner, cash − tax reserve − owed to suppliers − inventory reserve), at least
   ₱0.
   - Not capped by profit.
   - `pay_back_owner` refuses more than that, and refuses while Finance asks for the next reserve.
5. **Safe to distribute** = min(profit kept, spare cash), where spare cash also takes off owed to the owner.
   - `release_profits` and `update_fund_release` follow, through `finance_now`.
   - `period_report_at` (safe_now, spare_now) and `risk_report` (v_safe) work out the same thing inline. Change all
     three, ideally through one helper, with a test that they agree.
6. **A pay-back** is recorded by the owner only: amount, day, paid from, note.
   - It lowers cash and owed to the owner. It is not an expense, not a payout, not split.
   - It can be edited or deleted under the same caps. It gets the audit trigger.
   - The total paid back can never exceed what was lent. A mark can't change to "kept in" if that would leave more
     paid back than owed.
7. **No interest** on owner loans. Revisit above ₱10,000 or 60 days.
8. **Scorecard:** a "Paid back to the owner" step in the cash walk; Cash from running the shop and its status are
   unchanged; Owed to the owner is shown under "now".
9. **Planning:** the fund now, the fund on pick-up and Suggested don't take off owed to the owner.
10. **Places:**
    - Fund = Register + GCash.
    - GCash = the last GCash count + GCash in since it − paid from GCash since it − cash-outs (amount + fee).
    - Register = fund − GCash.
    - Maya, card and bank count with GCash.
11. **Paid from** (Register | GCash) on: company-fund supplier payments, expenses, payouts and pay-backs. "Into" on
    owner money put in as cash. Default Register; Payment fees default GCash. A GCash money-out is refused above the
    GCash balance ("Count GCash first").
12. **Cash out GCash** (owner, manager):
    - GCash goes down by the amount + fee; the register goes up by the amount.
    - The fee is an expense under Payment fees, from GCash (default ₱0).
    - A swap with the owner's own cash is the same record with a fee of ₱0.
13. **Counts** (owner, manager): a GCash count sets the GCash balance. A register count shows the difference and the
    reasons, and never posts to profit and loss. Opening: GCash ₱Y (₱0 unless the owner says otherwise; if more, move ₱Y of
    Batch 4 from company to owner, to be paid back).
14. **Watch:** Owed to the owner is more than 30 days old, more than one batch's Suggested, or the owner lent at two
    pick-ups in a row. There is no hard cap on lending.
15. **Before outside money:** a loan record (lender, amount, interest, due date, order against the owner's loan). An
    investment changes the split only by a written agreement (accountant).

## 10. Built (8 Dec)

Built in `supabase/migrations/20261208000000_owner_pay_back_and_gcash.sql` with `…01_owner_money_rpcs.sql` and `…02_owner_money_reports.sql` (database checks 0 | 780), Finance →
Overview (Owed to the owner, Where the money is), Help SOPs 18 and 19, and the Finance guide. Where the build differs from
§9:

- **Strict order (rule 5).** Safe to distribute is ₱0 while anything is owed to the owner, not "spare cash − owed". Pay
  the owner back first; to pay out profit while still owed, the owner marks that money Kept in. A refused payout says
  which step is in the way (owed and can pay back, reserve due, or no cash left after tax, suppliers and the reserve).
  One helper (`payout_limits`) feeds Finance, the Scorecard and Risk.
- **The reserve.** Owner money to be paid back is the company's cost, so it uses up the inventory reserve and Finance
  asks again; only kept-in owner money and investment are not the company's.
- **The owner's answers (rule 1, rule 13).** Batch 1's ₱5,039 stays kept in. GCash, Maya and the bank held no shop money,
  so the opening GCash count is ₱0 and Batch 4's split stays ₱7,970 company, ₱1,244 owner.
- **Four places, not two (rules 10–12).** Register, GCash, Maya and Bank (bank transfers and card payments), each with
  its own balance, counts and refusal. "Cash out GCash" is **Move to cash**, from any of the three, with its fee.
- **Counts (rule 13).** The register: owner and manager, only checks. GCash, Maya and the bank: owner only, and the first
  count is the opening count. A count's difference moves into the register's figure. Enter the day's payments first,
  then count.
- **Pay-back days (rule 6).** Today or up to 7 days back; the owner's edit up to 400 days. The mark applies from the day
  the money was put in.
- **A manager can't turn the owner's money into an investment** (only the owner decides whether it is paid back).

Not built (in `docs/HISTORY.md` open items): the Watch on Owed to the owner (rule 14), holding a month of running costs
back from a pay-back (₱740 of expenses since opening, tiny today), an "owner pays the rest" split on the pick-up form,
the outside-loan record (rule 15), and a record for cash put from the drawer into GCash or the bank.
