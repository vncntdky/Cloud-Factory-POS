# Finance guide

How the money screens work: **Home**, **Sales → Money**, **Sales → Expenses** and **Sales → Reports**. Amounts are worked
out live from sales, payments, stock, batches and what was paid to suppliers for them, expenses, owner money, pay-backs to
the owner, moves to cash, counts and payouts.

- **Money** is as of today: Can pay out, Cash on hand, Where the money is, Payouts, Money set aside for the next batch,
  Owed to the owner, and Settings (the tax rate and the profit split).
- **Expenses** is every expense, by month. **Add expense** is at the top right there and on Money.
- **Reports → Batches**: **Compare batches** (owner) sets one batch beside another; **Profit by batch** shows what each
  earned, and the split.
- **Reports → The books** are the statements: Profit & loss, Cash flow and Balance. Pick **Since opening** or any month at
  the top.
- **Reports → Every week**: **Weekly review** (a week, month or quarter in six parts), **Empty shelves** (what sold-out
  days cost, and why) and **Risks** (what could go wrong next, in pesos).
- **Stock → Next batch** plans the next order from the same numbers, as a range: a **Minimum**, a **Maximum** and the
  **Suggested** order.

Their rules are below. Figures dated 30 Nov 2026 (the shop at 18:45 that day, before Batch 4 was ordered) and 25 Dec 2026
(08:38 that morning) are examples. The pages show today's. The app's Help → Planning says the same in shorter words.

## Home — the day on one page

Home shows each figure once, by the same rules as the pages it opens.

| On Home | How it's worked out | 25 Dec example |
|---|---|---|
| To do today | What the reports mark Act now or Watch, Act now first: three lines at most | Set money aside for Batch 6 (Act now) |
| Can pay out | Cash − tax not paid yet − owed to suppliers − the next batch, never above the profit kept, ₱0 while the owner is owed (see The rules) | ₱0: Batch 6 comes first |
| Cash on hand | The register, GCash, Maya and the bank: today's Closing cash | ₱5,767 |
| Sold today | Net sales rung up today, paid or not | ₱0 (yesterday ₱990) |
| Owed by buyers | Every sale not paid yet. Under it, what is likely to come in by the 7th day counted with today, on average over a slow, a usual and a fast week, to the nearest ₱100 | ₱9,850 (about ₱4,900 by Thu 31 Dec) |
| Next batch | The order-by day, the Suggested, and Money by pick-up: the fund on pick-up 4 times in 5, rounded down | Order Batch 6 by Mon 28 Dec; ₱11,900 or more |
| Batch so far | Pods sold since the newest batch arrived, next to what earlier batches had sold at the same age (with 3 or more to compare). Slower than all of them is Watch | Batch 5: 6 pods in 1.7 days, Usual (2 to 17) |
| The month so far | Net profit, Sold a day, Gross margin, Lost to empty shelves, Cash from running the shop and Owed in days of sales, with the month before under each. Days 1 to 7 show the month before | December: net profit ₱8,988 (November ₱10,149) |

## The statements

### Profit & loss — Accrual (counted when sold, paid or not)

| Line | How it's worked out |
|---|---|
| Gross sales | Every completed sale in the period, at the prices charged (reseller prices included), before discounts |
| Discounts | Taken off at the till |
| **Net sales** | Gross sales − discounts |
| Cost of goods sold | Pieces sold × landed cost |
| **Gross profit** | Net sales − cost of goods sold; margin = ÷ net sales |
| Operating expenses | Salaries, rent, utilities, supplies, payment fees, other (not Taxes paid) |
| Stock count differences | Counts and losses at landed cost (shown only when there are any) |
| **Operating profit** | Gross profit + count differences − operating expenses |
| Percentage tax (est.) | Net sales × the owner's rate |
| **Net profit** | Operating profit − tax. Before income tax: none is recorded in the app |

**Reseller orders** (under Profit & loss, shown when there are any). These are sales an owner or manager rang up
with Reseller price: each price typed at Checkout, ₱1 up to the regular price, no discount, the reseller's name
required, paid at checkout. A reseller order is never Not paid yet, so it never adds to Receivables.

They are already in Gross sales, Net sales and Cost of goods sold, at what the reseller paid. The block shows:

- **Reseller sales**, with the orders and the pieces;
- their **Cost of goods sold** (landed, first in first out);
- the **Gross profit on them**.

Example: 10 V2 pods at ₱280 = ₱2,800, cost ₱1,511, gross profit ₱1,289 (46%).

A price above the landed cost (₱151.07 a V2 pod on 12 Dec) makes money on the piece. Pieces taken from the shelf
your own buyers would have bought at ₱320 earn ₱40 less each instead (10 × ₱40 = ₱400 here), so order resellers'
pieces on top of the next batch.

