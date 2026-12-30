# Browser tests

End-to-end checks that drive the real app in Chromium (Playwright) against a small mock of the
Supabase APIs, so no real data is touched. Each suite prints one `ok` / `FAIL` line per check.

## Run

```bash
# 1. Build and start the app against the mock (port 54321)
rm -rf .next
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_test npm run build
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 npx next start -p 3100 -H 127.0.0.1 &

# 2. For each suite: start a FRESH mock (suites change its state), then run the suite with the same switches
ROLE=owner PLAN=otw node e2e/mock-restock.js &   # ROLE=owner|manager|cashier and the switches below, as the suite needs
ROLE=owner PLAN=otw node e2e/test-finance.js
kill %2
```

Restart the mock between suites, and give it and the suite the same switches: the suite table says which. Screenshots go to
`e2e/shots/` (git-ignored). `MOCK_PORT=<port>` starts the mock on another port (the app and the suites expect 54321), to
check it beside one that is running.

If only "no page errors" fails, with React error 418, run the suite again: once in several hundred loads, when a page's data
arrives in two parts while React starts, React redraws the page and logs that error. What it shows is right, and the app did
it before Home was added too. test-home.js opens the page again and counts the error only if it comes back.

## The mock

`mock-restock.js` keeps the money places the way the database does: the cash in the books less GCash, Maya and the bank is
what should be in the register; each of those three is its last count plus what moved in or out after it (non-cash sales,
capital, company-fund supplier payments, expenses, payouts, pay-backs and moves to cash, by their Paid from / Put into;
card and bank transfer go to the bank). It starts with GCash at ₱600 and the register at ₱1,586. It answers
`finance_report`'s `now` (Owed to the owner, Can pay back now, the most the app allows to pay out, the money places, the
register's figures), `pay_back_owner` / `update_owner_repayment` / `delete_owner_repayment`, `set_owner_money_mark`,
`move_to_cash` / `delete_cash_move`, `count_money` / `delete_money_count`, a Paid from on `release_profits`, `add_expense`,
`add_capital` (Put into, To be paid back) and supplier payments, and the tables `owner_repayments`, `cash_moves` and
`money_counts`, with the database's refusals and their wording: more than a place holds ("GCash holds only ₱600.00 in the
records."), more than is owed, a pay-back or payout past what the app allows, a change that would leave the owner paid back
more than the owner lent by a day, a pay-back more than 7 days back, and a manager marking owner money (or changing a
payment to or from an investment, or from owner money kept in). `/__log` also lists `expenses`, `capital`, `releases`,
`repayments`, `cashMoves` and `counts`.

- `OWED=1`: ₱1,244 of Batch 1's cost was the owner's money, to be paid back (Owed to the owner ₱1,244).
- `RESERVE_DUE=1`: Money asks for the next batch's money until some is set aside in the run, so the owner can't be paid back
  yet (Can pay back now ₱0). The mock's stand-in for the database's rule.
- `ORDER=1`: Batch 2's ₱1,000 downpayment is the owner's money, to be paid back.
- `RESELLER=1`: today's Sales has #8 (cash, Mint × 2 at ₱350) and #9 (GCash, at reseller prices to "Reseller A": Mint 3 @
  ₱280, Mango 2 @ ₱200); `sales_summary` and the books' totals count them (Reseller orders: 1 order, 5 pcs, ₱1,240, cost
  ₱1,100), and `complete_sale` totals each item at its `price_cents` (₱350 when none). Without it `sales_summary` still has
  `reseller` (all 0), and `complete_sale` always echoes `reseller`.
- `LATE=1`: three buyers owe: one within the usual time, one late and one very late, as `collectibles` says it.
- `PLAN=otw|ahead|nomoney`, `MONTH=first-week`, `OPP=empty`, `SC=quarter|nosales`: other report answers, in the fixture table.
- `FAIL=<report>[,<report>]`: those reports answer 500, as when the database can't work one out.
- `NOBATCH=1`, `REPORT=1|3`, `FIN=batches`, `SOLDOUT=1`: in the suite table; `SHOTS=1`: in Handbook screenshots.

A suite can also put an answer in place while the app runs. The app asks for its reports on the server, so the browser can't
swap them: `POST http://127.0.0.1:54321/__answer` with `{fn, answer}`, `{fn, fail: true}` (500) or `{fn, hang: true}` (never
answers) for any of the reports below; `{fn}` alone puts the usual one back. `collectibles` takes an answer or `fail` too.

