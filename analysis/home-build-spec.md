# Home and the five-button layout: build spec (final)

The owner asked: "Check on the layout of the app and restructure it to show some key dashboard asked the Consultant based
on the new 3 repos as references." Decision: `analysis/key-dashboard.md` (consultant). Evidence: `analysis/app-layout.md`
(layout check). Picture to match: a drawing of Home at 390 px made with the app's own styles (a working file, not kept);
words and numbers of 25 Dec: `python3 analysis/key-dashboard.py --json`.

This is step 1 of 2. Where this file and the consultant's differ, this file wins.

## 0. In short

1. **Home** at `/` for the owner and the manager. Staff still open on Sell.
2. **Five buttons:** Home · Sell · Sales · Stock · Owed (staff: Sell · Sales · Stock · Owed · Settings).
3. **Two numbers put right in the database:** the order-by day keeps a spare (the pods outlast the delivery 9 times in 10),
   and one payout figure, **Can pay out**, puts the next batch first. The money odds use a slow, a usual and a fast week.
4. **Names in plain words,** a Reports list instead of nine sliding chips, sold-out products last on Sell, Late marks on
   Owed, the page that scrolled sideways fixed.

**Not built now (step 2 or later):** merging Finance → Batches into Stock → Batches; gross profit after delivery fees on Sales
and Trends; a red dot on Stock; holidays in the delivery days; a cash chart; any forecast model.

**Rules that must stay true:** every rule and status is in Postgres, the app only words it; reports return no buyer names;
staff never see costs, profit, Home, Money or Reports; no `loading.tsx`; no new library; plain short words; phone first at
360 to 390 px with no sideways scroll; light and dark; addresses stay (menus and titles change).

## 1. Database

