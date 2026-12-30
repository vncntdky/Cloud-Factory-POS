# The app's layout as it is today (checked 25 Dec 2026)

## Bottom line

1. **The numbers looked at most are 2 taps away, on two pages that overlap.** Finance → Overview (about 11 opens a day)
   and Dashboard (about 7) are the two most opened pages after Sell and Sales. On 25 Dec between 7 and 8 in the morning
   it took 13 page openings on 5 screens to get the picture.
2. **The "Act now" items sit on the page almost nobody opens.** Risk was opened about 7 times in 24 days. Three things
   wait there today, with no mark on the menu, the Dashboard or the Overview.
3. **The evidence supports Option B below:** a Home page for the owner and the manager, five buttons instead of six,
   Settings behind a gear, and nothing changed for staff.

Five small fixes are worth doing whichever option is picked (see "Quick fixes").

## How this was checked

- The app (copy of the repo at 08:41, with the reseller change) was run on the local copy of the live shop as of 25 Dec
  08:38, not on sample data, so page lengths and amounts are the ones the owner sees. Phone size 390 × 844; one length
  = one phone screen (844 px). Taps were counted by tapping the real menus from the opening screen.
- Pictures: `shots/` (full page and `-first` = what shows without scrolling); `manager-`, `staff-` and `desk-` for the
  others. Measures: `data/layout-*.json`.
