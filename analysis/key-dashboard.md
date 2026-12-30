# Home: the key dashboard, and the new layout

As of **Friday 25 Dec 2026, 08:38 Manila**, on a local copy of the live shop. Every number comes from
`python3 analysis/key-dashboard.py` (about 2 seconds, 48 checks, 0 failures; `--json` prints only Home's words and
numbers, for a preview). It reads `analysis/key-dashboard.json`: no buyer, staff or flavour names. Page lengths and opens a
day are from the same day's layout check (the database's own count of calls). Nothing here is built.

## Bottom line

1. **Build one page, Home,** and open the app on it for the owner and the manager. It takes the place of the Dashboard and
   Finance → Overview as the daily look: 1.8 phone screens instead of 11.3 and 5.8, 0 taps instead of 2.
2. **Five buttons:** Home · Sell · Sales · Stock · Owed. Staff see no Home and still open on Sell.
3. **Two numbers underneath must be put right first,** or Home would show them louder: the order-by day (Batch 6 by **Mon
   28 Dec**, not Sun 3 Jan) and the payout (**₱0** today, not ₱5,767 or ₱3,800).

**The owner decides:** Home with five buttons, and one payout figure that puts the next batch first.

- **Situation:** the two most opened pages after Sell and Sales are Finance → Overview (11 a day) and the Dashboard (7).
- **Complication:** they overlap and show no status. What needs doing sits on Risk, opened 7 times in 24 days. "Can we take
  money out?" has three answers (₱5,767, ₱3,800, "Hold payouts").
- **Resolution:** what to do, the money, the next batch, this batch and this month, each number once, on the first page.

## 1. Home, block by block

One phone screen on top (blocks 1 to 3 end at 680 of the 780 px above the buttons, measured on a mock with the app's own
styles at 390 × 844), 1.8 screens in all.

| # | Question | Shows (25 Dec) | Where the number comes from | Status and target | When it is Act now | Tap |
|---|---|---|---|---|---|---|
| 1 | **What do I do today?** | [Act now] Set money aside for Batch 6 · [Act now] Collect ₱690: 1 sale is very late · [Watch] Confirm the tax rate | Statuses the database already works out (rules below) | Three lines at most, Act now first. None: "Nothing to do today" | Do the line | The page where it is done |
| 2a | **Can we take money out?** | Can pay out **₱0** · Batch 6 comes first | `risk_report` → payout, with the one-figure rule (section 3) | No chip: the figure is the answer. Above ₱0 the hint shows "owner ₱X · manager ₱Y" | ₱0: don't pay out | Sales → Money, Payouts |
| 2b | **How much money is there?** | Cash on hand **₱5,767** · all in the register | `finance_report` → now.cash (register + GCash + Maya + bank). With money elsewhere: "register ₱X · GCash ₱Y" | Red figure when the register is below ₱0 (as today) | Count the register (SOP 19) | Money, Where the money is |
| 2c | **Did we sell today?** | Sold today **₱0** · yesterday ₱990 | `sales_summary` for today and yesterday | None | – | Sales → Today |
| 2d | **Who owes us, and what will come in?** | Owed by buyers **₱9,850** · about ₱4,900 by Thu 31 Dec | `risk_report` → credit.owed. The hint is **new** (section 2) | Late buyers show in block 1 | Collect the late ones first | Owed |
| 3 | **When do we order, and will the money be there?** | **Order Batch 6 by Mon 28 Dec** [On track]. Or sooner, when 32 pods are left (44 now). That way the pods outlast the delivery 9 times in 10. · 33 pods + 20 devices **₱8,417** · Money by pick-up **₱11,900 or more**, 4 times in 5 | `batch_plan`, with the order-by day and the money odds put right (sections 2 and 3) | Day: On track over 3 days away, Watch within 3, Act now once passed. Money (own chip only when not On track): short under 1 time in 10, up to 3 in 10, more | Order today. Money: collect, hold payouts | Stock → Next batch |
| 4 | **Is this batch selling as usual?** | Batch 5 so far: **6 pods in 1.7 days** [Usual]. Earlier batches had sold 2 to 17 by this time | **New** (section 2). One bar: the range, and a dot for this batch | Usual or Faster = On track; Slower than every earlier batch = Watch; never Act now. No range once fewer than 3 earlier batches still had pods (about day 11) | Slower: look at price, flavours, credit. Faster: nothing, the order-by day moves by itself | Stock → Batches |
| 5 | **Is the shop earning?** December so far, November small under it | the six rows below | `period_report('month', 0)` and `opportunity_report('month', 0)`. Days 1 to 7 of a month show the month before (too few days to judge) | the approved rules, unchanged | see the rows | Weekly review |

