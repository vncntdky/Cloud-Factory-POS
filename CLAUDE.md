# Cloud Factory POS — guide for Claude sessions

Point-of-sale, inventory, batches and finance for **Cloud Factory**, a vape shop in the Philippines
(Manila time, pesos, amounts stored in centavos). Owner: Vincent (GitHub `vncntdky`). Three roles:
**owner**, **manager**, **staff** (`cashier` in the database). The owner uses it daily on a phone.

Read `docs/HISTORY.md` for what was built and decided so far, and `docs/finance-guide.md` for the money
rules. The SOPs, app handbook and Planning (how the app plans and reads risk) live in `lib/help.ts` (shown in the app
under Help & SOPs).

## Services

| What | Where |
|---|---|
| Code | GitHub `vncntdky/Cloud-Factory-POS`, branch `main`. Work has been pushed straight to `main`. |
| App | Vercel, deploys every push to `main` automatically. Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |
| Database | Supabase project `pyjhwbfdxrjeitwjztna` ("Vape POS", us-east-1). Use the Supabase connector (`apply_migration`, `execute_sql`, `get_advisors`, `query_logs`). |

## Stack and app rules

- Next.js 15.5 App Router, React 19, TypeScript, no CSS framework (`app/globals.css` with tokens, light + dark).
- Forms: server actions + `lib/use-form-action.ts` (keeps fields on error), `redirect()` after a save, `revalidatePath`.
- **No `loading.tsx` and no `experimental.staleTimes`**: both broke redirects / links in Next 15.5. Tapped nav
  links show `components/LinkPending.tsx` instead.
- Auth: `middleware.ts` + `lib/auth.ts` call `getClaims` with the bundled public key `lib/supabase/jwks.ts`
  (saves a 0.3–1.2 s key fetch per page). If Supabase rotates its signing key, update that file (it falls back
  to fetching, so a stale copy only costs speed).
- Product photos: Supabase Storage bucket `product-photos`; thumbnails go through `/_next/image`
  (`photoThumb` in `lib/photos.ts`, `next.config.ts` remote pattern from `NEXT_PUBLIC_SUPABASE_URL`).
- **Every rule is enforced in Postgres** (security-definer RPCs with role checks, RLS). The app only hides
  buttons (`lib/permissions.ts`). New features = migration + RPC + tests first, then UI.

## Layout (menus and titles; addresses stay)

`/` is **Home** for the owner and the manager and Sell for staff. Phone menu (`components/Nav.tsx`): Home · Sell · Sales ·
Stock · Owed; staff: Sell · Sales · Stock · Owed · Settings. On a phone, the Settings button at the top of Home opens
Settings, Help and the Activity log.

| Menu | Address |
|---|---|
| Sell | `/sell` (`/?reservation=` goes on to it) |
| Sales → Today · Money · Expenses · Reports | `/sales` · `/sales/pnl` · `/restock/expenses` · `/sales/reports` |
| Reports → Weekly review · Empty shelves · Risks | `/sales/scorecard` · `/sales/opportunity` · `/sales/risk` |
| Reports → Compare batches (owner) · Profit by batch | `/sales/report` · `/sales/pnl?view=batches` |
| Reports → Profit & loss · Cash flow · Balance | `/sales/pnl?view=pl` · `cash` · `balance` |
| Reports → Best sellers · Trends | `/sales/dashboard#best-sellers` · `/sales/dashboard` |
| Stock → On the shelf · Next batch · Batches | `/inventory` · `/restock` · `/restock?view=batches` |
| Owed | `/collectibles` |

Files, functions and columns keep the old words: scorecard, opportunity, risk, collectibles, restock, reserve
(`fund_set_asides`), release (a payout), distribution. The screens and the messages use only the new ones.

## Domain rules (keep these true)

- **Batches**: every supplier delivery is a batch. Every restock, count and loss names its batch
  (`adjust_stock` requires `p_batch`); a new product's starting pieces need a batch. Sales match batches
  **first in, first out** (`batch_matches`, `batch_sales`).
- **Orders** (`supabase/migrations/20261126000000_batch_orders.sql`): a batch can be ordered first (`order_batch`,
  `stock_batches.ordered_on`, `received_on` null = on the way, pieces in `batch_order_lines`) and marked Arrived
  (`arrive_batch` makes the restock movements). Nothing goes on the shelf, or into a batch, while it is on the way
  (trigger on `stock_movements`). `undo_batch_arrival` puts it back while nothing sold, was counted or is reserved.
  The arrival date can be any day from the order day to today.
