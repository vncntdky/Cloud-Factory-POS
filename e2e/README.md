# Browser tests

End-to-end checks that drive the real app in Chromium (Playwright) against a small mock of the
Supabase APIs, so no real data is touched. Each suite prints one `ok` / `FAIL` line per check.

## Run

```bash
# 1. Build and start the app against the mock (port 54321)
rm -rf .next
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_test npm run build
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 npx next start -p 3100 -H 127.0.0.1 &

# 2. For each suite: start a FRESH mock (suites change its state), then run the suite
node e2e/mock-restock.js &   # ROLE=owner|manager|cashier, NOBATCH=1, SHOTS=1, OPP=empty, PLAN=otw, SC=quarter as the suite needs
node e2e/test-finance.js     # ROLE=owner|manager
kill %2
```

Restart the mock between suites. Screenshots go to `e2e/shots/` (git-ignored).

The report RPCs (`opportunity_report`, `risk_report`, `period_report`, `shelf_report`, `batch_plan`) answer from
`e2e/fixtures/<function>.json`, whatever period is asked for. Each fixture is the database's own answer: the report's
internal `*_at` function on the golden shop of 30 Nov 2026 (`supabase/tests/fixtures/shop_20261130.sql`, made-up buyer
names) at a fixed moment, with jsonb's own keys, nulls and decimals. Rebuild them all on a throwaway local Postgres:

```bash
PGHOST=<socket dir> PGPORT=<port> PGUSER=postgres bash e2e/fixtures/make.sh
```

| Fixture | Moment | What it shows |
|---|---|---|
| `batch_plan.json`, `risk_report.json` | 30 Nov 18:45 | state A: Batch 4 not ordered, its order-by day passed; the range is short |
| `opportunity_report.json` | 30 Nov 18:45, Quarter | two empty stretches, other costs |
| `period_report.json`, `shelf_report.json` | 30 Nov 18:45, Month | November, with October before it: the profit bridge and the changes a day |
| `opportunity_report.empty-now.json` (`OPP=empty`) | 27 Nov 18:45, Month | the shelf empty now, Batch 3 due Sat 28 Nov 12:00 |
| `batch_plan.on-the-way.json` (`PLAN=otw`) | 30 Nov 18:47 | state B: Batch 4 recorded at 18:46 and on the way; the plan is for Batch 5 |
| `period_report.quarter.json`, `shelf_report.quarter.json` (`SC=quarter`) | 30 Nov 18:45, Quarter | nothing before it to compare with, no bridge |

Two kinds of values are swapped in after the database answers: `batch_plan`'s product ids become the mock's (so Order
this pre-fills its rows; Melon has none, so it says what it couldn't fill), and Batch 4's random id a fixed one.
A cashier gets the database's "Only owners and managers" refusal; `review_risk` is owner only. When a report's SQL or
JSON shape changes, run `make.sh` again and update the figures the suites expect.

| Suite | Mock | Env |
|---|---|---|
| test-new.js (reservations, stock fixes, distributions) | mock-restock.js | |
| test-restock.js (Restock → Next batch: the per-batch plan, Order this pre-filled from it, the pace-based plan folded away as not used yet; ordering then Arrived, batches) | mock-restock.js; PLAN=otw for a batch on the way (plans the batch after it) | ROLE=owner / manager / cashier |
| test-expenses.js, test-batchpnl.js, test-receive-cat.js | mock-restock.js | ROLE for batchpnl; FIN=batches (mock and suite) makes Profit & loss follow the batch rows, to check the batches tie out to it; SOLDOUT=1 (mock and suite) sells out the stock from before batches, to check a sold-out batch |
| test-batchfix.js (batch-tagged stock, fix, add to batch) | mock-restock.js | NOBATCH=1 for the no-batch case |
| test-makebatch.js | mock-restock.js with NOBATCH=1 | |
| test-finance.js, test-edits.js (Finance, owner edits) | mock-restock.js | ROLE=owner / manager (same on both) |
| test-help.js (Help & SOPs: Handbook, SOPs, and the Planning tab for owner and manager, 360 px light and dark) | mock-restock.js | ROLE=owner / manager / cashier (same on all) |
| test-import.js (Inventory → Import CSV) | mock-restock.js | ROLE=owner / manager / cashier (same on all) |
| test-orders.js (order → payments → Arrived → back on the way → remove; after Arrived on a new day, Move the pick-up payment to it or Keep the day; Reorder's on the way and days to arrive; Finance's stock on the way and owed to suppliers; a delivery not paid yet) | mock-restock.js with ORDER=1 (Batch 2 ordered 3 days ago, ₱1,000 down) | ROLE=owner / manager (same on both) |
| test-report.js (Sales → Finance → Report, owner; changing a batch's date there) | mock-restock.js with REPORT=1 (a second batch) or REPORT=3 (a third, nothing sold: All batches) | ROLE=owner / manager / cashier with REPORT=1; ROLE=owner with REPORT=3 (same on both) |
| test-opportunity.js (Sales → Finance → Opportunity cost: period chips, the causes, each empty stretch, other costs) | mock-restock.js; OPP=empty for "The shelf is empty now" (mock and suite) | ROLE=owner / manager / cashier |
| test-risk.js (Sales → Finance → Risk: the register, money for the next batch, credit, payout; the owner's Save likelihood, recorded in /__log `reviews`) | mock-restock.js | ROLE=owner / manager / cashier |
| test-scorecard.js (Sales → Finance → Scorecard: the six sections, the profit bridge and the changes against October, links to Opportunity cost and Risk) | mock-restock.js; SC=quarter for the Quarter, with no period before it (mock and suite) | ROLE=owner / manager / cashier |
| test-dash.js (dashboard) | mock-dash.js | ROLE=cashier for the staff check |
| test-delete.js (owner deletes) | mock-delete.js | MODE=product / sale, ROLE=manager |

Handbook screenshots (public/help/*.webp): start mock-restock.js with `SHOTS=1 ORDER=1`, then
`node e2e/shots-handbook.js <out-dir>`; restart it with `SHOTS=1` only for `node e2e/shots-finance.js <out-dir>`.
Convert the PNGs to WebP (quality 80): 05a-order-top → order-details, 05b-order-items → order-pieces,
05c-order-payment → order-payment, 05d-order-arrived → order-arrived, 06-batch-fix → batch-fix, the rest by
their names without the number (09-next-batch → next-batch, 10-scorecard → scorecard, 11-opportunity →
opportunity, 12-risk → risk). Each is referenced by an entry in `PICTURES` in `lib/help.ts`.

Playwright and Chromium come preinstalled in the Claude Code cloud container (`/opt/pw-browsers/chromium`).
Elsewhere, install Playwright (`npm i -D playwright && npx playwright install chromium`), and on
another machine, change `executablePath` or remove it.

Database rules have their own tests: `supabase/tests/run.sh` (see CLAUDE.md).