`sell_reservations` answers as `complete_sale` does and closes the reservations sent, by the database's rules: fewer
pieces than held leaves the rest active, and another customer's is refused with the database's wording. Both refuse pieces
held by any reservation not sent, with the database's wording too, unless an owner or manager sends `take_reserved` (Sell
anyway): then the pieces short come off those reservations. Both also refuse more pieces than the shelf holds. `adjust_stock`
changes what is on the shelf, so a suite can count a product as if on another phone.

The report RPCs (`home_today`, `home_report`, `opportunity_report`, `risk_report`, `period_report`, `shelf_report`,
`batch_plan`) answer from `e2e/fixtures/<function>[.variant].json`, read on every call. `opportunity_report` follows the
period asked for: Month (`p_period` `month`, the database's default) gets `opportunity_report.month.json`, Week and Quarter
get the Quarter's `opportunity_report.json` (This or Last alike). `period_report` and `shelf_report` follow the period too,
their own way: Week gets their Week fixtures, Month and Quarter the Month's (`SC` overrides both). The other reports answer
the same whatever period is asked for.

`home_today` is the one report the mock changes, because Home and Money show it beside the mock's own books: its payout (Can
pay out, the two shares, why it is ₱0) is worked out from those books by the database's rule, and the to-do lines about that
money follow them. Set money aside goes once the next batch's Suggested is set aside, Pay yourself back is there while the
owner is owed and can be paid, and Confirm the tax rate goes once a rate is saved. Risks shows `risk_report` as the fixture
has it. Reports → Trends opens on a short `dashboard` answer (one day); the full one is `mock-dash.js`'s.

Each fixture is the database's own answer: the report's internal `*_at` function on the
golden shop of 30 Nov 2026 (`supabase/tests/fixtures/shop_20261130.sql`, made-up buyer names) at a fixed moment, with
jsonb's own keys, nulls and decimals. Rebuild them all on a throwaway local Postgres (each is moved into place only when
all are written, so a running mock never reads half a file):

```bash
PGHOST=<socket dir> PGPORT=<port> PGUSER=postgres bash e2e/fixtures/make.sh
```