Two migrations (each must be small enough to apply live in one call, under about 60 KB; full bodies of changed functions,
copied from their latest version, changes marked `(25 Dec)`, the project's way):

### 1a. `supabase/migrations/20261225030000_order_by_spare.sql`

Start from the first SQL drafts (helpers, the order-by day, the three weeks, the cover, and new copies of `batch_range_at`
and `batch_plan_at`; working files, not kept: the migration is the result). They were installed on a copy of the live shop and give the consultant's figures: order by
2026-12-28 12:06 UTC, order at 32 pods, 33 pods + 20 devices, ₱8,417.47, fund 4 times in 5 ₱11,912.35, short 0.24%, next order-by
9 Jan, `batch_plan_at` 176 ms. Review them, simplify where you can, keep the results.

- `batch_plan_at(p_at)` **keeps its one-argument signature** (drop the drafts' `p_money` switch and `stock_mark`: no red dot
  on Stock).
- New keys: `target.order_at_pods`, `target.out_first_now`, `target.average_by`; `pace.swing`, `pace.days_seen`.
- Helpers are internal: `search_path ''`, revoked from public, anon and authenticated, like the other `*_at` helpers.

### 1b. `supabase/migrations/20261225040000_home.sql`

- **`risk_at`** (its `risk_at_base` body):
  - `payout`: one figure. `kept_for_batch_cents` = the largest of the reserve still kept, the next batch's Suggested cost
    and its Minimum cost (the batch `reserve_for` names). **`can_pay_out_cents`** = 0 while the owner is owed or a tax or
    supplier bill takes it all, else max(0, least(profit kept, cash − tax not yet paid − owed to suppliers (on-the-way batches included)
    − kept_for_batch)). `owner_cents` / `manager_cents` = its split by the setting (they add up to it). `why` when it is 0:
    `owner_owed`, `no_profit` or `next_batch`; else null. `suggested_cents` := `can_pay_out_cents` (one figure everywhere),
    `hold_cents` := `kept_for_batch_cents`, `status.suggested` := null. **The limit that `release_profits` enforces does not change.**
  - `next_batch`: add `pods`, `devices` (the plan's order, or what is on the way) and `order_by`, `order_by_status`,
    `order_at_pods`, `pods_left` (null when a batch is on the way), `expected_on` and `days_late` for a batch on the way.
  - **`to_do`**: the lines of Home, already in order (red first, then the order below): `[{"id", "status", ...}]`
    | id | amber | red | extra keys |
    |---|---|---|---|
    | `order_now` | | order-by day passed, nothing on the way | `batch_no`, `order_by` |
    | `batch_late` | 1 to 2 days past its due day | over 2 days | `batch_no`, `days`, `batch_id` |
    | `pickup_short` | short 1 to 3 times in 10 | more often | `batch_no`, `p_short` |
    | `set_aside` | kept less than Suggested | less than Minimum | `batch_no`, `suggested_cents`, `min_cents`, `kept_cents` |
    | `collect` | some Late, none Very late | some Very late | `cents`, `sales`, `late` (`late` or `very_late`) |
    | `order_by` | within 3 days | | `batch_no`, `order_by` |
    | `pay_owner` | `can_pay_back_cents` > 0 | | `cents` |
    | `tax_rate` | until set or settled | | |
    Use the statuses the function already works out; no second rule. `set_aside` is left out when a reserve decision isn't
    possible yet (no plan).
- **`home_report()`**: thin `security definer` wrapper (`is_manager()`, 42501 else) over `home_at(p_at)` (internal). Only what
  no other report returns, plus the month:
  ```json
  {"run_at": "…", "today": "2026-12-25",
   "cash": {"cents": 576700, "register_cents": 576700, "gcash_cents": 0, "maya_cents": 0, "bank_cents": 0},
   "sold": {"today_cents": 0, "yesterday_cents": 99000},
   "owed": {"cents": 985000, "sales": 19, "buyers": 15, "soon_cents": 490000, "soon_by": "2026-12-31"},
   "batch": {"batch_no": 5, "batch_id": "…", "days": 1.72, "sold": 6, "low": 2, "high": 17, "earlier": 4, "status": "usual"},
   "month": {"back": 0, "from": "2026-12-01", "to": "2026-12-25", "prev_from": "2026-11-01", "prev_to": "2026-11-30",
     "net_profit": {"cur": 898807, "prev": 1014860},
     "sold_a_day": {"cur": 97920, "prev": 75867},
     "margin_pct": {"cur": 49.8, "prev": 47.8},
     "lost": {"cur": 56776, "prev": 267000, "status": "amber"},
     "made": {"cur": 231700, "prev": 544200, "status": "green"},
     "owed_days": {"cur": 8.33, "prev": 12.67, "usual": 9, "status": "green"}}}
  ```
  - `cash` from `finance_now` / `wallet_now`; `sold` = net sales of completed sales by business day; `month` from
    `period_report_at` and `opportunity_at` (this and the month before): copy their values and statuses, compute nothing
    twice. Days 1 to 7 of a month: `back` 1 (the month before, against the one before it); in the shop's first month `prev`
    values are null. `lost` = `lost.low_cents`, status `status.lost`.
  - `owed.soon_cents` = expected payments on open balances by the 7th day counted with today (31 Dec for 25 Dec): the
    mean of `collection_odds_at` over the three weeks (buyers' days × 1.5 / 1 / 0.75; use its `p_scale` the right way round,
    see `analysis/dashboard-methods.sql` part C). Consultant's figure on 25 Dec: about ₱4,900.
  - `batch` (consultant section 1 block 4, `analysis/dashboard-methods.sql` part B): the newest arrived batch; pods sold since it arrived
    against the lowest and highest of the earlier batches at the same age, reseller orders left out; only earlier batches
    that still had pods at that age count; `status`: `usual`, `faster` (above all), `slower` (below all), null with fewer
    than 3 to compare. null when nothing has arrived yet.
- **`collectibles()`**: each row adds `days` (since the sale day) and `late`: null, `late` or `very_late`, by exactly the rule
  Risk uses for its Late and Very late money. Staff still get it. The sum of the marked rows must equal Risk's amounts.

### 1c. Checks

- New `supabase/tests/home_test.sql` (included from `pos_test.sql` before `golden_test.sql`): every `to_do` line and its
  amber/red edge and order; `can_pay_out` in each case (owner owed, no profit, next batch, reserve larger than Suggested, a batch on
  the way unpaid) and that `release_profits`'s limit is unchanged; the split adds up; `home_report` against `finance_report`,
  `sales_summary`, `period_report`, `opportunity_report`; the batch comparison (usual, faster, slower, under 3, reseller orders
  out); `collectibles` marks equal Risk's amounts; staff refused; no buyer name (`has_buyer`); new helpers not callable.
- The order-by rule: `pods_out_first` against an independent calculation (write it in Python, compare on a grid); the order-by is the last
  moment at or under 10%; more pods = later; the three-week odds equal the plain mean of three `fund_odds_week` runs.
- `plan_test`, `risk_test`, `scorecard_test`, `money_test`, `owner_money_test`, `golden_test`: change only the expected values the new rules move. New golden values must
  come from an independent calculation (`analysis/key-dashboard.py` has the order-by and the three weeks in Python: reuse
  its functions on the 30 Nov golden shop), never from copying the function's own answer. Keep every other check.
- All checks pass from an empty database (`supabase/tests/run.sh`) and the two files apply on a copy of the live shop
  (`create database … template vape_live`), giving the figures above. Report the time of `batch_plan`, `risk_report`,
  `home_report` (target: `risk_report` and `home_report` under 0.45 s each here).
- Rebuild `e2e/fixtures/*.json` the way `e2e/fixtures/` documents (make.sh), and add `home_report.json` (plus the
  variant for a batch on the way if the others have one).

## 2. Menu

`components/Nav.tsx`:

| Role | Phone bar | Side menu (computer) |
|---|---|---|
| Owner | Home `/` · Sell `/sell` · Sales `/sales` · Stock `/inventory` · Owed `/collectibles` | the same five, then Settings & staff, Activity log; Help in the foot as now |
| Manager | the same | the same without Activity log ("Settings") |
| Staff | Sell `/sell` · Sales · Stock · Owed · Settings | the same five; Help in the foot as now |

- Lit button: Stock for `/inventory…` and `/restock…` except `/restock/expenses` (that is Sales); Sell for `/sell`, and for
  `/` when staff.
- **Red dot / count only on Owed**, only when a sale is Very late: the number of Very late sales ("… very late" for
  screen readers). The low-stock count goes; the layout no longer loads products.
- **Settings on the phone** for owner and manager: a small `Settings` button with its icon at the top right of Home, to
  `/settings` (that page already has Help & SOPs, the Activity log, theme and sign out on a phone). Hidden from 768 px up.
- Logo, sign-in, sign-up, 404 and the phone icon still go to `/`.

Sub-menus (segmented, under the page title):
- **Sales** (`SalesNav`): **Today** `/sales` · **Money** `/sales/pnl` · **Reports** `/sales/reports`. Staff: none, as now.
- **Stock** (new `components/inventory/StockNav.tsx`): **On the shelf** `/inventory` · **Next batch** `/restock` · **Batches**
  `/restock?view=batches`. Owner and manager only, on those three pages. It replaces Restock's own Reorder · Batches ·
  Expenses switch.
- `FinanceNav`'s chips go. Every report page shows SalesNav (Reports lit) and a back link "‹ Reports" to `/sales/reports`.

## 3. Home (`/`, owner and manager)

Files: `app/(staff)/page.tsx` (picks Home or Sell by role), `components/home/*`, `lib/home.ts` (types and wording), CSS in
`app/css/home.css` (imported the way the other `app/css/*.css` are). Data: `risk_report` and `home_report`, called side by side, nothing
else. If one fails, its blocks say "Couldn't load this. Pull to refresh or tap Try again" and the rest shows.

Match the mock. In order:

1. **To do** (no heading on screen, `h2` for screen readers "To do today"): up to 3 lines, the chip (Act now / Watch) then the
   words, the whole line taps. More than three: "2 more" opens the Weekly review. None: "Nothing to do today" with a tick.

   | id | Words | Opens |
   |---|---|---|
   | order_now | Order Batch 6 today | `/restock` |
   | batch_late | Batch 6 is 3 days late: ask the supplier | the batch's page |
   | pickup_short | Batch 6's pick-up may be short: collect first | `/collectibles` |
   | set_aside | Set money aside for Batch 6 | `/sales/pnl#next-restock` |
   | collect | Collect ₱690: 1 sale is very late (or "is late", "2 sales are …") | `/collectibles` |
   | order_by | Order Batch 6 by Mon 28 Dec | `/restock` |
   | pay_owner (owner only) | Pay yourself back ₱1,244 | `/sales/pnl#owed` |
   | tax_rate | Confirm the tax rate (manager: Ask the owner to confirm the tax rate) | `/sales/pnl#settings` |

2. **Four tiles, 2 × 2,** each taps through: **Can pay out** (hint: "Batch 6 comes first", "you are paid back first" (manager: "the owner is paid back first"),
   "no profit kept yet", or "owner ₱X · manager ₱Y") → `/sales/pnl#distributions` · **Cash on hand** ("all in the register" or
   "register ₱X · GCash ₱Y", only places with money; red when the register is below ₱0) → `#register` · **Sold today**
   ("yesterday ₱990") → `/sales` · **Owed by buyers** ("about ₱4,900 by Thu 31 Dec") → `/collectibles`.
3. **Next batch** card with its status chip → `/restock`:
   - planning: "Order Batch 6 by Mon 28 Dec"; hint "Or sooner, when 32 pods are left (44 now). That way the pods outlast the
     delivery 9 times in 10."; "33 pods + 20 devices" ₱8,417; "Money by pick-up (4 times in 5)" "₱11,900 or more" (rounded down to
     ₱100); a second chip on the money line only when it isn't On track.
   - on the way: "Batch 6 is on the way", "due about Mon 4 Jan" or "3 days late", what is coming, what is still to pay.
   - nothing to plan from yet: "No plan yet: the app needs a few days of sales."
4. **Batch 5 so far** card, chip Usual / Faster / Slower → `/restock?view=batches`: "6 pods sold in 1.7 days", a thin bar from low to high
   with a dot for this batch (words carry the meaning; the bar is `aria-hidden`), "Earlier batches had sold 2 to 17 by
   this time." No range: only the first line. Slower is a Watch chip, never Act now.
5. **December so far** (or "December" when `back` is 1), "November below" (hidden when there is none): six rows, the
   value, the month before small under it, a chip when there is a status, and one small hint line for the two that need it:
   Net profit · Sold a day · Gross margin · Lost to empty shelves ("about ₱568") · Cash from running the shop ("money in from
   sales, minus stock and running costs paid") · Owed, in days of sales ("what buyers owe, counted in days of sales").
6. **Weekly review** line, with a "due" chip on Mondays → `/sales/scorecard`.

On a computer (≥ 1024 px): two columns, to do + next batch left; tiles, this batch and the month right. Top right of the page
title: the day and time the numbers are from ("Fri 25 Dec, 8:38 am").

## 4. Sell

- New route `app/(staff)/sell/page.tsx`; the screen itself moves to `components/register/SellScreen.tsx`, used by `/sell` and by `/`
  for staff. `/?reservation=<id>` forwards to `/sell?reservation=<id>`.
- To `/sell`: the "Go to Sell" / "Back to Sell" buttons (`sales/page.tsx`, `collectibles/page.tsx`, `NotAllowed.tsx` for staff `/` is
  fine), a reservation's Sell button (`Reservations.tsx`), Register's own `router.replace("/")`.
- **Products in stock first** (free to sell > 0, or the shop allows negative stock), in today's order; sold-out ones after them under a
  closed fold "Sold out (21)". With a search or a barcode everything matching shows (in stock first), no fold. A product
  that is in the cart stays visible.

## 5. Sales, Money, Reports

- **`/sales/reports`** (new): SalesNav, title "Reports", a plain list; each row = name, one line of what it answers, chevron:
  - *Every week:* **Weekly review** "How did the week or month go, and what to do" (chip "due" on Mondays) · **Empty shelves** "What sold-out days cost,
    and why" · **Risks** "What could go wrong next, in pesos"
  - *The books:* **Profit & loss** "Did we make a profit?" · **Cash flow** "Where the cash went" · **Balance** "What we have and what we owe" ·
    **Profit by batch** "What each batch earned, and the split" (`/sales/pnl?view=batches`) · **Batch report** "One batch against the last" (owner)
  - *Sales:* **Trends** "Charts, best and slowest sellers, busy times"
- **Titles** (page title and tab title): Dashboard → **Trends**; Overview → **Money**; Scorecard → **Weekly review**; Opportunity
  cost → **Empty shelves**; Risk → **Risks**; the statements their own names. The word "Finance" goes from titles; links that said "Finance",
  "Scorecard", "Risk", "Opportunity cost", "Dashboard" say the new names.
- **Money** (`/sales/pnl`, view overview): on top two tiles, **Can pay out** (from `risk_report`'s payout, the same words as Home) and **Cash on
  hand**. Then, as today with their anchors: Where the money is (`#register`), Payouts (`#distributions`, the card today called Owner
  distributions), Money set aside for the next batch (`#next-restock`, the reserve card), Owed to the owner (`#owed`), a line to **Expenses**
  (`/restock/expenses`), Settings (`#settings`). Gone from this page because they live elsewhere: the tiles Net sales, Gross margin, Net profit
  and Closing cash (Profit & loss, Home, Cash flow), the cash chart (Cash flow), the owed-by-age list (Owed), and the period picker if
  nothing left on the page uses it.
  - Payouts card: shows the sum behind the figure: cash, tax, owed to suppliers, "Batch 6 (next)" (or the amount set aside), = Can pay out. Below, small:
    "The app allows up to ₱5,767 until you set money aside for Batch 6." (Safe to distribute, when it is higher.) The payout form starts at Can pay out; above
    it, a warning "That takes money Batch 6 needs"; the database limit stays as it is.
  - The reserve form's Suggested and Minimum follow the plan as today.
- **`/restock/expenses`**: SalesNav with Money lit and a back link "‹ Money"; the address stays.
- **Weekly review, Risks, Empty shelves:** "Suggested payout" → "Can pay out"; "Hold payouts" wording follows the one figure; the codes R1 to R7 are not
  shown. Everything else on them stays.
- **Trends:** the product list closed ("Every product (32)"), sold-out ones last; the sideways scroll fixed (`.heat-wrap { position: relative }`,
  tested by the layout check).

## 6. Stock and Owed

- **Next batch** (`/restock`): title "Next batch", StockNav. The card shows the new order-by day, "or sooner, when 32 pods are left", and the 9-times-in-10
  line. "Order now", "Within a week" and the product list go into a closed fold "Stock by product" (with "Update low-stock alerts"
  inside), because they belong to the pace-based plan that is not in use yet. Order stock and Receive buttons stay on top.
- **Batches** (`/restock?view=batches`): title "Batches", StockNav.
- **On the shelf** (`/inventory`): title "On the shelf" for owner and manager; staff see "Stock".
- **Owed** (`/collectibles`): title "Owed by buyers". Each sale shows a **Late** or **Very late** chip from `collectibles()`; buyers with
  a Very late sale come first, then Late, then as today. The word "Collectibles" goes from titles and buttons.

## 7. Browser tests, help, docs

- New `e2e/test-home.js` (mock `home_report` and `risk_report` from the fixtures; variants by env): every block and its words for the owner and the
  manager; staff open on Sell, `/sell` works for all; to-do lines with 0, 1, 3 and 5 items; payout above ₱0; money in two places; a batch on the
  way; slower / faster / no range; the first week of a month; one report failing; 360 and 390 px, light and dark, 1280 px; no sideways
  scroll; every link; `/?reservation=` forwards; Settings button; the Very late dot.
- Existing suites: Sell is at `/sell`; menus, titles and moved parts as above. No check may be dropped without its replacement. Trends gets a sideways-scroll check
  with 24 busy hours.
- Help (`lib/help.ts`): every menu path and page name, SOPs 13 (Monday review), 14 (plan and set aside) and 15 (payouts) for Home, the spare and Can pay
  out, the screens list, the glossary (Home, Can pay out, Cash on hand, Weekly review, Empty shelves, Trends), Planning (the order-by rule, the
  three weeks). SOP numbers stay. Handbook pictures regenerated (they show the bottom menu).
- `docs/finance-guide.md` (Can pay out, names), `docs/HISTORY.md` item 37, `CLAUDE.md`, `analysis/`.
