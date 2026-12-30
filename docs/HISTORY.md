# Project history and decisions

What was asked, built and decided while building the app with Claude (Oct–Dec 2026). Newest work is at
the bottom. Commits on `main` hold the code for each step. Items 1 to 39 use the pages' names of their day; item 40
lists the new ones.

## Built, in order

1. **Repo and deploy**: code moved to GitHub `vncntdky/Cloud-Factory-POS`, deployed on Vercel.
2. **Product photos** when adding a product (shrunk in the browser, Supabase Storage).
3. **Restock tab**: pace-based reorder points and suggested orders, batches (supplier deliveries), sales by batch (FIFO).
4. **Owner deletes** of test sales and test products (they were skewing the numbers).
5. **Batch "still owed"** and **restocking costs** (shipping, tax, MOOE, other).
6. **Sales → Dashboard** (owner and manager only): unit economics, charts, best sellers with speed, slowest
   movers including sold-out ones, busiest times, category filter.
7. **Black TEO** category with its flavours (₱340, cost ₱165), photos cropped from the poster.
8. **P&L** with expenses and the owner / manager split (2/3 : 1/3), per batch and as its own view; general
   expenses page (Restock → Expenses); add expense from a batch, the P&L and the expenses page.
9. **Inventory** folds by category; Receive batch has category chips ("keep the UI simple and functional").
10. **Turn into a batch** for stock that came in before batches existed.
11. **Reservations** (all roles), **Company funds**, **fix / remove stock changes** (owner and manager).
12. **Speed**: instant feedback on taps and fewer round trips.
13. **Fix restocks on existing batches** and add a missed product to a batch; **every count and loss is tagged
    to a batch** (the owner found counts could be saved without a batch).
14. **Batch 2 clean-up** (live data): Sparkle Squeeze's 3 pieces (entered as a count) became a restock in
    Batch 2; Black Wave and Red Cannon were removed from Batch 2 (never arrived). Batch 2 = 10 Black TEO
    flavours × 3 = 30 pieces at ₱165, plus ₱244 fees.
15. **Batch 1 was paid by the owners**, so it is not charged to the company funds; its profit is releasable.
16. **Inventory reserve** decided by the owners (instead of an automatic reserve): new batches use it up, then
    the app asks again.
17. **System map**, **SOPs**, **App handbook** with annotated screenshots, and the **Help & SOPs** page in the app.
18. **Performance**: bundled login key (no key fetch per page), resized photo thumbnails.
19. **Finance** rebuilt with standard labels: Overview, Profit & loss, Cash flow (waterfall), Balance, Batches;
    landed cost; owner capital; tax estimate; safe-to-distribute limit; receivables by age; Payment fees and
    Taxes paid expense types. See `docs/finance-guide.md`.
20. **Owner can edit everything**: expenses, capital, distributions, batch details, tax rate and split.
21. **Running net profit per batch and the register** (13 Nov): Finance → Batches lists each batch's net
    profit so far with a running total, then every batch's full statement (gross sales, discounts, cost of
    the pieces sold, each expense, net profit so far, what's left, the batch's cost in full); the batch
    page shows the same statement. Finance → Overview shows what the register should hold today.
22. **Owner / manager split on each batch** (14 Nov): Finance → Batches shows each batch's owner and
    manager share of its net profit so far, as two columns in the running net profit and as tiles under
    each batch's statement (with each share when the batch sells out). Same tiles as the batch page
    (`components/finance/BatchSplit.tsx`). Shares are before general expenses; payouts still follow
    Safe to distribute. The last column is now "Running net profit". With seven columns the running list
    stays cards until the screen is 1280px wide (`.fin-run` in `app/globals.css` repeats the
    `.table--stack` rules for that range).
23. **SOPs brought up to date** (14 Nov): every SOP, picture caption, word and problem in Help & SOPs was
    checked against the app (97 findings, each checked a second time) and rewritten where it had drifted:
    sign-in and staff accounts, selling (a second tap takes a product out of the cart), receipts, collecting,
    voiding, end-of-day cash (cash paid out of the drawer), expenses, the restock plan, the inventory reserve,
    distributions, capital, tax rate and profit split. SOP 2 now covers changing, stopping and deleting a
    product; new SOP 17 covers shop settings. Managers now see every SOP (owner-only ones marked Owner). The
    Finance register card says plainly when a drawer count is higher or lower than its figure; expense hints no
    longer call delivery shipping an expense. Restock → Batches shows each batch's net profit so far with the
    owner and manager shares. The SOP doc and Finance guide were rebuilt as Claude Docs in the owner's account
    (links in CLAUDE.md); `docs/sop-doc.js` prints lib/help.ts as the doc's sections.
24. **New products** (23 Nov, live, added with `save_product` as the owner, 0 pieces until received):
    category **BLXCK Signature 88000** with 10 flavours (Mango, Strawberry, Watermelon, Yakult, Banana,
    Grapes, Bubblegum, Melon, Mix Berries, Black), brand "BLXCK Signature", ₱340, cost ₱165; and the
    **XBLACK Transparent Device** (variant V5) in Device, ₱350, cost ₱200. The 10 BLXCK photos were cut
    from the supplier's poster and uploaded through the one-off `photo-import-once` edge function (redeployed
    for this, then retired again to a 410 stub). The device has no photo yet (add it on its product page).
25. **Import products from a CSV file** (24 Nov): Inventory → Import (owners and managers). Template at
    `public/templates/products-template.csv` (columns Category, Brand, Product, Flavour / variant, Barcode,
    Selling price, Cost per piece, Low-stock alert at, For sale; two Example rows that are skipped). The
    database function `import_products(rows, commit)` checks every row for the preview, then adds all new rows
    through `save_product`, or nothing if any row has an error; products already in the app (same brand,
    product and flavour) are skipped, never changed. Pieces are not imported (Receive batch). SOP 2 covers it.
    An independent review (12 findings, each checked a second time) led to `20261124010000_import_products_checks.sql`
    and screen fixes: a comma only separates thousands ("340,50" is refused, not read as ₱34,050; in semicolon files
    from comma-decimal regions it is read as ₱340.50), "P340" is read as ₱340, doubled spaces and line breaks in a
    cell don't make a second product or category, a barcode Excel turned into 4.8E+12 says how to keep it as text,
    Windows Excel's plain CSV encoding keeps ñ, a product in the app but Not for sale says so, no connection shows a
    message instead of an error page, and a change between the check and Add marks the row again. The template's
    example rows follow the shop's own names (Brand BLXCK Signature, Product Mango; XBLACK MAX Banana with flavour
    Sweet Smoothie), so a sheet written the same way skips products that are already in the app.
26. **End of Batch 2 report** (24 Nov): a one-off page comparing Batch 2 with Batch 1 (net profit, margin, pace,
    payback, where each peso went, paid and owed, flavours, statement, next steps), sent to the owner as an HTML
    file. Batch 2: ₱4,399.13 net profit so far on 29 of 30 pieces (Batch 1: ₱3,921 on 30); the lead comes from
    expenses (₱100 against ₱640), gross profit is about the same; it sold 2.1 pieces a day against 2.7. As of
    25 Nov, 1:36 a.m., ₱1,740 of its sales was still owed by 5 buyers; Batch 1 was fully paid.
27. **Batch report in the app** (25 Nov, owner only): Sales → Finance → Report, or Report on a batch's page. Pick a
    batch; it is compared with the one before (or another, or nothing). Tiles with the other batch's figure and the
    change, charts by day since arrival (pieces sold so far; net sales so far against the batch's cost in full, with
    the day it was covered), where each peso went, paid and still owed with who owes, flavours, the statements side by
    side and what to do next. Totals are the batch statements (the same as Finance → Batches); the new owner-only
    function `batch_report` adds each day's sales, flavours, who owes and how it was paid
    (`20261125000000_batch_report.sql`, then `20261125010000_batch_report_fixes.sql` after an independent review:
    sales before an edited received date count on day 0, buyers are named as on their oldest open sale, and the
    split by payment method reads each sale once). The review's other fixes are on the page: readouts for a
    younger batch, wording for a batch at a loss or with one piece left, tax and counts in the explanations, a
    centavo of rounding kept off the totals. Pace is pieces sold ÷ days from arrival to the last sale, so a batch with
    its last pieces still on the shelf isn't made to look slower. The page is `app/(staff)/sales/report/page.tsx`,
    the calculations `lib/batch-report.ts`, the charts `components/report/`.
    Compare with **All batches** (25 Nov, asked for once Batch 3 came in): every batch on the charts (the reported
    one in the accent colour, the one before in grey, older ones lighter, each named at its end), the bars, the
    flavours and the statement; the summary and tiles still compare with the batch before. Change arrows wait until
    a batch has sold something.