**Block 5's rows**

| Row | December 1–25 | November | Status, target |
|---|---|---|---|
| Net profit | ₱8,988 | ₱10,149 | – |
| Sold a day | ₱979 | ₱759 | – (a month's change under about ±49% can be luck, so no arrow and no colour) |
| Gross margin | 49.8% | 47.8% | – (keep at or above the month before) |
| Lost to empty shelves | about ₱568 | about ₱2,670 | **Watch**. On track ₱0; Watch under 1 empty day a week; Act now from 1 (order-by day passed or slipped: Empty shelves says why) |
| Cash from running the shop | ₱2,317 | ₱5,442 | **On track**: at least ₱0 and at least the payouts; else Watch |
| Owed, in days of sales | 8.3 | 12.7 | **On track**: at or under the usual 9 days; Watch to 14; Act now over 14 (stop new credit) |

One hint line each, behind the row: "Money in from sales, minus stock and running costs paid", "What buyers owe, counted in
days of sales". The last line on the page opens the **Weekly review**, marked "due" on Mondays.

**Block 1's lines, in this order** (all from `risk_report` and `batch_plan`; Act now ones go first)

| Line | Watch | Act now | Opens |
|---|---|---|---|
| Order Batch N today | | order-by day passed, nothing on the way | Stock → Next batch |
| Batch N is late: ask the supplier | 1 to 2 days past its due day | over 2 days | the batch |
| Batch N's pick-up may be short: collect first | short 1 to 3 times in 10 | more often | Owed |
| Set money aside for Batch N | less than its Suggested | less than its Minimum | Money, the amount filled in |
| Collect ₱X: n sales are late / very late | Late | Very late | Owed, late ones first |
| Order Batch N by [day] | within 3 days | | Stock → Next batch |
| Pay the owner back ₱X (owner only) | when the cash allows it | | Money, Owed to the owner |
| Confirm the tax rate (manager: "Ask the owner to…") | until it is set or settled | | Money, Settings |

More than three: "1 more" opens the Weekly review. From tonight "Order Batch 6 by Mon 28 Dec" joins as Watch.

## 2. What the three resources add

Three things on the page, and the order of the page itself. No code was copied.

1. **An order-by day that keeps a spare** (first time a level is reached, cantaro86 6.1; lumpy sales, Grzelak lecture 5).
   Pods sell in bursts (the daily spread, as variance, is 3.5 times what pure luck gives). The app's day aims at the
   average, so the pods run out first **1 time in 2**. The new day is the last one when they outlast the delivery **9 times
   in 10**.
2. **Money figures that keep their word** (simulation, Grzelak lecture 9, done as three exact sums: a slow, a usual and a
   fast week). The app's "4 times in 5" for buyers' payments a week ahead came true 59% of 39 mornings. With the three
   weeks: 92%, and the average is off by ₱952 instead of ₱1,146. For all the money in: 65% before, 91% after (23 mornings,
   methods study). It leans careful. It feeds "Money by pick-up" and "about ₱4,900 by Thu 31 Dec".
3. **This batch against the batches before, not this week against last week** (ranges against luck, cantaro86 1.2). Six of
   the eight weekly changes so far were within what luck gives.
4. **The one-page tear sheet** (awesome-quant: pyfolio, quantstats): a few key numbers, one line against its usual range,
   detail on other pages. Their ratios are left out: they rate investments, not a shop.

## 3. The two numbers to put right

### The order-by day: Mon 28 Dec, not Sun 3 Jan

| Ordered on | Pods run out first | Order, by the app's own size rule | Fund by pick-up, 4 times in 5 | Fund short |
|---|---|---|---|---|
| Sat 26 Dec | 1 in 37 | 26 pods + 18 devices, ₱7,035 | ₱10,050 | 0.1% |
| **Mon 28 Dec** | **1 in 10** | **33 pods + 20 devices, ₱8,417** | **₱11,913** | **0.2%** |
| Wed 30 Dec | 1 in 6 | 37 pods + 20 devices, ₱9,014 | ₱13,178 | 0.1% |
| Sun 3 Jan (the app now) | **1 in 2** | 49 pods + 20 devices, ₱10,804 | ₱16,448 | 0.0% |

- **Changed from the methods study.** It kept Batch 6 at ₱10,804 on every day, so an early order looked short of money, and
  it said the payout and the order compete day by day. By the app's own size rule an earlier order is smaller (more pods are
  still on the shelf when it comes). Then the money is there on any day, and earlier is safer. The database's own functions
  give the same size, cost and odds.
