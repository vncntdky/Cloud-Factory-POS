# Memory: Cloud Factory engagement

Last updated: 3 Dec 2026, 11:43 Manila (the next profit from Batches 3 + 4; earlier: 1 Dec, each per-batch
restock's minimum and maximum). Keep this file short. No personal data: buyers and staff are never named here.

## Company profile

- **What:** a small vape shop in the Philippines (Manila time, pesos). Opened 27 Oct 2026.
- **Who runs it:** an owner and a manager, who split profit 2 : 1, plus staff at the till.
- **Model:**
  - One supplier. Each batch has been one line of 10 flavours × 3 each (30 pods), with 10 devices in Batches 3 and 4.
  - Everything sold at list price until 12 Dec. Since then, resellers buy at prices typed per order
    (`analysis/resellers.md`). About three quarters of sales are on credit, collected in a median of 9 days.
  - Batches are paid on pick-up. Batch 1 was paid with the owner's money; Batches 2 and 3 from the company fund.
- **Lines** (price / cost): XBLACK MAX pods ₱320 / ₱160; Black TEO and BLXCK Signature pods ₱340 / ₱165; the XBLACK
  device ₱350 / ₱200.
- **Systems:** the shop's own POS app (Next.js + Supabase; every rule enforced in Postgres), used daily on a phone.

## Baseline metrics (27 Oct to 26 Nov 2026; data as of 26 Nov)

| Metric | Value |
|---|---|
| Net sales | ₱19,800 (60 pieces, ₱330 average, ₱0 discounts) |
| Gross margin | 48.3% at landed cost (₱159.45 a piece) |
| Net margin | 44.6% (₱8,827). Overstated: no rent, pay or owner time recorded; tax rate 0% |
| Running costs | ₱716 a month recorded |
| Owner capital / distributions | ₱5,039 / ₱4,232 (25 Nov) |
| Cash conversion cycle | 10.6 days (DSO 6.2 + DIO 4.4) |
| Return on money tied up | 150% per 31 days on ₱5,884 |
| Cost of money (WACC assumption) | 3% a month (the BSP card-rate ceiling, the owners' opportunity cost); 1–20% tested |
| An empty shop-day | ₱354–₱576 of gross profit (₱478–₱495 at the steady pace, 30 Nov–1 Dec) |
| Collections | Late after 11 days, Very late after 18 (from sales paid in full) |

**Live 1 Dec 03:38** (read-only as the owner): cash ₱3,450; owed by buyers ₱9,610 (16 sales; ₱8,250 from 29–30 Nov);
Batch 4 on the way, owed ₱7,214; inventory reserve ₱0 (Batch 4 used it up); safe to distribute ₱0. Pace: 3.35 pods
and 1.09 devices a day. Devices sold out on 30 Nov 08:14; 9 pods on the shelf.

## Key findings

1. **Empty shelves limit profit** (26 Nov). Ordering on a reorder-point date, in the size the money buys, lifts gross
   profit from about ₱6.7k to ₱10.7k–11.1k a month.
2. **Payouts compete with the next order** (26 Nov, 30 Nov). The 25 Nov payout took the whole fund 14 minutes after
   Batch 3 used up the reserve. The payout suggestion now holds the next order.
3. **Credit costs timing, not bad debt.** Expected bad debt is about ₱58–₱222. The cost is waiting for the money.
4. **Price is a weak lever:** 1% on price is about ₱192 a month.
5. **Opportunity cost** (30 Nov 18:45): about ₱2,565 lost to empty shelves since opening (5.37 days × ₱478). Ordering
   on time would have saved ₱970 (up to ₱2,430). Rules A–C and D1–D8 are in `empty-shelf-causes.md`; the owner
   approved the scorecard on 30 Nov.
6. **The money odds are exact in SQL** (Poisson-binomial over open balances; no Monte Carlo). Batch 3's real delivery
   was 7 days (21 to 28 Nov).
7. **EBITDA not needed** (6 Dec, `ebitda-check.*`, checked twice): no loan, interest, income tax or asset, so
   EBITDA = Net profit (= operating profit only while the tax rate is 0%; the percentage tax is a tax on sales, never
   added back) = P14,807.80 since opening (Nov P10,148.60); cash from running the shop P10,372. Advice: no line; a
   glossary / guide line. Build a loan record before money that must be paid back comes in, or a "lasts over a year"
   expense tick, when that first happens. Bigger open items: income-tax route (accountant, before the first return
   about 25 Jan 2027; the app can't model the 8% option's P250k deduction) and whether the manager is a co-owner.

## Key decisions and why

**Decided by the owner:**

- Profit split 2 : 1. The inventory reserve is set by the owners. Owner capital is never paid back. Tax rate 0% for
  now (an accountant to confirm). Stock is recorded at order, then Arrived.
- **30 Nov: plan one batch at a time** until Batch 7 has sold out (7 sold-out batches, 5 measured deliveries, 4 order
  gaps, and the batch paces within ±25%; about 4 Jan 2027). Size each batch from what it sells before the next one,
  then cut it to what the fund pays.
- **30 Nov: two empty-shelf numbers** (the cost of every empty hour, and what ordering on time would have saved), as
  approved in the scorecard.
- **25 Dec: resellers pay at checkout** (guardrail 7 of `resellers.md`). A sale at reseller prices is never on credit.
- **25 Dec: reserved pieces** (`reserved-pieces.md`). The app refuses a sale that takes pieces reserved for someone else.
  Owner and manager can Sell anyway: the pieces come off that reservation in the same tap. They stay protected while "Let
  the register sell more than the stock count" is on. Both against the advice (✕ first, then sell; not protected while
  on). 0 reservations so far: look at how often Sell anyway is used once there are some (Activity log).

**Recommended, waiting for the owner:**

- **1 Dec: a minimum and a maximum for each per-batch restock** (`batch-order-range.md`; build delta `RANGE.md`).
  - **Minimum** = the bridge: what keeps the shelf selling until a batch ordered max(7 days, the delivery) later
    arrives, waiting pod buyers counted, no spare. Even at the minimum the pods sell out first about 1 time in 2.
  - **Maximum** = one batch's need, rounded up per kind, never more than 30 days of sales. At the maximum they sell
    out before the next batch at the usual rhythm about 1 time in 20.
  - **Suggested** = what the fund pays on pick-up 4 times in 5, never above the maximum (the owner's rule).
  - Below the minimum the status is "short". The card then gives two choices: order the suggestion and the next batch
    sooner, or order the minimum with owner money, shown as odds (what covers it 4 times in 5 and 19 times in 20).
  - Why it changed (the check, 1 Dec): v1 suggested the minimum above the money cap, called "up to ₱X" a cap when it
    was the P20 figure, and was stale once Batch 4 was recorded.
- Build changes D1–D5 with it (devices at arrival as lost sales, the need as a rounded box, compose along the range,
  the next order-by clamped, the pick-up counted from the planned order). D6 is optional: count the on-the-way
  batch's own sales in the next batch's money.
- Earlier (26 Nov): the planning engine design v2 with 15 changes. Order rhythm from recorded order days, kept to
  7–30 days. Delivery blended with a 7-day prior. Collections learned from sales paid in full only. No spare stock by
  flavour class.

## KPI scorecard (consultant v2, 6 Dec, `kpi-scorecard.*`; proposed, owner to approve at the 4 Jan review)
- 18 library KPIs: 5 shown, 9 not now (triggers), targets yearly, add 2. Five to watch: net sales a day, gross margin,
  profit lost to empty shelves, cash from running the shop, owed in days of sales. EBITDA = net profit (not added).
- **Cash from running the shop** (= free cash flow): Oct P2,240, Nov P5,442, Dec 1-6 P2,690; target >= P0, >= payouts.
- **Owed in days of sales** by period (Risk's rule): 3.54 (31 Oct), 12.67 (30 Nov), 11.35 (6 Dec, Watch); target <= 9.

## Owner pay-back and GCash (8 Dec, `owner-pay-back-and-gcash.*`; proposed, owner to confirm)
- Owner money = "Owed to the owner" (a debt, no interest) unless marked kept in: Batch 4 P1,244 owed, Batch 1 P5,039 kept in (asked). Reverses the 26 Nov "never paid back" rule.
- Order: tax > suppliers > inventory reserve > owner > profit payouts (2:1). Can pay back = min(owed, cash - tax - suppliers - reserve); Safe to distribute also takes off owed. Fair: the manager's total is unchanged, only timing (P414.67 for Batch 4).
- Live 8 Dec: cash P0, nothing payable. Reserve at Batch 5's Suggested P12,646: pay back about 19-20 Dec (90%), before Batch 5's order is recorded; at its Minimum P5,276, about 12 Dec.
- Places: fund = register + GCash (count sets GCash; register = fund - GCash); Cash out GCash fee = Payment fees (2% at outlets, gcash.com 10 Mar 2026). GCash P690 = 2.7% of receipts; the register card now reads -P690.

## Batches

| Batch | Ordered | Arrived | Pieces | Cost with fees | Paid |
|---|---|---|---|---|---|
| 1 | — | 27 Oct | 30 XBLACK MAX | ₱5,039 | owner's money |
| 2 | (not recorded) | 9 Nov | 30 Black TEO | ₱5,194 | company fund |
| 3 | 21 Nov | 28 Nov 18:45 | 30 BLXCK + 10 devices | ₱7,214 | company fund, on pick-up |
| 4 | 1 Dec 03:18 | due about Tue 8 Dec | 30 BLXCK (3 of each) + 10 devices | ₱7,214 | not yet (on pick-up) |

- Fees fit ₱174 an order + ₱2.25 a piece (Batch 4's ₱264 sits exactly on the line).
- **Batch 4 was recorded below its minimum.** At 03:18 the range was ₱8,148 (46) to ₱17,202 (97), and the fund paid
  ₱7,109 (33 + 7). Its 30 pods last about 4.6 days after arrival, so Batch 5 is due before Batch 4 arrives.
- **Batch 4's pick-up (Sun 6 to Thu 10 Dec):** the fund pays ₱7,214 about 4 times in 5. ₱42 covers it 4 times in 5,
  ₱1,162 19 times in 20; when short, usually about ₱518.
- **Batch 5 (live 1 Dec 03:38):** order by Sat 5 Dec; range ₱4,795 (24 + 3) to ₱12,978 (56 + 17); suggested ₱5,701
  (27 + 5). The fund pays ₱5,816 4 times in 5 after Batch 4's bill; with Batch 4's own sales counted, ₱9,116 →
  ₱9,054 (41 + 10). Two batches will be on the way.

**Next profit (3 Dec 11:37, `next-profit-batch3-4.*`):** Batch 4 re-recorded 2 Dec: 50 XBLACK MAX (5 each) at P145 +
10 devices at P190 + P364 fees = P9,514, P300 paid, owed P9,214. Still to come (Batch 3's last 4 pods + all of Batch 4,
list = average received, no expenses, 0% tax): P10,660 (owner P7,106 : manager P3,553). Batch 3 full P6,486, Batch 4
P9,986, together P16,472. Sold out and Batches 2-4 collected: cash P26,106 after paying Batch 4; Safe to distribute
P20,635 holding Batch 5's Suggested (P21,067 if nothing held). Sell-out about 24 Dec. Pick-up short 51%.

## Open questions

1. **Owner:**
   - approve the range rule;
   - owner money for Batch 4's pick-up (₱1,162 covers it 19 times in 20; ₱42 covers it 4 times in 5);
   - set the inventory reserve to Batch 5's suggestion (₱5,701, at least ₱4,795).
2. **The supplier:** its smallest order; payment on pick-up; selling single pieces or flavour sets; shipping per piece;
   whether XBLACK MAX is still available; the January excise.
3. **Main session (build):**
   - D1–D5, and D6 now or next;
   - SOP 14 line 12 says to set the reserve after the order, while R6 said after the pick-up;
   - whether "a week" in the minimum becomes an owner setting.
4. **New (1 Dec), outside the range: the order-by day keeps no spare.**
   - A batch ordered on that day itself sells out before the next one arrives about 56% of the time, about ₱600 a
     batch. Ordered 3.8 days earlier: about 10%.
   - It needs its own analysis, because an earlier order means an earlier pick-up with less money in.
5. **Payout policy:** a soft or hard hold, monthly, and the maximum share of profit.
6. **Rent, pay and owner time to record;** the tax status and rate (an accountant).
7. **The credit rule** (who, one open tab, Very late stops credit) and a write-off policy.
8. **Lines and devices:**
   - rotate lines, or re-order the fastest;
   - which pods fit the V5 device (every device so far sold with a BLXCK pod);
   - whether devices are planned on their own.
9. **D7 (app):** after "Put back on the way" or a changed date, offer to move a pick-up payment dated the old day.
   - *Closed:* Batch 2's order day stays unknown (owner, 30 Nov).

## Files

- `baseline.*`: the fact base. Branch studies: `stock-and-ordering.*`, `cash-and-capital.*`,
  `credit-and-collections.*`, `products-pricing-mix.*`. Synthesis: `strategy-review.*`.
- `empty-shelf-causes.*`, with `-check` and `-review`: the empty-shelf cost by cause, and the scorecard's final rules.
- `batch4-odds.*` and `batch4-order-size.*`: Batch 4's money odds and size on 30 Nov, the per-batch decision, and the
  switch rule.
- `risk-and-opportunity.*`: the Opportunity cost and Risk pages, and the per-batch plan as SQL (30 Nov 18:45, the
  golden test's moment).
- `batch-order-range.md`, `.py`, `_metrics.json`: each batch's minimum and maximum (1 Dec 03:38, 953 checks; its
  `range_calc()` is the SQL function).
- `resellers.md`, `.py`, `.json`: reseller prices (12 Dec 14:10, 14 checks against the live app): break-even at
  landed cost (₱151.07 a V2 pod to ₱196.07 a device), order resellers' pieces on top of the next batch, reseller
  orders left out of the plan's pace, and the guardrails (owner or manager only, ₱1 up to the regular price, no
  discount, name required, paid at checkout since 25 Dec).
- `key-dashboard.md`, `.py`, `.json`: Home (the key dashboard) and the new layout (25 Dec 08:38, 48 checks): five buttons,
  an order-by day that keeps a spare (9 times in 10), one payout figure, honest money odds. Proposed, owner to confirm.
- `reserved-pieces.md`, `.py`: who may sell reserved pieces to someone else, and what the negative-stock setting means
  for them (25 Dec 16:55, live, read-only).