28. **Change the date a batch arrived from its report** (25 Nov): "Change the date Batch N arrived" under the report's
    first line (owner), next to the existing Edit supplier, date or note on the batch's page (owners and managers).
    New `set_batch_received_on` changes only the date (`20261125020000_batch_received_date.sql`). Both it and
    `update_batch_details` now refuse a date after the day the batch's first piece was recorded in the app (the
    pieces can't be on the shelf before the batch arrived); the details edit checks this only when the date changes.
    The report's days, pace and payback count from the new date.

29. **Order stock, then Arrived; payments to suppliers** (26 Nov, after the owner asked for it): Restock → **Order
    stock** records an order the day it is ordered (supplier, pieces and cost per piece, restocking costs). Its
    pieces wait off the shelf, **On the way**, until someone taps **Arrived** on its page: the day it came, the
    pieces that came (fewer is fine), what was paid on pick-up. Each payment to the supplier is recorded with its
    day and whose money paid: **Company fund**, **Owner's money** or **Investment** (both owner capital, as the
    owner decided). An order is paid in full, with a downpayment, or cash on pick-up; anything later is
    **Record a payment** on the batch page (edit, remove too). Receive batch still records stock that is already
    here (Paid in full / Part paid / Not paid yet). A batch can go **back on the way** if tapped by mistake (none
    of its pieces sold, counted or reserved), and a cancelled order can be removed once nothing is paid on it.
    The arrival date can now be changed any time, to any day from the order day (the "can't be after the pieces
    were recorded" rule from item 28 is gone).
    Finance: a batch's cost counts from the day it was ordered as **Stock on the way**, and moves into Inventory
    the day it arrived; company-fund payments leave cash on the day paid; what isn't paid is **Owed to suppliers**
    (held back from Safe to distribute, listed under Orders and suppliers on Balance). Cash flow shows one line,
    Paid for stock. Reorder counts pieces on the way (they aren't suggested twice), lists the orders on the way,
    and shows how many days recent orders took to arrive, with **Use N days for delivery**.
    `supabase/migrations/20261126000000_batch_orders.sql` (batch_payments replaces paid_from_funds: each batch
    got one payment of its cost on the day it arrived; Batch 1 with the owner's money).
    `20261126000100_batch3_on_the_way.sql`: Batch 3 (entered 25 Nov to show its money, ₱7,214 paid in full from the
    company fund) was put back on the way, as the owner asked; tap Arrived on it when it comes.
    Reviewed twice by independent reviewers before going live (fixes: undo after a later count, overpaid batches
    netting, order day no later than the first payment, pieces with no cost, deleting a test product, a lock
    race, cost cap). Live check after applying: cash ₱340, owner capital ₱5,039, safe to distribute ₱340 as
    before; Batch 3 on the way (₱7,214), balance adds up. The SOP doc and Finance guide doc were updated to match.

30. **Opportunity cost, Risk, Scorecard and the per-batch plan** (30 Nov, after the owner asked where the
    opportunity-cost and risk pages were). The strategy consultant defined the pages first
    (`analysis/risk-and-opportunity.md`, its oracle `analysis/risk-and-opportunity.py`, 60 self-checks, no Monte Carlo);
    the build followed its formulas, words and thresholds.
    - **Sales → Finance → Opportunity cost** (`/sales/opportunity`, owner and manager): what empty shelves cost in profit
      ("about", 90-day pace × profit a piece) and why, minute by minute, first reason that fits: Ordered late, Supplier
      slower than usual, Waiting for money, No order day. One paragraph per empty stretch, "Up to" if thin shelves lose
      sales too, a delivery's worth of empty days, and other costs (a payout before the next order was covered; money
      tied up in what buyers owe and in stock at 3% a month). Week / Month / Quarter, This / Last.
      `opportunity_report` ports the approved scorecard's `ops` v5 and `gaps` v2 SQL.
    - **Sales → Finance → Risk** (`/sales/risk`, owner and manager; the owner sets the assumed likelihoods): seven risks
      ranked by expected loss (likelihood × pesos), money for the next batch (fund now, fund on pick-up 4 times in 5,
      chance short, exact odds over what buyers owe), credit (Late / Very late learned from paid-in-full sales: the
      "v3" rule), stock and the order-by day, payout (Hold for the next batch, Suggested payout ≤ Safe to distribute),
      supplier, product lines and tax. `risk_report`, `review_risk` (owner) and the `risk_reviews` table (history kept).
    - **Sales → Finance → Scorecard** (`/sales/scorecard`): the approved preview's six sections (bottom line, profit,
      shelf, collections, cash and payouts, products), Week / Month / Quarter, This / Last, each against the period
      before per day open. `period_report` and `shelf_report`. It shows only the headline of empty shelves and the top
      risk, each linking to its page, so no number shows twice.
    - **Restock → Next batch**: the per-batch plan (`batch_plan`) replaces the "Suggested order" KPI (383 pieces,
      ₱67,610 on 30 Nov). It sizes one batch from the pods' and devices' steady pace, buyers waiting on an empty shelf,
      the measured delivery (7 days until more are measured) and order rhythm, a spare, and caps it at the fund on
      pick-up 4 times in 5; it splits pods by flavour and gives the order-by day. On 30 Nov at 18:45 (the golden test's
      shop, Batch 4 not ordered yet), as built now: order Batch 4 today, 24 pods + 6 devices = 30 pieces, ₱5,401.50
      (first built as 22 + 8 = ₱5,471.50; the range's D3 below changed it); one batch needs 62 + 23 = 85 pieces (was
      84.4); its order-by, Sat 28 Nov 01:11, had passed (the card shows a deadline before 06:00 as the evening before:
      Fri 27 Nov). The consultant's earlier advice of 31 pieces / ₱5,639 came from the simulator. Order this pre-fills
      the order form from the plan. The old pace rule stays folded under "Pace-based plan (used after Batch 7 has sold
      out)", marked not used yet.
    - **Order range: a minimum and a maximum for each batch** (the owner asked on 30 Nov: "Let consultant have a
      maximum amount and minimum amount on per batch restock"). The consultant's rule (`analysis/batch-order-range.md`;
      `range_calc()` in `analysis/batch-order-range.py` is the reference, 953 self-checks), revised after an
      independent check:
      - **Minimum** = the bridge: what keeps the shelf selling until a batch ordered a week later (or the delivery, if
        longer) arrives. It counts the pod buyers who wait, with no spare; the fee floor (12 pieces now) sits under it.
        Even at the Minimum the pods sell out before that batch about 1 time in 2.
      - **Maximum** = one batch's need, rounded up per kind (the plan's `need`), never more than 30 days of sales. At
        the Maximum the pods last until the next batch at the usual rhythm about 19 times in 20.
      - **Suggested** = what the fund pays on pick-up 4 times in 5, never above the Maximum: always the plan's `order`,
        one "order this" number. Status On track (above the Minimum), Watch (the Minimum and no more) or Act now
        (`short`, below it) with two choices: the Suggested and the next batch sooner, or the Minimum with owner money
        ready on pick-up, given as odds (what covers it 4 times in 5 and 19 times in 20), never as "up to". Owner money
        counts as owner capital.
      - Built in M2 (`batch_range_pods`, `batch_range_bounds`, `batch_range_at(p jsonb)`, and `batch_plan().range`)
        with D1–D5: **D1** device buyers don't wait (lost sales) in what is left at arrival; **D2** the need is the
        whole-piece box; **D3** the order follows the range, so `order` = `range.suggested`; **D4** the batch after's
        order-by is the Suggested's, never before this order; **D5** the money on pick-up counts from the order-by day
        also when nothing is on the way. The Next batch card shows Minimum · Suggested · Maximum, the status in words,
        why (two bills close together, no devices on the shelf) and what each limit means. SOP 14, Help → Planning
        ("The range") and three new words say the same.
      - **D6 not built** (owner to decide): count the batch on the way's own sales in the next pick-up's money. Live on
        1 Dec (03:38) it would raise Batch 5's Suggested from ₱5,701 (32 pieces) to ₱9,054 (51 pieces). A setting for
        the supplier's smallest order is not built either.
      - **Batch 4** was recorded on 1 Dec at 03:18: 30 pods + 10 devices, ₱7,214, on the way (due about Tue 8 Dec),
        nothing paid yet. It was below its Minimum at that moment (₱8,148), so Batch 5 must be ordered before Batch 4
        arrives. Live on 1 Dec (05:28) the card plans Batch 5: order by Sat 5 Dec; Minimum ₱4,794.75 (24 + 3 = 27
        pieces), Suggested ₱5,701 (27 + 5 = 32), Maximum ₱12,978.25 (56 + 17 = 73); On track; two bills close
        together; Batch 6 by Sun 13 Dec. At 07:02 (final SQL): Minimum ₱4,997 (24 + 4 = 28), Suggested ₱6,070.50
        (28 + 6 = 34), Maximum ₱12,811 (55 + 17 = 72); Batch 6 by Mon 14 Dec.
      - **Decisions** (lead, 1 Dec): set the inventory reserve right after an order is recorded, to the next batch's
        Suggested and at least its Minimum (SOP 3 and 14, the Finance guide and Risk's R6 now all say so; R6 used to say
        after the pick-up). R2 and the money cap weigh whole pick-up days (for a ₱5,639 batch on 30 Nov: 23.6% short and
        ₱150 of waiting, against the consultant's 23.8% and ₱186 on a fixed 7-day pick-up; the register ₱2,956 against
        ₱2,992). And the database stage's choices, each tested: Finance figures count the whole business day; balances
        past Very late are left out of the money coming in (that ₱5,639 batch paid at order: 6.97 days, 6.7 with them);
        no fee floor when the fixed fee is ₱0 or less, and fees never below ₱0; each earlier batch's life counts as at
        least 1 day; with mixed costs within a kind, the order is counted down on the flavour list's own costs and the
        Suggested follows it; no range (order 0, with a reason) before a first batch has had a day on the shelf, with no
        sales pace, or with no money cap.
    - **D7**: after "Put back on the way", Arrived on a new day, or a new arrival date, the batch page offers to move
      pick-up payments to the new day (Move to … / Keep the day), through the existing `update_batch_payment`.
    - **Fixes after the range build** (1 Dec): Risk → Payout checks the inventory reserve against the range of the
      batch Next batch plans (`payout.reserve_for`: Act now below its Minimum, Watch below its Suggested), no longer
      against the bill of a batch on the way, and links to Finance → Inventory reserve, which now shows the plan's
      figures under the amount ("Batch 5: Suggested ₱6,071, at least ₱4,997", 1 Dec 07:02). One deadline rule everywhere
      (`deadlineDay`, `deadlineText`, `deadlineWhen` in `lib/time.ts`): Risk and the Scorecard say Fri 27 Nov for an
      order-by of Sat 28 Nov 01:11, as Restock does, and Risk's Order by line counts whole days as the card does. The
      Scorecard's profit bridge and cash walk are drawn for a phone (`components/reports/StepBridge.tsx`: one row per
      step, each bar on one shared scale), so every step shows at 360 px; P&L keeps its chart. Opportunity cost's Month
      view has its own fixture, and the test names were replaced with made-up ones.
    - **The five rule fixes carried from the scorecard** (none changed the 30 Nov numbers): (1) "paid ahead" only for
      a batch entered before it came; (2) only a batch's first restock (its arrival) ends an empty stretch with that
      batch; (3) profit a piece from completed sales only; (4) a batch's due time is empty only without a batch or a
      delivery-clock start (no order day but paid ahead → payment + usual delivery); (5) the "nothing on order" money
      yardstick only counts batches booked by the stretch's end.
    - **Help → Planning** (owner and manager): plan one batch at a time, Opportunity cost, Risk, Scorecard, Colours. SOP
      3 (order from Next batch; save the order when you send it; ask for pick-up terms), SOP 4 (D7), SOP 9 (chase from
      the Late day, no new credit when Very late), SOP 13 (Monday: Scorecard and Risk, 10 minutes), SOP 14 (Next batch
      and its range; the next batch's reserve right after the order is recorded), SOP 15 (no more than Suggested
      payout); new words, screens, problems and four handbook pictures (next-batch, scorecard, opportunity, risk).
    - Migrations: `20261130000000_collections_and_odds.sql` (credit thresholds, exact money odds, fund on pick-up),
      `20261130010000_batch_plan.sql`, `20261130020000_opportunity_report.sql`, `20261130030000_risk_report.sql`,
      `20261130040000_scorecard_reports.sql`. Database tests in `supabase/tests/` (`money_test.sql`, `plan_test.sql`,
      `opportunity_test.sql`, `scorecard_test.sql`, `risk_test.sql`, and `golden_test.sql` on an anonymised copy of the
      shop as it was on 30 Nov 18:45); browser tests `test-opportunity.js`, `test-risk.js`, `test-scorecard.js`, and
      `test-restock.js`, `test-orders.js`, `test-help.js` extended. No RPC returns a buyer's name.
    - Decisions taken for the build (consultant's spec, approved for the build): **A** owner and manager see the three
      pages; only the owner sets risk likelihoods. **B** period control Week / Month / Quarter × This / Last, default
      Month, This. **C** the per-batch plan is the consultant's SQL rule, with exact money odds, and replaces the 383
      suggestion now. **D** Scorecard is its own page under Finance, not part of Overview. **E** a product is a device
      when its category name contains "device"; everything else is a pod. **F** the pace-based plan is checked (the
      switch rule) but its order is built when the switch is near (about Jan 2027). **G** the supplier's payment terms
      are "unknown" until the owner says (short at order shows Watch, not Act now). **H** built on a branch off `main`
      with the analysis files, so the oracle scripts ship with the tests. **I** the new Finance chips sit right after
      Overview. **J** no migration writes shop data (M4 creates an empty table).
    - Numbers at hand-off: database checks 0 failures of 606; browser suites 1,282 checks, 0 FAIL on a production
      build (the last full pass: 49 runs, 1,424 checks). Applied live 1 Dec 11:52–12:13 Manila (collections_and_odds,
      batch_plan, opportunity_report, risk_report, scorecard_reports): 33 new functions, all equal to the repo build;
      no row or existing function changed. Live check as the owner at 12:20: Next batch = Batch 5, order by Sun 6 Dec,
      Minimum ₱4,829.75 (27 pcs), Suggested ₱6,237.75 (35), Maximum ₱12,846 (72), "between"; Risk ₱3,521 (R1 ₱1,873,
      Act now; reserve ₱0 against Batch 5, Act now); Opportunity cost for November about ₱2,670 (ordered late ₱1,009,
      no order day ₱1,520, supplier slower ₱140), up to ₱14,724; Scorecard November net profit ₱10,148.60 on
      ₱22,760. Speed (second call): batch_plan 0.14 s, risk_report 0.26 s, opportunity ≤ 0.05 s, period ≤ 0.03 s,
      shelf < 0.01 s. At 12:33 the owner, in the app, set the reserve to ₱10,500 and deleted the Batch 4 order.

31. **Who paid each collection, and the Activity log** (1–2 Dec, owner's ask, shipped straight to `main`):
    - Sales → Money in by method lists each collection on an earlier unpaid sale with the buyer, method, amount and the
      sale it paid (owner and manager; a cashier only reads today's sales, so for them the card keeps the per-method
      lines and the totals always agree).
    - **Activity log** (owner only; side menu, and Settings & staff on the phone): `20261201050000_activity_log.sql`.
      One trigger (`audit_row`) on 16 tables writes every insert, edit (changed fields only; no-op edits write nothing)
      and delete with `auth.uid()` and the time into `audit_log` (RLS on, no access for anon or signed-in users). Not
      logged: sale and order lines, a sale's or void's own stock changes, running counts (on_hand, on_hand_after,
      balance_cents, updated_at). Existing rows were copied in as 'before' (194 live on 1 Dec). `audit_feed(from, to,
      kind, person)` (owner only, newest 500) feeds `app/(staff)/activity/page.tsx`. About 0.2 ms more per checkout in
      the database; the feed answers in 30 ms live, under 60 ms at 100,000 rows. Database 0 | 622.

32. **Two cash figures on the Scorecard, and EBITDA in the guide** (6–7 Dec). The strategy consultant (v2) checked 18
    standard KPIs against the shop (`analysis/kpi-scorecard.md`, its script `analysis/kpi-scorecard.py`, 350
    self-checks): 5 are already shown, 9 aren't needed yet (each has a trigger that brings it back), 1 is a yearly habit
    (confirm the targets at the 4 Jan review) and 3 become 2 numbers on the Scorecard. The EBITDA check
    (`analysis/ebitda-check.md`) found EBITDA = Net profit here (₱14,807.80 since opening, 6 Dec): a line in the guide
    and Help, nothing on screen. An app-fit review and an independent recompute (every figure rebuilt from the raw
    tables, no difference over ₱1) changed the proposal before the build.
    - **Cash from running the shop** (Scorecard → Cash and payouts: a row with its status, then one sentence on why it
      differs from profit: the reasons by size, then anything that partly offset them) = collected − stock paid, whoever
      paid it − expenses − tax paid = the
      change in cash − owner capital put in + payouts. In the cash walk, Owners in and Stock both include stock the
      owners paid, so the walk reads Collected − Stock − Expenses and still ends at the closing cash. Live (read 7 Dec):
      October −₱2,799, November ₱5,442 (₱4,232 paid out), 1–6 Dec ₱2,690, since opening ₱5,333.
    - **Owed in days of sales** by period (Scorecard → Collections, the top row, with the end of the period before under
      it) = what buyers owed at the end of the period's last day ÷ net sales a day over the 30 days to that day. Risk's
      label and rule. Live: 3.54 at 31 Oct, 12.67 at 30 Nov, 11.35 on 6 Dec.
    - `20261207000000_scorecard_cash_and_owed_days.sql`: `period_report_at` (M5's body plus additions) gains
      `cash.owner_stock_cents`, `made_cents`, `made_status`, `why` {profit, buyers, stock, supplier, tax} and a top-level
      `owed_days` {at_end, at_prev_end, sales_a_day_cents, usual_days, status}; internal helpers `cash_made_rag`,
      `owed_days_rag`, `sales_a_day_on` (revoked from signed-in users). No buyer name is read. Database 0 | 640 (+10 in
      `scorecard_test.sql`, one with a 3% tax rate and a batch part-paid from an investment; +8 in `golden_test.sql`, on the 30 Nov 18:45 shop: November ₱3,742 Watch, October −₱2,799,
      the weeks −₱4,004 and ₱5,840, the quarter ₱943, each adding up three ways).
    - Net profit's hint on Finance → P&L and on the Scorecard says "before income tax". Help (SOP 13's monthly step, the
      Scorecard topic, Colours, three new words, one problem) and the Finance guide (the Cash flow formula, the EBITDA
      line, the credit paragraph, the monthly routine) say the same.
    - **Decisions taken for the build** (7 Dec, from the review and the recompute):
      - **All stock counts, whoever paid it.** A batch the owners pay for makes the figure lower, not higher. Counting only
        fund payments, October read +₱2,240 although the owners paid all ₱5,039 of its stock.
      - **Watch only, never Act now; no colour on a week.** A planned pick-up takes a month below ₱0 (December would read
        −₱6,524 if Batch 4's ₱9,214 is paid from the fund with nothing more collected), and Risk already warns about
        pick-ups. Both weeks that would have been Watch were pick-up weeks.
      - **Owed in days keeps Risk's rule**, so the two pages agree, by payment date at the period's end. 16–22 Nov reads
        4.66 (live, the same as Risk's figure at that moment; on the 30 Nov test shop Risk's function reads 5.05, because
        the fixture keeps the voided 22 Nov sale's ₱340, which is ₱0 live).
      - Not in this build: Bottom line items, a subtotal on Finance → Cash flow, a "% of profit turned into cash" figure
        (it swung from −111% to 292% in a week), and rating This week / This month "after what is owed to the supplier
        now" (Risk covers the pick-up).
33. **Batch 4's pick-up payment corrected** (8 Dec, data only). Batch 4's ₱9,214 was first recorded as paid from the
    company fund on 7 Dec, which took Finance's cash to −₱1,244: the fund held ₱6,140 at the end of 6 Dec, and ₱1,830 came
    in on 7 Dec (₱340 + ₱500 from buyers paying what they owed, and a ₱990 cash sale). The owner then recorded ₱2,000
    of it as his own money (cash ₱756). With the register at ₱0 after the pick-up (the ₱990 went into the payment too),
    the payment is now ₱7,970 from the company fund and ₱1,244 from the owner (owner capital ₱6,283 = Batch 1's
    ₱5,039 + ₱1,244), so Finance's cash is ₱0, the same as the register. GCash: ₱690 has come in by GCash since opening;
    the app keeps one fund, so this assumes no company money is left in GCash (if some is, the owner's part is that
    much more).
34. **Owed to the owner, Pay back, and where the money is** (8 Dec, owner's ask: "add owes and needs to pay out. And a
    payout button to the owner", and "this function should be true to Bank transfers and other none cash payments so
    that we can move it out to cash"). It reverses the 26 Nov rule that owner money is capital and never paid back.
    Design and review: `analysis/owner-pay-back-and-gcash.md` (the consultant's answer), then a build spec, a critique
    and the owner's answers.
    - **Owed to the owner**: each piece of owner money (an owner's-money supplier payment, or a capital entry) is marked
      **To be paid back** (the default for new owner money, set in the database so a manager's entry is always to be paid
      back) or **Kept in** (owner capital). Investment is always kept in. Only the owner changes the mark (Finance →
      Balance → Owner money → Mark kept in / Mark to be paid back, or the tick when adding capital or on a supplier
      payment's Edit); the mark applies from the day the money was put in. A manager can switch a supplier payment only
      between the company fund and owner money to be paid back: changing one to or from an investment, or from owner
      money kept in, is the owner's, so two edits through the company fund can't turn money owed into capital or back
      (removing a payment and adding it again still can; the Activity log shows it). The balance becomes cash + receivables + inventory + stock on the way = tax payable + owed to suppliers + owed
      to the owner + owner capital + profit kept.
    - **The order of money**: tax → suppliers → the inventory reserve → owed to the owner → payouts. **Can pay back now**
      = the lower of what is owed and the cash after tax, suppliers and the reserve; ₱0 while Finance asks for the next
      reserve. **Pay the owner back first: Safe to distribute is ₱0 until Owed to the owner is ₱0** (to pay out profit
      while still owed, the owner marks that money Kept in). A payout refusal says which of the three is in the way.
      Risk → Payout shows "Pay the owner back first". Owner money to be paid back now uses up the inventory reserve
      (only kept-in owner money and investment are "not the company's"), so Finance asks again.
    - **Pay back** (owner only, Finance → Overview → Owed to the owner): amount (up to Can pay back now), day (today or
      up to 7 days back; an edit up to 400 days), Paid from, note; edit and undo under Paid back. Not an expense, not a
      payout, not split, no interest. The total paid back by any day can't pass what was lent by that day (a guard on
      every change to pay-backs, owner payments and capital).
    - **Where the money is** (Finance → Overview): four places, the **Register** (cash in the drawer), **GCash**,
      **Maya** and the **Bank** (bank transfers and card payments). Money in goes to its payment method's place. Every
      money-out says where it was **Paid from** (company-fund supplier payments, expenses, payouts, pay-backs; payment
      fees start on GCash, the rest on Cash); capital says **Put into**. A place = its last count + money in since − paid
      from it since − moved to cash since; the register = Finance's cash − the other three. A money-out of GCash, Maya or
      the bank above what it holds in the records is refused (one lock per place).
    - **Move to cash** (owner, manager): money taken out of GCash, Maya or the bank as cash for the drawer, with its fee
      (a Payment fees expense from that place; GCash 2% at partner outlets). Today or up to 7 days back; undo and record
      again to change it.
    - **Counts**: the register (owner, manager) only checks and says matches, short or over; GCash, Maya and the bank
      (owner only) set what the place holds from then on, and the first count is its opening count. A count's difference
      moves into the register's figure until the next register count. Enter the day's GCash, Maya and bank payments
      first, then count.
    - `20261208000000_owner_pay_back_and_gcash.sql`, `20261208000001_owner_money_rpcs.sql` and
      `20261208000002_owner_money_reports.sql` (one change, split in three only so each applies live in one call; the
      largest earlier one was 70 KB): `pay_back` and `wallet` on `batch_payments` and
      `capital_contributions`, `wallet` on expenses and payouts; tables `owner_repayments`, `cash_moves`, `money_counts`
      (with the Activity log trigger; the log names them Pay-backs to the owner, Moves to cash, Money counts); trigger
      `owner_debt_guard`; helpers `payout_limits` (the one place the order of money is worked out), `batch_company_cost`,
      `wallet_of`, `wallet_now`, `wallet_check`; RPCs `pay_back_owner`, `update_owner_repayment`,
      `delete_owner_repayment`, `set_owner_money_mark` (owner), `move_to_cash`, `delete_cash_move` (owner, manager),
      `count_money`, `delete_money_count` (register: owner, manager; the others: owner); money-out RPCs take a place.
      `finance_now` gains the places, Owed to the owner and Can pay back now; `period_report_at` gains Paid back,
      `owed_owner_cents` and `can_pay_back_cents` (Cash from running the shop leaves pay-backs out, like payouts);
      `risk_at` becomes a wrapper with the strict payout. Planning is unchanged: a pay-back lowers cash, so it lowers the
      fund. Database 0 | 780 (was 640; new `owner_money_test.sql`, and changed checks in `pos_test.sql` and the report
      tests, where Safe to distribute follows the strict rule).
    - Help: golden rules (four ways money leaves, with Paid from; the new rule "Pay the owner back first"), who does
      what, SOPs 3, 4, 11–16 (SOP 16 is now "Owner money, tax rate and profit split"), new **SOP 18 "Pay the owner back
      (owner)"** and **SOP 19 "Money outside the drawer: move to cash and count"** (owner and manager; GCash, Maya and
      bank counts owner only), 8 new words, 8 new problems, Planning. Every "owner money counts as owner capital" line
      is gone. The Finance guide has the new sections (Owed to the owner, Where the money is, the order of money).
    - **The owner's answers (8 Dec)**: Batch 4's ₱1,244 (the owner's part of its 7 Dec pick-up) is to be paid back;
      Batch 1's ₱5,039 stays kept in. GCash, Maya and the bank held no shop money, so the GCash opening count is ₱0.
      Pay back is owner only. Move to cash covers bank transfers and other non-cash money, not only GCash.
    - **Live steps, done 8 Dec 6:45 pm Manila**: the three files applied with `apply_migration` (live names
      owner_pay_back_and_gcash, owner_money_rpcs, owner_money_reports); every new or changed function, table, constraint,
      trigger and policy matches the tested copy (md5 fingerprints). Then, as the owner: Batch 4's ₱1,244 owner payment
      of 7 Dec marked to be paid back (`set_owner_money_mark`) and the GCash opening count of ₱0 (`count_money`; the
      records had ₱690, so the register's figure now includes it). Read live right after: cash ₱1,380 (today's cash
      sales), owed to the owner ₱1,244, owner capital ₱5,039, profit kept ₱11,067.60, inventory reserve kept ₱986 (Batch
      5's reserve is due), cash after tax, suppliers and the reserve ₱394, spare cash −₱850, Can pay back now ₱0, Safe to
      distribute ₱0, the register should hold ₱1,380, GCash ₱0. Balance ₱17,350.60 = ₱17,350.60. The owner counts the
      register in the app.
35. **Reseller price** (12 Dec, owner's ask: "We are now doing resellers and we give them special prices, Add that
    to the sales tab"; "No need to complicate").
    - **Analysis.** The strategy consultant (`analysis/resellers.md`, `.py` and `.json`, 14 checks against the live
      app) found that any price above landed cost makes money on the piece: ₱151.07 for a V2 pod, ₱196.07 for the
      Device. Pieces taken off the shelf earn the price cut less each (10 × ₱40 = ₱400).
    - **Built.** A Reseller price switch at Checkout (owner and manager): each price typed, ₱1 up to the regular
      price, one per product, no discount, the reseller's name required.
    - **Data and reports.** `sales.reseller`. A Reseller chip and a Reseller orders tile on Sales, "Reseller price"
      on the receipt, and a Reseller orders block on Profit & loss (sales, landed cost, gross profit).
    - **Paces.** The plan (`plan_sale_lines_at`) and Restock's per-product pace (`sales_pace`) leave reseller orders
      out; their pieces still leave the shelf.
    - **Help.** The new SOP 20.
    - **Migration and tests.** `20261212000000_reseller_price.sql`; 807 database checks, 0 failures.
    - **Live.** Applied 12 Dec at 4:04 pm Manila (`reseller_price`, 20261212080448), nothing else changed. The
      changed functions, the `sales` columns, checks, triggers and grants match the tested copy exactly (md5). Read
      back as the owner: 0 reseller orders, and the plan's order and Restock's per-product pace the same as before the
      apply. A trial reseller order inside a rolled-back transaction (10 V2 pods at ₱280, cash) gave Reseller
      sales ₱2,800, cost of goods sold ₱1,510.67 and gross profit ₱1,289.33 (46%), left the plan's pace unchanged
      (3.254 pods a day) and was refused at ₱330, above the ₱320 regular price. Nothing was saved.
36. **Resellers pay at checkout** (25 Dec, the owner's answer to the 12 Dec open question: "Resellers pay upfront").
    - **Why.** The consultant's guardrail 7 (`analysis/resellers.md`): a 10-pod order at ₱280 is ₱2,800. On credit that
      was 5.7 times the average credit sale and 22% of all that was owed on 12 Dec.
    - **Built.** With Reseller price ticked, Checkout offers Cash, GCash, Maya, Card and Bank transfer, not Not paid yet,
      and a line under Payment says why. Not paid yet picked before the tick leaves nothing picked and Charge waits
      ("Pick how the reseller paid"), so credit is never quietly recorded as cash. Every other sale can still be Not paid
      yet.
    - **Database.** `20261225000000_reseller_pay_at_checkout.sql`: one refusal in `complete_sale` ("A reseller pays at
      checkout: pick how they paid", owner and manager alike) and the table check `sales_reseller_paid`.
    - **Help.** SOPs 7, 8, 9 and 20 (when a reseller can't pay yet: hold the pieces with Reseller and the price in the
      Note, so staff don't sell them at the regular price or on credit), the Sell screen, the glossary and the finance
      guide.
    - **Also fixed (found in review).** When the answer to a sale was lost on a bad connection and the same cart was sent
      again another way, the "Sale done" message named the way picked the second time. It now names the one saved.
    - **Tests.** 814 database checks, 0 failures; `e2e/test-reseller.js`.
    - **Good to know.** A sale keeps one way to pay, so a reseller who pays part cash, part GCash needs two sales. It
      hasn't come up: none of the credit sales paid so far (69 on 25 Dec) was paid in two ways.
    - **Live.** Applied 25 Dec at 8:33 am Manila (`reseller_pay_at_checkout`, 20261225003338). The function, the `sales`
      columns, checks, triggers and grants match the tested copy exactly (md5), and the new check holds on all 110 sales
      (1 of them a reseller's: 10 pods at ₱250 on 12 Dec, paid in cash). Tried on the live shop in a transaction that was
      undone: a reseller order on Not paid yet was refused for the owner and the manager, the same order went through in
      cash and in GCash (₱2,500, nothing owed), and an ordinary credit sale still went through (₱640 owed).
37. **One sale closes every reservation it sells** (25 Dec, a bug the owner reported: Sell on two products reserved for
    one customer, one Charge, and only the second reservation closed).
    - **Why it happened.** The cart is kept on the phone, but the register remembered only the last reservation Sell was
      tapped on, and closed it in a second call after the sale. The first stayed active although its pieces were sold, so
      free to sell was too low until someone cancelled it by hand.
    - **Built.** The cart now remembers its reservations too (`lib/holds.ts`). Sell on another product reserved for the
      same customer adds to the cart, all of that customer's pieces count as free in it, and the note on Sell lists what
      closes. One customer a sale: Sell for someone else takes the first customer's reserved pieces out (they stay
      reserved, and the note says so), and Charge waits while someone else's name is typed.
    - **Fewer pieces than reserved (decided here).** The rest stays reserved: it is still promised, maybe with a deposit.
      A reservation left over shows on Inventory → Reserved and is one tap (✕) to cancel; pieces let go by mistake show
      nowhere. The cart says how many stay reserved.
    - **Only from Sell on the reservation.** A sale rung up by hand closes nothing, even with the same name on it: two
      buyers can share a first name. SOP 7 says to start with Sell.
    - **Database.** `20261225010000_sell_reservations.sql`: `sell_reservations` calls `complete_sale` and closes the
      reservations in the same transaction, so both happen or neither does. `complete_sale` and `close_reservation` didn't
      change.
    - **Help.** SOP 7 (more than one product, fewer pieces, always start with Sell) and SOP 20's "They can't pay yet", which
      no longer says to remove the reservations first.
    - **Tests.** 836 database checks, 0 failures; `e2e/test-new.js`.
    - **Live.** Applied 25 Dec at 9:19 am Manila (`sell_reservations`, 20261225011926). It matches the tested copy exactly
      (md5), and so do the functions around it, which didn't change. No reservation was open, so nothing had to be
      repaired. Tried on the live shop in a transaction that was undone: two products held for one customer closed with one
      sale, another customer's reservation stayed, someone else's name was refused, 1 piece of 2 left 1 reserved, and a
      reseller's two flavours went in one sale (9 pods at ₱250, ₱2,250).
38. **Toasts on Sell no longer cover Charge on phones** (25 Dec, a bug the owner reported: after a product was tapped out,
    "Removed … Undo" lay on Charge, so a tap on Charge did nothing until it went away).
    - **Why it happened.** Toasts sat 96 px above the bottom edge. That clears the bar with the total and Charge on a
      tablet, but on a phone the bar is on top of the tab bar. The app also looked for the bar only when a toast was shown,
      so a toast that came with the bar (the first scan of a sale) or before it (a sold-out product, then another tapped
      in) covered Charge too.
    - **Fixed.** One rule in `app/globals.css`: on phones, while a page has an action bar above the tab bar, toasts sit
      above both. Tablets, desktop and pages without the tab bar didn't change.
    - **Left as it was.** On a tablet, the first scan's toast still covers the left end of Charge (about a third at 768 px
      wide). Its middle can be tapped.
    - **Tests.** `e2e/test-new.js`, at 360 and 390 px.
39. **A sale can't take pieces reserved for another customer** (25 Dec, asked for by the owner).
    - **Before.** The database checked a sale only against the shelf. Reserved pieces were guarded by the register alone,
      from the counts it loaded when Sell was opened. With Sell open on one phone while another phone reserved the pieces,
      the sale went through: nothing on the shelf, and the reservation still open.
    - **Built.** The database refuses it in the register's words: "Only 1 of … free to sell (3 reserved)", or "None of …".
      A customer's own reservations still sell, with fewer, the same or more pieces, up to what is held for others. After
      a refusal the register shows fresh counts on the tiles and in the cart, without a reload; what was typed stays. The
      reason now shows above Charge (at the end of the form it was off the screen on a phone).
    - **Sell anyway** (the owner's decision: owner and manager only). When Charge is refused, or the cart already holds
      reserved pieces (Add anyway, or + in Checkout), Checkout says whose reservation gives up how many, until when they
      are held and its note, with a Sell anyway button apart from Charge. The same tap takes the pieces off: the rest of a
      reservation stays open, and one with nothing left is cancelled, not sold. Never more than the sale needs or than was
      shown: if another phone changed something, it is refused again and shows the new names. One past its Hold until day
      gives way first, then the newest.
    - **"Let the register sell more than the stock count"** (the owner's decision): reserved pieces stay protected while it
      is on. It skips only the count.
    - **Two phones at once.** A sale and a reservation both lock the product first, so the second one waits and then goes
      by what the first one took or held. Tested with two real connections.
    - **Decided here.** When a count or a loss leaves fewer pieces than two customers were promised, neither gets the
      other's without Sell anyway. A reservation past its Hold until day holds its pieces until someone cancels it. Anyone
      can still cancel a reservation with ✕, staff too, as before.
    - **Database.** `20261225020000_sale_keeps_reserved_pieces.sql`: `make_sale` (internal) is `complete_sale` as it was,
      plus the check; `complete_sale` and `sell_reservations` call it. No row changes.
    - **Help.** SOPs 7, 8 and 17, the who-can-do-what table, the troubleshooting list and the hint in Settings.
    - **Tests.** 886 database checks, 0 failures; `e2e/test-new.js` as owner, manager and staff.
    - **Live.** Applied 25 Dec at 8:50 pm Manila (`sale_keeps_reserved_pieces`, 20261225125051). The functions and their
      grants match the tested copy exactly (md5), and the app can't call `make_sale`. No reservation was open. Tried on the
      live shop in a transaction that was undone, on a device with 8 on the shelf and 3 held: the owner's sale of 6 to
      someone else was refused ("Only 5 of … free to sell (3 reserved)"), the 5 free ones sold, one more was refused
      ("None of …"), Sell anyway took 1 off the reservation, the customer's own pick-up of 1 sold, and Sell anyway on the
      last piece cancelled the reservation with no sale on it. The app has it since 25 Dec, 9:05 pm. The SOP doc was
      updated the same evening and read back: the same words as the app.

40. **Home, five buttons and plain names** (25 Dec, owner's ask: "Check on the layout of the app and restructure it to show
    some key dashboard", with three public finance repositories as references). **Live since 30 Dec 2026, 11:52** (the
    owner: "Put new layout live").
    - **Why.** The most opened pages after Sell and Sales were Finance → Overview (11 times a day) and the Dashboard (7).
      They overlapped and didn't say what to do. That was on Risk, opened 7 times in 24 days. "Can we take money out?" had
      three answers: ₱5,767 (Safe to distribute), ₱3,800 (Suggested payout) and "Hold payouts". The consultant's decision is
      `analysis/key-dashboard.md` (48 checks), from the layout check (`analysis/app-layout.md`) and a test of the
      repositories' methods on the shop's own days (`analysis/dashboard-methods.md`). The build plan:
      `analysis/home-build-spec.md`.
    - **Home** (owner and manager; staff still open on Sell). To do today, three lines at most, each one tap from the page
      where it is done. Then Can pay out, Cash on hand, Sold today and Owed by buyers; the next batch with its order-by day;
      this batch against the earlier ones; and the month so far. 1.8 phone screens, where the Dashboard was 11.3 and the
      Overview 5.8.
    - **Five buttons.** Home · Sell · Sales · Stock · Owed (staff: Sell · Sales · Stock · Owed · Settings). Sales has Today,
      Money, Expenses and Reports; Stock has On the shelf, Next batch and Batches. On a phone, Settings, Help and the Activity log are
      behind the Settings button at the top of Home. Addresses stay, except Sell, which moved from `/` to `/sell`.
    - **Names** (old = new). Register = Sell. Inventory = Stock, On the shelf. Restock = Stock, Next batch and Batches.
      Collectibles = Owed. Daily sales = Sales, Today. Finance, Overview = Sales, Money. Restock, Expenses = Sales, Expenses.
      Dashboard = Trends. Scorecard = Weekly review. Opportunity cost = Empty shelves. Risk = Risks. Finance, Batches =
      Profit by batch. Finance, Report = Compare batches. Owner distributions = Payouts. Inventory reserve = Money set aside
      for the next batch. All the reports are one list, Sales → Reports, instead of nine sliding buttons.
    - **Easier to find** (30 Dec; the owner, on the preview: "Where do we add expense? … I was looking for the batch comparison
      tool? I couldn't see it"). Nothing had been removed. Adding an expense was the last card of Money, 3.4 screens down;
      the comparison was the fifth line under "The books" in Reports, called "Batch report". AI testers playing three kinds of
      user tried 25 jobs on a text copy of the phone. Adding an expense: 1 of 3 gave up, the others needed 3 to 6 scrolls.
      The comparison: all three tapped Home's batch card first, found a plain list in Stock → Batches, and needed 4 taps.
      Now Expenses is a part of Sales, with Add expense at the top right there and on Money. The comparison is Compare
      batches: one tap from Home's batch card, and in Stock → Batches, on a batch's page and in Reports, under Batches. Three
      new testers: an expense in 3 taps, the comparison in 1 (on Home, a little below the first screen), nobody gave up on
      either. Best sellers got its own line in Reports, because 2 of 6 gave up looking for it in Trends. Left as it was:
      Change split, adding a helper, and who may open the comparison (the owner).
    - **The order-by day keeps a spare.** It aimed at the average, so the pods ran out before the delivery 1 time in 2.
      Now it is the last moment when they outlast it 9 times in 10, or sooner at a number of pods left. Batch 6, on the
      shop of 25 Dec 08:38: Mon 28 Dec (or at 32 pods), not Sun 3 Jan. Batch 5 would have been Fri 11 Dec instead of Wed
      16 Dec; it was ordered on 17 Dec and the pods ran out on 22 Dec. Worth about ₱664 a month; 19 times in 20 would
      add only ₱16. The empty shelf on Risks takes the same odds: by the average pace it said On track, ₱0, with 20 pods
      left, on a day to order at once.
    - **Money odds over a slow, a usual and a fast week.** "4 times in 5" for what buyers pay in the next week had come true
      on 59% of 39 mornings; over the three weeks, on 92%.
    - **One payout figure, Can pay out** = cash − tax − owed to suppliers − the next batch, never above the profit kept, ₱0
      while the owner is owed. On 25 Dec: ₱0. With no payout, Batch 6's pick-up is short 1 time in 400; after ₱3,800, 1 in
      5; after ₱5,767, 1 in 3. The app's own limit (`release_profits`) didn't change: the payout form warns above Can pay
      out, and refuses above the limit.
    - **The tax rate can be settled at 0%.** Home asks to confirm it while it is 0%. Saving 0% on Money → Settings now says
      none is due and clears the line; before, only a figure on the Risks page did.
    - **Also.** Late and Very late marks on Owed, for everyone (the only red dot in the menu: Very late sales). Sold-out
      products wait under a fold on Sell; one whose pieces are all reserved stays in the grid, marked Reserved. The Dashboard no longer scrolls sideways on a phone.
    - **From the three repositories** (ideas only, no code copied): `cantaro86/Financial-Models-Numerical-Methods`
      (first time a level is reached → the order-by day; ranges against luck → this batch against the earlier ones,
      because 6 of the 8 weekly changes so far were within luck), `LechGrzelak/Computational-Finance-Course` (lumpy
      sales, and simulation, done here as three exact sums) and `wilsonfreitas/awesome-quant` (the one-page tear sheet
      of pyfolio and quantstats). Tried and left out: a Kalman filter and moving averages for the pace (they missed by
      more than the app does), portfolio weights for flavours, simulation inside the app.
    - **Database.** `20261225030000_order_by_spare.sql` (`pod_days_at`, `pods_out_first` and `pods_empty_days`, the spare in
      `batch_plan_at` and `batch_range_at`, `fund_odds` over three weeks) and `20261225040000_home.sql` (`risk_at` with one payout figure and the to-do lines,
      `home_today()`, `home_report()`, `collectibles()` with days and late, five messages with the new page names).
    - **Help.** Every SOP, picture, screen, word, problem and planning topic follows the new names; SOPs 13, 14 and 15 are
      rewritten around Home, the spare and Can pay out; a new topic says what Home's numbers mean.
    - **A second review** (30 Dec) read every sentence Risks, the Weekly review and Next batch can show, also in states
      no test page reaches. Fixed: a batch later than usual counted no more empty days the longer it was late (now up to
      3 more, 1 on average); a delivery of devices only restarted "this batch"; devices that came in a batch of their
      own dropped out of the next order (they now follow the last batch that brought them, `plan_batches`); "waiting for
      the money" cost profit while the order-by day was still ahead or the batch already on its way; the late batch and
      the one behind it swapped names; the Weekly review's profit steps left out differences found at a stock count, and
      could blame a fall on "selling more"; a wait for money that buyers don't owe read "61 days"; an empty shelf "may
      empty". On 119 moments of the shop's own two months, the order, its cost, Risks and Home stayed the same.
    - **A third review** (30 Dec) tried to break the devices' rule with made-up deliveries. Fixed: after two parcels of pods
      up to 3 days apart, the next order had 66 to 110 devices, or none (about 20 is usual), because the new buyers a day came
      from one busy day or an empty minute. They now come from the last batches that sold for 5 days together: over less than
      3 days, the shop's own batches show up to 6 times their usual rate. The first rush for devices that came after the pods
      counted as their pace. A device in a category of its own, or one whose successor was switched off, dropped out of the
      order. The 119 moments stay the same. The plan reads the sales once now, not once per earlier batch: with a year of
      sales, 0.2 s instead of 0.55 on the test machine. On the narrowest phones, page titles and tile names are whole again.
    - **Tests.** 965 database checks, 0 failures; the browser tests moved to the new pages, names and figures.
    - **Going live** (30 Dec). The two migrations went in first, each ending with a check that every function is the tested
      one, or nothing is saved. Then pull request 1 was merged and Vercel had it up at 11:52. The live answers of 11:50 were
      those of the tested copy: Can pay out ₱4,451 of ₱13,167 cash; order Batch 6 that day, 35 pods and 20 devices for
      ₱8,716, with 31 pods left. Staff can't open Home's figures. The live database gives Home its figures in 0.6 s and
      0.3 s. Not tried on a real phone before it went live. Both Claude Docs copies were replaced the same day and checked
      word for word against Help and the finance guide.
    - **Left for step 2.** Merge Profit by batch into Stock → Batches. Gross profit after delivery fees on Sales and Trends.
      Left out until there is a reason: a red dot on Stock, holidays in the delivery days, a cash chart, any forecast model.

## Decisions the owner made

- Funds show gross sales, net sales and "floating" (unpaid and non-cash money).
- Batch goods and restocking fees are paid from the company funds; Batch 1 is the exception (owner-paid).
- Owner and manager shares are profit only; capital kept in is not returned. Split 2 : 1. (8 Dec) Owner money marked
  to be paid back comes back only as a pay-back, never as a share.
- Instead of a fixed reserve, the owners set an inventory reserve for each next restock.
- Only owners and managers see costs, the dashboard and Finance; staff sell, reserve and collect.
- Restocking: plan for a 5–7 day delivery gap (the app's plan is 7 days delivery + 3 buffer, 14 days cover).
- (26 Nov) Stock is recorded when it is ordered; money paid at order time leaves the books that day. Each payment
  says whose money paid: company fund, owner's money or investment. Owner's money and investment both count as
  owner capital (never paid back, never profit). An order is paid in full, with a downpayment, or cash on pick-up.
  (Reversed 8 Dec for the owner's money: see below.)
- (26 Nov) The arrival date can be changed any time. Batch 3 (entered 25 Nov, paid in full from the company fund)
  hadn't arrived: it waits on the way until Arrived.
- (26 Nov) The reorder plan counts what is on the way and shows how long orders take to arrive.
- (30 Nov) Plan one batch at a time until Batch 7 has sold out; then switch to the pace-based plan once deliveries and
  paces have settled. The per-batch plan replaces the 383-piece suggestion.
- (30 Nov) Build the Opportunity cost and Risk pages and the Scorecard in the app (owner and manager), with the
  consultant's metrics, thresholds and actions. Collections use the "v3" rule: Late after 11 days, Very late after 18
  (on 30 Nov), learned from paid-in-full sales.
- (30 Nov) The owner asked for a minimum and a maximum amount on each per-batch restock (see item 30).
- (8 Dec) The owner's money is paid back unless the owner marks it kept in (new owner money starts as to be paid back);
  investment is always kept in. Batch 4's ₱1,244 is to be paid back; Batch 1's ₱5,039 stays kept in (see item 34).
- (8 Dec) The order of money: tax → suppliers → the inventory reserve → owed to the owner → payouts. Pay the owner back
  first: no payout while anything is owed (to pay out profit while still owed, the owner marks that money kept in).
  Only the owner pays back and changes the mark. No interest on the owner's money.
- (8 Dec) Money is in four places: the register, GCash, Maya and the bank (bank transfers and card). Owners and
  managers move money to cash and count the register; only the owner counts GCash, Maya and the bank. GCash, Maya and
  the bank held no shop money on 8 Dec.
- (12 Dec) Resellers get a price typed per sale, by demand: a "Reseller price" switch at Checkout that tags the sale
  Reseller, no reseller list and no price lists. Only the owner and the manager sell at reseller prices. The finance
  report shows the reseller orders.
- (25 Dec) Resellers pay at checkout: a sale at reseller prices is never Not paid yet (see item 36).
- (25 Dec) Pieces reserved for a customer can't be sold to someone else, except by the owner or manager with Sell anyway,
  which takes them off that reservation. They stay protected while the register may sell more than the stock count (see
  item 39).
- (25 Dec, approved 30 Dec) Home with five buttons, and one payout figure that puts the next batch first (see item 40).

## Live state at hand-off (11 Nov 2026)

- Batch 1: XBLACK MAX pods (category TRANSPARENT V2 PODS), 10 flavours × 3, ₱320 each, cost ₱160, owner-paid
  ₱4,800, sold out 27 Oct – 6 Nov (about 2.7 pieces a day; 23 of 30 in the first 4 days; 70% rung up as
  not paid yet, mostly collected since).
- Batch 2: Black TEO, 30 pieces, arrived 9 Nov, none sold yet at hand-off.
- Since opening: net sales ₱9,600, net profit ₱3,860 (tax rate is 0%), cash ₱2,186, owed ₱1,280
  (two buyers: ₱960 and ₱320), Batch 2 stock ₱5,194, safe to distribute ₱2,186, nothing distributed yet.
- Tax rate was set to **0%** in the app on 10 Nov (default 3%); confirm with an accountant.

## Projection and restock plan (made 10–11 Nov, from Batch 1's pace)

- Black TEO at Batch 1's pace: about 23 sold 11–14 Nov, sold out around 21 Nov (₱10,200 of sales).
- Order **Batch 3 around 12–14 Nov**, about 40 pieces (4 per flavour, tilted to the fastest sellers), about
  ₱6,850 with shipping; it arrives 17–19 Nov. Order Batch 4 around 25 Nov.
- End of November with Batch 3: about ₱30,680 net sales since opening, ₱14,271 net profit, ₱14,962 cash,
  about ₱8,112 safe to distribute after keeping ₱6,850 for Batch 4 (assumes no new expenses, 0% tax).
- Redo the projection with Black TEO's real pace after a week of sales (Sales → Dashboard).

## Open items

- **Did the new Home work?** (item 40; check on 13 Jan 2027) Trends and Money opened 6 times a day or fewer (the Dashboard
  and the Overview were 18), no empty shelf days, nothing Very late on a Monday, and Money by pick-up reached 7 to 9.5 times
  in 10. Then step 2 (merge Profit by batch into Stock → Batches).
- **Is the spare the right size?** If more than 30 pods are still there when the next batch comes, twice in a row, go to 8
  times in 10. If the shelf still empties, the pace or the delivery days are wrong, not the spare. New Year is in Batch 6's
  delivery days: ask the supplier whether parcels move on 30 Dec to 1 Jan.
- Not built yet (need a workflow decided): monthly close, a nightly drawer-count routine (the count itself is built:
  Money → Where the money is), accountant export, VAT (only above ₱3M yearly sales).
- Adding pieces to a batch after it arrived (Add a product to this batch, Fix) changes its cost, so the batch then
  shows money to pay the supplier until a payment is recorded (or more paid than it cost, if pieces were removed).
- Editing or undoing a recorded customer payment (suggested next).
- **Cash put from the drawer into GCash or the bank** (a deposit) has no record yet: only Move to cash, the other way.
  Until it has one, the owner counts that place after a deposit; the count's difference moves into the register's
  figure, which sets both right.
- **Watch on Owed to the owner** (phase 2 of item 34): Watch when a loan is more than 30 days old, more than one
  batch's Suggested, or the owner lent at two pick-ups in a row. Ready to add as an owner status in `risk_at` (oldest
  unpaid loan first in, first out against pay-backs; the Suggested from Risks' payout; the last two batches by order day
  each with owner money to be paid back). Nothing depends on it.
- **Running costs aren't held back**: Can pay out and Can pay back now keep tax, suppliers and the next batch, not the
  month's running costs (₱3,935 of expenses since opening on 25 Dec, ₱2,820 of it one "Other" expense). When it matters,
  take a month of them off both.
- **What was the ₱2,820 "Other" expense of 21 Dec?** (owner) If it belongs to a batch, or was a payout, record it as that.
- **"Owner pays the rest" on the pick-up form**: when the fund is short on pick-up, SOP 3 records it as two payments
  (company fund, then the owner's money). A split on the form would save a step.
- **An outside-loan record** (lender, interest, due day) before any money from outside the owners. Investment stays
  kept in. No interest on the owner's money; revisit if Owed to the owner passes ₱10,000 or is owed for 60 days.
- **Set money aside for Batch 6** on Money: nothing is set aside on 25 Dec, and Home shows it as Act now until it is. Tell
  the manager the rule of 8 Dec (debt before profit) before the next payout. Ask the owner whether GCash lands in a
  personal wallet; if so, a separate shop wallet, or at least a weekly count.
- Help's pictures were all taken again on 25 Dec, with a new one of Home; the Money picture shows Where the money is. None
  shows Owed to the owner; add one with `e2e/shots-*.js` if the owner wants it.
- A recorded loss isn't used up first in, first out: after the product is restocked, the lost pieces can
  show as "left" in the next batch. Deleting a product also removes what was paid for it from the books.
- Payouts recorded before a split change keep their old shares unless edited.
- The system map exists only in the original account and its money section uses the old Company funds labels;
  the Finance guide replaces it. Recreate it in the owner's account if it is still wanted.
- The SOP doc and Finance guide doc are copies: when lib/help.ts or docs/finance-guide.md changes, update the
  doc too (`node docs/sop-doc.js`).
- **Switch to the pace-based plan**: check the switch rule at the 4 Jan 2027 review (the first monthly review) on
  Stock → Next batch (7 batches sold out, 5 deliveries measured, 4 order gaps, paces within 25%). On 25 Dec it stood at 4,
  3, 2 and 47% apart; at the usual rhythm it is met about 2 Feb 2027. Then build the pace-based order (decision F).
- **The assumed risk likelihoods** (R3 tax 50%, R5 supplier can't supply 5%) are guesses: the owner replaces them at a
  Monday review, and with three months of records later. R6 (a payout leaves the next order short) the owner set to 0% on
  1 Dec.
- **Supplier terms**: whether the supplier accepts payment on pick-up, sells single pieces (not only flavour sets),
  has a smallest order, and has XBLACK MAX. Until the owner says, terms are "unknown" and short at order shows Watch.
  A smallest order would join the fee floor under the Minimum (a setting, not built).
- **D6** (owner to decide): count the batch on the way's own sales in the next pick-up's money. On 1 Dec (03:38, under
  the rules of that day) it would raise Batch 5's Suggested from ₱5,701 (32 pieces) to ₱9,054 (51 pieces), and move
  Batch 6's order-by from about 13 Dec to 17 Dec.
- **"A week" in the Minimum** could become an owner setting: at 10 days the Minimum rises 13 pieces (₱2,279) and
  Batch 5 turns short (1 Dec).
- **Speed with many open balances**: the money odds are exact over every open balance (19 on 25 Dec), and now add up
  three weeks instead of one. On a local copy of 25 Dec `batch_plan` took about 0.2 s, `risk_report` 0.4 s and
  `home_today` 0.2 s. Check the time again if many more buyers owe at once.
- **A backup supplier**: one supplier supplies everything (Risks: supplier and lines on Watch).
- **Tax rate**: 0% until the accountant confirms (3% percentage tax for non-VAT sellers would be ₱1,648 on sales to 25 Dec,
  about ₱1,064 a month).
- **Whether staff see the stock-out line** (days of stock left, order-by): it shows no money, so it could be shown to
  staff; the owner hasn't decided.
- Each page still crosses the Pacific (Philippines ↔ US East); moving Supabase and Vercel to Singapore would
  speed every tap, but it is a project of its own.
- **Owed in days of sales and batch-arrival days** (owner to decide; found by the recompute, 7 Dec). The figure divides
  what is owed by all sales a day, but the usual 9 days is how long credit sales take to be paid: at the usual pace it
  settles near 7.4 days. Big batch-arrival days push it the wrong way: 29 Nov read Watch (12.03 days) with ₱7,880 owed
  against ₱7,888 expected at the shop's usual pace; 22 Nov read On track (4.66) with ₱680 Late and ₱240 Very late; on 6
  Dec ₱8,660 was owed against ₱7,670 expected, about ₱990 slower than usual. Option: keep the number on screen, but rate
  it on "owed above the usual pace" plus Late / Very late. Home, Risks and the Weekly review would change together.
  Also: with no sale in the 30 days to a period's end, the figure and its colour are blank on all three pages (nothing
  to divide by), even with money still owed; if the owner wants, show "nothing sold in 30 days" with the amount owed, or
  rate it Act now when money is owed and nothing sells.
- **Net sales a day, November against October** (−51%) compares a full month with October's 5 opening days. It passes
  by itself: Month → Last compares two full months from January (December against November). This month also counts
  today as a whole day (on 7 Dec at 06:21 December read −62% a day against November; on 6 full days −55%).
- **Income tax, with the accountant before the first BIR return (about 25 Jan 2027)**: which route the shop takes. The
  8% option (on sales above ₱250,000, chosen on the first return of the year, sole traders with sales of ₱3M or less)
  replaces the graduated income tax and the 3% percentage tax; the app's tax line (rate × net sales) can't show its
  ₱250,000 yearly deduction. If it is chosen, the tax line becomes an income tax, and EBITDA adds it back.
- **Is the manager a co-owner, or paid by a share of profit?** (owner). A co-owned business is taxed as a corporation;
  a profit share paid as pay is a running cost, which would lower profit (and EBITDA).
- **A reseller pace in the plan.** Do it at the 4 Jan review, or once resellers buy in 2 or more separate weeks of a
  month, and before the switch to the pace-based plan (about 2 Feb).
  - Add the reseller pieces of the last 30 days ÷ 30 to the need, with no extra spare, and show them on Next batch.
  - Also leave resellers out of the devices' new buyers a day, which needs `batch_plan_at`.
  - If resellers came back every 14 days, leaving them out would under-order about 8 pods a batch.
- **Empty shelves and the Weekly review mix reseller and shop sales.** ₱ an empty day goes up about 6% for one
  order, and the Weekly review's bridge reads a reseller order as "a lower price a piece". Split them if resellers
  become regular.
- **How far below regular prices** (not built: "No need to complicate"). If wanted, store each sale line's regular
  price from then on and show it next to Reseller sales.
