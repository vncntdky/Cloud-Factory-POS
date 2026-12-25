# Reseller prices: what they earn, what the reports show, how planning treats them

As of **Saturday 12 Dec 2026, 14:10 Manila** (read-only snapshot of the live shop). Every number comes from
`analysis/resellers.py` (`python3 analysis/resellers.py`, standard library only). It reads `analysis/resellers.json`
and checks itself against the live app 14 times (Finance's cost of goods sold, the batch plan's paces, needs and
order-by): 0 failures. The snapshot and script hold no buyer, staff or flavour names.

The owner's brief: tag a sale as "Reseller price", type each price by demand, owner or manager only, and have the
finance report show that a reseller order happened. Keep it simple.

## Bottom line

1. **Any reseller price above the landed cost makes money on the piece.** The break-even prices are ₱151.07 for
   TRANSPARENT V2 PODS, ₱171.60 for BLXCK Signature, ₱173.13 for Black TEO and ₱196.07 for the Device. So there is
   ₱154 to ₱169 a piece of room below retail.
2. **Whether the order is worth it depends on where the pieces come from.** Take a 10-pod V2 order at ₱40 off
   (₱280 a pod):
   - If the pieces are **extra**, ordered for the reseller, the shop makes **₱1,289 more** profit.
   - If they come **off the shelf your own buyers need**, the shop **gives up ₱400** (10 × ₱40) against selling them at
     retail.
   - Today it is the second case. The 32 pods on the shelf last until about 22 Dec, the day Batch 5 would arrive.
     **So order the reseller's pieces on top of the next batch.**
3. **Reports:** add one P&L line, "Reseller prices" (the price given up), next to Discounts. Add one small block with
   orders, pieces, sales and gross profit. On the Sales tab, add a Reseller tag on each sale and one tile. Net sales,
   tax, cash and the balance don't change.
4. **Planning:** leave reseller sales out of the batch plan's steady pace (the pieces still leave the shelf).
   - If it is counted, one 10-pod order today lifts the pace 25% (3.28 to 4.10 pods a day), adds 18 pods (₱2,683) to
     Batch 5 and turns its order-by late.
   - Left out, Batch 5 stays at 54 pods and its order-by moves to today, because the 10 pods really left the shelf.
   - Opportunity cost and Risk need no change now.

## Assumptions