- **Not checked:** a real iPhone or Android phone (Chromium's phone mode was used). The Activity log's length (the copy
  has no log rows).
- The shop has two accounts today: owner and manager. No staff account yet. The manager made 26 of the 40 sales since
  2 Dec, and 39 of the 45 collections, so "fast Sell" is about the manager now.

## 1. Every screen

Taps from opening the app. "Opens" = a day, owner and manager together (section 2). Length = phone screens.

| Screen | Question it answers | Main numbers | Who | Taps | Length | Opens | Same numbers elsewhere |
|---|---|---|---|---|---|---|---|
| Sell | What is the buyer taking? | price, pieces left | all | 0 | 2.7 | 12.3 | no |
| Sales (Daily sales) | What did we sell today, how was it paid? | sales, gross profit, money in by method, list | all (staff: today, no profit) | 1 | 1.2 today, 8.5 this month | 11.9 | Dashboard, Scorecard (sales, profit) |
| Sales → Dashboard | How is the shop doing? | 7 tiles, 3 charts, best, slowest, all 32 products, busy times | owner, manager | 2 | **11.3** | 7.2 | Overview, Scorecard, Sales, Owed, Inventory |
| Finance → Overview | How much money is there, what can be paid out? | 6 tiles, cash chart, register, GCash, owed to owner, payouts, reserve, owed by age | owner, manager | 2 | 5.8 | 11.0 | Cash flow (same chart), Balance, Risk, Scorecard, Owed |
| Finance → Scorecard | How did the week or month go? | bottom line, 8 tiles, 6 parts, 1,217 words | owner, manager | 3 | **9.0** | 0.5 | Overview, Opportunity, Risk, Dashboard |
| Finance → Opportunity cost | What did empty shelves cost? | lost profit, empty days, reasons | owner, manager | 3 | 2.9 | 0.6 | one line on Scorecard |
| Finance → Risk | What could go wrong, what to do? | 7 risks, next batch's money, credit, payout, 1,181 words | owner, manager | 3 + swipe | **7.4** | 0.3 | Restock, Owed, Overview, Scorecard |
| Finance → Profit & loss | Did we make a profit? | sales to net profit (net profit is below the first screen) | owner, manager | 3 + swipe | 1.7 | 1.0 with Cash flow | Overview, Scorecard |
| Finance → Cash flow | Where did the cash go? | opening to closing cash | owner, manager | 3 + swipe | 1.7 | (above) | Overview (same chart), Scorecard |
| Finance → Balance | What do we have, what do we owe? | assets, owed, owner money | owner, manager | 3 + swipe | 1.9 | 0.8 | Overview, Inventory, Owed |
| Finance → Batches | What did each batch earn? | profit and split per batch, running total | owner, manager | 3 + swipe | 5.6 | 0.8 | Restock → Batches, One batch, Report |
| Finance → Report ("Batch report") | Was this batch better than the last? | 9 tiles, 2 charts, 95 peso amounts | owner | 3 + swipe | **10.0** | 3.3 | Finance → Batches, One batch |
| Restock → Reorder | When and what to order? | order-by day, minimum, suggested, maximum, list; then every product | owner, manager | 1 | 5.6 | 4.4 | Risk, Scorecard, Overview (reserve), Inventory |
| Restock → Batches | How is each delivery selling? | % sold, profit, owed | owner, manager | 2 | 2.0 | 4.4 | Finance → Batches |
| One batch | Everything on one delivery | cost, payments, profit, products | owner, manager | 3 | 5.8 | 3.2 | Finance → Batches (13 of the same amounts), Report |
| Restock → Expenses | What did we spend? | total, by month | owner, manager | 2 | 1.6 | 1.7 | the add form is on 4 pages |
| Order stock / Receive | Enter a delivery | pieces and cost per product | owner, manager | 2 | 7.5 | 0.7 | no |
| Inventory | What is on the shelf? | stock at cost, 27 low, by category | all (staff: no cost) | 1 | 1.1 folded | 5.8 | Sell, Restock, Dashboard, Balance |
| One product | One item's stock and history | shelf, price, cost, changes | all | 3 | 4.3 | 2.9 | no |
| Owed ("Collectibles") | Who owes us? | ₱9,850, 15 buyers, Collect | all | 1 | 3.9 | 5 to 7 | Dashboard, Overview, Scorecard, Risk, Balance |
| Settings & staff | Shop, staff, theme, sign out | none | all (shop and staff: owner) | 1 | 3.0 | 1.1 | no |
| Activity log | Who did what? | list | owner | 2 | not measured | 0.3 | no |
| Help & SOPs | How do I...? | none | all | 2 | 24.6 handbook, 6.1 SOPs | can't be counted | no |

What shows without scrolling: menus and pickers take 39% to 53% of the first screen on Dashboard, Overview, Scorecard,
Profit & loss, Cash flow, Balance and Report (Inventory and Owed: 10%). The Scorecard shows four rows of buttons
before its first sentence. Sell shows 10 products, all sold out.

On a computer (1280 px) all nine Finance buttons fit and the side menu is fine. The problems are on the phone.

## 2. What is really opened

From the database's own count of calls, matched to the one page that makes each call.

| Screen | Counted | Since | A day |
|---|---|---|---|
| Sell | 727 | 27 Oct | 12.3 |
| Sales (Daily sales) | 276 | 2 Dec | 11.9 |
| Finance → Overview | 182 (528 since 10 Nov) | 8 Dec | 11.0 |
| Dashboard | 345 | 7 Nov | 7.2 |
| Inventory | 381 | 20 Oct | 5.8 |
| Owed | 274 to 424 | 27 Oct | 5 to 7 |
| Restock → Reorder | 211 | 7 Nov | 4.4 |
| Restock → Batches | about 210 | 7 Nov | 4.4 |
| Batch report | at most 98 | 25 Nov | 3.3 |
| One batch | 152 | 7 Nov | 3.2 |
| One product | 194 | 20 Oct | 2.9 |
| Expenses | 81 | 7 Nov | 1.7 |
| Settings | 71 | 20 Oct | 1.1 |
| Profit & loss + Cash flow | about 43 | 10 Nov | 1.0 |
| Receipt | 58 | 20 Oct | 0.9 |
| Balance | 14 | 8 Dec | 0.8 |
| Finance → Batches | about 33 | 14 Nov | 0.8 |
| Opportunity cost | 15 | 1 Dec | 0.6 |
| **Scorecard** | **13** | 1 Dec | 0.5 |
| **Risk** | **7** | 1 Dec | 0.3 |
| Activity log | 6 | 3 Dec | 0.3 |

- **Last day in the log** (24 Dec 10:09 to 25 Dec 08:23): Dashboard 8, Overview 6, Sales 4, Opportunity 3, Restock 1,
  Report 1, Scorecard 0, Risk 0; one sale. On 25 Dec from 7 to 8 am: Sales 3, Dashboard 5, Overview 3, Restock 1,
  Report 1.
- **The Overview is read, hardly used to record:** 182 opens against 12 saves on it since 8 Dec (3 counts, 2 moves to
  cash, 1 pay-back, 6 reserves).
- **The opening screen is rarely for selling:** about 1 in 6 openings of Sell ends in a sale (110 sales since opening).

**How reliable:** good for the ranking, rough for the exact numbers.
- The page mapping explains 87% of all 5,031 signed-in requests, and saves another 7%. The count was never reset or
  trimmed since 20 Oct.
- It can't tell the owner from the manager. Changing a filter (7 days, 30 days) counts as another open, and so does the
  page redrawing after a save. The start dates differ, so compare the "a day" column only.
- The Scorecard, Opportunity cost and Risk are 24 days old, and early opens include trying them out.

## 3. Problems, worst first

1. **"Can we take money out?" has three answers.** Overview's big dark tile: Safe to distribute **₱5,767**. Risk:
   Suggested payout **₱3,800**, Watch. Scorecard's first line: Batch 6 costs ₱10,804 and the fund holds ₱5,767, **"Hold
   payouts"**. The reason is a reserve of ₱0 (Batch 6 needs at least ₱4,280). Risk marks that Act now, 6 screens down;
   Overview shows it 4.2 screens down with no warning.
2. **What needs doing is where nobody looks.** Risk has the three Act now items (tax rate not confirmed; ₱690 very
   late; reserve ₱0) and is 3 taps and a swipe away. The Dashboard and Overview have no status at all.
3. **Chasing takes two pages.** Risk says ₱690 is Very late but not who (by design). Owed says who, but has no Late
   mark. Overview puts the same ₱690 under "8–30 days", as if normal: two age rules for one debt.
4. **Sell opens on sold-out products.** The first 21 of 32 are out; the first one that can be sold is 1.7 screens down.
   This slows the manager now and any staff later.
5. **The Dashboard doesn't fit the phone.** The Busiest times table (24 hours wide with the live sales) makes the page
   637 px wide on a 390 px phone, and the bottom menu ends up off the screen. Cause found and a one-line fix tested
   (`.heat-wrap { position: relative }` in `app/globals.css`). The tests miss it because the sample shop sells in fewer
   hours.
6. **Three pages answer "How are we doing?", each for other days.** The same morning, net sales read ₱0 (Sales, today),
   ₱24,480 (Scorecard, this month), ₱35,460 (Dashboard, 30 days) and ₱54,920 (Overview, since opening). There are five
   kinds of period picker. Overview's picker doesn't change its top two tiles.
7. **"Gross profit" means two things.** For 1 to 25 Dec it is ₱12,645 on Sales and ₱12,183 on the Scorecard: Sales and
   the Dashboard leave out delivery fees (₱462).
8. **Nine Finance buttons in a row that shows two and a half or three.** Risk, Profit & loss, Cash flow, Balance,
   Batches and Report need a swipe first, and nothing says they are there.
9. **Restock says two opposite things.** Top: "On track, order Batch 6 by 3 Jan". Below, in red: "Order now 12". Ten of
   the 12 are BLXCK flavours that aren't in Batch 6. That part is 3.3 of the page's 5.6 screens, and it belongs to the
   pace-based plan the owner decided not to use yet.
10. **Too long to read on a phone.** Dashboard 11.3 screens (7.1 are the list of all products, 21 of them sold out),
    Batch report 10.0, Scorecard 9.0, Risk 7.4 (almost 1 screen is three risks worth "about ₱0"). The Monday review
    (SOP 13) sends people through 12 of these pages: about 60 phone lengths.
11. **Six buttons at the bottom; phone guides say three to five.** Settings has one and is opened about once a day,
    while the Dashboard and Overview (18 a day together) have none. The red dots on Inventory (27) and Owed (15) are
    always on, so they say nothing: 21 of the 27 are sold-out flavours not being reordered.
12. **The same thing in several places.** ₱5,767 is written 12 times on the Overview under eight names (Safe to
    distribute, Should be in the register, Closing cash, Register, All money, Cash, Cash after tax..., Spare cash). One
    batch's profit is on four pages. An expense can be added on 4 pages, the split changed on 3, the tax rate on 2.
13. **Small mismatches that cost trust.** Still owed is ₱9,849.99 on Restock → Batches and ₱9,850 elsewhere. Batch 6 is
    ₱10,804 on Restock and ₱10,805 on Overview. Stock at cost is ₱7,700 on Inventory (without fees) and ₱7,975 on
    Balance (with fees).

### Names that confuse

| Now | Why it confuses | Plainer |
|---|---|---|
| Dashboard, Overview, Scorecard | three names for "how are we doing" | Home; Money; Weekly review |
| Report (title: Batch report) | it is about one batch | Batch report |
| Opportunity cost | a textbook word | Empty shelves |
| Batches (Restock) and Batches (Finance) | two pages, one name | one Batches page |
| Collectibles, Owed, Owed to the shop, Owed by buyers, Still owed, Receivables | one ₱9,850, six names; easily mixed with "Owed to the owner" | Owed by buyers, everywhere |
| Safe to distribute, Suggested payout, Spare cash | which one may I take? | one figure: Can pay out |
| Closing cash, All money, the fund | same cash | Cash on hand |
| "Finance" as the title of five pages | you can't tell where you are | the page's own name |
| R1 to R7 on Risk | codes ("the top one, R3") | leave the codes out |

## 4. Quick fixes, whichever option

1. Dashboard fits the phone again (one line).
2. Sell: products in stock first, sold-out ones folded at the end.
3. Restock: hide "Order now" and "Order within a week" until the pace-based plan is switched on.
4. Owed: a Late or Very late mark on each sale, by Risk's rule (late after 16 days, very late after 23, today).
5. Red dots only when there is something to do: a flavour in the current line is low, or a buyer is late.

## 5. Options

Page addresses can stay as they are in every option: the app links to `/sales/pnl` 53 times and `/restock` 47 times, and
about 20 links jump to a section (`#register`, `#owed`, `#distributions`, `#capital`, `#settings`, `#next-restock`, Risk
`#payout` `#money` `#register`). **Change the menus and titles, not the addresses.**

### Option A. Tidy in place (smallest)

- **Bottom:** the same six. Staff: no change.
- **Sales:** Daily sales · Dashboard · Finance. The Dashboard becomes the key dashboard.
- **Finance, 9 buttons → 4:** Overview · Statements (profit, cash, balance) · Review (Scorecard, with Opportunity cost and
  Risk opened from it) · Batches (with the Batch report).
- **Merged or removed:** the Dashboard takes over the tiles of Overview and the Scorecard's bottom line. The product
  list leaves the Dashboard. Overview loses the cash chart (it is on Cash flow) and the owed list (it is on Owed).
- **Old links:** all keep working.
- **Trade-off:** least work and nothing to relearn. But the key numbers stay 2 taps away, the app still opens on Sell,
  and there are still six buttons.

### Option B. Home first, five buttons (what the evidence supports)

- **Bottom, owner and manager:** **Home · Sell · Sales · Stock · Owed.** Settings, Help and the Activity log go behind a
  gear at the top of Home (the side menu on a computer stays).
- **Bottom, staff:** exactly as today (Sell · Sales · Inventory · Owed · Settings), opening on Sell.
- **Home:** the key dashboard. It must replace Dashboard's 7 tiles, Overview's 6 tiles, the Scorecard's bottom line and
  the Act now items, or people will keep opening those pages.
- **Sales:** Today · Money · Reports.
  - Money = today's Overview without the repeats: where the money is, payouts, pay-back, reserve, and Expenses.
  - Reports = one short list: Weekly review (with Empty shelves and Risk), Profit & loss, Cash flow, Balance, Batch
    report, Trends (the Dashboard's charts, best sellers and busy times).
- **Stock:** On the shelf (Inventory) · Next batch (Restock → Reorder) · Batches (Restock → Batches with the running
  profit from Finance → Batches).
- **Merged or removed:** Finance → Batches (into Stock → Batches), the repeated tiles, Overview's cash chart and owed
  list, Restock's product list for now.
- **Old links:** Sell needs its own address (`/sell`), because `/` becomes Home for the owner and the manager and stays
  Sell for staff. Keep working: `/?reservation=...` (Sell a reserved piece), the four "Go to Sell" and "Back to Sell" buttons, the logo, the
  sign-in landing, the icon on the phone (it opens `/`, so it opens Home). `/sales/pnl?view=batches` goes to
  `/restock?view=batches`. Everything else stays.
- **Also to update:** 8 test files and the picture script that check the menus, 3 that open `/` for Sell, 55 lines in
  Help that name a menu path, 16 of the 17 handbook pictures (they show the bottom menu), and the SOP doc.
- **Trade-off:** the morning look becomes one page and 0 taps; Sell becomes 1 tap for the owner and the manager. More to
  update than A. Can be done in two steps: Home and the quick fixes first, the merges after.

### Option C. Four buttons: Home · Sell · Stock · Money

- **Money** holds Today's sales · Owed · Cash and payouts · Reports. Stock and Home as in B.
- **Staff:** Sell · Sales · Inventory · Owed, so a different menu from the owner's.
- **Merged or removed:** as B, and Sales and Owed lose their own buttons.
- **Old links:** as B.
- **Trade-off:** the cleanest bottom bar. But Sales (12 a day) and Owed (5 to 7 a day) go from 1 tap to 2, the mark for
  late buyers loses its place, and Help must explain two menus.

### Side by side

| | Now | A | B | C |
|---|---|---|---|---|
| Buttons at the bottom (owner, manager) | 6 | 6 | 5 + gear | 4 + gear |
| Menu choices on screen (bottom + Sales + Finance + Restock) | 21 | 16 | 11, and a Reports list | 11, and a Reports list |
| Taps to the key numbers | 2, on two pages | 2, one page | 0 | 0 |
| Taps to Sell | 0 | 0 | 1 (staff 0) | 1 (staff 0) |
| Taps to Sales / Owed | 1 / 1 | 1 / 1 | 1 / 1 | 2 / 2 |
| Rough taps a day* | 122 | 121 | 107 | 124 |
| Relearning | – | little | some | most |

\* Opens a day × taps from the opening screen. For B and C it assumes Home answers 95% of the Overview's opens and 70% of
the Dashboard's. A rough guide only: the bigger gain is reading one page instead of five.

**How to know it worked:** two weeks after, Overview and Dashboard opens should fall well below 18 a day. If they don't,
Home isn't answering the question.

## 6. For the owner to decide

1. Option A, B or C (the evidence supports B).
2. Which payout figure is *the* figure: what the app allows (₱5,767 today) or what it suggests (₱3,800)?
3. Should the manager's app open on Home, or on Sell? The manager makes about two of every three sales.
4. May the sold-out Black TEO and BLXCK flavours be marked Not for sale until they are ordered again? It would clear
   Sell, Inventory and the red dot at once.