| Fixture | Moment | What it shows |
|---|---|---|
| `batch_plan.json`, `risk_report.json`, `home_today.json`, `home_report.json` | 30 Nov 18:45 | state A: Batch 4 not ordered, its order-by day (Wed 25 Nov 01:03, shown as Tue 24 Nov) passed; the range is short: Suggested ₱4,028.50 (17 pods + 5 devices, shown ₱4,029), below the Minimum ₱6,809.50 (38 pcs), Maximum ₱15,195.25 (85 pcs). The money is short on pick-up 17.8% of the time: Watch. The ₱8,000 set aside is for Batch 4: On track. Home: November against October; Batch 3 has only two batches before it, so it is compared with nothing |
| `batch_plan.no-money.json` (`PLAN=nomoney`) | 30 Nov 18:45 | state A when the money on pick-up can't be worked out (a stand-in `fund_odds` with no money figures, rolled back): no range, no money cap, nothing to order, the plan's reason. From state A's `home_today` the mock then takes the order-by day, the batch to set money aside for and the to-do lines about them |
| `batch_plan.on-the-way.json`, `risk_report.on-the-way.json`, `home_today.on-the-way.json`, `home_report.on-the-way.json` (`PLAN=otw`) | 30 Nov 18:47 | state B: Batch 4 (23 pods + 8 devices, ₱5,639, nothing paid) recorded at 18:46 and on the way, the money short on pick-up 39.2% of the time: Act now. The plan is for Batch 5, whose order-by day (Mon 30 Nov 06:44) passed that morning: Minimum ₱2,216 (12 pcs), Suggested ₱0 (there is no order the fund would pay for 4 times in 5), Maximum ₱8,824.25 (49 pcs). The ₱2,361 left set aside is for Batch 5: On track |
| `batch_plan.on-the-way-ahead.json`, `risk_report.on-the-way-ahead.json`, `home_today.on-the-way-ahead.json` (`PLAN=ahead`; `home_report` answers as for `otw`) | 30 Nov 18:47 | state C (rolled back): a bigger Batch 4 on the way (50 pods + 10 devices, ₱10,494) and ₱8,000 more of the owner's money, kept in; the money short on pick-up 1% of the time. Batch 5 can still be ordered in time (by Sun 6 Dec 19:51), Suggested ₱6,922.25 (21 pods + 16 devices, shown ₱6,923) between its Minimum ₱2,461 (12 pcs) and its Maximum ₱8,330.25 (45 pcs). Nothing is set aside for it yet: Act now |
| `home_report.first-week.json` (`MONTH=first-week`) | 5 Nov 18:45 | the first week of a month: October is still the month shown, whole, with no month before it (the shop's first); Batch 1, 29 pods sold in 9.4 days |
| `opportunity_report.month.json` (`p_period` `month`) | 30 Nov 18:45, Month | November: two empty stretches, other costs; shelf filled 41% (72% in October), credit share 83% |
| `opportunity_report.json` (Week, Quarter) | 30 Nov 18:45, Quarter | the same stretches and costs; shelf filled 46%, no quarter before it, credit share 80% |
| `opportunity_report.empty-now.json` (`OPP=empty`, every period) | 27 Nov 18:45, Month | the shelf empty now, Batch 3 due Sat 28 Nov 12:00 |
| `period_report.json`, `shelf_report.json` | 30 Nov 18:45, Month | November, with October before it: the profit bridge and the changes a day; Cash from running the shop ₱3,742 (Watch, below the ₱4,232 of payouts), owed in days of sales 13.95 (3.54 at the end of October) |
| `period_report.quarter.json`, `shelf_report.quarter.json` (`SC=quarter`) | 30 Nov 18:45, Quarter | nothing before it to compare with, no bridge; Batch 1's ₱5,039 paid by the owners (in Owners in and Stock), Cash from running the shop ₱943 (Watch) |
| `period_report.week.json`, `shelf_report.week.json` (`p_period` `week`, This or Last) | 30 Nov 18:45, Week | Mon 30 Nov against 23-29 Nov: each bridge step rounded on its own would come to ₱936 against the ₱935 end, so the bridge must round them to add up; Cash from running the shop ₱0 with no chip (a week has no status), owed in days of sales 13.95 (12.03 at the end of last week) |
| `period_report.no-sales.json`, `shelf_report.no-sales.json` (`SC=nosales`) | 1 Nov 10:20, Month | This month on the 1st with nothing sold yet, October before it: no change lines, no profit bridge; Cash from running the shop ₱0 On track ("Nothing sold or spent yet."), owed in days of sales 4.25 (sales a day since opening; 3.54 at the end of October) |
| `audit_feed.json` (owner; the mock filters its rows by `p_tbl` and `p_actor`) | 24 Nov – 1 Dec | the Activity log, 19 rows: one expense from before the log, then a delivery (manager), a cash sale and a Not paid yet sale to "Buyer A" collected (cashier), a void (manager), a price and low-stock level change, expenses, the tax rate, a staff role and a risk review (owner), a ₱150 move to cash from GCash with its ₱3 fee and the register's first count (manager), and GCash's first count (owner), 9 minutes apart from 1 Dec 09:00 |

Two kinds of values are swapped in after the database answers: `batch_plan`'s product ids become the mock's (so Order
this pre-fills its rows; Melon has none, so it says what it couldn't fill), and Batch 4's random id a fixed one.
A cashier gets the database's "Only owners and managers" refusal; `review_risk` is owner only. When a report's SQL or
JSON shape changes, run `make.sh` again and update the figures the suites expect.

## Suites

| Suite | Mock | Env (on both) |
|---|---|---|
| test-home.js (Home, the five buttons and Sell at /sell, one part a run. No part: Home's blocks and words, where every link lands, the Settings button, phone and desktop, light and dark; staff open on Sell and never ask for Home's reports. MENU: the buttons, the one lit on each page, the sub-menus, every Reports row and its way back, the pages a role can't open. SELL: what is sold out folded, all of a product reserved, the cart kept across pages, /?reservation= going on to /sell, refused sales. LATE: the Late and Very late marks and the red dot on Owed. FAIL: the rest of Home shows, and Try again. CASES: answers put in place: 0 to 5 things to do, payouts, money in several places, batches late or not paid, this batch slower or faster, a new shop, big numbers. WORDS: every sentence of lib/home.ts) | mock-restock.js | ROLE=owner / manager / cashier, alone and with MENU=1, SELL=1 or LATE=1; PLAN=otw, PLAN=ahead, PLAN=nomoney, MONTH=first-week or OWED=1 PLAN=ahead (owner; manager for nomoney and OWED too); FAIL=home_report, FAIL=home_today and both, with a comma (owner); CASES=1 (owner, manager); WORDS=1 |
| test-new.js (toasts on Sell above the total and Charge at 360 and 390 px, so Charge can be tapped straight away; reservations: two of one customer closed by one sale, another customer's left alone, fewer pieces than held, someone else's name, Not now, a reseller's two flavours; pieces reserved on another phone meanwhile: refused, with the reason above Charge and fresh counts, and Sell anyway for owner and manager; stock fixes, payouts) | mock-restock.js | ROLE=owner / manager / cashier (manager and cashier stop after the reservations) |
| test-restock.js (Stock → Next batch: the per-batch plan, Order this pre-filled from it, the products' own numbers and the pace-based plan folded away under Stock by product; ordering then Arrived, Batches) | mock-restock.js; PLAN=otw for a batch on the way (plans the batch after it), PLAN=ahead for the same with that batch still to be ordered in time; PLAN=nomoney for a plan with no money figures (no range, the reason) | ROLE=owner / manager / cashier; PLAN=otw with owner and manager, ahead and nomoney with owner |
| test-expenses.js (added from Stock → Batches, the top of Sales → Money and of Sales → Expenses, and Profit by batch; also Paid from: Cash by default, GCash for payment fees, more than GCash holds refused), test-batchpnl.js (a batch's own profit and loss, and Reports → Profit by batch), test-receive-cat.js | mock-restock.js | ROLE=owner; batchpnl: ROLE=owner / manager; FIN=batches (manager) makes Profit & loss follow the batch rows, to check the batches tie out to it; SOLDOUT=1 (owner) sells out the stock from before batches, to check a sold-out batch |
| test-batchfix.js (batch-tagged stock, fix, add to batch) | mock-restock.js | ROLE=owner, and NOBATCH=1 for the no-batch case |
| test-makebatch.js | mock-restock.js | NOBATCH=1 |
| test-finance.js, test-edits.js (Sales → Money and the books under Reports, owner edits; test-finance also checks the line on the money set aside from the Next batch plan, the payout sum behind Can pay out, a payout or a change to one past what the app allows, with its Amount box marked, and first the Sales page: each payment collected on an earlier unpaid sale with who paid, the Collected total unchanged; Where the money is: the register and GCash, the owner's capital to be paid back, Owed to the owner and Pay back (more than is owed refused), Move to cash with a fee (more than GCash holds refused), counts short, matching and over, each undone; the manager moves and counts but can't pay back; test-edits: Paid from on a payout and an expense, Put into on capital, the tax rate and the split) | mock-restock.js; for test-finance PLAN=otw: the line for Batch 5 instead of Batch 4's short plan; PLAN=ahead: Batch 5's Suggested; PLAN=nomoney: no plan, so ₱1,898 can be paid out; OWED=1 RESERVE_DUE=1: owed ₱1,244 with ₱0 to pay back until money is set aside, then the pay-back, the "paid back more than lent" refusal and Mark kept in | ROLE=owner / manager; otw and ahead with owner |
| test-help.js (Help & SOPs: Handbook, SOPs, and the Planning tab for owner and manager, 360 px light and dark) | mock-restock.js | ROLE=owner / manager / cashier |
| test-import.js (Stock → On the shelf → Import CSV) | mock-restock.js | ROLE=owner / manager / cashier |
| test-orders.js (order → payments → Arrived → back on the way → remove; after Arrived on a new day, Move the pick-up payment to it or Keep the day; Next batch's pieces on the way and days to arrive; Balance's stock on the way and owed to suppliers, held back on Money; a delivery not paid yet; the order form's Paid from for the company fund and To be paid back for owner's money; Balance's owner money owed, and the owner's Mark kept in) | mock-restock.js with ORDER=1 (Batch 2 ordered 3 days ago, ₱1,000 down with the owner's money, to be paid back) | ROLE=owner / manager |
| test-report.js (Sales → Reports → Compare batches, owner; changing a batch's date there) | mock-restock.js with REPORT=1 (a second batch) or REPORT=3 (a third, nothing sold: All batches) | ROLE=owner / manager / cashier with REPORT=1; ROLE=owner with REPORT=3 |
| test-opportunity.js (Sales → Reports → Empty shelves: period chips, the causes, each empty stretch, other costs) | mock-restock.js; OPP=empty for "The shelf is empty now" | ROLE=owner / manager / cashier; OPP=empty with owner and manager |
| test-risk.js (Sales → Reports → Risks: the risks ranked by expected loss, money for the next batch, credit, Can pay out, whose line on what the app allows names the owner's pay-back and, with nothing owed, no "Pay the owner back first" row; the owner's Set how likely, recorded in /__log `reviews`) | mock-restock.js; PLAN=otw serves state B's risk_report (Batch 4 on the way, the money set aside for Batch 5), PLAN=ahead state C's (nothing set aside yet); WORDS=1 needs no server or mock: the sentences of Risks, the Weekly review and Next batch in states no page here reaches (a late batch, a paid one on the way, nobody owing…), from the compiled lib files (e2e/compiled.js) | ROLE=owner / manager / cashier; otw and ahead with owner and manager; WORDS=1 once |
| test-scorecard.js (Sales → Reports → Weekly review: the six sections, the profit bridge and the changes against October, links to Empty shelves and Risks; both bridges a row a step, every step shown at 360 px with nothing to scroll; Owed in days of sales and Cash from running the shop with the reasons sentence, no chip on a week; with nothing owed to the owner, no Owed to the owner line and no Paid back step) | mock-restock.js; SC=quarter for the Quarter, with no period before it; SC=nosales for This month with nothing sold yet | ROLE=owner / manager / cashier; SC with owner |
| test-activity.js (the Activity log: the owner's side menu and the link in Settings & staff, every row in plain words, including a move to cash with its fee and the money counts, Kind and Person filters, 360 px; manager and cashier can't open it; a cashier's Sales page keeps collections on earlier days' sales by method) | mock-restock.js | ROLE=owner / manager / cashier |
| test-reseller.js (Reseller price: the switch at checkout, each line's price copied, its errors and hints, the footer, the request sent; paid at checkout, no Not paid yet while it is on; the Sales tab's chip and tile, the receipt; Reports → Profit & loss's Reseller orders; 360 px light and dark; staff have no switch) | mock-restock.js with RESELLER=1 | ROLE=owner / manager / cashier |
| test-dash.js (Sales → Reports → Trends: the charts, best sellers, slowest movers, every product folded with the sold-out ones last) | mock-dash.js; HOURS=24 for sales in every hour of the day | ROLE=owner; HOURS=24 with owner (360 px, nothing scrolls sideways); ROLE=cashier for the staff check |
| test-delete.js (owner deletes) | mock-delete.js | MODE=product / sale, each with ROLE=owner / manager |

Handbook screenshots (public/help/*.webp), against a production build like the suites:

1. Start mock-restock.js with `SHOTS=1 ORDER=1 LATE=1`, then `node e2e/shots-handbook.js <out-dir>`. It leaves out
   09-next-batch and says why: the default plan is below its Minimum, and the two choices make the card too tall for
   one phone screen.
2. Restart it with `SHOTS=1 PLAN=ahead`, then `node e2e/shots-handbook.js <out-dir> 09-next-batch` (picture names after
   the folder shoot only those report pictures). This is the usual card: Batch 4 on the way, Batch 5 still to be ordered
   in time, its Suggested between its Minimum and Maximum.
3. Restart it with `SHOTS=1` only, then `node e2e/shots-finance.js <out-dir>` (Money).

Each report picture's callouts must sit fully between the top bar and the tab bar, or the script leaves the callout out
and logs it; a long section (the two limits, Profit, Why the shelf was empty, Risks this week) gets a box with an open bottom. Open
every new picture and check each number sits on what its step in `PICTURES` says.

Convert the PNGs to WebP at quality 80, full size (780 × 1688), with libwebp's other settings left at their defaults:
Pillow `Image.open(png).convert("RGB").save(webp, "WEBP", quality=80)`, sharp `.webp({ quality: 80 })` and
`ffmpeg -i png -quality 80 webp` all give the same bytes. Names: 05a-order-top → order-details, 05b-order-items →
order-pieces, 05c-order-payment → order-payment, 05d-order-arrived → order-arrived, 06-batch-fix → batch-fix, the rest
by their names without the number (00-home → home, 09-next-batch → next-batch, 10-scorecard → scorecard,
11-opportunity → opportunity, 12-risk → risk). Each is referenced by an entry in `PICTURES` in `lib/help.ts`. `next start` serves only
the `public/` files that were there at build time: rebuild before checking new pictures in the app.

Playwright and Chromium come preinstalled in the cloud test container (`/opt/pw-browsers/chromium`).
Elsewhere, install Playwright (`npm i -D playwright && npx playwright install chromium`), and on
another machine, change `executablePath` or remove it.

Database rules have their own tests: `supabase/tests/run.sh` (see CLAUDE.md).