**EBITDA** (what lenders and investors may ask for: profit before loan interest, income tax, and the wear of
equipment spread over the years it lasts) = Net profit while the shop has no loan, no equipment spread over years
and no income tax: ₱14,807.80 since opening (6 Dec). Don't add the percentage tax back: it is a tax on sales, a cost
of selling. So EBITDA equals Operating profit only while the tax rate is 0%; once a rate is set, it stays equal to Net
profit. When the first loan, the first item over ₱5,000 that lasts more than a year, or an income tax (for example
the 8% option) is recorded, add back that interest, wear or income tax (`analysis/ebitda-check.md`).

### Cash flow — Cash (counted when money moves)

| Line | Source |
|---|---|
| Opening cash | Closing cash of the day before the period |
| + Owner money in | Capital entries (Balance → Record capital put in), to be paid back or kept in |
| + Customer receipts | Paid at the till, plus later collections, on the day collected |
| − Paid for stock | Payments to suppliers from the company fund, on the day paid (goods and restocking costs, before or after the stock arrives) |
| − Operating expenses | As in Profit & loss (a move to cash's fee is here, under payment fees) |
| − Taxes paid | Expenses recorded as Taxes paid |
| − Payouts | Profit paid out to the owner and the manager |
| − Paid back to the owner | Pay-backs recorded by the owner (shown only when there are any): not an expense, not a payout |
| **Closing cash** | The result (drawn as steps at the top). For today it is Cash on hand |

Stock paid with the owner's money or an investment isn't cash: it is owner money on Balance (owed to the owner, or
kept in). A move to cash doesn't change cash: the money only changes place (its fee does, as an expense).

**Cash from running the shop** (operating cash flow, counting stock the owners paid as if the shop paid it; here also
free cash flow, because the shop buys no equipment)
= customer receipts − paid for stock, whoever paid (Paid for stock above, plus stock paid with the owner's money or an
investment) − operating expenses − taxes paid. The same number = change in cash − owner money put in (capital
entries + stock the owners paid) + payouts + pay-backs to the owner. Owner money put in, pay-backs and
payouts are left out; stock the owners paid counts as stock, so it makes this figure lower, never higher. Home shows
the month's. The Weekly review shows it under Cash and payouts for a week, month or quarter: it is Collected − Stock − Expenses in the cash
chart above it (there, Owners in and Stock both include stock the owners paid, so the chart still ends at the closing
cash; Paid back is its own step, like Payouts, shown when the owner was paid back).

- **Why it differs from net profit**, each part by its effect on cash, adding up exactly: net profit − more owed by
  buyers − more stock (on the shelf and on the way) + more owed to suppliers + more tax payable. The Weekly review says
  them in one sentence, the reasons by size, then anything that partly offset them, and adds one when the owners paid
  stock in the period.
- **Status**, Month and Quarter: On track at ₱0 or more and at least the payouts made in the period; otherwise Watch.
  Never Act now: a planned pick-up can take a month below ₱0, and Risks already warns about pick-ups. A week has no
  colour, because one pick-up swings it.
- **Read 7 Dec**: October −₱2,799, Watch (₱2,240 collected, less Batch 1's ₱5,039 of stock, which the owners paid);
  November ₱5,442 against ₱4,232 paid out, On track (₱4,707 of its ₱10,148.60 profit wasn't cash yet: ₱4,170 more
  owed by buyers, ₱537 more stock); 1–6 Dec ₱2,690, which would fall to −₱6,524 if Batch 4's ₱9,214 were paid from the
  fund with nothing more collected (Watch, not Act now); since opening ₱5,333 against ₱4,232 paid out, On track.

### Balance — as of the period's last day

| What the business holds | | Owed + owners' share | |
|---|---|---|---|
| Cash | closing cash (the register, GCash, Maya and the bank) | Tax payable (est.) | tax estimated − taxes paid |
| Receivables | net sales − collected | Owed to suppliers | every batch's cost − what was paid for it |
| Inventory at cost | batches that arrived (goods + fees) − cost of goods sold ± count differences | Owed to the owner | owner money marked to be paid back − pay-backs (shown when not ₱0) |
| Stock on the way | orders not arrived yet, at cost | Owner capital | owner money kept in the shop (capital entries and owner's-money supplier payments not to be paid back) + investment |
| Paid to suppliers ahead | only when a batch was paid more than it cost | Profit earned | all net profit to date |
| | | Payouts | subtracted |
| **Total assets** | | **Owed + owners' share** | always equals total assets |

Cash + receivables + inventory + stock on the way (+ paid ahead) = tax payable + owed to suppliers + owed to the
owner + owner capital + profit kept. The database tests check it.

A batch's cost in full (its pieces at cost + shipping, tax, MOOE, other) counts from the day it was ordered, as
Stock on the way, and moves into Inventory the day it arrived. Each payment to the supplier counts on the day it
was paid. Under the balance, **Orders and suppliers** lists every order still on the way or not fully paid, and
**Owner money** lists every piece of owner money with its mark (To be paid back, Kept in, or Investment · kept in).
A line under the balance splits what the owners put in into paid back, owed and kept in.

### Owed to the owner — Today (Money)

Each piece of owner money (an owner's-money supplier payment, or a capital entry) is marked **To be paid back** (the
default for new owner money) or **Kept in** the shop. Investment is always kept in. Only the owner changes the mark
(Reports → Balance → Owner money → Mark kept in / Mark to be paid back, or the tick on the payment or capital form). The mark
applies from the day the money was put in, so a change also changes the Balance of earlier days.

| Line | How it's worked out |
|---|---|
| Owed to the owner | Owner money marked to be paid back − pay-backs |
| Cash after tax, suppliers and the money set aside | Cash − tax not paid yet − owed to suppliers − money set aside for the next batch |
| **Can pay back now** | The lower of the two, at least ₱0; ₱0 while Money asks how much to set aside for the next batch. Not limited by profit: a pay-back isn't profit |

**Pay back** (owner only): the amount (at most Can pay back now), the day (today or up to 7 days back; an edit can go
up to 400 days back), Paid from and a note. A pay-back lowers cash and Owed to the owner. It isn't an expense or a
payout, isn't split with the manager, and has no interest. The total paid back by any day can never be more than what
was lent by that day: the app refuses a pay-back dated before the money was lent, and refuses marking kept in,
removing or moving to a later day owner money that was already paid back ("That would pay the owner back more than the
owner lent by …").

The owner decided (8 Dec): Batch 4's ₱1,244 (the owner's part of its pick-up on 7 Dec) is to be paid back, and it was,
the same day. Batch 1's ₱5,039 stays kept in. So on 25 Dec nothing is owed to the owner, and owner capital is ₱5,039.

### Where the money is — Today (Money)

Four places: the **Register** (cash in the drawer), **GCash**, **Maya** and the **Bank** (bank transfers, also card
payments). Money in by a payment method goes to its place (card and bank transfer → Bank). Every money-out says where
it was **Paid from** (company-fund supplier payments, expenses, payouts, pay-backs); capital says where it was
**Put into**. Payment fees start on GCash, everything else on Cash.

| Line | How it's worked out |
|---|---|
| GCash, Maya, Bank (each) | Its last count + money in there since − money paid from it since − moves to cash since (the move's fee is an expense paid from that place). With no count yet: since opening |
| **Register** (Should be in the register) | All the cash − GCash − Maya − Bank: what the drawer should hold |
| Cash on hand | The four together: today's Closing cash |

Under "How the register figure is worked out", the register's own lines add up to it: cash sales and collections +
owner money put into the register + moves to cash − stock paid from the register − expenses paid from the register −
taxes paid − payouts and pay-backs from the register ± what GCash, Maya and bank counts found short (+) or over
(−). Money received by GCash, Maya, card or bank, and fees paid from those places, show on each place's row
(Received since …, Paid from … since).

- **Move to cash** (owner, manager): money taken out of GCash, Maya or the bank as cash for the drawer (a partner
  outlet, an ATM, or a swap with the owner's own cash). The place goes down by the amount + fee; the register goes up
  by the amount. The fee is a Payment fees expense paid from that place (GCash: 2% at partner outlets, ₱13.80 on ₱690;
  ₱0 for a swap or a free bank withdrawal). Dated today or up to 7 days back. To change one, undo it (its fee goes too)
  and record it again.
- **A money-out of GCash, Maya or the bank** above what that place holds in the records is refused ("GCash holds only
  ₱X in the records…"). If it really holds more, the owner counts it first. A money-out from the register is never
  checked against the drawer; the forms show "The register holds ₱X in the records" when it is more.
- **Counts** are made now. A **register** count (owner, manager) only checks: it says matches, short or over and
  changes nothing. A **GCash, Maya or bank** count (owner only) sets what that place holds from then on; the first
  count of a place is its **opening count**. Enter the day's GCash, Maya and bank payments first, then count: a payment
  made before the count but entered after it, the same day, counts twice.
- **A count's difference moves into the register's figure.** A GCash count ₱10 short makes the register "expect" ₱10
  more until it is explained; the Register line says so until the next register count. Short: record the fee or
  payment that came out of it (Paid from that place), or a Move to cash. Over (Watch): a payment received there not
  entered yet.
- **A sale voided after a count**: a GCash, Maya or bank sale made before that place's last count and voided after it
  lowers the register's figure, not the place's, until the place is counted again.
- **When the drawer count is off**: lower by cash taken out of the drawer and not recorded, or by a payment from the
  drawer not recorded yet (record it on its batch, as an expense or a pay-back); higher by a starting float not
  recorded as owner money; off by anything recorded as Cash that was paid from GCash, Maya or Bank, or the other way
  round (edit its Paid from). A register below ₱0 means some payments recorded from the register came from elsewhere.

On 8 Dec the owner said GCash, Maya and the bank held no shop money. So GCash's opening count is ₱0 (the ₱690 the
records had there is taken as already moved to the drawer or spent), and Maya and the bank have received nothing yet.
For one day only, use Sales → Today.

### Profit by batch — Accrual, since opening

The running net profit lists every batch, oldest first, with its net profit so far, the owner's and the
manager's share of it, and the running total. Under it, each batch has its full statement:

| Line | How it's worked out |
|---|---|
| Gross sales, discounts, **net sales** | The batch's pieces sold, first in first out; reseller pieces at what the reseller paid |
| Goods sold, restocking fees | What the pieces sold cost: unit cost + their share of the batch's fees |
| **Gross profit** | Net sales − the two lines above |
| Each expense charged to the batch | One line per expense (date, note) |
| Stock count differences, percentage tax (est.) | Shown when there are any |
| **Net profit so far** | What is left |
| Pieces left at today's prices, what they cost, **net profit when sold out** | For batches still selling |
| What the batch cost in full | Goods, shipping, tax, MOOE, other, expenses; how much its sales have covered |
| **Split**: owner, manager | Net profit so far divided by the profit split (2 : 1 now), and each share when the batch sells out |

The running total closes with general expenses and ends at the shop's net profit, the same figure as
Profit & loss since opening. Sales of a product since removed, or of pieces sold beyond the stock count,
belong to no batch and show as their own row ("Not in any batch"). Sold-out batches start folded.

A batch's owner and manager shares are before the shop's general expenses, and a batch at a loss shows
negative shares. They are a guide to how each batch is doing, not a payout: what can be paid out is
**Can pay out** on Home and Money. Stock → Batches shows the same net profit so far and shares on each
batch's row, and each batch's own page has the full statement.

## Empty shelves — what sold-out days cost, and why

Week, Month or Quarter; This (so far) or Last (the one before). Each period uses its own pace and profit a piece, from
the 90 days to its last day, so the weeks don't add up exactly to the quarter.

| # | Line | How it's worked out | 30 Nov 18:45 example (1 Oct to 30 Nov 18:45) |
|---|---|---|---|
| A1 | **Profit lost to empty shelves, about** | Time with nothing on the shelf × the usual pace × profit a piece. Usual pace = pieces sold ÷ days with at least one flavour on the shelf, over the 90 days to the period's end. Profit a piece = Profit & loss's gross profit ÷ pieces, completed sales only. "About", because some buyers only wait | 5.37 days × 3.00 a day × ₱159.35 = ₱478 an empty day → **₱2,565** |
| A2 | Ordering on time would have saved | The Ordered late part (A3). Top end: plus No order day (A6) | ₱970; top end ₱2,430 |
| A3 | Ordered late | Each empty minute gets the first reason that fits. This one: an order placed in time (by the empty moment − the usual delivery days) would have had stock on the shelf. That day looks back at what really sold; the order-by day on Next batch comes earlier, because it keeps a spare | 2.03 days, ₱970 (Batch 3, 26–28 Nov) |
| A4 | Supplier slower than usual | The order was in on time but hadn't arrived after the usual delivery days. An order's time is when it was saved, if saved on its order day; otherwise noon of its order day | 0.28 days, ₱135 |
| A5 | Waiting for money | The company fund couldn't pay what was due when it was due (a pay-back to the owner counts as money out of the fund, like a payout) | ₱0 |
| A6 | No order day | The batch has no order day, so A3 and A4 can't be told apart | 3.06 days, ₱1,461 (Batch 2, 6–9 Nov) |
| A7 | Up to … if thin shelves lose sales too | The time the shelf was short of full (under 70% of the most flavours out at once) × the full-shelf pace, less what sold then, at least A1's pieces; × profit a piece. An upper bound, no colour | ₱14,609 |
| A8 | Ordering only at sell-out costs | The usual delivery days × the usual pace × profit a piece: one delivery's worth of empty days | ₱3,344 a batch |
| D1 | A payout made before the next order was covered | The lower of the latest payout and (the next batch's cost − the fund now), shown until a supplier payment follows the payout. The next batch = the batch on the way still owing, else Next batch's plan | ₱2,279 of the ₱4,232 paid out on 25 Nov |
| D2 | Money tied up in what buyers owe | What buyers owed at each day's end, averaged over the last 30 days, × 3% a month (the owners' cost of money) | about ₱123 a month (₱4,095 average) |
| D3 | Money tied up in stock | Inventory at landed cost × 3% a month | about ₱67 a month |

D1–D3 show for This period only. Colours: A1 On track with no empty time, Watch under 1 empty day a week, Act now at 1
a week or more; A3, A5 Act now above about an hour (0.05 day); A6 Watch above that; A4 Watch at half a day in a stretch,
Act now at 2 days or a batch on the way 2 days past due; D1 Act now above ₱0. A reason under 0.05 day is left out of the
sentences but counted in the totals.

## Risks — what could go wrong next, in pesos

Always as of now. **Expected loss = how likely × how much.** The register ranks the risks by it and adds them up
(about ₱1,559 on 25 Dec). A row is Act now at one empty day's profit or more (₱509 on 25 Dec), Watch at ₱100 or more. The
page doesn't show the codes R1 to R7; they are only for this guide.

| Risk | How likely | How much |
|---|---|---|
| R1 Shelf empty before the next batch arrives | Records: the chance the pods run out before the batch comes, by the order-by day's odds: how much the pods' sales swing, and the delivery's spread (4.5 to 9.5 days, usually 6.5, on 25 Dec) | The empty days when that happens, on average × ₱ an empty day |
| R2 Fund short on pick-up | Records: the chance short on pick-up (below) | What waiting for the money would cost |
| R3 Percentage tax due at 3% while the rate is 0% | Owner's figure, else 50% (assumed) | 3% × net sales to date; ₱0 once a rate is set |
| R4 Supplier slower than the usual delivery | Records: the chance delivery takes longer than usual | The average days late × ₱ an empty day |
| R5 Supplier can't supply for a week | Owner's figure, else 5% (assumed) | 7 × ₱ an empty day |
| R6 A payout leaves the next order short | Owner's figure, else 10% (assumed) | D1 above (else what is short at order) |
| R7 Bad debt | Records: expected bad debt ÷ owed | What buyers owe |

The owner sets R3, R5 and R6 at the Monday review (Risks → Risks this week → Set how likely → Save likelihood). History is kept; the
latest one counts. "Not reviewed this week" shows until all three were set in the last 7 days.

**Money for the next batch.**

- **Fund now** = cash − tax not paid yet − what arrived batches still owe suppliers. The money set aside counts: it is for
  this order. What a batch on the way still owes is the cost being tested, never taken off twice (₱5,767 on 25 Dec).
- **Short if paid at order** = the next batch's cost − the fund now (₱2,651 for the plan's ₱8,418 on 25 Dec). Watch
  while the supplier's terms are unknown, Act now when paying at order.
- **Fund on pick-up day** = fund now + what buyers are likely to pay by the day before + the shelf's own till sales
  (and their credit part likely collected) by then − running costs a day × days.
- **The money odds are exact.** Each open balance is paid by a given day or not, with the chance taken from how long
  past buyers took to pay in full (credit sales paid in full in the last 180 days, counting only those that reached the
  balance's age). Balances past Very late count as not coming. The app adds the chances up exactly (₱10 steps) and
  weighs each possible pick-up day by the delivery's spread. With a much larger credit book (about 70 or more open
  balances) the steps grow so a report stays quick: still exact to the step, and the total owed is kept to within half
  a step.
- **Three weeks, counted alike** (25 Dec). The odds are the plain average of a slow week (buyers take 1.5 times as long to
  pay, the shelf sells 0.6 of its pace), a usual one, and a fast one (0.75 of the time, 1.4 times the pace). With only the
  usual week, what buyers were to pay in the week ahead "4 times in 5" came in on 59% of 39 mornings; with the three, on
  92% (`analysis/key-dashboard.md`). It leans careful.
- **Chance short on pick-up** = how often the fund on pick-up is under the cost (0.2% for ₱8,418 on 25 Dec): On
  track under 10%, Watch 10–30%, Act now over 30%. **4 times in 5** (P20) = the fund reaches this in 4 cases out of 5
  (₱11,912); it is the Next batch plan's money cap, and Home's Money by pick-up. Also shown: the average, what it reaches
  19 times in 20 (₱9,962), and two what-ifs: a delivery 2 days faster than usual (4.5 days on 25 Dec) and collections 1.5 times slower.
- **Profit lost waiting for the money** = the days after pick-up the fund is still short × ₱ an empty day.

**Credit (Late and Very late).** From credit sales paid in full in the last 180 days, days to collect = the last
payment's day − the sale's day. Usual = half paid within; **Late** after 4 in 5 had paid; **Very late** after 19 in 20
had paid, and at least 7 days after Late. Open balances don't change these days. Fewer than 10 paid: 7 and 30 days.
On 25 Dec: 9 / 16 / 23 days from 65 paid. Owed marks each open sale by the same days. Also: owed in days of sales (owed
÷ net sales a day over the last 30 days), the credit share (Not paid yet ÷ net sales, 7 and 30 days), the largest
buyer's share of what is owed (worked out inside the database by buyer; no name leaves it), and expected bad debt (each
balance × a small default rate for its age group, from how many paid sales reached that age). Home and Risks show owed
in days of sales as of now; the Weekly review (Collections) shows it at the end of each period's last day: what buyers
owed then ÷ net sales a day over the 30 days to that day (over the days open, when fewer), with the same rule (On track
up to the usual days, Watch up to 14 days, Act now over 14) and the end of the period before under it. For This week and
This month the pages agree. A past period is worked out from the records as they are now, so a later void or a payment
dated back changes it. Read 7 Dec: 3.54 days at 31 Oct (usual 7, On track), 12.67 at the end of 30 Nov (₱9,610 owed,
₱759 of sales a day; usual 9, Watch). On 25 Dec: 8.3 days (On track).

**Payout.**

- **Can pay out** = cash − tax not paid yet − owed to suppliers − the next batch, never above the profit kept in the
  shop, at least ₱0, and **₱0 while anything is owed to the owner**. It is one figure, the same on Home, Money, Risks and
  the Weekly review, in whole pesos (rounded down).
- **The next batch** counts at its Suggested cost, at its Minimum when the fund can't pay that much, or at the money set
  aside when that is more (rounded up to the peso). While a batch on the way isn't paid for yet, its bill is taken off
  first (it is owed to the supplier) and the batch after it counts as the next one.
- **Why the next batch comes first.** On 25 Dec, with nothing paid out, Batch 6's pick-up is short about 1 time in 400.
  After a payout of ₱3,800 it would be 1 time in 5, and after ₱5,767, 1 time in 3 (`analysis/key-dashboard.md`).
- **What the app allows** is more, until the money is set aside: "The app allows up to ₱5,767 until you set money aside
  for Batch 6." (25 Dec). That limit is Safe to distribute (see The rules). Above Can pay out the payout form warns
  "That takes money Batch 6 needs."
- **Pay the owner back first.** While anything is owed to the owner, the page shows "Pay the owner back first" with what
  is owed and what can be paid back now (₱0 while Money asks how much to set aside).
- **Set aside so far**: the money set aside against what the batch on Stock → Next batch needs (with a batch on the way,
  the one after it). On track at its Suggested or more and at least its Minimum, Watch below its Suggested, Act now below
  its Minimum; when the fund pays less than the Minimum (short), the Minimum is the amount. On 25 Dec, with nothing set
  aside for Batch 6 (Suggested ₱8,418, Minimum ₱1,744): Act now. Money → Money set aside for the next batch shows the
  same figures ("Batch 6: Suggested ₱8,418, at least ₱1,744") and starts the amount at the Suggested (the Minimum when
  the fund pays less). The chip rates the amount set aside, not the cash.

**Supplier, product lines, tax.** One supplier (or none recorded), or one over 80% of what was bought in 90 days:
Watch. Record the supplier on each order, and find a backup. One product line on
the shelf: Watch. A week without a delivery: 7 × ₱ an empty day. Tax: Watch while the rate is 0% and not confirmed; the
page shows 3% of net sales to date and a month. Saving the rate as 0% (Money → Settings) says none is due: it sets R3 to
0%, and Home stops asking. Setting R3 to 0% or 100% on Risks does the same.

## The rules

- **Landed cost.** A piece costs what was paid for it plus its share of its batch's shipping, tax, MOOE and
  other fees, split evenly over the pieces received.
- **Orders, then Arrived.** Stock is ordered in the app the day it is ordered (Stock → Next batch → Order stock): its pieces
  wait off the shelf, on the way, until someone taps **Arrived**. Stock already here can be received in one step
  (Receive batch).
- **Paying suppliers.** Each payment for a batch is recorded with its day and whose money paid: **Company fund**
  (comes out of cash, from the place under Paid from: Cash, GCash, Maya or Bank), **Owner's money** (to be paid back
  to the owner unless the owner marks it kept in) or **Investment** (kept in). An order can be paid in full, with a
  downpayment, or on pick-up; what isn't paid yet is Owed to suppliers. Payments can be added, edited or removed
  on the batch's page. Only the owner changes whether owner money is paid back. A manager can switch a payment only
  between the company fund and owner money to be paid back; changing one to or from an investment, or from owner money
  kept in, is the owner's.
- **Owner money is never sales or profit.** It is owed to the owner (to be paid back) or kept in (owner capital).
  Money the owners put in is recorded on Balance, with where it was put into. Stock paid with the owner's money or an
  investment counts the same way (Batch 1's ₱5,039 is kept in).
- **Tax is estimated, then settled.** The owner's rate × net sales is tax payable. Paying it = an expense
  under Taxes paid: it lowers tax payable and cash, not profit.
- **Money is held back before any payout.** The tax not paid yet, and what is still owed to suppliers. Then the
  **money set aside for the next batch**: what the owners decide to hold back for the next order. That order's cost, when
  the company fund pays it (or owner money to be paid back does), uses it up, and Home and Money ask again. Set it right
  after each order is recorded: to the next batch's Suggested on Stock → Next batch, and at least its Minimum.
- **Pay out no more than Can pay out.** It is one figure (25 Dec), in place of the three the app had before. It puts the
  next batch first, whether or not the money is set aside yet.
- **Safe to distribute** is now only the app's own limit: "The app allows up to". It = ₱0 while anything is owed to the
  owner; otherwise the lower of profit kept (profit earned − payouts) and spare cash (cash − tax not paid yet − owed to
  suppliers − money set aside − owed to the owner). The app refuses more, so capital, the owner's loan or a supplier's
  money can't be paid out as profit by mistake. A refused payout says why: the owner can be paid back now (and how much),
  money must be set aside for the next batch first, or no cash is left after tax, suppliers and the money set aside.
- **Split.** Payouts are split owner : manager by the profit split (2 : 1 now). Only the owner records payouts, capital,
  pay-backs, owner-money marks, GCash, Maya and bank counts, the tax rate and the split; managers see everything.
- **Credit thresholds come from the shop's own payments.** Late and Very late are learned from credit sales paid in
  full in the last 180 days (Late after 4 in 5 had paid, Very late after 19 in 20 and at least a week after Late; 7 and
  30 days until 10 are paid). Chase from the Late day; no new credit for a buyer with anything Very late.
- **One batch at a time.** Until Batch 7 has sold out (and 5 deliveries are measured, 4 order gaps recorded, the
  batches' paces agree within 25%), Next batch sizes each order to what one batch needs, never more than the fund on
  pick-up 4 times in 5. Then the pace-based plan takes over. On 25 Dec: 4 of 7 sold out, 3 of 5 deliveries, 2 of 4
  gaps, paces 47% apart.
- **The order-by day keeps a spare** (25 Dec). It is the last moment when the pods on the shelf and on the way still
  outlast the delivery 9 times in 10, or sooner, when the pods left reach the number on the card (32 on 25 Dec, with 44
  left). Before, it was the day the pods run out at the average pace less the usual delivery days, and then they ran out
  before the delivery about 1 time in 2. Pods sell in bursts: the spread from day to day (as variance) is 3.5 times what
  luck alone gives. The spare is worth about ₱664 a month; 19 times in 20 would add only ₱16. For Batch 6 it says Mon 28 Dec,
  where the average day says Sun 3 Jan. A time before 6 in the morning shows as the evening before, the same on every page.
- **Reseller orders aren't in the pace.** Next batch (and Risks, which takes its pace from it) and Stock by product leave
  sales at reseller prices out of the pace, the spare and the flavour split. One bulk order would otherwise make the plan
  buy for a buyer who may not come back: on 12 Dec, 10 pods would have lifted the pace 25% and Batch 5 by 18 pods,
  ₱2,683. Their pieces still leave the shelf, so the order-by day comes closer. Add the pieces you expect resellers to
  order.
- **The order range.** Next batch gives three amounts for the next batch, each in pieces and pesos with fees:
  - **Minimum** = what keeps the shelf selling until a batch ordered a week later (or the delivery days, if longer)
    arrives: the pods and devices that sell in that time, plus the pod buyers who wait on an empty shelf (device
    buyers don't wait), minus what is still on the shelf, with no spare, rounded up. Never under the fee floor, the
    smallest order worth its fees (9 pieces on 25 Dec). Even at the Minimum the pods sell out before that batch
    arrives about 1 time in 2.
  - **Maximum** = one batch's need, rounded up for pods and devices: the sales until the batch after at the usual
    rhythm, plus the waiting buyers and a spare, minus what is left at arrival, never more than 30 days of sales. Its
    pods last until the batch after about 4 times in 5 (on 25 Dec, by the order-by day's odds: 80% counted from the
    order, 85% from the arrival). It is not the money there is.
  - **Suggested** = the order: the most the company fund pays on pick-up 4 times in 5, never above the Maximum.
  - Status: On track when the Suggested is above the Minimum, or is the whole batch (the Maximum); Watch when the
    fund pays the Minimum and no more; Act now when it can't pay the Minimum 4 times in 5. The chip says what it rates
    ("On track: in the range", "Watch: the Minimum", "Act now: below the Minimum"); the chip by the order-by day rates
    the timing. Below the Minimum the card gives two choices: order the Suggested and the next batch by the earlier day
    it shows, or order the Minimum with owner money ready on pick-up. That money is given as odds (what covers it 4
    times in 5, and 19 times in 20, and how often some is needed), never as "up to".
  - On 25 Dec, for Batch 6: Minimum ₱1,744 (3 pods + 7 devices), Suggested ₱8,418 (33 + 20), the same as the Maximum:
    On track, a whole batch. On 30 Nov at 18:45, for Batch 4: Minimum ₱6,810 (30 + 8), Suggested ₱4,029 (17 + 5),
    Maximum ₱15,196 (62 + 23): Act now, below the Minimum.
- **The order of money, and paying the owner back** (8 Dec; this reverses the 26 Nov rule "owner money put in on
  pick-up is owner capital … not paid back"):
  - Cash goes, in this order, to: tax still to pay → owed to suppliers → the next batch (the money set aside for it) →
    **owed to the owner** → payouts (split owner : manager).
  - **Pay the owner back first; payouts wait until Owed to the owner is ₱0.** To pay out profit while still owed, the
    owner can mark that money Kept in instead.
  - When the owner pays part of a batch on pick-up, record that part as its own supplier payment with Owner's money.
    It is to be paid back unless the owner unticks To be paid back to the owner. It is never a sale or profit.
  - Can pay back now = the lower of Owed to the owner and the cash after tax, owed to suppliers and the money set aside
    for the next batch, at least ₱0, and ₱0 while Money asks how much to set aside. An order paid with owner money to be
    paid back uses up the money set aside too, so Money asks again.
  - A pay-back is owner only, lowers cash and Owed to the owner, and is never an expense, a payout or split. The total
    paid back can never be more than what was lent by that day.
  - No interest on owner loans. Revisit if a loan passes ₱10,000 or 60 days.
  - Planning (Next batch, the fund on pick-up) doesn't take off what is owed to the owner: the next order comes first.
    A pay-back lowers cash, so it lowers the fund by itself.

## What can be edited, and by whom

| Record | Where | Who |
|---|---|---|
| Tax rate, profit split | Money → Settings | Owner |
| Payouts: amount, date, Paid from, note (no more than the app allows); undo | Money → Payouts → Paid out → Edit | Owner |
| Pay-backs to the owner: amount, day (up to 400 days back), Paid from, note; undo | Money → Owed to the owner → Paid back | Owner |
| Owner capital: amount, date, Put into, note | Reports → Balance → Owner money → Edit | Owner |
| Owner money: to be paid back or kept in | Reports → Balance → Owner money → Mark kept in / Mark to be paid back (or the payment's Edit) | Owner |
| Expenses: type, amount, date, Paid from, note, batch | Sales → Expenses, or a batch page → Edit | Owner, manager |
| Batch supplier, order day, arrival day, note | Batch page → Edit supplier, dates or note (owner: also Reports → Compare batches) | Owner, manager |
| Batch restocking costs | Batch page → Edit restock costs | Owner, manager |
| Payments to the supplier: amount, day, whose money, Paid from, note | Batch page → Paid to the supplier | Owner, manager |
| Moves to cash (undo, then record again) | Money → Where the money is → Recent moves and counts | Owner, manager |
| Register counts (undo) | Money → Where the money is → Recent moves and counts | Owner, manager |
| GCash, Maya and bank counts (undo) | Money → Where the money is → Recent moves and counts | Owner |
| Arrived by mistake, cancelled order | Batch page → Not here yet? / Order cancelled? | Owner, manager |
| Pieces and cost of each restock, count, loss | Batch or product page → Fix | Owner, manager |
| Money set aside for the next batch | Money → Money set aside for the next batch | Owner, manager |
| How likely the assumed risks are (R3, R5, R6), with a note | Reports → Risks → Risks this week → Set how likely | Owner |

## Monthly routine

In the first week of the month, owner and manager together. On Profit & loss and Cash flow, pick last month at the top.

1. Every expense entered, including payment fees and tax paid, each with its Paid from.
2. Weekly review, Month → Last: read the bottom line. Empty shelves, Month → Last: fix the largest reason.
3. Profit & loss: net sales, gross margin, net profit vs the month before.
4. Cash flow: where the cash went. Money → Where the money is: count the register (owner or manager); the owner counts GCash,
   Maya and the bank after entering their payments. Explain every short or over.
5. Weekly review, Month → Last → Cash and payouts: Cash from running the shop should be at least the month's payouts
   (On track). Watch means the shop's own cash didn't cover its stock, expenses and payouts (it is below ₱0, or below
   the payouts). Read the sentence under it: more owed by buyers → collect (step 7); more stock or paid to the
   supplier → a batch was paid for, which is planned; the owners paid for stock → owner money, also planned.
6. Balance: the two totals match; inventory value looks right; Stock on the way and Owed to suppliers match the
   open orders.
7. Owed: collect everything Late; no new credit for anyone Very late. Owed in days of sales at the month's end (Weekly
   review → Collections) should be up to the usual days to collect.
8. Stock → Next batch: read the range and its status, and order by the order-by day. The money set aside should be the
   next batch's Suggested, at least its Minimum: set it right after each order is recorded.
9. If anything is owed to the owner, the owner pays it back first, up to Can pay back now, before the next order is
   recorded (Money → Owed to the owner → Pay back). Payouts wait until it is ₱0.
10. The owner records the payout, no more than Can pay out (Money → Payouts → Record a payout).

Every day: Home, about a minute. Each Monday the same two people spend about 10 minutes on Weekly review Week → Last,
Empty shelves Week → Last and Risks (SOP 13). Each quarter, with the accountant: Weekly review Quarter → Last (BIR 2551Q).

Tax figures are planning estimates. Confirm the rate and filings with an accountant.