- **Supplier payments** (`batch_payments`: amount, day, source company | owner | investment, `wallet` = Paid from for
  company money, `pay_back` for the owner's money) replace the old "paid from company funds" flag. The owner's money is
  to be paid back (the default, set in Postgres) or kept in; only the owner changes that. Investment is always kept in.
  A manager switches a payment only between the company fund and owner money to be paid back (`batch_pay` refuses the
  rest, so two edits can't turn money owed to the owner into capital).
- **Reseller price** (`20261212000000_reseller_price.sql`, `20261225000000_reseller_pay_at_checkout.sql`, SOP 20):
  `complete_sale` with `reseller: true` (owner, manager; 42501 for staff, a retried tap too) prices each item at its
  typed `price_cents`: ₱1 to the regular price, one per product, no discount, name required, paid at checkout (never
  `unpaid`) (checks `sales_reseller_needs_buyer`, `sales_reseller_no_discount`, `sales_reseller_paid`).
  `sales.reseller` is the only new column. Reports: `sales_summary.reseller` and `finance_totals` `reseller_*`
  (inside net and cogs). Paces leave reseller orders out: `plan_sale_lines_at` (plan, Risks) and `sales_pace`
  (Stock by product, on Next batch).
- **Reservations** (pieces held for a customer; `20261225010000_sell_reservations.sql`, `lib/holds.ts`, SOP 7):
  `sell_reservations(p, p_reservations)` makes the sale (`complete_sale`) and closes every reservation it fulfils as
  sold with that sale's id, all of one customer (buyer key); a sale that would close another customer's is refused.
  Fewer pieces than held: `qty` goes down by the pieces sold, the rest stays active. The cart remembers the reservations
  Sell was tapped on; `close_reservation` is for cancelling.
  **A sale can't take pieces held for other customers** (`20261225020000_sale_keeps_reserved_pieces.sql`): `complete_sale`
  and `sell_reservations` are thin wrappers over the internal `make_sale(p, p_selling)`, where every sale rule lives (change
  it there). It locks the product rows first, then reads the reservations; `reserve_product` locks the same row. Also while
  `settings.allow_negative_stock` is on. Sell anyway: `p.take_reserved` = `{reservation id: pieces that may come off it}`,
  owner and manager only (42501); only what the sale needs comes off, one with nothing left is cancelled (`sale_id` null).
- **Landed cost** per piece = its cost + the batch's restocking fees (shipping, tax, MOOE, other) ÷ pieces received.
- **Finance** (`supabase/migrations/20261118000000_finance.sql`, `lib/finance.ts`, Sales → Money and Reports → The books):
  - Profit & loss is accrual; cash flow is cash; balance: cash + receivables + inventory + stock on the way =
    tax payable + owed to suppliers + owed to the owner + owner capital + profit kept. A batch's cost counts from its
    order day and moves into inventory on its arrival day; company-fund payments leave cash on the day paid. DB tests
    check the identity — keep them passing.
  - **Owed to the owner** = owner money marked to be paid back (capital entries + owner's-money supplier payments)
    − pay-backs. **Owner capital** = owner money kept in + investment (Batch 1's ₱5,039 is kept in).
  - **The order of money** (`payout_limits`, the one helper `finance_now`, `period_report_at` and `risk_at` use):
    tax → suppliers → money set aside for the next batch → owed to the owner → payouts. Can pay back now = lower of owed
    and cash after tax, suppliers and the money set aside; 0 while Money asks how much to set aside.
  - **Can pay out** (`risk_at` → `payout.can_pay_out_cents`): the one payout figure, on Home, Money, Risks and the Weekly
    review = cash − tax not paid yet − owed to suppliers − the next batch, never above the profit kept, 0 while anything
    is owed to the owner. The next batch (`kept_for_batch_cents`) = the most of what is set aside, its Suggested and its
    Minimum. Whole pesos: the batch rounded up, the payout down. `why` says what makes it ₱0.
  - **The app's limit** (Safe to distribute, `payout_limits`; shown as "The app allows up to ₱X") is higher until the money
    is set aside: 0 while anything is owed to the owner (to pay out profit while owed, the owner marks that money kept
    in), else the lower of profit kept and spare cash = cash − tax not paid yet − owed to suppliers − money set aside −
    owed to the owner. `release_profits` / `update_fund_release` refuse more and say why; above Can pay out the form only
    warns. Split owner : manager is a setting (2 : 1 now).
  - Percentage tax estimate = `settings.tax_rate_bp` × net sales (owner sets it; default 3%, currently 0%). Saving 0%
    says none is due: `set_tax_rate(0)` also sets R3 to 0%, and Home stops asking to confirm the rate.
  - Money set aside for the next batch = what the owners decided to hold back (`fund_set_asides`); the next order the
    company fund pays for (now or on pick-up), or owner money to be paid back pays for, uses it up, then Home and Money ask
    again (`batch_company_cost`: only kept-in owner money and investment are not the company's). Set it right after each
    order is recorded: the next batch's Suggested, at least its Minimum.
- **Owed to the owner and money places** (`20261208000000_owner_pay_back_and_gcash.sql`, then `…01_owner_money_rpcs.sql`
  and `…02_owner_money_reports.sql`: one change split in three only so each applies live in one call; `lib/wallets.ts`, Money →
  Owed to the owner, Where the money is; SOPs 18 and 19):
  - Pay-backs (`owner_repayments`): `pay_back_owner` (today − 7 to today, ≤ Can pay back now), `update_owner_repayment`
    (400 days), `delete_owner_repayment`, `set_owner_money_mark` — owner only. Trigger `owner_debt_guard`: the total
    paid back by any day ≤ what was lent by that day. A pay-back is not an expense, payout or share; no interest.
  - Places: `cash` (shown as Register), `gcash`, `maya`, `bank` (bank transfers and card). `wallet` (Paid from / Put
    into) on company supplier payments, expenses, payouts, pay-backs and capital; money in goes by method (`wallet_of`).
    A place = its last count + in − out − moved to cash since (`wallet_now`); the register = all the cash − the other
    three. `wallet_check` refuses money out of GCash, Maya or the bank above its balance (one lock per place).
  - `move_to_cash` / `delete_cash_move` (owner, manager; the fee is a `fees` expense from that place; today − 7 to
    today). `count_money` / `delete_money_count` (`money_counts`): the register owner and manager, only checks; GCash,
    Maya and the bank owner only, set the place from then on; the first count of a place is its opening count.
- **Planning** (`supabase/migrations/20261130010000_batch_plan.sql`, then `20261225030000_order_by_spare.sql`;
  `lib/batch-plan.ts`, Stock → Next batch):
  plan **one batch at a time** until Batch 7 has sold out (the owner's decision, 30 Nov). `batch_plan()` sizes the next
  batch from the pods' and devices' steady pace, waiting buyers, the measured delivery (7 days until measured) and
  order rhythm, a spare, capped by the fund on pick-up 4 times in 5 (`fund_on_pickup_at`), split by flavour, with the
  order-by day. It replaced the pace-based "Suggested order" (kept folded as "Pace-based plan", not used yet); the switch
  rule (7 sold out, 5 deliveries, 4 order gaps, paces within 25%) is checked in SQL, the pace-based order is built when
  it is near (about 2 Feb 2027, read on 25 Dec). A product is a device when its category name contains "device" (`product_kind`).
  **Range** (`batch_range_at`): Minimum = bridge to a batch ordered max(7 d, delivery) later; Maximum = `need` (≤ 30 d);
  Suggested = `order` = what the fund pays 4 times in 5, ≤ Maximum; below the Minimum = `short`, owner money as odds.
  **Order by keeps a spare** (25 Dec): the last moment when the pods on the shelf and on the way outlast the delivery 9 times
  in 10 (`pods_order_by`; how much a day's pods swing comes from the shop's own days, `pod_days_at`), or sooner at
  `target.order_at_pods` pods left. The average day stays in `target.average_by`. Risks' empty shelf (R1) takes the same odds
  (`pods_out_first`, `pods_empty_days`); a batch past its usual delivery keeps up to 3 more days to wait, never none. "This
  batch" is the newest one that brought pods; the devices follow the last one that brought devices (`plan_batches`).
  **The money odds** (`fund_odds`) are the plain average of a slow, a usual and a fast week (`money_weeks`), each summed
  exactly (`fund_odds_week`).
- **Home** (`20261225040000_home.sql`, `lib/home.ts`, `components/home/`; owner and manager; `analysis/key-dashboard.md`):
  - `home_today()` = `risk_at(now(), true)`, the part of Risks that Home opens on: `to_do` (already in order, Act now first;
    the app words them and shows three; “1 more” opens the rest), the payout and the next batch. Same function, same answers, half the time.
  - `home_report()`: sold today and yesterday, what buyers should pay within 7 days, the cash by place, this batch against
    the earlier ones at the same age (`batch_so_far_at`: slower, usual or faster; from 3 to compare), and the month's six
    figures, copied from the Weekly review and Empty shelves (days 1 to 7 of a month show the month before).
  - `collectibles()` gives each sale's `days` and `late` (null, `late`, `very_late`) by Risks' rule, to all staff. Very late
    sales are the only red dot in the menu (Owed).
  - Home works out nothing itself: each figure and status comes from the report it belongs to.
- **Empty shelves, Risks and the Weekly review** (Sales → Reports; owner and manager, `can(profile, "seeCosts")`; the owner
  sets the assumed likelihoods, `reviewRisks`):
  - `opportunity_report(p_period, p_back)` = the approved scorecard's `ops` v5 / `gaps` v2 SQL plus five carried rule
    fixes: profit lost to empty shelves (90-day pace × profit a piece) by first-that-fits cause (Ordered late, Supplier
    slower than usual, Waiting for money, No order day), stretches, "up to", other costs at 3% a month.
  - `risk_report()`: seven risks ranked by expected loss (likelihood × ₱); R3, R5, R6 are assumed until the owner sets
    them with `review_risk(p_id, p_likelihood_pct, p_note)` (owner only, history in `risk_reviews`). Money odds are exact
    (`collection_odds_at`: Poisson-binomial over open balances, no Monte Carlo). Credit "v3" (`collection_stats_at`):
    Late / Very late learned from credit sales paid in full (p80, max(p95, p80 + 7); 7 / 30 under 10 paid).
    Payout = Can pay out (above); `suggested_cents` and `hold_cents` only repeat it and `kept_for_batch_cents`.
  - `period_report`, `shelf_report` feed the Weekly review (Week / Month / Quarter × This / Last, `?period=&back=`).
  - `20261207000000_scorecard_cash_and_owed_days.sql` adds to `period_report_at`: `cash.owner_stock_cents`, `made_cents`
    (Cash from running the shop = collected − all stock paid, whoever paid − costs), `made_status` (`cash_made_rag`: Watch
    at worst, null for a week), `why` (profit, buyers, stock, supplier, tax; adds up to made) and `owed_days` (at the
    period's end, payment date; `sales_a_day_on`, Risks' rule via `owed_days_rag`). EBITDA = Net profit (finance guide and Help glossary; not on any report).
  - Every report is a thin `security definer` wrapper (`is_manager()`) over an internal `*_at(p_at, …)` (revoked from
    `authenticated`). **No report returns a buyer's name** (they group by name inside the database; none calls
    `finance_report` or `batch_report`). Statuses (On track / Watch / Act now) are computed in SQL and always shown with
    words (`lib/report-status.ts`).
  - Migrations M1–M5: `20261130000000_collections_and_odds.sql`, `20261130010000_batch_plan.sql`,
    `20261130020000_opportunity_report.sql`, `20261130030000_risk_report.sql`, `20261130040000_scorecard_reports.sql`.
    Analysis and oracle: `analysis/risk-and-opportunity.md` / `.py`.
- **Activity log** (`20261201050000_activity_log.sql`, owner only, `/activity`): trigger `audit_row` on every table people act
  on → `audit_log`; read only through `audit_feed`. A new table where people act gets the same trigger.
- Owner can edit every money record (expenses, capital, payouts, pay-backs, the owner-money mark, batch details,
  tax rate, split); managers can edit expenses and batches, move money to cash and count the register; staff sell,
  reserve and collect.

## Workflow

0. **Consult first**: before building a feature or answering a business question, consult the strategy consultant
   (`.claude/agents/strategy-consultant.md`: answer first, MECE, 80/20, every number in pesos computed in code from
   the shop's own data). The owner asked for this. Its analyses go in `analysis/`.
1. **Migration**: `supabase/migrations/YYYYMMDDHHMMSS_name.sql`, then add checks to `supabase/tests/pos_test.sql`
   (the report checks live in files it includes at its end: `audit_test.sql`, `report_helpers.sql`,
   `reseller_test.sql`, `reservations_test.sql`, `money_test.sql`, `plan_test.sql`, `opportunity_test.sql`,
   `scorecard_test.sql`, `risk_test.sql`, `owner_money_test.sql`, `home_test.sql`, `golden_test.sql` on the anonymised
   30 Nov shop in `supabase/tests/fixtures/`; they wipe the test shop, so nothing runs after them).
2. **Database tests** on a throwaway local Postgres 16 (needs the `postgresql` package; any data dir):
   `PGHOST=<socket dir> PGPORT=<port> PGUSER=postgres bash supabase/tests/run.sh` → prints `failures | checks`
   (965 checks, 0 failures at hand-off).
3. **Apply live** with the Supabase connector's `apply_migration` (same SQL). Changes that delete or update
   data may ask the owner to confirm.
4. **Live data checks** as the owner, read-only, in a transaction:
   ```sql
   begin;
   select set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where role='owner' and active limit 1), 'role','authenticated')::text, true);
   set local role authenticated;
   select public.finance_report('2026-10-01', public.manila_today());
   rollback;
   ```
5. **App**: `npx tsc --noEmit -p .`, then the browser tests in `e2e/` (see `e2e/README.md`). The report pages have
   `test-opportunity.js` (`OPP=empty`), `test-risk.js`, `test-scorecard.js`, `test-restock.js` (`PLAN=otw`) and
   `test-help.js` (all three Help tabs, and that no old page name is left); for Home and the menu see `e2e/README.md`. Their RPCs answer from
   `e2e/fixtures/<fn>.json` (Home's: `home_today`, `home_report`) in the exact JSON shape the database returns: change a
   fixture when its function's shape changes (`e2e/fixtures/make.sh` rebuilds them all). `PLAN=otw` = a batch on the way,
   `PLAN=ahead` = the same with the batch after it still to be ordered in time. `WORDS=1` with `test-home.js`, `test-risk.js`
   reads their sentences in states no page reaches, without a server (`e2e/compiled.js`).
6. Commit as the repo owner (`vncntdky`), push to `main`; Vercel deploys. Run `rm -rf .next` before committing.

## Writing for the owner

- UI and docs: plain words, short sentences, what the shop owner recognises (Batch, On the shelf, Can pay
  out), no jargon without a hint line. Keep the UI simple and functional; phone first; no sideways scroll.
- Help & SOPs: `lib/help.ts` is the in-app copy of the SOP doc (tabs Handbook, SOPs, Planning). Change both together
  (`node docs/sop-doc.js` prints lib/help.ts as the doc's markdown sections, to paste into the doc); handbook pictures are
  `public/help/*.webp` (regenerate with `e2e/shots-*.js`).
- Money: ₱ with commas; costs in brackets in statements.

## Docs (Claude Docs in the owner's account; private until shared from the doc's Share menu)

- SOPs + App handbook (the same text and 18 pictures as Help & SOPs, up to date on 30 Dec; tabs SOPs, App handbook and
  "Planning and risk" = Help → Planning, all printed by `node docs/sop-doc.js`):
  https://claude.ai/artifact/4AGjBD9f5jYSuAQ1N9wHyC
- Finance guide (the same text as `docs/finance-guide.md`, up to date on 30 Dec):
  https://claude.ai/artifact/HeShp2BXvro6KcmMWxegsu
- To update them: a few words → change those words in the doc. A lot → don't retype it: make one .docx per tab from the
  printed markdown (`pandoc -f gfm`), upload it to the doc and import it as the tab's text (docs guide `topic.imports`), then
  export the doc and compare. An import takes 16 pictures; add the rest by hand. First check that nobody edited the doc.
- Made in the original account, now out of date and not readable from the owner's account: the old SOPs
  (JopnrD6iEhw99erbLfrG6C), Finance guide (JXSvi5AvpM9QTLDvb9te3B) and System map (AjVFzU2b6UwYdgBNuTukjb).

## Open items

See the end of `docs/HISTORY.md`.