| # | Assumption |
|---|---|
| A1 | Landed cost a piece = cost + the batch's restocking fees ÷ pieces received, from each category's latest batch: V2 pods and the Device from Batch 4 (₱364 ÷ 60), BLXCK from Batch 3 (₱264 ÷ 40), Black TEO from Batch 2 (₱244 ÷ 30). Only V2 pods are on the shelf now (32). The other three are what the next stock of them would cost at the last price. |
| A2 | Percentage tax 0% (the app's setting). At 3%, break-even = landed ÷ 0.97 (shown). GCash cash-out fees are ignored (about 2% when used). |
| A3 | "Extra" = the reseller would not otherwise have bought at the shop. "Substitute" = shop buyers would have paid full price for the same pieces before the next batch. |
| A4 | The planning test replays `batch_plan` (Batch 4's pace, delivery 6.67 days, rhythm 11.67 days) with one 10-pod reseller sale now, as 5 flavours × 2. |

## 1. Break-even and a 10-piece order

| Category | Retail | Landed cost | Retail profit a piece | Break-even (0% / 3% tax) |
|---|---|---|---|---|
| TRANSPARENT V2 PODS | ₱320 | ₱151.07 | ₱168.93 (52.8%) | ₱151.07 / ₱155.74 |
| BLXCK Signature 88000 | ₱340 | ₱171.60 | ₱168.40 (49.5%) | ₱171.60 / ₱176.91 |
| Black TEO | ₱340 | ₱173.13 | ₱166.87 (49.1%) | ₱173.13 / ₱178.49 |
| Device | ₱350 | ₱196.07 | ₱153.93 (44.0%) | ₱196.07 / ₱202.13 |

**A 10-piece order** (profit = 10 × (reseller price − landed cost); "= retail pieces" is how many pieces sold at retail
earn the same):

| Category | ₱20 off | ₱40 off | ₱60 off | At retail |
|---|---|---|---|---|
| V2 pods | ₱1,489 (8.8) | ₱1,289 (7.6) | ₱1,089 (6.5) | ₱1,689 |
| BLXCK Signature | ₱1,484 (8.8) | ₱1,284 (7.6) | ₱1,084 (6.4) | ₱1,684 |
| Black TEO | ₱1,469 (8.8) | ₱1,269 (7.6) | ₱1,069 (6.4) | ₱1,669 |
| Device | ₱1,339 (8.7) | ₱1,139 (7.4) | ₱939 (6.1) | ₱1,539 |

**So what:**

- Against selling the same pieces at retail, the order always gives up 10 × the cut: ₱200, ₱400 or ₱600.
- Against not selling them at all (extra demand), it earns the whole profit shown above.
- The shelf decides which case applies. Today the 32 V2 pods sell out at the usual pace (3.28 a day) just as Batch 5
  would arrive (about Tue 22 Dec). A 10-pod reseller order from them empties the shelf 3 days sooner.
- So take reseller orders from pieces bought for them. Margins stay healthy even at ₱60 off (V2 pods 41.9%, Device
  32.4%).

## 2. What the reports must show

Four numbers prove "there was a reseller order" and say whether it paid. "At regular prices" is sales + price given up,
so it is a hint, not a line. Example: 10 V2 pods at ₱280.

| Line | Example | Where |
|---|---|---|
| Reseller orders · pieces | 1 · 10 pcs | P&L hint; Sales tab tile |
| Reseller sales (what they paid) | ₱2,800 (₱3,200 at regular prices) | Sales tab tile; P&L block |
| **Reseller prices** (price given up = regular − charged) | (₱400) | P&L line between Discounts and Net sales; Sales tab tile meta |
| Gross profit on reseller orders (landed) | ₱1,289 (₱128.93 a piece, 46.0%) | P&L block (owner and manager only) |

- **Sales tab** (where the owner asked for it):
  - a **Reseller** chip on each reseller sale, next to "Owes ₱…";
  - a "Reseller orders" tile, shown only when there are any: ₱ sales · orders · pieces · ₱ below regular.
- **Finance → Profit & loss:**
  - Gross sales (at regular prices) − Discounts − **Reseller prices** = Net sales. Since opening with the example, that
    reads ₱45,960 − ₱0 − ₱400 = ₱45,560.
  - Under the lines, a "Reseller orders" block with sales and gross profit, shown only when there are any.
  - Net sales, the tax estimate, profit, cash flow and the balance identity keep their method, so the DB identity tests
    still apply.
- **Not needed:** Overview (only its "after discounts" hint becomes "after discounts and reseller prices"), Cash flow,
  Balance, Scorecard, Opportunity cost and Risk.
- **For the build:**
  - Store a reseller flag on the sale, and each line's regular price at the time of sale, so the price given up never
    shifts when a list price changes.
  - Wherever Discounts is subtracted today (Sales tab, Sales report, batch statements, Dashboard), subtract Reseller
    prices too, or the sums won't add up.
  - No report returns the reseller's name: the reports count orders.

## 3. Planning, Opportunity cost and Risk

The live plan at 14:17 had Batch 5 at a Maximum = Suggested of 54 pods + 36 devices, with order-by Tue 15 Dec 16:36.
The test adds one 10-pod reseller sale now:

| Rule | Pods' pace a day | Order-by | Batch 5 pods | Change |
|---|---|---|---|---|
| No reseller order | 3.278 | Tue 15 Dec 16:36 | 54 | — |
| A. Counted like any sale (today's rule) | 4.104 (+25%) | 1.3 days late | 72 | +18 pods, ₱2,683 |
| **B. Left out of the pace** | 3.278 | today 15:23 | 54 | 0 (add the reseller's own pieces: 64) |

- **Why A misleads:**
  - Early in a batch the pace leans on only 5 days of sales, so 10 pieces add 0.83 pods a day; by day 16.5 they still
    add 0.43.
  - The lump (Σq² ÷ Σq, which sizes the spare) rises from 1.02 to 1.10.
  - So one bulk order makes the plan buy for a buyer who may not come back.
  - Under B the order-by still moves to today, because the 10 pods really left the shelf.
- **Why not ignore resellers entirely:** they are real demand. If they came back every 14 days, B would under-order 8.3
  pods a batch (every 30 days: 3.9). So the card tells the owner how many to add.

**Do now:**

- `batch_plan` leaves reseller sales out of the steady pace, the lump, the flavour split and the device pace's new
  buyers. They still leave the shelf, so on hand, the order-by and Risk's days left react at once.
- Next batch gets one hint line: "Reseller orders aren't in the pace: N pods, M devices in the last 30 days. Add the
  pieces for reseller orders you expect."
- **Opportunity cost and Risk:** no change.
  - One 10-pod order at ₱40 off moves profit a piece from ₱161.20 to ₱158.86 (−₱2.34), and ₱ an empty day from ₱505 to
    ₱537 (+6%).
  - That is real profit, and small.
  - Risk takes its pace from the plan, so it follows rule B by itself.

**Later** (at the 4 Jan review, or once resellers buy in 2 or more separate weeks of a month):

- Add a reseller pace (reseller pieces in the last 30 days ÷ 30) to the need, on top, with no extra spare.
- Split Opportunity's ₱ an empty day into shop buyers and resellers.
- Do both before the switch to the pace-based plan (about 28 Jan 2027).

## 4. Guardrails (cheap only)

1. **Owner or manager only:** the database refuses the reseller tag for staff (the owner's answer). Staff keep the ₱50
   discount limit.
2. **Reseller price at least ₱1 and never above the regular price:** the database refuses otherwise.
3. **Below landed cost:** warn at checkout and show the loss in pesos ("₱X below what it cost: you lose ₱Y"), but don't
   refuse, because clearing old stock can be right. The floors are ₱151.07 (V2), ₱171.60 (BLXCK), ₱173.13 (TEO) and
   ₱196.07 (Device), taken from the batch the pieces come from.
4. **No extra discount on a reseller sale.** One price cut per sale keeps "Reseller prices" one clean number.
5. **Buyer name required,** as for Not paid yet. The order stays traceable on Sales and in the Activity log. Reports
   only count orders.
6. **Shelf hint at checkout:** "Leaves N pods, about D days at the usual pace; Batch X due about …". Warn when it
   empties the shelf before the next batch arrives. That is true of any pod order today.
7. **Pay at checkout (decided 25 Dec: yes, built that day):** a 10-pod order at ₱280 is ₱2,800. On credit that would be:
   - 5.7 times the average credit sale (₱490);
   - more than the largest open balance (₱2,030);
   - 22% of all that is owed now (₱12,710).

   Refusing "Not paid yet" on reseller sales is one check.

Not worth building now: a reseller list, price lists, per-reseller limits, a minimum-price setting.

## Risks, and what would change the advice

- **Resellers order every week in steady amounts:** rule B then under-orders. Bring the "Later" reseller pace forward.
- **Resellers take most of a batch:** they would be a second channel, not a tag. Then split the plan and the reports by
  channel.
- **The 3% percentage tax is confirmed:** each break-even rises about ₱5 to ₱6 (see the table).

## Open questions

1. Owner: pay at checkout for reseller orders (guardrail 7)? *Answered 25 Dec: yes, never on credit. Built the same day.*
2. Owner: once the first reseller orders are in, are they one-off or regular? This decides when "Later" happens.
3. Build: where the regular price lives on the sale line, and the same Reseller prices line on the batch statements.