- **Worth about ₱664 a month** in the long run, ₱135 if sales are really 25% slower than planned and ₱1,214 if 25% faster,
  after order fees and ₱697 more money in pods. 19 times in 20 adds only ₱16 a month, so 9 in 10 is enough.
- **On the past:** for Batch 5 it says order on Fri 11 Dec. The app's day passed on Wed 16 Dec, the order went in on 17 Dec,
  and the pods ran out on 22 Dec: December's ₱568 loss. On 10 Nov, the day after Batch 2 came, it would already have said
  order; the fund held about ₱3,100 then, so the size would have been cut to the money, as the plan does now.
- **New Year comes first.** 30 Dec, 31 Dec and 1 Jan are holidays ([Proclamation 1006](https://lawphil.net/executive/proc/proc2025/proc_1006_2025.html),
  Sept 2025; [2027 list](https://newsinfo.inquirer.net/2303491/list-holidays-special-non-working-days-for-2027); read as
  search results, 25 Dec). For the same 9 in 10: 1 lost day means order by Sun 27 Dec, 2 by Sat 26 Dec, 3 by **tonight**.

### The payout: one figure, "Can pay out"

**Can pay out = cash − tax − owed to suppliers − the next batch**, never below ₱0 or above the profit kept, and ₱0 while the
owner is owed. "The next batch" is its Suggested cost, or what the owners set aside when that is more (its Minimum when the
fund can't pay that much): ₱5,767 − ₱8,417 → **₱0**.

- It is the order of money the owner approved on 8 Dec, with SOP 14's reserve filled in. Once the reserve is set to the
  Suggested, the app's own limit gives the same ₱0. The figure is ₱0 under today's plan too (Batch 6 at ₱10,804).
- **It doesn't lean on the Minimum:** an earlier order lowers Batch 6's Minimum to ₱1,743, and a reserve of just that would
  let ₱4,024 go.
- **Why not the ₱3,800 on Risk:** it counts money that hasn't come in, on odds that came true too seldom. Its rule with the
  28 Dec order and honest odds gives ₱1,528. Taking that two weeks early is worth about ₱21; the plain figure is one sum
  the owner can check.
- **What a payout today does to Batch 6's pick-up:** short about 1 time in 400 with none, 1 in 5 after ₱3,800, **1 in
  3 after ₱5,767**.
- **It is a wait, not a no:** ₱3,000 or more half the time by Wed 6 Jan, 4 times in 5 by Wed 13 Jan (3,000 simulated
  futures; a rough guide).

## 4. The menu

| | Phone, bottom bar | Opens on | Computer, side menu |
|---|---|---|---|
| **Owner** | Home · Sell · Sales · Stock · Owed | Home | the same five, then Settings & staff, Activity log, Help & SOPs |
| **Manager** | the same | Home | the same, without the Activity log |
| **Staff** | Sell · Sales · Stock · Owed · Settings | Sell | the same five, then Help & SOPs |

- **Gear at the top of Home** (phone): Settings & staff, Help & SOPs, Activity log (owner), theme, sign out.
- **Sales:** Today · Money · Reports. **Stock:** On the shelf · Next batch · Batches (staff: On the shelf only).
- **Reports** is a plain list instead of nine sliding buttons: Weekly review · Empty shelves · Risks · Profit & loss · Cash
  flow · Balance · Batch report (owner) · Trends.
- **The manager opens on Home too:** about one sale a day needs one more tap, and the to-do lines (collect, order, set
  aside) are mostly the manager's.
- **Red dots only when there is something to do:** Owed when a sale is Very late; Stock when the order-by day is within 3
  days or passed, or a batch is late. (Today 27 and 15 are always lit.)
- **On a computer** Home has two columns: to do and next batch left; money, this batch and the month right.

**Addresses.** Titles change, addresses stay. Three changes:

| Address | Becomes |
|---|---|
| `/` | Home for owner and manager; Sell for staff, as now (the sign-in, the logo and the phone icon open it) |
| `/sell` (new) | Sell for everyone. `/?reservation=…` forwards here with its number. Six links to `/` that mean Sell move here: the four "Go to Sell" / "Back" buttons, a reservation's Sell button, and Sell's own clean-up after a reservation. So do the menu and Help's Sell line |
| `/sales/reports` (new) | the Reports list. Later, when the two Batches pages merge, `/sales/pnl?view=batches` forwards to `/restock?view=batches` |

All jumps keep working (`#register`, `#owed`, `#distributions`, `#next-restock`, `#settings`, `#capital`; Risk `#payout`,
`#money`, `#register`).

## 5. What moves where

| Today | Becomes | Its numbers now live |
|---|---|---|
| **Dashboard** (11.3 screens) | **Trends**, in Reports. No longer the daily page | Net sales → Home (sold a day) and Trends. Gross profit, pieces, average sale, profit per piece, after restock costs, the three charts, best and slowest sellers, busiest times → Trends. Still owed → Owed. The list of all 32 products → Trends, closed, sold-out ones last |
| **Finance → Overview** (5.8) | **Money**, in Sales | Safe to distribute → Can pay out (Home and Money). Should be in the register, Closing cash → Cash on hand (Home), Where the money is (Money). Net sales, gross margin and net profit since opening → Profit & loss, Since opening. The cash chart → Cash flow (it is there already). Who owes by age → Owed, with Late and Very late marks. Counts, Move to cash, Owed to the owner, payouts, the reserve, tax rate and split stay |
| **Restock → Expenses** | Money, Expenses | the same list and form; the address stays |
| **Scorecard** | **Weekly review**, in Reports | unchanged; its Bottom line feeds Home's to-do lines |
| **Opportunity cost** | **Empty shelves**, in Reports | unchanged; the headline is on Home |
| **Risk** | **Risks**, in Reports | unchanged, without the R1 to R7 codes. Suggested payout → Can pay out |
| Profit & loss, Cash flow, Balance, Report | in Reports ("Report" is called Batch report) | unchanged |
| **Finance → Batches** | merged into Stock → Batches (step 2) | the running total goes on top of that page |
| **Restock → Reorder** | Stock → Next batch | the card stays. "Order now 12" and the product list are closed under "Stock by product" until the pace-based plan is on; Update low-stock alerts stays there |
| **Inventory, Collectibles** | Stock → On the shelf; Owed ("Owed by buyers") | unchanged, plus the late marks |
| **Settings, Help, Activity log** | behind the gear | unchanged |
| Sell, Daily sales ("Today"), one sale, one product, one batch, Order stock, Receive, Import | the same | unchanged |

**Go with it (small):** the Dashboard's width fix (`.heat-wrap { position: relative }`), products in stock first on Sell,
gross profit always after delivery fees (₱12,183, not ₱12,645, for December).

## 6. What looks alarming now, and what to do

| # | What the numbers say | Do | Who, when |
|---|---|---|---|
| 1 | The page opened most says **₱5,767 may be taken out**. Nothing is set aside, and Batch 6 comes next | Set ₱8,417 aside (until the order rule is changed the app asks ₱10,804). No payout before Batch 6 is paid | Owner, today |
| 2 | Waiting until 3 Jan runs the pods out first 1 time in 2, and New Year is in the delivery window | Ask the supplier today if parcels move 30 Dec to 1 Jan. Send the order by Mon 28 Dec, tonight if not | Manager, today |
| 3 | **₱690 is 26 days old** (Very late after 23). ₱390 more turns late tomorrow, ₱680 on Sunday, ₱2,060 in all by Tue 29 Dec | Collect the ₱690 first, then those before their day | Manager, today to Tue |
| 4 | Everything sold this week (₱5,500) is on credit; ₱2,250 came in | No new credit to a buyer with something late | Manager |
| 5 | One **"Other" expense of ₱2,820** on 21 Dec is 72% of all expenses since opening and leaves ₱82 of net profit this week | Say what it was. If it belongs to a batch, or was a payout, record it as that | Owner, this week |
| 6 | The tax rate is still 0%. At 3% it would be ₱1,648 so far | Ask an accountant before the first return (about 25 Jan 2027) | Owner |
| 7 | 8 devices are left, about 9 days: they run out around 3 Jan, about when Batch 6 comes | Nothing more: 20 devices are in the order | – |

The rest is in order: the balance balances, the ₱5,767 counted on 23 Dec equals the records, and what buyers owe is 8.3
days of sales (usual 9).

## 7. Left out on purpose

| Left out | Why | What brings it back |
|---|---|---|
| A cash chart with its range | One point matters: the pick-up. Home shows it in one line | Two batches on the way at once, or a loan |
| "% against last week" and arrows | Mostly luck at this size | Same month last year exists (Nov 2027) |
| A new pace forecast (Kalman, moving averages) | It missed by 11.2 pods a week, the app by 7.5 | – |
| "Fast first days, then slow" as the pace | Better a week ahead (5.0 pods), worse on the run-out day | Test again when Batches 5 and 6 have sold out |
| Portfolio maths for flavours | Flavours differ no more than luck | A flavour outside its luck range two batches in a row |
| Simulation inside the app | Three exact sums give the same answer | Money questions the sums can't answer (loans, two suppliers) |
| Risks in pesos, best sellers, busy times | Weekly questions, not daily | – |
| EBITDA, months of cash left, return on money, budget | The same as net profit, or nothing to compare with (`kpi-scorecard.md`) | A loan, equipment, rent or pay recorded, a budget |
| Holidays in the delivery days | One New Year, no data yet | This New Year's delivery measured |

## 8. Building it

1. **Database first** (one migration, then tests):
   - `batch_plan_at`: the order-by day = the last moment the pods on the shelf and on the way outlast the delivery 9 times in
     10. Sales by then: average pace × days, spread = the shop's own lumpiness (variance ÷ average of pods a day, over full
     days that began with pods; 3 under 10 such days, never under 1.2) × (1 + days ahead ÷ days seen); delivery = the plan's
     fastest, usual, slowest. Size, range and money already follow from that day; take the same spare off `next_order_by`.
     (Read the shelf at midnight as the sum of all moves before it: pieces sold together share one moment.)
   - The pick-up odds (`batch_plan_at`, `risk_at_base`): the mean of three runs with buyers' days × 1.5 / 1 / 0.75 and paces ×
     0.6 / 1 / 1.4, with the `scale` that `money_basis_at` already takes.
   - `risk_at` payout: the one figure, on Home, Money, Risks and the Weekly review (its "Hold payouts" line too). The payout
     form starts at it and warns above it ("That takes money Batch 6 needs"); the app's limit stays.
   - `home_report()`: only what is new (this batch against earlier ones, money in by 7 days). Home calls the existing
     reports beside it, at the same time: `risk_report` 0.17 to 0.20 s, `batch_plan` 0.11 s, the others under 0.08 s here.
   - `plan_test`, `risk_test` and `golden_test` expect the old order-by, Suggested and payout: new values, not failures.
2. **Home, the five buttons, the gear, `/sell`**, and the small fixes. Then **Reports and Money**. Then Help (SOPs 13, 14 and
   15 change), the SOP doc and the pictures. Step 2, two weeks later: merge the Batches pages.
3. **If the order rule waits,** Home must not show 3 Jan alone: "by Sun 3 Jan (the pods run out first 1 time in 2)".

**Did it work?** Check two weeks after, then monthly: Dashboard and Overview opens from 18 a day to 6 or fewer · empty shelf
days from 1.1 in December to 0 in January · Very late ₱0 each Monday · "Money by pick-up" reached 7 to 9.5 times in 10.

**30 / 60 / 90 days.** By 24 Jan: Home and the order rule live; the 4 Jan review sets targets for sold a day and margin. By
23 Feb: Batches merged, opens checked. By 25 Mar: test "fast first days, then slow" again, and this left-out list.

## 9. How sure, and what would prove it wrong

- **Little data:** 60 days, 5 deliveries (3 with an order day), 52 days with stock.
- **The spare may be too big:** if more than 30 pods are still there when the next batch comes, twice in a row, go to 8 in
  10. If the shelf still empties, the pace or the delivery days are wrong, not the spare.
- **The long-run pesos assume** a buyer who finds no pod buys elsewhere. Some wait, so the gain is at most this.
- **The three speeds are a choice,** set once, not tuned.
- **₱0 may annoy.** If the owner pays out anyway more than once, the figure is too strict: use the ₱1,528 rule instead.
- **Opens can't tell the owner from the manager.** Ask both after a week.

**Questions for the owner:** Home with five buttons? One payout figure that puts the next batch first? What was the ₱2,820?
Does the supplier ship on 30 Dec to 1 Jan? Tax questions belong with an accountant.
