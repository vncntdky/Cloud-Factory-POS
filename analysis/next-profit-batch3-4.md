# The next profit: Batch 3 + Batch 4 sold out

3 Dec 2026, 11:37 Manila. Read-only from the app's own records. Every number comes from
`analysis/next-profit-batch3-4.py`.

## The answer

- **Profit still to come: ₱10,660.** That is Batch 3's last 4 pods (₱674) plus all of Batch 4 (₱9,986).
  It assumes no expenses and 0% tax. The split is **owner ₱7,106, manager ₱3,553**.
- **Batch 3 and Batch 4 together make ₱16,472 in full.** Batch 3 makes ₱6,486, of which ₱5,812 is already earned.
  Batch 4 makes ₱9,986. The split is owner ₱10,981, manager ₱5,491.
- **The cash afterwards:** the shop would hold **₱26,106** once Batch 4's ₱9,214 is paid to the supplier.
  - That is ₱35,320 before paying the supplier.
  - It assumes every credit sale from Batches 2–4 is collected.
- **Safe to distribute would be about ₱20,635** (owner ₱13,756, manager ₱6,878).
  - Batch 5 must be ordered by 13 Dec, so its Suggested ₱5,472 is held back (or already paid) by the sell-out.
  - With nothing held for Batch 5 it would be ₱21,067: profit kept is then the limit, and the other ₱5,039 is owner capital.
- **When:** about Thu 24 Dec at the current pace. The last credit would be in about 2 Jan.

## The math

Price: every piece so far sold at list price, with ₱0 discounts. So the list price and the average price received
are the same, and I lead with list price.

| Batch | Sales when sold out | Landed cost | Profit | Earned so far | Still to come |
|---|---|---|---|---|---|
| 3 (30 BLXCK + 10 devices) | ₱13,700 | ₱7,214 | **₱6,486** (47.3%) | ₱5,812.40 (36 sold) | ₱673.60 (4 pods × ₱340 − ₱171.60) |
| 4 (50 XBLACK MAX + 10 devices) | ₱19,500 | ₱9,514 | **₱9,986** (51.2%) | ₱0 (on the way) | ₱9,986 |
| **Both** | ₱33,200 | ₱16,728 | **₱16,472** | ₱5,812.40 | **₱10,659.60** |

How the landed cost is built:

- **Batch 4:** 50 pods × ₱145, plus 10 devices × ₱190, plus ₱364 shipping as recorded (₱6.07 a piece).
  - A pod lands at ₱151.07; a device at ₱196.07.
  - Batch 3's fee pattern would have given ₱309, but the fee is recorded, so I used ₱364.
- **Batch 3:** a pod lands at ₱171.60; a device at ₱206.60.

The cash when both batches are sold out and everything is collected:

| | ₱ |
|---|---|
| Cash now | 4,520 |
| + What buyers owe now (Batch 2 ₱680, Batch 3 ₱9,260) | 9,940 |
| + Batch 3's last 4 pods | 1,360 |
| + Batch 4 sold out | 19,500 |
| **= Cash** | **35,320** |
| − Still owed to the supplier for Batch 4 (₱9,514 − ₱300 paid) | (9,214) |
| **= Cash after paying Batch 4** | **26,106** |
| Of which: owner capital | 5,039 |
| Of which: profit kept (₱10,407 now + ₱10,660 to come) | 21,067 |

**Safe to distribute** is the lower of profit kept (₱21,067) and spare cash:

| Inventory reserve | Spare cash | Safe to distribute |
|---|---|---|
| ₱986 (as now) | ₱25,120 | **₱21,067** |
| ₱0 | ₱26,106 | **₱21,067** |
| ₱5,472 (Batch 5's Suggested) | ₱20,635 | ₱20,635 |

## So what

1. **Profit is not the hard part; the timing of cash is.**
   - Batch 4's ₱9,214 is due on pick-up (6–10 Dec), and cash now is ₱4,520.
   - So ₱4,694 of the ₱9,940 owed must come in first. The fund falls short about half the time (51%).
   - The fix is to collect the 29–30 Nov credit sales this week.
2. **Batch 5 must be ordered by Sun 13 Dec, before Batch 4 sells out.**
   - Paying out the full ₱21,067 would leave only ₱5,039 in cash.
   - Keep Batch 5's Suggested (₱5,472) and a month of running costs (₱584). That leaves about **₱20,050** to pay out.
3. **The pods are empty from about Fri 4 Dec 18:30 until Batch 4 arrives on 8 Dec**, about 3.7 days.
   - Risk prices this at ₱1,806 of profit not made. It is not counted in the figures above.

## Assumptions

- [A1] No expenses. Running costs run at about ₱584 a month; they would come off the profit if counted.
- [A2] Tax at 0%, the owner's setting. At 3%, the profit still to come is ₱626 less (₱996 less on both batches in
  full).
- [A3] Every piece sells at list price. Each ₱10 off a Batch 4 piece costs ₱600.
  - If Strawberry's 2 pods never sell and are written off, the profit is ₱680 less.
- [A4] Profit kept assumes no payouts before sell-out. It includes the profit from Batches 1–2 that has not been
  paid out.
- [A5] Pace is from batch_plan: 3.11 pods and 1.09 devices a day, with Batch 4 due Tue 8 Dec.
  - The devices sell out about 17 Dec.
  - The pods sell out about 24 Dec (22 Dec if the 5 waiting buyers buy on arrival).
- This is a planning estimate, not tax or accounting advice.
