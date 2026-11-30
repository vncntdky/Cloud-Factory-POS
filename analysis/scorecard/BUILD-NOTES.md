# Build notes: why the shelf was empty (scorecard preview)

Built 27–28 Nov 2026 (Manila). This adds the split agreed in the decision to the scorecard preview:

- **Profit lost to empty shelves**: `lost_profit_low`, unchanged, now the headline and worded "about".
- **Ordering on time would have saved**: `plan_saved_low`, the ordered-late part, with `plan_saved_high` as the top end.
- One plain line per empty stretch.

Nothing was committed, pushed or published. All database work was read-only, inside `begin … rollback`, as the owner.

## Files

| File | What changed |
|---|---|
| `ops.v4.sql` | New ops template, built from `ops.v3.sql` (see "What the SQL does" for the changes). |
| `gaps.v1.sql` | New template for the `gaps` dataset: one row per empty stretch that overlaps the period. Same begin/owner/rollback wrapper. |
| `ops.v4.{month0,month1,week0,quarter0}.sql`, `gaps.v1.{…}.sql` | The templates with `'{{period}}'` and `{{back}}` filled in, as the runtime does. |
| `index.html` | KPI tile, lede, opportunity block (new "Why the shelf was empty" list, merged with the old empty-now line), definitions, figcaption, "Pieces not sold" fact, `gaps` loader, date and day formatters. |
| `queries.json` | `ops` replaced, `gaps` added. |
| `store/dataset-ops.json` | New query, and a description of the new fields and the `lead_days` change. |
| `store/dataset-gaps.json` | New, modelled on `dataset-lines.json`: title "Why the shelf was empty", the same rules (period, back) and langs. |
| `store/index.json` | Regenerated from `index.html`. |
| `store/meta.json`, `store/params.json` | Unchanged: they don't list datasets. The page registers `gaps` in its loader list. |
| `harness/rows.json` | (Superseded: see "Store and preview rows" under "Fixes after recheck" (line 497) and "Fixes after recheck 2" below: all seven datasets now come from one live statement.) `ops` and `gaps` from one live month 0 run of the final SQL, on 28 Nov 18:43:33. The other datasets' rows are kept as they were. |
| `harness/rows.v3.json` | A copy of the old rows. |
| `harness/shot-*.png` | Regenerated. |
| `../audit-esc/sqltest/harness_v4.py`, `sql_edge_results_v4.txt` | Edge-case harness for the new SQL, and its output. `harness.py` is unchanged. |
| `../scorecard-work/` | Helpers, not part of the preview: `gen_sql.py` writes both templates from one shared block; `mk_call.py` builds the read-only live calls; `equiv_test.py`; `scale_test.py`; `scen.js` with `scen/*.json` for page scenarios. `preopt/` holds the first tested SQL. `live_*.json` and `call_*.sql` record the live runs. |

## What the SQL does

The rules are the ones in the task. Notes on how they are built:

- **Shelf.** Built from every product's movements (`lv` no longer joins on `products.active`). Today 0 of 31 products are inactive, so nothing changed (proven below).
- **Groups.** Stretches with `n = 0`. Two stretches belong to the same group unless a batch restock falls in `[end of one, start of the next]`. Restock means opening or restock, delta > 0, with a batch.
- **The group's batch.** It is the first batch restock at or after the end of the group's last empty stretch. If there is none, it is the earliest batch on the way, by order moment (received_on null, ordered_on not null). If nothing is on the way, there is no batch.
- **Usual delivery `L`.** Worked out per group, as specified.
  - `ops.lead_days` is the same blend over all batches received by today (ties by batch_no).
  - `cost_of_ordering_at_sellout` still uses it.
- **Order moment `O`, `O_eff`, arrival, payment moment, ahead / ahead_at, full cost, company_due, pickup.** As specified. "Ahead" counts company payments before the arrival, or before now while on the way.
- **`available()`.** The consultant's AVAIL arithmetic, worked out once at every moment it can change:
  - running totals of fund entries, completed sales (for tax still owed), tax paid, and what each batch owes (`ow`, `avb`);
  - the group's own batch is then added back (`av`), over the window each group's tests read (`gw`).
- **Causes.** Each piece between breakpoints takes the first cause that fits, judged at its midpoint, in the specified order:
  1. supplier: any batch with `O_eff ≤ τ` not arrived by t;
  2. money: the prepaid part at τ, the pick-up part at t less any ahead not yet paid at t, or the no-batch yardstick;
  3. no order day;
  4. ordered late.
- **Breakpoints:**
  - the stretch edges and now;
  - every moment `available()` can change (fund entries, completed sales, tax paid, batch bookings, payment moments), and each of those + L;
  - every batch's `O_eff + L`;
  - every arrival;
  - `ahead_at` and `ahead_at + L`.

  Period edges are handled by clipping each piece, which is exact because the cause is constant on a piece.
- **Projection of the open group.**
  - `expected_arrival = greatest(now, O_eff + L)`.
  - The time from now to then is classified with the money as of now.
  - The `to_arrival_*` figures cover the whole group, so far plus the projection.
- **Pesos.** Days × `rate.open_rate` × `gpp.gp_per_pc`, each figure rounded on its own. A figure is 0 when it has no days.
- **Performance changes, same values.**
  - `gpp` is materialized. Before, Postgres inlined it and ran `finance_report()` again for every use of `gp_per_pc`. On a local copy that took v3 from 0.60 s to 0.09 s.
  - `gw` is materialized.

## New fields

**ops** (one row). All 34 v3 fields are kept.

| Field | Meaning |
|---|---|
| `empty_late_days`, `empty_money_days`, `empty_unknown_days`, `empty_supplier_days` | The period's empty days by reason. float8, 2 decimals, 0 when none. |
| `lost_profit_late`, `_money`, `_unknown`, `_supplier` | Those days × pace × profit a piece. Whole pesos, each rounded on its own. |
| `plan_saved_low`, `plan_saved_high` | = `lost_profit_late`; and round((late + unknown days) × pace × profit). |
| `now_batch_no`, `now_ordered_on` | The open stretch's batch, and its order day as text `YYYY-MM-DD`. |
| `now_latest_on_time`, `now_money_enough_at` | Text `YYYY-MM-DD"T"HH24:MI`, Manila time. |
| `now_days_late`, `now_lead_days` | 1 decimal. |
| `now_lead_guess` | Whether `now_lead_days` is still the 7-day starting guess. |
| `now_late_cost`, `now_money_cost`, `now_unknown_cost`, `now_supplier_cost` | The open stretch so far, whole pesos. |
| `expected_arrival` | Text. |
| `to_arrival_cost`, `to_arrival_late_cost`, `to_arrival_money_cost`, `to_arrival_supplier_cost` | Whole pesos. |

- All the `now_*`, `expected_arrival` and `to_arrival_*` fields are null when the shelf isn't empty now.
- With nothing on order, the batch, order day, money-enough, days-late, expected-arrival and to-arrival fields are null.
- `empty_since`, `empty_now_days` and `empty_now_cost` now follow the open group: its start, and its empty time so far. They are identical to v3 today.
- **Changed:** `lead_days` is the blend; `cost_of_ordering_at_sellout` uses it. Both are still 7 and ₱2,478 today.

**gaps** (one row per group that overlaps the period, ordered by start):

| Field | Meaning |
|---|---|
| `started_at`, `ended_at` | Text `YYYY-MM-DD"T"HH24:MI`, Manila time. `ended_at` is null while the shelf is still empty. |
| `is_open` | Whether the stretch runs to now. |
| `batch_no`, `ordered_on` | The group's batch and its order day. |
| `latest_on_time`, `money_enough_at` | Text, Manila time. |
| `days_late`, `lead_days` | 1 decimal. |
| `lead_guess` | Whether `lead_days` is the starting guess. |
| `days`, `late_days`, `money_days`, `unknown_days`, `supplier_days` | Empty days in the period, 2 decimals. |
| `cost`, `late_cost`, `money_cost`, `unknown_cost`, `supplier_cost` | In the period, whole pesos. |
| `expected_arrival`, `to_arrival_cost`, `to_arrival_late_cost`, `to_arrival_money_cost`, `to_arrival_supplier_cost` | Open group only. |

## Test results

### Live, fixed moments (now() → literal, manila_today() → the date), month 0

**27 Nov 12:04:45**, exact runs (5 decimals):

| Stretch | Reason | From | To | Days |
|---|---|---|---|---|
| 1 | money | 6 Nov 18:31:43 | 18:32:08 | 0.00029 (25 s) |
| 1 | no order day | 6 Nov 18:32:08 | 9 Nov 19:55:50 | 3.05812 |
| 2 | money | 26 Nov 11:16:21 | 12:11:11 | 0.03808 |
| 2 | ordered late | 26 Nov 12:11:11 | 27 Nov 12:04:45 | 0.99553 |
| 2 | ordered late, projected | 27 Nov 12:04:45 | 2 Dec 07:34:58 | 4.81265 (5.80818 in all) |

- November: late 0.99553 + money 0.03837 + no order day 3.05812. The empty time is 4.09202 days; EXPECTED says 4.09203, which is the same total rounded the other way. Supplier 0.
- Rate ₱353.995 a day.
- Pesos: late 352, money 14, no order day 1,083. `lost_profit_low` 1,449, `cost_per_empty_day` 354, `lost_profit_high` 8,275, `plan_saved` 352 / 1,435.
- Stretch 1: Batch 2, no order day, L 7 (guess), 3.06 days, ₱1,083.
- Stretch 2: Batch 3 ordered 25 Nov; T = 19 Nov 11:16; money enough 19 Nov 12:11; 5.8 days late. Expected 2 Dec 07:34; to arrival ₱2,070, of which late ₱2,056.
- **One difference from EXPECTED.** The open stretch's money part shows **₱13**, both so far and to arrival; EXPECTED says ₱14.
  - 0.03808 d × ₱353.995 = ₱13.48, so ₱13 is right when each figure is rounded on its own, as the rules say.
  - ₱14 came from the consultant's largest-remainder rounding (352.41 + 13.48 → 366).
  - The month's money part, 0.03837 d, is ₱13.58 → ₱14, which matches.

**27 Nov 15:42:36**: late 1.14681 d (₱406); other parts unchanged; to arrival still ₱2,070.
- EXPECTED says 1.14682. The difference is under a second: the earlier live check's now() had a fractional second, and the literal here is 15:42:36.000.
- The late part grows ₱14.75 an hour (353.995 ÷ 24).

### Live, v3 against v4 at 27 Nov 12:04:45, all four periods

The v4 row has every one of v3's 34 fields, and none differ, in all four periods (month 0, month 1, week 0, quarter 0). That includes `lead_days`, `cost_of_ordering_at_sellout`, `empty_since`, `empty_now_cost` and `empty_now_days`.

- Run with the first tested v4 text.
- Month 0 was re-run with the final, optimized text: identical again, and its new fields are identical to the first run.
- The optimization only changes how `available()` is worked out. Breakpoints and pieces are the same set, so the existing fields can't move.
- Month 1 (October) had no empty time: every new period field is 0, not null, and `gaps` returns no rows.

### Live, real now

All periods ran: ops month 0 and quarter 0; gaps month 0, month 1 (no rows), week 0 (the open stretch only) and quarter 0 (both stretches). Final run for the preview at 28 Nov 18:43:33:

- November so far: ₱1,901 lost to empty shelves; up to ₱9,010 counting thin shelves.
- Ordering on time would have saved ₱804, or ₱1,887 at most.
- The open stretch: ₱818 so far, ₱2,070 by 2 Dec 07:34.

### Timings (each run measured inside the statement)

| Run | Time |
|---|---|
| **Live, final SQL:** ops + gaps month 0 together, real now | **643 ms** |
| **Live, final SQL:** v3 + v4 month 0, 12:04:45 | 1,524 ms |
| Live, first SQL, one query each: ops month 0 / quarter 0 | 1,013 / 775 ms |
| Live, first SQL, one query each: gaps month 0 / month 1 / week 0 / quarter 0 | 869 / 739 / 769 / 856 ms |
| Live, first SQL: v3 + v4 month 0 / month 1 / week 0 / quarter 0 | 1,923 / 1,714 / 1,921 / 1,660 ms |
| Live, first SQL: ops + gaps month 0 together | 1,496 ms |

Every query is far under 3 s. Quarter 0 isn't slower than month 0, because the cause work covers all history whatever the period.

**Why the SQL was optimized.** The first version scaled with every empty stretch × every money event. On a synthetic history in the local database:

| History | First version | Final version |
|---|---|---|
| 60 days | 1.5–1.7 s | 0.06–0.25 s |
| 90 days | 4.5–5.0 s | 0.08–0.24 s |
| 365 days | stopped after more than 120 s | 0.33–0.73 s |

- 365 days means 781 sales, 1,051 movements and 27 batches.
- At 60 and 90 days the two versions give identical results (md5 of the rows, every query).
- The first version would have passed 3 s live after about three months of trading.

### Edge cases (local esc_audit, rebuilt from the stub and every migration; `harness_v4.py`): 18 of 18 as expected

| Case | Result (days) |
|---|---|
| E5 | late 4, supplier 6 |
| E1 | money 2, late 3 |
| E6 | supplier 5 |
| E7 | money 6, late 3 |
| E8 | late 8, money 1; money enough day 5; 7 days late |
| E9 | late 1, supplier 8 |
| E9b (new) | late 1, money 8 |
| E10 | late 3 |
| E3 | no order day 3, supplier 7 (2.99999 / 7.00001: the payment moment is 23:59:59 on day 5) |
| E12 | one group, supplier 7 |
| E13a, E13b | identical: late 3 and late 7 |
| E11a | November late 2.5 |
| E11b | December late 1.0, supplier 1.5 |
| N1, owner-paid batch ordered late | late 9, no money test, 9 days late |
| N2, no empty time | no gaps rows; new ops fields 0, not null; `now_*` null |
| N3, open stretch, nothing on order | money 3, then late 3; `expected_arrival` and `to_arrival_*` null |
| N4, open stretch, batch on the way | so far money 1, late 1; expected day 16; to arrival late 5, money 1; money enough day 4; 5 days late |

- The harness checks more than the splits:
  - ops parts equal the sum of the gaps rows and add up to `empty_days`;
  - `plan_saved_low` = `lost_profit_late`;
  - the pesos are not null;
  - the `now_*` and `expected_arrival` fields are null or set correctly.
- None of the expectations had to be changed.
- The pesos in these cases are meaningless (the synthetic prices are below cost); only the days are tested.
- **Optimized against first tested SQL** (`equiv_test.py`): every case at 3 moments (its own now, now − 3 days, now − 6.5 days), 54 runs. Every row is identical.

### Page

- `harness/run.js`: no script errors, no sideways scroll and no "—" left at 390 px light, 1100 px light and 390 px dark.
- `document.documentElement.scrollWidth` is 390 at 390 px, in light and dark.
- I looked at the 390 px screenshots, light and dark: the tile, the lede and the "Why the shelf was empty" list read cleanly.
- Scenarios (`scorecard-work/scen.js`), all without errors and at 390 px width:
  - October, never empty: "It was never empty; thin shelves may have cost up to ₱494";
  - mixed reasons, including a stretch that began before the period ("2.5 days of it in this period");
  - an open stretch with nothing on order ("Nothing is on order yet: each day … about ₱354");
  - a period whose only empty time has no order day ("would have saved up to ₱1,083");
  - the open stretch seen from a past period ("… of it in this period").

## Decisions I made

1. **Optimized `available()`.** It is now running totals plus a per-group window, instead of the consultant's per-moment subqueries. The arithmetic is the same and was proven identical; it was needed to stay under 3 s as history grows. `gpp` and `gw` are materialized.
2. **A stretch that ended without a batch restock.** A void or count can end the last empty stretch while no batch has come since and the shelf isn't empty now. That group takes the earliest batch on the way, like the open group. It isn't `is_open`; `ended_at` is the end of its last empty stretch.
3. **`empty_now_days` and `empty_now_cost`** use the open group's empty time so far, not the clock time since its start. This only differs when a void put a piece back during the gap.
4. **`money_enough_at`** is the next moment the money changed after the last short moment in [T, O_eff), and never later than O_eff. If the money never covered the prepaid part before the order, it equals O_eff and days late is 0, as in E9 and E9b. It is null when the money was never short, or when nothing was paid ahead.
5. **`days_late` with no order day** uses O_eff (the first payment), so E3 shows 3.0. The page doesn't show days late for a stretch with no order day; it asks for the order day instead.
6. **`now_*` pesos** use the selected period's pace × profit, as v3's `empty_now_cost` did. For October the open stretch is valued at ₱791 a day.
   - Because of that, the page shows the open stretch only when the period's gaps include it.
   - Past periods that don't reach it get no "empty now" line. This replaces v3's line, which showed in every period.
7. **KPI tile.** It has three sub-lines:
   - "about; up to ₱… if thin shelves lose sales too";
   - "Ordering on time would have saved ₱…";
   - ₱… for each day with nothing to sell.

   The top end (`plan_saved_high`) doesn't fit at 390 px (about 20 characters a line), so it is in the opportunity block: "or up to ₱1,887 if the empty days with no order day were late orders too". The tile shows "up to" only when there is no ordered-late part.
8. **Display rule.** A reason under 0.05 day is left out of the sentences.
   - For the to-arrival parts, which have only pesos, I used the equivalent threshold of 0.05 × `cost_per_empty_day`. That is why ₱13 waiting for money isn't mentioned.
   - Below that size, only the stretch total includes it.
9. **Sentences.** Reasons are named with the defined terms ("Ordered late:", "Waiting for money:", "Supplier slower than usual:"); no order day reads "Batch N has no order day … add its order day on Batch N's page".
   - When a stretch has more than one shown reason, each gets its days and pesos.
   - The starting-guess note is said once per line.
10. **Lede and opportunity block.** The old "at least" line became "about … up to … if thin shelves lose sales too". "Pieces not sold" became "About X, up to Y". The figcaption names the extra sources.
11. **Stock section title.** Unchanged ("Sales follow the shelf …"): it agrees with the numbers and doesn't repeat the lede.
12. **The preview rows.** (Superseded: see line 497 and "Fixes after recheck 2" below.) `ops` and `gaps` come from one statement, so they share now(). The money, daily, flavours, lines and owed rows are the old ones, as asked. The preview's period line therefore says 1–26 Nov while the shelf figures run to 28 Nov 18:43.

## Left open

- **The app version** (CLAUDE.md: migration, RPC and `pos_test.sql` checks) is still to be built. `harness_v4.py`'s cases can become the database tests.
- **A batch marked received with no restock movements** would count as never arrived, so "supplier slower than usual" forever after `O_eff + L`. `arrive_batch` always makes the movements, so this can't happen through the app today.
- **The tax test** uses today's `tax_rate_bp` for every moment, as the consultant's AVAIL did, and it uses sales `created_at`. A rate change would re-split past gaps.
- **Known limit, also stated on the page:** the money test uses the order as placed, so a bigger order makes waiting for money longer. The adversarial review's "smallest restock" yardstick isn't built.
- **Lookups.** `cause` and `me` still look up `av` with a scan per piece. That is fine to a year (about 0.7 s locally); past that, the app version should use indexes.
- **The `now_*` fields** are null while the shelf has never had stock (v3's guard is kept).
- **Two differences from EXPECTED**, both explained above: the open stretch's money part (₱13 vs ₱14, rounding on its own) and the 15:42:36 late days (sub-second).
- **"What to do next"** is unchanged. It could add "enter Batch 2's order day", which would explain ₱1,083 of November's cost.

## Fixes after verification (29 Nov 2026)

Two verifiers checked the build (`../verify-split/`, `../verify-page/`). Every problem they raised was reproduced first, then fixed or answered below. Meanwhile the owner confirmed Batch 3's real dates: **ordered Sat 21 Nov, the ₱7,214 company payment made on pick-up, Sat 28 Nov**. "25 Nov" was a placeholder for both. The order day was corrected in the app at about 06:45 and the payment's day at about 09:40. The payment row's entry time is still 25 Nov 07:34:58. So the payment-moment rule changed (below), and every expected value that assumed Batch 3 was paid ahead on 25 Nov was worked out again.

Nothing was committed, pushed or published. Every live query was read-only, inside `begin … rollback`, as the owner. Backups of the files as built: `*.pre-fix.*` and `pre-fix/`. The working files are in `../fix-work/`, and `FIX-PROGRESS.md` is the step log.

### SQL changes (ops.v4.sql and gaps.v1.sql, the same shared block)

1. **Every row is read as of now().** Every source is filtered to `created_at <= now()`: sales, sale items' sales, stock movements, supplier and sale payments, capital, expenses, payouts and order lines.
   - A batch counts once it is entered by now, or once its first restock is in by now. Batch 1 and 2 were entered after their restocks.
   - `received_on` counts only once the batch's first restock is in by now. The usual-delivery blends (`lt`, `gr`) use only batches that have arrived by now.
   - A sale voided after now still counts as completed at now.
   - Replacing now() and manila_today() with a fixed moment now replays the shop as it was then. This applies the verifier's 22 edits plus three more: the batch filter, the voided-after-now rule and `counted_from`.
   - *Corrected after the recheck (rule C below): the days replay exactly; the pesos do only at a moment with no later sales that day, because Finance's profit a piece comes from finance_report(), which works by business day.*
2. **Payment moment (the new rule; superseded by rule A under "Fixes after recheck").** A supplier payment counts at one of these moments:
   - dated the batch's arrival day: at the arrival (paid on pick-up), unless it was entered that day before the arrival, then when entered;
   - otherwise, if entered on the day it is dated: when entered;
   - otherwise: at 23:59:59 Manila on that day.

   A payment whose moment is after now isn't paid yet. A batch not arrived by now has no arrival day, so the first case can't apply to it.
   - Paid ahead = the payment's moment is before the arrival, or before now while the batch is on the way.
   - Batch 1 (owner, 27 Oct, entered 7 Nov) and Batch 2 (company, 9 Nov, entered 10 Nov) still resolve to their arrival moments.
   - Batch 3's ₱7,214 now resolves to its arrival, 28 Nov 18:45:34. It is not paid ahead, so the whole cost is due on pick-up.
3. **`counted_from`** (gaps) and **`now_counted_from`** (ops): when the delivery clock starts, set only when a payment made ahead after the order moved it. It is null when the clock counts from the order (Batch 3 now).
4. **`order_time_known`** (gaps) and **`now_order_time_known`** (ops): false when the order was entered after its order day, so it counts from noon of that day. It is null with no order day. Batch 3 is false (ordered 21 Nov, entered 25 Nov).

No other cause rule changed. `lead_days` is 7.0 today and not a guess: Batch 3 took 7 days by its dates (21 to 28 Nov), blended with the 7-day starting guess. Both November stretches keep L = 7 (the guess), because nothing with an order day had arrived by the day they began.

### Checks

- **Edge cases** (local `esc_audit`):
  - `harness_v4.py`: 18 of 18. Its output is byte-identical before and after the payment rule. No case has a payment whose moment changes (`../fix-work/pay_moments.py`).
  - New cases in `../fix-work/harness_v4b.py`, which runs harness_v4's 18 cases plus these 4. All 22 pass.

    | Case | Result |
    |---|---|
    | P-a | A placeholder entered at order time and dated the arrival day: paid on pick-up. Late 0.5, supplier 4.0. |
    | P-a′ | The same rows replayed before the arrival: not paid yet. Late 0.5, supplier 1.5 so far. |
    | P-b | Entered before the day it is dated, not the arrival day: counts at the end of that day. Late 4.5, 6.0 days late. |
    | P-c | Entered on its day before a same-day arrival: counts when entered. Late 4.5, 11.3 days late. |

    The old rule fails P-a, P-a′ and P-b on the split; P-c gives the same split under both.
  - The verifier's 10 cases and the 18 harness cases, against an oracle with the new rule (`../fix-work/vs2/`): all clean, with the same output as before.
- **Replay** (`../fix-work/validate_payrule.py`, today's live rows pulled at 10:14:29 into `../fix-work/live2/rawC.json`; the copy was checked against live checksums):
  - The fixed SQL on all rows, with a fixed clock, equals the same SQL on the rows as they were at that moment: 22 of 22 runs. The runs cover 27 Nov 12:04:45 (m0, w0, q0), 15:42:36, 9 Nov 20:00, 28 Nov 18:00, 28 Nov 18:45:35 and 29 Nov 10:14:29 (m0, w0, q0, m1).
  - The period split equals the independent oracle `../fix-work/split2.py`, written from the rules only, in 11 of 11 runs. Exact days match to 1e-6 at 12:04:45, 15:42:36 and 10:14:29.

### New expected values (by the rules, on today's records; SQL = oracle)

**27 Nov 12:04:45 Manila, month 0.** Batch 3 is on the way. It was ordered 21 Nov, so it counts from noon (the time isn't recorded). It isn't paid yet: the payment is dated 28 Nov. Its whole cost, ₱7,214, is due on pick-up. The fund passes the pick-up test throughout:
- when the shelf emptied (26 Nov 11:16:21) it held exactly ₱7,214;
- from 11:16:44 it held ₱7,554, after a buyer paid ₱340.

The test is "less than", so equal is enough; the oracle agrees.

Empty time is 4.09202 days:

| Reason | Days | Pesos |
|---|---|---|
| Waiting for money (25 s in the first stretch) | 0.00029 | 0 |
| No order day | 3.05812 | 1,083 |
| Ordered late | 1.03361 | 366 |
| Supplier | 0 | 0 |

- `lost_profit_low` ₱1,449, `cost_per_empty_day` ₱354 (2.2201 pieces a day × ₱159.45), `lost_profit_high` ₱8,275, plan ₱366 / ₱1,448.
- The open stretch from 26 Nov 11:16:21: Batch 3, `counted_from` null, `order_time_known` false.
  - Latest on time 19 Nov 11:16. Money enough: null (nothing paid ahead). 2.0 days late (21 Nov 12:00 less the latest on-time moment).
  - So far: late ₱366. Expected 28 Nov 12:00. To arrival: 2.03031 days, ₱719, all ordered late.

**27 Nov 15:42:36.** Late 1.18489 days (₱419), low ₱1,502; other parts unchanged. To arrival is still ₱719.

**At real now (29 Nov 11:41:33, live):** the second stretch is closed, 26 Nov 11:16:21 to 28 Nov 18:45:34.93, 2.31196 days.
- Ordered late to 28 Nov 12:00, 2.03031 days (O + 7 days).
- Then supplier slower than usual for 6 h 45 m 35 s, 0.28165 days.
- No waiting for money. 2.0 days late.
- The supplier part comes only from counting the order from noon: had the order gone in after 12:00 on 21 Nov, all of it would be ordered late.

The main session's estimate had the right days. Its pesos used about ₱347 a day. The pace rose to 2.82 pieces a day after 11 sales on the morning of 29 Nov, so a day with nothing to sell now costs about ₱449.

### Live checks

- **Fixed moments** (one statement, `../fix-work/live2/call_fixed.sql`, 10.8 s for 8 runs × 3 queries; each template 0.2–0.27 s). Data at 11:14 was the same as the pull.
  - 27 Nov 12:04:45 (m0, w0, q0) and 15:42:36 (m0) give the values above.
  - A test-only as-of copy of v3 gives the same 34 fields as v4 in every run.
- **Real now, 29 Nov 11:41:33** (`../fix-work/live2/call_now.sql`): the published v3 against v4 in month 0, week 0, quarter 0 and month 1.
  - No v3 field differs, and none is missing. That includes `lead_days` (7.0 in both: v3 averages Batch 3's 7 days) and `cost_of_ordering_at_sellout` (₱3,142).
  - The same statement run locally on the pulled rows at that now() gives byte-identical ops and gaps rows (md5) in all four periods.
- **Timings, real now:** ops 222–239 ms, gaps 76–222 ms. Quarter 0 is ops 239 ms and gaps 218 ms.

### Final month 0 at real now (29 Nov 11:41:33 Manila)

- Empty 5.4 days:

  | Reason | Days | Pesos |
  |---|---|---|
  | Ordered late | 2.03 | 911 |
  | Supplier slower than usual | 0.28 | 126 |
  | No order day | 3.06 | 1,373 |
  | Waiting for money | 0 | 0 |

- Profit lost to empty shelves about ₱2,411, up to ₱13,636.
- Ordering on time would have saved about ₱911 (2.0 days), up to ₱2,284 (5.1 days).
- ₱449 for each day with nothing to sell. Full shelf 11 flavours. `lead_days` 7.0, not a guess. Ordering at sell-out costs ₱3,142.
- The shelf isn't empty now: every `now_*` field is null.
- Stretches:
  - 6–9 Nov: Batch 2, no order day, 3.06 days, ₱1,373.
  - 26–28 Nov: Batch 3, 2.31 days, ₱1,038 (late ₱911 + supplier ₱126, each rounded on its own).

### Page (index.html)

The verifier's patch (`../verify-page/patched/`, re-checked line by line against its diff), with `clock_from` renamed `counted_from`, plus:

- **Ordered late:** the line names the order day and the days late. "…had to be ordered by Thu 19 Nov 11:16. It was ordered on Sat 21 Nov, so it went in 2.0 days late." When `counted_from` is set, it says "ordered and paid by … paid ahead on …; an order paid ahead counts from the payment".
- **Supplier slower than usual, order time not recorded:** "Batch 3 took longer than the usual 7-day delivery, counting its order from noon on Sat 21 Nov (its time isn't recorded)." The usual sentence stays when the time is known or the clock counts from a payment.
- **Number 2 with its days everywhere:** "about ₱911 (2.0 days)". It says "might have saved up to" when only the no-order-day part exists. The tile's "about" sits on its own line above the number. "If thin shelves lose sales too" is used throughout.
- **Projection:** "this empty stretch will have cost about …". Reasons are biggest first, and "all of it from …" is used when one reason is the whole. "The supplier taking longer than usual" replaces "slow supplier".
- **The stretch line:**
  - "in this period" (no stray "of it");
  - money-enough is said once;
  - "(then a starting guess)" once the shop has measured a delivery;
  - no "nothing was on order;" repeat for an open stretch;
  - a same-day stretch names the day once: "Fri 20 Nov 10:00 to 10:40".
- **Fixes to wording that was there before:**
  - Shelf tile: "5.4 days with nothing to sell", "1.0 day …", "About an hour or less …", "Never empty". Before, it showed "1 days" or "0 days" next to ₱11.
  - Facts: "None" instead of "0, selling — a day", for full, thin and empty.
  - Stock title: "Sales follow the shelf" only when there is at least a day each of full and thin shelf and the full shelf sells faster. Otherwise: "The shelf held 1.7 of 11 flavours … and had nothing to sell for 2.3 days."
  - `daysText` says "about an hour or less" below 0.05 of a day (72 minutes).
- **Definitions:**
  - the usual delivery is the last 10 orders that have both days, with the guess, as known on the day the stretch began;
  - "paid ahead (before it comes)";
  - an order entered after its order day counts from noon;
  - a payment dated the arrival day counts as paid on pick-up unless it was entered that day before the batch came (replaced by rule A's wording after the recheck);
  - days late runs to the payment for an order paid ahead.

**Renders:**
- `harness/run.js`: 0 errors, no sideways scroll, no "—", at 390 light, 1100 light and 390 dark.
- 13 variants in `../fix-work/variants/`: four live periods at real now, the 12:04:45 replay, and 8 synthetic, including a paid-ahead order and a noon-counted order. Each has 0 errors and `scrollWidth` 390 at 390 px. No text is cut and no "—" is left. None of these appear: "NaN", "null", "1 days", "0 days", "under an hour", "slow supplier", "this gap", "about;".
- I looked at the 390 px light and dark shots and the 1100 px opportunity block.

### Store and preview rows

- `queries.json`: `ops` and `gaps` replaced. The other queries are unchanged.
- `store/dataset-ops.json` and `store/dataset-gaps.json`: the new queries, with the descriptions updated:
  - read as of now;
  - the payment moment and the noon order;
  - `counted_from` / `now_counted_from` and `order_time_known` / `now_order_time_known`;
  - "or the payment if it was paid ahead";
  - money-enough worded "last became able to pay";
  - `lead_days` 7.0 today.
- `store/index.json` is regenerated from `index.html`. Each file keeps its JSON style.
- (Superseded: see line 497 and "Fixes after recheck 2" below; the screenshots no longer mix dates.) `harness/rows.json`: `ops` and `gaps` are now the real-now month 0 rows (29 Nov 11:41:33, identical to live by md5). The money, daily, flavours, lines and owed rows are still the 26 Nov ones, as in the build. So the screenshots' period line, net profit and tiles other than the shelf read as of 26 Nov. The published page reads live data.
- `harness/shot-*.png` were regenerated.
- The filled-in copies `ops.v4.{month0,…}.sql` and `gaps.v1.{…}.sql` are from the first build. They were not regenerated, so they are out of date; use the templates. (Regenerated from the templates after the recheck.)

### What was done with each verifier problem

| # | Problem | Done |
|---|---|---|
| 1, 18 | Rows created after now() leak into fixed-clock runs | Reproduced (empty_now false, to arrival ₱2,522 at 12:04:45). Fixed with the as-of filters (SQL change 1); proven 22/22 on the corrected records. |
| 2, 17 | Preview rows, shots and notes from 2 minutes before the arrival | Replaced with real-now rows; shots and these notes updated. |
| 3 | Batch 3's order day changed live; v3's lead isn't a fixed 7 | Confirmed. The owner has since confirmed 21 Nov; expectations use it; the ops description is updated. |
| 4 | EXPECTED's ₱14 vs ₱13 (open stretch, money) | Right under "round each on its own". Superseded: on the corrected records the open stretch has no money part. |
| 5 | Real-now pesos at the 28 Nov rate | Right. Superseded: the stretch is now ₱911 + ₱126 = ₱1,038 at ₱449 a day, after the pace rose. |
| 6 | A group ended by a void gets the on-the-way batch (A8) | Real, but kept: the SQL treats such a group like the open one (build decision 2), and the split is the same in A8. The rule text needs the main session's amendment. Not changed here. |
| 7 | The late line's days late ran to a payment the page didn't name | Fixed with `counted_from` plus the page sentence. Batch 3 now counts from its order day, so its line reads "ordered on Sat 21 Nov, so it went in 2.0 days late". |
| 8–16, 19–21 | Page wording | Fixed as listed under Page. |
| 22 | Note for the owner (order day edit; L by dates vs clock from payment) | No page change. For Batch 3 the mismatch no longer arises (it was paid on pick-up). It stays true in general for orders paid ahead. |
| 23 | Older wording ("1 days", "0 days … ₱11", "— a day", "0.0 pieces a day with a full shelf", repeated day, "under an hour") | Fixed. |

### Left open (after these fixes)

- **Rule amendment for a group ended by a void or count** with a batch still on the way (verifier A8): the SQL gives it the on-the-way batch. The rules say so only for an open group.
- **The noon rule decides Batch 3's split:** 0.28 day "supplier" against 2.03 days "ordered late". The order's time on 21 Nov isn't recorded, and the app has no field for it.
- **finance_report()** (profit a piece) reads today's sale statuses, not as of the run. A sale voided after a replayed moment moves `gp_per_pc` slightly. The template can't fix that.
- **The app version:** its database tests can reuse `harness_v4.py`, `../fix-work/harness_v4b.py` (P-a…P-c) and the replay check (fixed SQL on all rows = SQL on the as-of copy). The RPC should take an as-of moment.

## Fixes after recheck (29 Nov 2026)

The recheck (`../recheck/`) found that the app's own Arrived form broke the payment rule of the last fix, and raised two rule questions. The main session (the rule owner) amended the rules; this section applies them. Nothing was committed, pushed or published. Every live query was read-only, inside `begin … rollback`, as the owner. Backups: `pre-fix2/` (SQL, page, queries, store, rows, these notes, the old filled-in copies). Step log: `FIX2-PROGRESS.md`. Working files: `../fix-work/fix2/` and `../fix-work/harness_v4c.py`.

### The amended rules

**A. Payment moment.** Each supplier payment leaves the fund at the first of these that applies:

1. Dated the batch's arrival day (its `received_on`, or the Manila day of its first restock) and the batch has arrived by the run's moment: **at the arrival** (paid on pick-up, never ahead). There is no exception for when it was entered. Why: `arrive_batch` writes the restocks at `clock_timestamp()` and `batch_pay_now` then inserts the payment with `created_at = now()` (the transaction start), so a pick-up payment from the Arrived form is always entered a few ms before the arrival; and Arrived can be recorded with an earlier received day, so `paid_on = received_on` is not always the restock's clock day.
2. Else, dated the batch's order day and entered on a different day: **at the order moment O** (the order's entry time if the batch was entered on its order day, else 12:00 Manila on the order day). Why: `order_batch` dates a payment made at order on the order day; counting it at the end of that day moved half a day from supplier to ordered late.
3. Else, entered on the day it is dated: when entered.
4. Else: 23:59:59 Manila on the day it is dated.

A payment whose moment is after the run's moment is not paid yet. Paid ahead = moment before the arrival (or before the run's moment while the batch is on the way). The rest of the money rules is unchanged.

**B. The group's batch** (verifier case A8): for an open group, or a group whose last stretch ended with stock not from a batch (a void or a count), the group's batch is the earliest batch on the way. This is what the SQL already did; only the rule text and the docs changed (page definition "Why the shelf was empty", dataset descriptions).

**C. Profit a piece in replays.** `finance_report()` works by business day, so a replay at a moment inside a day counts that day's later sales and voids. Days are exact at any moment; pesos are exact at real now and approximate in a replay inside a day with later sales. Pick replay moments with no later same-day sales when comparing pesos. This replaces the overstated "every row is read as of now()" claim for pesos (SQL header comment, both dataset descriptions, the marker in "Fixes after verification").

### SQL (ops.v4.sql and gaps.v1.sql, the same text in both)

- CTE `pe` is rule A, as specified (joins `public.stock_batches b on b.id = y.batch_id`; `y.paid_on in ((a.at at time zone 'Asia/Manila')::date, b.received_on)`; the order-day branch uses the same O as `bo.o_at`). The comment above it is rewritten.
- The header comment now says the one as-of exception (rule C). Comment only.
- Nothing else changed. Script: `../fix-work/fix2/apply_rule_a.py` (from the pre-fix2 copies). md5: ops.v4 `9dc32018`, gaps.v1 `b8ba348a`.
- The filled-in copies `ops.v4.{month0,month1,week0,quarter0}.sql` and `gaps.v1.{…}.sql` were regenerated from the new templates (plain substitution of `{{period}}` and `{{back}}`, as the first build made them).

### Tests (local `esc_audit`)

- `harness_v4.py`: 18 of 18, output byte-identical (md5 `47630875`) to the build, fix 1 and the recheck.
- `../fix-work/harness_v4c.py`: harness_v4b's 22 cases (P-c updated) plus 9 cases through the **real app RPCs**, each form its own committed transaction in a throwaway copy `esc_fix2` (dropped after). Every case is checked twice: by hand expectations from the rules, and by an independent oracle (`../fix-work/fix2/oracle3.py` = the recheck oracle with rule A, `fields3.py`) on every new ops field and every gaps field, pesos included. Each case runs the new SQL and the previous SQL on the same rows. Two full runs (13:14 and 15:09 Manila): **new SQL 31 of 31; previous SQL 25 of 31**.

  | Case | What | Rule A answer (new SQL = oracle) | Previous SQL |
  |---|---|---|---|
  | P-c | Payment entered 06:00 on its day, batch arrives 12:00 that day | Paid on pick-up: late 0.25, supplier 4.25, 0.3 days late, counted_from null | FAIL: late 4.5, 11.3 days late, counted from 15 Dec 06:00 |
  | AF-1 | `arrive_batch` with `{amount_cents:'rest', source:'company'}` (`../recheck/arrive_flow.py`) | Late 5.96, supplier 1.26 (to a 15:09 arrival), money 0, 6.0 days late, counted_from null | FAIL: counted from the arrival, money 5.0, late 2.21, supplier 0, 9.2 days late |
  | AF-2 | The same, received yesterday (`arrive_flow_yday.py`) | Same as AF-1 (paid_on = received_on) | FAIL: counted from 28 Nov 23:59, money 5.0, 8.6 days late |
  | OL-1 | `order_batch` dated 21 Nov, entered today, paid at order; then Arrived (`order_paid_late_entry.py`) | Paid at O = noon 21 Nov: money 5.0, late 1.08, supplier 1.13, 1.1 days late, counted_from null | FAIL: counted from 21 Nov 23:59, late 1.58, supplier 0.63, 1.6 days late |
  | AF-3a | `receive_batch` today (paid in full by default) | No order day: unknown 7.21 | pass |
  | AF-3b | `receive_batch` received yesterday | Paid on pick-up: unknown 7.21, money 0 | FAIL: counted from 28 Nov 23:59, money 5.0, unknown 2.21 |
  | AF-4a | Arrived, then `add_batch_payment` dated the order day | Paid at O (21 Nov 09:00): money 5.0, late 0.96, supplier 1.26, 1.0 day late | FAIL: counted from 21 Nov 23:59, late 1.58, supplier 0.63 |
  | AF-4b | Arrived, then a payment dated 25 Nov | End of 25 Nov (paid ahead): money 5.0, late 2.22, 5.6 days late, counted from 25 Nov 23:59 | pass |
  | AF-4c | AF-1, then `update_batch_payment` moves its day to yesterday | End of yesterday (paid ahead): money 5.0, late 2.22, 8.6 days late | pass |
  | AF-4d | Arrived, then a payment dated the arrival day, entered after it | At the arrival: as AF-1 | pass |

  In these flows the fund holds nothing before the capital entry of 20 Nov 10:00, which is where the 5.0 money days come from whenever something counts as paid ahead.
- **Replay** (`../fix-work/fix2/replay_fix2.py`, on `../recheck/rawD.json`, which equals the live rows: nothing new since 12:03:27): 20 runs at 13 moments (9 Nov 20:00 m0/w0; 10 Nov 02:00; 25 Nov 07:40; 26 Nov 11:16:30; 27 Nov 12:04:45 m0/w0/q0 and 15:42:36; 28 Nov 12:00:30, 18:00 m0/w0, 18:45:35, 20:00; 29 Nov 08:00 q0; 12:10:38 m0/w0/q0/m1; 14:56:43). The new SQL on all rows equals the same SQL on the as-of copy byte for byte in 18. At the two moments with later sales that day (10 Nov 02:00, 29 Nov 08:00) only peso fields differ and every day field is equal: rule C. The oracle equals the SQL on every field in all 20 (40 checks, 0 failing).

### Live (read-only, as the owner)

- Call A at **real now, 29 Nov 14:56:43.261628 Manila**: new ops.v4 and gaps.v1 for month 0, week 0, quarter 0, month 1 in one statement (2.0 s; ops 219 to 293 ms, gaps 74 to 222 ms). Call B with now() fixed at A's moment (data checksums identical, nothing created after it): the five other datasets for month 0, and the published ops.v3 for the four periods (0.8 s each). Every transcribed row was checked against its live md5.
- **34-field regression:** ops.v3's 34 fields equal ops.v4's in all four periods (md5 of the 34 `field=value` pairs), none missing.
- **Same as the previous fix:** locally at the same moment on the same rows, the new SQL's ops and gaps rows equal the previous fix's byte for byte in all four periods, and the local rows equal live (md5). Batches 1, 2 and 3 each have one payment dated their arrival day, so all three are paid on pick-up at their arrival (27 Oct 09:15:05, 9 Nov 19:55:50, 28 Nov 18:45:34.929), as before. The cause split and Batch 3's stretch are unchanged in days (late 2.03, supplier 0.28, no order day 3.06, money 0; stretch 26 Nov 11:16 to 28 Nov 18:45, 2.31 days, 2.0 days late); the pesos moved only with the pace (₱449 a day at 11:41:33, ₱453 now, after the 12:03 sale).

**Final month 0 at real now (29 Nov 14:56:43 Manila):** empty 5.4 days; ordered late 2.03 days ₱919, supplier 0.28 ₱128, no order day 3.06 ₱1,385, waiting for money 0 ₱0; profit lost about ₱2,431, up to ₱13,742; ordering on time would have saved ₱919, up to ₱2,304; ₱453 a day (2.83 pieces a day × ₱159.70); full shelf 11; usual delivery 7.0 (not a guess); ordering at sell-out ₱3,169; shelf not empty now. Stretches: 6 Nov 18:31 to 9 Nov 19:55, Batch 2, no order day, 3.06 days ₱1,385; 26 Nov 11:16 to 28 Nov 18:45, Batch 3, ordered 21 Nov (time not recorded, counts from noon), latest on time 19 Nov 11:16, 2.0 days late, 2.31 days ₱1,047 (₱919 late + ₱128 supplier).

### Page (index.html; `../fix-work/fix2/patch_page.py`, from the pre-fix2 copy)

- (a) The shelf facts' day counts use one decimal always (`,.1f`), as the Shelf filled tile: "5.4", "7.9, selling 4.7 a day".
- (b) Pieces not sold for want of stock: "About 15, up to 86"; "None, up to 3" when the low end rounds to 0; "None" when both are 0.
- (c) Ordered late under 0.05 of a day: "(about an hour or less of late ordering)".
- (d) (Partly superseded by "Fixes after recheck 2" below: an order whose time isn't recorded is overdue only once its due day has passed, and reads "due about today" on that day; the clock is the moment the rows came in.) The projection for an open stretch: with the order's time not recorded (and no payment ahead), the expected day only ("If Batch 3 comes about Sat 28 Nov"). An overdue batch reads "Batch 3 is overdue (due about Sat 28 Nov); if it comes now, this empty stretch will have cost about ₱744, …". The query never expects a batch before the moment it ran, so the page calls it overdue when the expected arrival is later than the due time it can work out from the rows (the payment ahead, else the order, noon when not recorded, plus the usual delivery; 74 minutes of slack for the rounded delivery days; an order whose time is recorded is due somewhere in a day), or when the expected arrival is within 3 minutes of the page's own clock (the query ran as the page opened).
- (e) "flavour" when a full shelf is 1 (lede, Stock title, chart tooltip).
- Definitions: rule A in plain words under "1. Supplier slower than usual"; rule B under "Why the shelf was empty". (Superseded by "Fixes after recheck 2" below: rule A now has its own definition, "When a supplier payment counts", and rule B is worded as "when no batch has ended it yet".)
- Renders: `harness/run.js` 0 errors, no sideways scroll at 390 light, 1100 light, 390 dark; I looked at the shots. 45 variants (`../fix-work/fix2/variants/`: 13 from fix 1, 18 from the recheck, the 9 RPC flows, 5 new synthetic for these changes) at 390 light, 390 dark and 1100 light: 0 errors, `scrollWidth` 390 / 1100, nothing overflowing, no "—" left, and none of "undefined", "NaN", "null", "about;", "1 flavours" or a dash used as punctuation.

### Store and preview rows

- `queries.json`: `ops` and `gaps` equal the SQL byte for byte; the other five unchanged.
- `store/dataset-ops.json`, `store/dataset-gaps.json`: the new query; descriptions per rules A, B and C. `store/index.json` regenerated from `index.html`. Each file keeps its JSON style.
- (Superseded by "Fixes after recheck 2" below: all seven from one statement at 30 Nov 04:28:52.816 Manila.) `harness/rows.json`: all seven datasets from live at one moment, 29 Nov 14:56:43 Manila, month 0 (ops and gaps at real now; the other five with now() fixed at that moment, data unchanged). The screenshots now read entirely as of then.

### Left open

- **The app RPC:** compute net and landed cost from the sales created up to the moment, or give `finance_report` an as-of argument, so replay pesos are exact (rule C). Not built.
- **Overdue on the page** is inferred (the rows carry no run moment or uncapped due time). An order whose time is recorded and that is less than about a day overdue is caught only by the page clock check; in a replayed view it reads "If Batch N comes about <the run's moment>". A `due_arrival` field in the query would make it exact.
- **Lines with one product:** today a line with one product 0.8 days on the shelf (Device, ₱2,497 a flavour-day) leads the Flavours title; small samples can top that ranking.
- **Four product lines, three chart colours** in the harness stand-in: Device and TRANSPARENT V2 PODS share a colour there. Check the real runtime's palette. In the line table at 390 px the colour key of "TRANSPARENT V2 PODS" sits above the name (a fix that kept it beside the name made the table overflow, so it was reverted).
- The noon rule still decides Batch 3's split (0.28 day supplier against 2.03 days ordered late); the app has no field for an order's time.

## Fixes after recheck 2 (29 to 30 Nov 2026)

No rule changed: the second recheck's 13 problems were implementation or wording problems. Work files are in
`../fix-work/fix2r2/`, backups of every file touched in `pre-fix2r2/`, and the step log in `FIX2-PROGRESS.md` (Round 2).

### SQL

- **ops.v4.sql, gaps.v1.sql: the header comment only.** It now says: "Edits and removals are not kept, so a replay uses
  records as they are now: today's order, received and payment days and amounts, no payment that was deleted since, and
  no arrival that was undone since (undo deletes its restocks)." Without comments both files are the same text as
  before, and the live call built from them is byte for byte the previous fix's call.
- **owed (queries.json):** `st` is now `from med left join vals v on true`, so the query always gives one row. With no
  sale to measure it gives paid 0, a guess, and 7, 7 and 30 days. Before, a shop with no credit sale paid in full in 180
  days and none open past the median got no row, and the page showed dashes.
- **daily (queries.json):** `on_shelf` is now the average number of flavours on the shelf that day, by the clock to the
  minute, with 1 decimal. It times the shelf as ops does: every product, active or not, movements up to now(), from the
  first stock movement, and today so far. `full_shelf` is the most flavours out at once in the 90 days to the period's
  last day (ops' `rg`). Before, a bar counted every active flavour out at any time that day, and the full shelf was the
  most of those counts. On live data, 28 Nov went from 11 of 11 to 2.4 (the shelf was empty until 18:45) and 9 Nov from
  9 to 1.5. The bars' mean, weighted by day length, equals `ops.on_shelf_avg` (4.48, shown as 4.5).

### Tests

| Check | Result |
|---|---|
| `harness_v4.py` (18 cases) | 18 of 18; output byte for byte the previous fix's (md5 47630875) |
| `harness_v4c.py` (22 synthetic cases and 9 real-RPC flows) | new SQL 31 of 31; the previous round's SQL 25 of 31 (the same 6 fail) |
| `replay_fix2.py` (20 runs at 13 moments) | 40 checks, 0 failing; output byte for byte the previous fix's |
| `fix2r2/test_small.py` (local, rawD) | 35 of 35. daily against a Python oracle, day by day, in 8 runs (4 periods at 29 Nov 14:56; 28 Nov 12:00:30 month and week; 9 Nov 20:00; 27 Oct 18:00); full_shelf == ops; weighted bar mean == ops; pieces and net == the old query. owed == the old query where that gives a row; one 7/7/30 row with no credit sales at all, and with one open credit sale only |

### Live (read-only, as the owner)

- A first pair of calls was split: call A2 ran at 29 Nov 21:22:22 (ops and gaps), but call B2 ran 6 hours later, on
  30 Nov at 03:16. By then the day had changed and a sale had come in at 00:11, so B2 was not used. One statement, call C
  (`fix2r2/mkcall_c.py`), replaced both. It was run locally on rawD first: its ops and gaps rows had the same md5 as the
  previous fix's live call A at 14:56:43, and v3 matched v4 in all 4 periods.
- **Call C at real now, 30 Nov 04:28:52.816098 Manila (11.8 s).** It ran ops.v4, gaps.v1 and the published ops.v3 for
  month 0, week 0, quarter 0 and month 1. It also ran money, daily, flavours, owed and lines for month 0, and the
  pre-round-2 daily and owed. Checksums: 115 movements, 66 sales, 3 supplier payments totalling ₱17,447, and Batch 3
  ordered 21 Nov and received 28 Nov. Nothing was created after now(). All nine datasets were transcribed and checked by
  md5.
- **34-field regression:** ops.v3 == ops.v4 in all four periods.
- **owed new == owed old** (the same md5): 34 paid; usual 9 days; late after 11; very late after 20. ₱8,570 is owed
  across 16 sales, and ₱340 of it is late (1 sale).
- **daily new against old:** pieces and net are equal on all 30 days, and the full shelf is 11 in both.
- **Rule A on today's data (read 30 Nov 05:11):** Batches 1, 2 and 3 each have one payment dated their arrival day (27 Oct
  owner, 9 Nov company, 28 Nov company). So all three are paid on pick-up at the arrival, as before. Nothing changes.

**Final month 0 at real now (30 Nov 04:28:52 Manila; the month is 1 to 30 Nov, 30 days):**

- Empty 5.4 days: ordered late 2.03 days ₱946, supplier 0.28 ₱131, no order day 3.06 ₱1,424, waiting for money 0.
- Profit lost about ₱2,501, up to ₱14,056. Ordering on time would have saved ₱946, up to ₱2,370.
- ₱466 a day: the usual 2.9 pieces a day × ₱160 a piece, before rounding.
- Full shelf 11; the shelf held 4.5 flavours on average (41%). Usual delivery 7.0 days, not a guess. Ordering at
  sell-out costs ₱3,260. The shelf is not empty now.
- Stretches: 6 Nov 18:31 to 9 Nov 19:55, Batch 2, no order day, 3.06 days ₱1,424. 26 Nov 11:16 to 28 Nov 18:45, Batch 3,
  ordered 21 Nov (time not recorded, counted from noon), latest on time 19 Nov 11:16, 2.0 days late, 2.31 days ₱1,077
  (₱946 late + ₱131 supplier).
- The days are the previous fix's. The pesos rose with the pace (₱453 a day, then ₱466) after the sales on the evening of
  29 Nov and at 00:11 on 30 Nov.

### Page (index.html; `../fix-work/fix2r2/patch_page.py` from `pre-fix2r2/index.html`, 32 edits)

| # | Problem | What changed |
|---|---|---|
| 1 | Replays use today's records | SQL header comment and the ops and gaps descriptions: "Edits and removals are not kept, so a replay uses records as they are now", with what that means |
| 2 | "1 sales", "1 Not paid yet sales" | The word next to each drawn count follows the number as shown: sale(s), day(s), piece(s) ("1.0 piece"), pt(s); also the late line's day(s) and the earlier period's days in the period line. Live now: "₱340 is owed by 1 sale older than 11 days." |
| 3 | Days late counted from the money, said elsewhere | When `money_enough_at` is later than `latest_on_time` (and the late reason and days late are both an hour or more), Ordered late ends "…so it went in 1.1 days late, counted from when the money was there (Fri 20 Nov 10:00)." Waiting for money then only says the order couldn't have been paid. Otherwise as before |
| 4 | Rule B wording | "…the batch whose stock ended it. When no batch has ended it yet (the shelf is still empty, or a void or a count put a piece back and no batch has come since), it is the earliest batch on the way." The gaps description says the same |
| 5 | A stretch joined across a void or a count | The head reads "Empty on and off since …" or "Empty on and off from … to …" when its empty days fall short of its span in the period by about an hour or more. An open stretch's span runs to the moment the rows came in (the page's clock, set in `dash.onData`) |
| 6 | Overdue at noon on the due day | For an order whose time isn't recorded, overdue only once the due day has passed. On the due day: "Batch 3 is due about today (Sat 28 Nov); if it comes now, …" once past noon (the expected arrival is the run's moment), and "…; if it comes today, …" before (cost to noon) |
| 7 | Paired sections pulled apart at desk width | `.cf-sec { align-content: start }`: at 1100 px the Customers and Cash titles now both sit at y 4289 (they were at 4320 and 4272) |
| 8 | Lede `1` against title `1.0` | The lede's shelf average uses one decimal, as the title: "4.5 of its usual 11" |
| 9 | "₱ 6,850" | The peso sign is inside the bold amount: "Usual: ₱8,230" |
| 10 | owed gave no row | SQL above. The page shows "Nothing is owed…" and 7 / 7 / 30 days, with no dashes |
| 11 | Daily bars counted flavours out at any time | SQL above. The legend reads "Flavours on the shelf, on average" and the tooltip "2.4 of 11 flavours on the shelf on average". A caption sentence and the aria label say the same |
| 12 | Payment moments inside the Supplier definition | "1. Supplier slower than usual" keeps the order-time sentences, and its paid-ahead sentence now ends "…counts from the payment, if that came after the order". A new definition, "When a supplier payment counts", gives rule A's four steps and ends "A payment that counts before the batch came is paid ahead." "4. Ordered late" now reads "for an order paid ahead after it was placed" |
| 13 | BUILD-NOTES lines 24 and 402 | Marked superseded, as are line 239, line 497 and two bullets of the previous page notes |

- **Renders.** `harness/run.js` on the new rows: 0 errors, no sideways scroll, no "—" at 390 light, 1100 light and 390 dark.
  78 variants were built by `fix2r2/build_r2.py`: 24 from recheck 2 with their own clocks, 45 from the previous fix with
  clocks derived from their rows, and 9 new ones for these changes. Each was rendered at 390 light, 390 dark and 1100
  light by `fix2r2/harness/render.js` (recheck 2's renderer, with the clock fixed per variant): 0 errors, `scrollWidth`
  390 / 1100, and nothing outside its box, cut off or sticking out of its card.
- **Text checks.** `fix2r2/harness/check.py` checks every marked number against its cell, and the page text against
  bans (recheck 2's list plus "1 pts", "1.0 pieces", a gap after ₱ and "11 of 11 flavours on the shelf"). Its only hits
  are the known false positive: "5.1 pieces" and "0.1 pieces" match the `\b1 pieces` pattern.
- **Texts read:** every word at 1 (`syn3_ones`); the owed guess row; the late sentence counted from the money; the
  on-and-off head, with a stretch clipped by the period start not flagged; and the due-day states before noon, at noon,
  in the evening, the next day and the day before.

### Store and preview rows

- `queries.json`: `ops` and `gaps` equal the SQL files. `owed` and `daily` are new; `money`, `flavours` and `lines` are
  unchanged.
- `store/dataset-*.json`: the 7 queries equal `queries.json`. New descriptions for ops (the edits and removals clause,
  and paid ahead "if that came after the order"), gaps (the clause, the rule B wording, and that a stretch can span more
  time than its days), daily (the clock average) and owed (always one row). `store/index.json` is regenerated from
  `index.html`. The 8 filled-in copies `ops.v4.*.sql` and `gaps.v1.*.sql` are regenerated. Each file keeps its JSON
  style.
- (Superseded by "Round 3 integration (30 Nov)" below: the live answer of 30 Nov 11:15:03.) `harness/rows.json`: all seven datasets come from call C (30 Nov 04:28:52.816 Manila, month 0).
  `harness/shot-390-light.png`, `shot-390-dark.png` and `shot-1100-light.png` are regenerated.

### Left open (after recheck 2)

- **The app RPC:** compute net and landed cost from sales created up to the moment, or give `finance_report` an as-of
  argument (rule C). Not built.
- **The page's clock.** "Empty on and off" for an open stretch, and the overdue checks, use the moment the rows came in,
  because the rows carry no run moment. A `run_at` (or `span_days`) field in gaps would make both exact, in replays too.
- **daily and owed are not as of now().** Their sales and balances are today's, as before, so a replayed daily chart or
  owed tile isn't exact. The shelf part of daily is as of now().
- **"0.0 of its usual N".** The lede now uses one decimal, as the title does, so a period with nothing on the shelf all the
  time reads "0.0 of its usual 11".

## Fixes in round 3 (30 Nov): page

The page side of the main session's decisions of 30 Nov (D1 to D8) and the page findings of recheck 2. Only
`index.html` changed. The SQL agent's section covers ops, gaps and the store descriptions.

- **Files.** `index.html` is made by `../fix-work/fix3-page/patch_page.py` from `pre-fix3/index.html` (the round 2 page,
  md5 142f09c3), 59 exact edits, each matching once. Work, variants and renders are in `../fix-work/fix3-page/`.
  The page is md5 2630194c (was 142f09c3). `fix3-page/index.json` is the store copy of the new page (`{"text": …}`, as `update_store.py` writes it); `store/` was
  not touched.
- **New fields (D6).** The page reads `gaps.run_at`, `gaps.due_at` and `gaps.counted_from_time_known` when a row has
  them, and `ops.run_at` when the gaps rows have no `run_at`. Without them (older rows) it works as before: the page's
  clock and the due moment worked out from the rows. `ops.now_due_at` and `ops.now_counted_from_time_known` are not
  shown: the page draws the open stretch from its gaps row, as before.

| # | Problem | What changed |
|---|---|---|
| a | The period before had trading days but no sales: the bridge drew 0s and the title said "mostly from lower expenses (+₱0)"; the lede said "nothing earlier to compare" while the period line said "compared with October" | One test, `cmpOf`, for the lede, the period line, the tiles and the profit section: no trading days before (the shop's first period), trading days but nothing sold (`prev_pcs` 0 or `bridge_volume` null), sales but no profit before (`profit_change_pct` null), or a change. Nothing sold: the bridge is hidden; the title reads "Net profit was ₱300 on ₱600 of sales: 50.0% of each peso was left after the cost of the stock. Nothing sold in October, so there is no profit to compare with."; the lede "Net profit was ₱300 over 30 days of trading; nothing sold in October to compare it with."; the period line "· nothing sold in October (1 Oct to 31 Oct, 7 days of trading)"; the money tiles "Nothing sold in October". A loss before: the lede reads "Net profit was ₱8,851, or ₱295 a day, against -₱100 a day in October." and the profit tile "Against -₱100 a day in October" (before, the lede said there was nothing earlier to compare with) |
| b | "Never empty" keyed on pesos: a one-minute stretch listed while the tiles said never empty; profit a piece below 0 gave "about -₱1,598" | One test, `emptyLevel`, for the tiles, the facts, the shelf title, the lede, the opportunity box, the next moves and the list: a gaps row that rounds to 0 days and ₱0 is left out; "none" when no row shows and the reasons' days add up to 0; "about an hour or less" under 0.05 day; else the days. Profit a piece 0 or less (`atCost`): lost profit shows ₱0 ("pieces sold at or below cost"), the lede says "The shelf had nothing to sell for 6.9 days, but pieces sold at or below cost, so the empty shelf cost no profit.", the box's peso lines give way to "Pieces sold at or below their landed cost over the last 90 days (-₱350 of profit a piece), so an empty shelf cost no profit.", the stretches give their days only, and no figure below ₱0 is shown as lost |
| c | End-of-day payment moments shown as times ("paid ahead on Sat 28 Nov 23:59", "comes about Sat 5 Dec 23:59"); overdue, due today and the on-and-off span judged by the page's clock | `counted_from_time_known` false: "paid ahead on Sat 28 Nov (its time isn't recorded)", and the expected arrival as its day only. With `due_at` and `run_at`: overdue when the run is past the due moment (its day, for a day-only order); due today on the due day ("if it comes now" once past it, else "if it comes today"); "due Fri 27 Nov 10:00" when the time is known; the on-and-off span of an open stretch runs to `run_at` |
| d | "Counted from when the money was there" for a 55-minute gap | Only when `money_enough_at` is at least 0.05 day (72 minutes, the threshold for a reason to be shown) after `latest_on_time`; else the money sentence stays where it was ("The money for it was there from Thu 19 Nov 12:11.") |
| e | "₱2,070, ₱2,056 of it from ordering late" left ₱14 unexplained | A part too small to name is "the rest": "₱2,070, ₱2,056 of it from ordering late and the rest waiting for money." "All of it" when one part is the only one |
| f | Definitions | The void/count sentence as the SQL ("…joins the empty spells before and after it into one stretch if the shelf empties again before the next batch; if the shelf stays stocked, the stretch ends there."); rule B per D2 ("When no batch ended it (the shelf is still empty, or a void or a count ended it), it is the batch ordered first among those on the way when the stretch ended, or now while the shelf is still empty. A batch ordered later is never its batch, and with nothing on the way the stretch has no batch."); payment moment step 0 per D1 ("A payment dated the order day and saved with the order (paid in the order form) counts at the order, even if the batch comes that same day."); Waiting for money per D3 ("What the owners or an investor paid towards the batch doesn't come from the fund, so it isn't needed from it."); "3. No order day" and the opportunity line say "the stretch's batch" / "the batch of those days", not "the batch that ended" |
| g | One-day running period | "Mon 30 Nov 2026 (so far; the week ends Sun 6 Dec) · compared with last week (…)", and the lede has no ", or ₱X a day" when the period has one day |
| h | Flavour out under an hour showed "—"; tiny samples crowned | "under an hour out" in the "A day" column (muted, one line), no bar, and a hint line under the table. Titles (D8): a leader only among flavours and lines with at least 3 flavour-days on the shelf (`RANK_MIN`); else "No flavour was on the shelf for 3 days or more in this period, too few to rank them." Live now: "BLXCK Signature 88000 earned ₱385 a day for each flavour on the shelf, against ₱101 for Black TEO…" (Device, 1.4 flavour-days, is no longer named) |
| i | Dark-mode chart colours | The real runtime palette, read from the Data type's own files (`artifact-type/app.js`, `app.css`, via the Artifact tool on the scorecard): `dash.colors` is `var(--cds-chart-categorical-1…8)`; light 1 blue #2a78d6, 2 orange #eb6834, 3 aqua #1baf7a, 4 yellow #eda100; dark #3987e5, #d95926, #199e70, #c98500. The pieces bars (colour 1, blue) and shelf bars (colour 2, orange) were already different hues there (the harness stand-in had three blues); the shelf bars and their swatch lose the 0.55 opacity, so the orange is full in both themes. `seriesColor(i)` goes past the end of `dash.colors` with the next chart token, so 4 (or more) lines get distinct colours |
| + | Negative amounts read "₱−700", "−175.0%" | Numbers use a plain minus (`d3.formatLocale` with `minus: '-'`), and the peso sign is inside the drawn amount where it can be below 0 (gross profit, profit a day, cash, spare cash): "-₱700" |

- **D7** (undo / date edits): no page change; recorded for the planning-engine design by the main session.

- **Tests** (`../fix-work/fix3-page/`).
  - `build_v.py` makes 129 variants: the 78 of round 2 (`fix2r2/variants`: `rr_`, `f2_`, `syn3_`), the 29 of recheck 2
    (`recheck2-page/v3`, as `rc2_`), all old rows without the new fields, and 22 new `fx3_` rows. The new rows add the D6
    fields by hand to existing rows (live month 0 and quarter 0, the one-day week, paid ahead by an end-of-day payment and
    by a timed one, due today, run_at against a page clock a day out, overdue with a known time, not yet due, on and off
    while open, a 55-minute money gap, the rest of a projection, nothing sold before (month and an earlier week), a loss
    before, a one-minute stretch, profit a piece -₱350 closed and open, profit a piece ₱0, a flavour out under an hour,
    and no item with 3 flavour-days).
  - `harness/render.js` (recheck 2's renderer with the real palette, the tokens per theme, and the bar and swatch colours
    reported) at 390 light, 390 dark and 1100 light, in 4 parallel shards (`par_render.py`): 0 console errors, no
    sideways scroll, nothing outside, cut off or sticking out, no SVG text outside its chart, no dash placeholders, in all
    129 × 3 views. In every view the shelf and pieces bars and their swatches are two different colours at full opacity,
    and each product line has its own colour.
  - `harness/check.py` (round 2's, plus bans for "a day a day", a negative "about -₱", U+2212 and two false positives
    fixed): 0 problems; 11,600 marked numbers equal their cells. "23:59" shows only in the three old rows without
    `counted_from_time_known` (the fallback, as before).
  - `textdiff.py` compares each old variant's page text with round 2's renders: the only changes are the intended ones
    (definitions; the D8 titles, live now "BLXCK Signature 88000 earned ₱385…"; "under an hour out"; the money gap;
    "and the rest"; nothing sold before; the one-day week; the one-minute stretch; the synthetic lost-profit-0 row now
    says the shelf was empty 5.4 days, as its days do).
  - Texts read for every `fx3_` variant; section shots of the flavour table, the profit section and the opportunity box.

### Left open (after round 3, page)

- `store/index.json` is not updated here: `fix3-page/index.json` is the copy to drop in when the store is published.
- `ops.now_due_at` and `ops.now_counted_from_time_known` are not shown: the page draws an open stretch from its gaps row.
- A stretch's days and the period's empty days are rounded on their own: 6.85 days reads "6.8" in the list and the
  period's 6.852 reads "6.9" (as before).
- In a one-day period the tiles still give "₱690 a day" beside the total.
- The line table's colour key still sits above a long one-word line name at 390 px ("TRANSPARENT V2 PODS"), as before.
- D7 (dates after "Put back on the way" or a date edit) is an app item for the planning engine, not a page change.

## Fixes in round 3 (30 Nov): SQL

The SQL side of the main session's decisions of 30 Nov (D1 to D6; D7 is recorded below, D8 is the page's). Nothing was
committed, pushed or published. The live query was read-only, inside `begin … rollback`, as the owner. Backups of every
file touched: `pre-fix3/` (`ops.v4.sql`, `gaps.v1.sql`, `queries.json`, `store/dataset-{ops,gaps}.json`, `filled/`).
Step log: `FIX3-SQL-PROGRESS.md`. Work files: `../fix-work/fix3/`.

### SQL (ops.v4.sql and gaps.v1.sql; every CTE both files have is the same text)

`../fix-work/fix3/apply_fix3.py` makes both files from the pre-fix3 copies (each edit matches once). md5: ops.v4
`d3caa501`, gaps.v1 `a2f0724b`.

| # | Decision | Where |
|---|---|---|
| D1 | Payment step 0, before steps 1 to 4: dated the batch's order day and entered with the order (`y.created_at = b.created_at`, as `order_batch` saves both in one transaction) counts at the order moment O, even when the batch arrives that day | New CTE `pm`: each payment entered by now with its step (0 to 4), its moment and `known`. `pe` = `pm` where the moment is by now |
| D2 | The group's batch: the batch whose restock is at the group's end (`br.at = g_e`); else the earliest by order moment of the batches on the way at the group's end (`o_at <= g_e`, not arrived by then; an open group ends at now); else none | `gr1`. It replaces "the first batch restock after the group's end once one has come" for void- or count-ended groups |
| D3 | Company due = full cost − every owner or investment payment entered by now, whatever its moment | `bt.company_due` sums `pm` (entered), not `pe` (paid by now). `pe` still drives the fund, paid ahead and `ow` |
| D4 | Profit a piece = Finance's gross profit ÷ the pieces of the same business days (completed, or voided after now; `business_date` from greatest(e − 89, first_day) to e) | `gpp`. Header comment: rule C now reads "days exact at any moment; pesos exact at the real now and consistent in a replay (they include the whole business day's sales)" |
| D5 | On the way, the order lines a batch has now, for a batch entered by now (`b.created_at <= now()`), not lines filtered by their own entry time | `bo` (undo_batch_arrival re-enters the lines with the restock time) |
| D6 | `ops.run_at`, `gaps.run_at` (now(), `YYYY-MM-DD"T"HH24:MI` Manila); `gaps.due_at`, `ops.now_due_at` (O_eff + L, not capped); `gaps.counted_from_time_known`, `ops.now_counted_from_time_known` | `mx.due_at`; `bt.ahead_known` = the `known` flag of the first payment ahead (true when it counts from its entry or the arrival; false at the end of its day, or at noon of an order day); null without `counted_from` |

- `due_at` is null exactly when O_eff is: no batch, or a batch with no order day and no payment ahead. A batch with no order
  day that was paid ahead gets O_eff = the first payment ahead (as before), so it has a `due_at` too, the same moment the
  expected arrival is built from (`expected_arrival` = the later of `due_at` and now). The decision's "null without a
  batch or order day" reads this way so the page never has an expected arrival without its due moment.
- `counted_from_time_known` "from O under the noon rule" can't happen: `counted_from` is set only when the first payment
  ahead is later than O, so it never comes from O. The `known` flag handles it anyway (steps 0 and 2 carry O's flag).
- The joining rule in the comments and descriptions was checked against `eg`: two empty stretches are one group unless a
  batch restock falls between the end of one and the start of the next. So a void or a count that puts a piece back joins
  the spells before and after it only if the shelf empties again before the next batch restock; if the batch comes first,
  the stretch ends at the void or count.

### Tests (local `esc_audit`)

| Check | Result |
|---|---|
| `../fix-work/fix3/harness_v4d.py` (39: harness_v4c's 31, RB-1..3, D1-SD, D3-a, D3-b, D5-a, D5-b) | new SQL 39 of 39 (`hv4d_run2.txt`); the previous SQL 34 of 39, judged on the fields it has: fails RB-2, RB-3, D1-SD, D3-a, D5-b |
| `harness_v4.py` (18 cases) | 18 of 18, output byte for byte the earlier rounds' (md5 47630875) |
| `../fix-work/fix3/replay_fix3.py` (rawE, 35 runs at 24 moments) | 105 checks, 0 failing: days equal on all rows and on the as-of copy in all 35; oracle == SQL on every field on both copies |

- No expectation of the 31 earlier cases changed: none of them has a payment entered with its order and dated an arrival
  day that is also the order day, a void- or count-ended group, an owner payment that counts after the run, or an undo.
  The oracle's profit a piece now divides by the business-day pieces (D4); in every case these equal the clock pieces.
- Every case also checks the D6 fields: `run_at` = the run's moment in ops and in every gaps row;
  `counted_from_time_known` null exactly when `counted_from` is; `expected_arrival` = the later of `run_at` and `due_at`;
  the ops `now_` copies equal the open row; hand values of `due_at` and `counted_from_time_known` for E1, E3, E10, N4, P-a′,
  P-b, P-c, the 9 earlier RPC flows and all the new cases (true for E10: paid ahead, entered on its day; false for E3,
  P-b, AF-4b and AF-4c: end of the day).
- Oracle: `../fix-work/fix3/oracle5.py` and `fields5.py` (oracle3 and fields3 with D1 to D6, written from the decisions).

| Case | What | New SQL (= oracle = hand) | Previous SQL |
|---|---|---|---|
| RB-1 | Count-ended group (11 → 12 Dec); Batch 2, ordered 6 Dec, on the way, arrives 15 Dec | Batch 2, late 1.0, 2.0 days late, due 13 Dec 00:00 | the same |
| RB-2 | Count-ended; nothing on the way; Batch 2 ordered 13 Dec, after the group | No batch, late 1.0, no days late | FAIL: Batch 2, 9.0 days late |
| RB-3 | Count-ended; Batch 2 (ordered 6 Dec) and Batch 3 (9 Dec) on the way; Batch 3 comes first | Batch 2, 2.0 days late | FAIL: Batch 3, 5 days late |
| D1-SD | `order_batch` today with a payment at order, then `arrive_batch` the same day (recheck2 F-D) | Step 0: paid ahead at the order; money 5.0, late 2.87, 9.9 days late, money enough 20 Nov 10:00, due 7 Dec 06:54 | FAIL: paid on pick-up, all 7.87 days ordered late, 14.9 days late |
| D3-a | On the way; the owners' P10,000 (entered with the order) re-dated to today by `update_batch_payment` (counts at the end of today) | Company due 0: late 5.96, supplier 1.95, 6.0 days late, due 28 Nov 09:00 | FAIL: money 5.96 (the owners' money tested against the fund) |
| D3-b | `order_batch` dated 21 Nov entered today, Arrived, then an investment payment dated the order day | Late 6.08, supplier 1.79, 6.1 days late, due 28 Nov 12:00 | the same (step 2 counts it at O, before now) |
| D5-a | Arrived, then "Put back on the way"; read now | Money 5.96, supplier 1.95 (P10,000 due on pick-up, fund P9,000) | the same |
| D5-b | The same rows replayed at 29 Nov 12:00, before the lines' new entry time | Money 5.96, supplier 1.13 | FAIL: cost = fees only, late 5.96 |

- **Replay (pesos).** 26 of the 35 runs are byte for byte equal on all rows and on the as-of copy, pesos included. The 9
  with sales later the same business day still differ on pesos only: profit a piece on all rows takes the whole business
  day (both sides now), the as-of copy only the sales up to the moment. The gap is now small: 29 Nov 08:00 quarter
  ₱159.61 against ₱159.45 (it was ₱215.5 against ₱159 before D4); 10 Nov 02:00 ₱155.16 against ₱152.03; 29 Nov 12:10
  ₱159.61 against ₱159.70. So the pesos are consistent in a replay, as D4 says, but equal to the as-of copy only when
  nothing was sold later that day.
- **Voided after now.** Between a sale and its void (sale 22 Nov 07:54, voided 25 Nov 07:05; replays 23 Nov 20:00 and 24
  Nov 12:00) the pieces keep the sale (D4: voided after now) but Finance's gross profit leaves it out, because
  `finance_report` reads today's status: ₱156.50 on all rows against ₱153.56 on the as-of copy (₱159.19 if the pieces
  also left it out). Days are equal.

### Live (read-only, as the owner)

- One statement (`../fix-work/fix3/mkcall_fix3.py` → `live/call.sql`, 42 KB) at **real now, 30 Nov 08:24:29.326584
  Manila** (4.2 s): the new ops.v4 and gaps.v1 in one `with` (ops' CTEs plus gaps' three; each output checked locally to
  equal its template run alone) and the published ops.v3, for month 0, week 0, quarter 0 and month 1; data checksums;
  the rows entered after recheck2's rawE; each supplier payment's step; the sales whose business day isn't their clock day.
- Data: 118 movements, 67 sales (one new since rawE: 08:14:05, 4 pieces, on credit), 3 supplier payments, nothing after
  now. Every sale's business day is its Manila clock day. Batches 1, 2 and 3: each payment is dated its arrival day (step
  1, at the arrival). Their `created_at` equals the batch's, but none is dated its order day, so step 0 never applies.
- **v3 regression:** ops.v3's 34 fields equal ops.v4's in all four periods, none missing.
- **Previous SQL:** compared locally on the same rows at the same moment (rawF = rawE + the live delta; the checksums equal
  live), which keeps the live statement to one copy of each template. The local md5 of the new ops and gaps json equals
  live in all four periods, so the rows and the SQL are the same; on those rows the previous ops.v4 and gaps.v1 equal the
  new ones on every field they have, in all four periods. The oracle equals the SQL in all four.
- **Timings:** ops and gaps together 269 ms (month 0), 236 (week 0), 255 (quarter 0), 229 (month 1); ops.v3 766 to 811 ms.
- **D4 live:** 87 pieces by business day = 87 by the clock (the 90 days to 30 Nov), profit a piece ₱159.354: no change.

**Month 0 at real now (30 Nov 08:24:29 Manila):** empty 5.4 days: ordered late 2.03 days ₱984, supplier 0.28 ₱137, no
order day 3.06 ₱1,483, waiting for money 0. Profit lost about ₱2,604, up to ₱14,920; ordering on time would have saved
₱984, up to ₱2,467; ₱485 a day (3.0 pieces a day × ₱159); ordering at sell-out ₱3,394; usual delivery 7.0 days, not a
guess; the shelf is not empty now. Stretches: 6 Nov 18:31 to 9 Nov 19:55, Batch 2, no order day, `due_at` null; 26 Nov
11:16 to 28 Nov 18:45, Batch 3, `due_at` 2026-11-28T12:00, `counted_from` and `counted_from_time_known` null; `run_at`
2026-11-30T08:24. The days are round 2's; the pesos rose with the pace after the 08:14 sale.

### Store and copies

- `../fix-work/fix3/update_store_fix3.py` (idempotent, from `pre-fix3/`): `queries.json` ops and gaps = the files (the
  other five unchanged, the same JSON style); `store/dataset-ops.json` and `dataset-gaps.json`: the new query and new
  descriptions (D1 to D6 in plain words; days late from the latest on-time moment, or from when the money was enough if
  later, to the order, or to the payment for an order paid ahead after it was placed; the usual delivery without today's
  value or a changelog; the joining rule; edits and removals not kept). `store/index.json` and `index.html` are the page
  agent's and were not touched.
- The 8 filled-in copies `ops.v4.*.sql` and `gaps.v1.*.sql` are regenerated.
- 29 stale copies moved to `pre-fix3/stale/`: the 26 Nov `daily.*`, `owed.*`, `money.*`, `ops.{full,month0,quarter1,week0}`,
  `*_tail.sql`, `period.sql`, `shelf.sql`, `run-*.sql` (each differs from every queries.json entry), the 27 Nov
  `ops.v3.month1/quarter0.sql`, and fix 1's `ops.v4.pre-fix.sql` and `gaps.v1.pre-fix.sql`. Kept: `ops.v3.sql` (the
  published v3, the regression reference), `flavours.*.sql` and `lines.month0.sql` (they equal queries.json).

### D7 (recorded, not built)

Undo and date edits change no rule: the scorecard follows the records. Recheck2 flows F-K and F-Q (and F-G3): after "Put
back on the way" and Arrived again later, or after the received or order day is edited, a pick-up or at-order payment
keeps the old day, so it reads as paid ahead. App item for the planning-engine design: when Arrived is tapped again after
"Put back on the way", or the received or order day is edited, offer to move company payments dated the old day to the
new day. SOP line: "If you paid on pick-up, check the payment's day after you change the batch's dates."

### Left open (after round 3, SQL)

- **Replay pesos** equal the as-of copy only when nothing was sold later that business day (above). Exact replay pesos
  still need `finance_report` with an as-of argument (the app RPC item).
- **Voided after now** in D4's pieces against Finance's current status (above): a replay between a sale and its void
  divides a gross profit without the sale by pieces with it. Counting only completed sales would match Finance there;
  at the real now both are the same.
- `due_at` for a batch with no order day but paid ahead is set (from the payment), as described above.

## Round 3 integration (30 Nov)

The SQL agent's ops.v4 and gaps.v1 (D1 to D6) and the page agent's page (a to i, D8) were run together, on rows the new SQL
itself produced. Work files: `../fix-work/fix3-int/`; progress log `FIX3-INT-PROGRESS.md`. Nothing was published,
committed or pushed. Every database call was read-only, as the owner, inside `begin … rollback`.

### Live (read-only, as the owner)

- **One statement** (`../fix-work/fix3-int/mkcall_int.py` → `live/call_int.sql`, 52 KB): every query of `queries.json`
  (money, ops, daily, flavours, owed, lines, gaps), each template once, for month 0, week 0, quarter 0 and month 1 (ops and
  gaps through fix 3's combined form). Per run and dataset it returns the md5 of the json text; month 0's seven texts come
  back whole; plus the data checksums and the rows entered after rawF. Tested locally first on rawF at 08:24:29: all 28
  md5s equal the templates run alone.
- **Real now, 30 Nov 11:15:03.640552 Manila**, 20.7 s in all. Data: 118 movements, 67 sales (the last at 08:14:05), 39
  sale payments, Batches 1 to 3 and their 3 supplier payments as before, nothing created after now, nothing new since
  rawF.
- **Transcription:** the seven month 0 texts were copied into `live/m0_texts.txt`. Each one's md5 equals live (7 of 7).
- **Local rows:** rawG = rawF plus product names, lines, balances and set-asides (recheck2-page's `ext`), at the live
  moment. Every template run alone gives the live md5 for all 28 (7 datasets × 4 periods). So the week 0, quarter 0 and
  month 1 rows used below are the live rows.
- **Oracle:** `check_oracle_live.py` (fix 3's check at this moment): oracle5 equals the SQL on every ops and gaps field in
  all four periods. The previous SQL (`pre-fix3/`) equals the new one on its 62 ops fields and every gaps field it has.
  Profit a piece is ₱159.354 (87 pieces by business day = 87 by the clock).
- **Buyer names:** a second read-only statement returned only md5s of the 47 names in sales and reservations. `store/`
  and `index.html` have 0 hits (every hit in `scorecard/` is in `harness/node_modules`). The hash file was deleted after
  the scan.

**Month 0 at real now (30 Nov 11:15:03 Manila; 1 to 30 Nov, 30 days):**

- Net sales ₱21,400, 63 pieces; net profit ₱9,475, ₱316 a day, 57% less a day than October; gross margin 47.7%. Cash
  ₱1,750; safe to distribute ₱0 (₱8,000 kept for the next order); ₱9,950 owed by 17 sales, ₱340 of it late (1 sale).
- Empty 5.4 days: ordered late 2.03 days ₱980, supplier 0.28 ₱136, no order day 3.06 ₱1,477, waiting for money 0.
- Profit lost about ₱2,593, up to ₱14,745. Ordering on time would have saved ₱980, up to ₱2,457. ₱483 a day (3.0 pieces
  a day × ₱159). Ordering at sell-out ₱3,380. Usual delivery 7.0 days, not a guess. Full shelf 11; on average 4.5
  flavours on the shelf (41%, 72% in October). The shelf is not empty now.
- Stretches: 6 Nov 18:31 to 9 Nov 19:55, Batch 2, no order day, 3.06 days ₱1,477, `due_at` null. 26 Nov 11:16 to 28 Nov
  18:45, Batch 3, ordered 21 Nov (time not recorded, counted from noon), latest on time 19 Nov 11:16, 2.0 days late, 2.31
  days ₱1,116 (₱980 late + ₱136 supplier), `due_at` 2026-11-28T12:00, `counted_from` and `counted_from_time_known` null.
  `run_at` 2026-11-30T11:15.
- The days are the SQL agent's at 08:24. The pesos fell slightly (₱485 → ₱483 a day) because no sale came between 08:14
  and 11:15 while the shelf was stocked, so the usual pace dropped.

### Rows and renders

- `harness/rows.json` = the live month 0 answer (md5 90ec5029). The round 2 rows and screenshots are kept in
  `pre-fix3/harness/`.
- **Variants** (`../fix-work/fix3-int/build_int_variants.py` → `variants/`, 137): the page agent's 129 as they are, plus
  8 made by the new SQL: `int_live_m0/w0/q0/m1` (live, above) and the 27 Nov 12:04:45 replay for month 0 and week 0, on
  all rows (`int_b3way_*`) and on the as-of copy (`int_b3way_asof_*`).
- `harness/run.js` on the live rows: 0 errors, no sideways scroll, no "—" at 390 light, 390 dark and 1100 light.
  `text.js` runs. The screenshots were regenerated and looked at in all three views.
- **All 137 variants × 3 views** (`par_render_int.py`, the page agent's renderer with the real palette and each variant's
  clock): 0 errors, `scrollWidth` 390 / 1100, nothing outside its box, cut off or sticking out, no SVG text outside, no
  "—". Every view has 2 distinct bar fills at opacity 1, and the line swatches are distinct. `check.py`: 12,297 marked
  numbers equal their cells; 0 problems. Notes only: "23:59" in the 3 old rows that lack `counted_from_time_known` (the
  fallback), and "under an hour out" in `fx3_flav_under_d6` and the two 27 Nov week replays (Black TEO Blue Freeze, out
  for minutes that week).
- **Texts read** for the 8 new variants. Live month 0 is as above, with the D8 title "BLXCK Signature 88000 earned ₱366 a
  day for each flavour on the shelf, against ₱101 for Black TEO" (Device has 1.6 flavour-days). Live week 0 is the
  one-day week: "Mon 30 Nov 2026 (so far; the week ends Sun 6 Dec)", the lede without ", or ₱X a day", and the D8 plain
  flavour title. Quarter 0 and month 1 say "nothing earlier to compare it with yet". The 27 Nov replay reads "Empty since
  Thu 26 Nov 11:16: 1.0 day so far, about ₱366 … If Batch 3 comes about Sat 28 Nov, this empty stretch will have cost
  about ₱719, all of it from ordering late". That is the day-only due day from `due_at` 28 Nov 12:00 (the noon rule) and
  `run_at`. At that moment ops and gaps on all rows equal the as-of copy byte for byte. Money and owed do not: owed reads
  today's ₱9,950 against ₱2,080 on the as-of copy (the known item: owed and money are not as of now()).
- **Field names:** the page reads 98 snake_case fields. Every one exists in the new SQL's output. It uses `run_at`,
  `due_at` and `counted_from_time_known`, but not `ops.now_due_at` or `ops.now_counted_from_time_known` (the open stretch
  is drawn from its gaps row).

### Integration fixes

1. `harness/run.js` and `harness/text.js`: the stand-in palette (three blues on `--c0..2`) is replaced by the dashboard's
   real chart tokens `--cds-chart-categorical-1..8` per theme, the values in the page agent's renderer. The page and its
   screenshots now show orange shelf bars against blue pieces bars, and four distinct line colours, as the published
   runtime does. Old copies are in `pre-fix3/harness/`.
2. `store/index.json` regenerated from `index.html` (`{"text": page}`, ensure_ascii false; md5 9f5469f0, the same bytes as
   the page agent's `fix3-page/index.json`).

No page or SQL change was needed: names, formats (`YYYY-MM-DDTHH24:MI` text, booleans, nulls) and the fallbacks for rows
without the D6 fields matched.

### Store checks

- The 7 `store/dataset-*.json` queries equal `queries.json` (7 of 7). `ops` and `gaps` equal `ops.v4.sql` and
  `gaps.v1.sql`, and the 12 filled-in copies (`ops.v4.*`, `gaps.v1.*`, `flavours.{month0,week0,quarter1}`, `lines.month0`)
  equal their templates. `store/index.json` text equals `index.html`.
- No buyer names (above), emails or keys in `store/` or `index.html`. Each dataset's source args name the project id
  only.

### Left open (after the integration)

- From the SQL agent: replay pesos are consistent but not equal to an as-of copy when there were later same-day sales
  (needs `finance_report` with an as-of argument); the "voided after now" clause in D4's pieces; `due_at` set for a batch
  with no order day that was paid ahead.
- From the page agent: "₱X a day" tiles in a one-day period; the double rounding (a stretch 6.8, the period 6.9); the
  line-table colour key above "TRANSPARENT V2 PODS" at 390 px; "Order before the shelf runs out" now shows for any
  empty time.
- Money, owed and daily are not as of now(), so a replay shows today's balances (above).
- D7 is recorded above for the planning-engine design, not built.
- The repo copy `analysis/scorecard` is not synced; the main session publishes, commits and pushes.

## Fix 3, round 2 (30 Nov): the round 3 recheck's items

The recheck's eleven items, none a rule change. Work files: `../fix-work/fix3r2/`; progress log `FIX3-R2-PROGRESS.md`;
backups of everything changed in `pre-fix3r2/`. Nothing was published, committed or pushed. The one database call was
read-only, as the owner, inside `begin … rollback`.

### SQL

| Item | Change |
|---|---|
| Lines rate on a few minutes of shelf time | `lines` final select: `net_per_flavour_day` and `pcs_per_flavour_day` only `when shelf_days > 0.04` (about an hour), as `flavours` does; null below. Dataset description says so. (`apply_lines.py`) |
| A stretch ended by a count or void | New `gaps.ended_by`: `'batch'` (a restock of its batch at its end, the D2 case that keeps that batch), else the first movement that put a piece back at its end, by id: `'count'`, `'void'` or `'other'`; null while open. Field placed after `is_open`; description updated; the 4 filled copies refilled. (`apply_endedby.py`) |

`ops.v4.sql` is unchanged. Real-now values are unchanged except the new field (below).

**Tests.** `oracle5` (and `fields5`'s rows) give `ended_by` too, so every oracle comparison checks it. `harness_v4d.py`:
`ended_by` checked on every case (null exactly while open, one of the four words), hand values for RB-1..3 (`count`), E12
and E5 (`batch`), E1 (null); new case **EB-V** (as RB-1 with a voided sale instead of the count: `void`, Batch 2); new
case **D3-c** (an investment payment entered with the order, re-dated to today with `update_batch_payment`, batch on the
way: step 4, counted at the end of today, after the run). A payment dated after the day it is entered can't be added
(`batch_pay` refuses a day after today), so a re-date is the app's only path to a payment entered by the run but counted
after it. **D3-b checks the investment path only**: a step-2 payment counts at the order moment, which is before the run
once it is entered, so the previous SQL passes it too; D3-a (owner) and D3-c (investment) are the cases that tell D3 from
the old rule. Results:

- `harness_v4d.py`: new SQL **41 of 41**; previous SQL (pre-fix3) 35 of 41 (fails RB-2, RB-3, D1-SD, D3-a, D3-c, D5-b; EB-V
  passes, as the old rule also took Batch 2 there). Output `fix3r2/hv4d_full2.txt`.
- `harness_v4.py`: 18 of 18, output byte-identical to round 3 (md5 911087a1).
- Replay (`fix3r2/replay_fix3r2.py` = `replay_fix3.py` with `ended_by` in the compared gaps fields): 105 checks, 0 failing;
  the same 9 peso-only runs as round 3 (later sales the same business day, the known D4 point).

**Live (read-only, as the owner).** One statement (`fix3r2/live/call_r2.sql`: the integration's `mkcall_int.py` on the
round 2 SQL; every dataset of `queries.json` for month 0, week 0, quarter 0 and month 1, md5s, month 0 texts, checksums,
the delta pull). Tested locally first on rawG at 11:15:03 (28 md5 = the templates; 26 of 28 equal the integration's live
answer, the other two are m0/q0 gaps, which have the new field). Sent at **real now 30 Nov 14:49:35.350416 Manila**,
20.8 s. Nothing new since rawF (118 movements, 67 sales, the last at 08:14:05; after now 0). rawG at that moment gives
the live md5 for **all 28**; the round 3 SQL on the same rows equals the round 2 rows on all 28 (gaps without
`ended_by`; no line had under an hour of shelf time); `oracle5` equals ops and gaps in all four periods; profit a piece
₱159.354 (87 = 87 pieces). Month 0 at 14:49: net ₱21,400, profit ₱9,475; empty 5.4 days: late 2.03 ₱975, supplier
0.28 ₱135, no order day 3.06 ₱1,469; lost about ₱2,580, up to ₱14,529; ordering on time ₱975 to ₱2,444; ₱480 a day;
both stretches `ended_by` `batch`; lines Device ₱2,241, BLXCK Signature 88000 ₱338 (17.1 flavour-days), TRANSPARENT ₱128,
Black TEO ₱101. The pesos moved a little since 11:15 because no sale came while the shelf was stocked (the usual pace
fell). `harness/rows.json` = this month 0 answer (md5 bc6b8f55).

### Page (`fix3r2/patch_page_r2.py`, 40 edits; `index.html` md5 ff99977e, `store/index.json` be03b46d)

| Item | Change |
|---|---|
| Lines table | A line with no rate and under 0.05 day out shows "under an hour out" across the two rate columns (muted), and the hint line (now "the flavour, or every flavour of the line together") shows. The 390 px table fits its card (r3_count_onoff, light and dark). D8 already keeps such lines out of the title. |
| No sales this period | One test, `noSales` (pieces 0 or net 0). Gross margin tile: "No sales yet" ("No sales" for a past period), in body type, and its "after the cost of stock" line hidden. Price a piece: the value hidden, the small line "No sales yet; ₱342 before". Customers note: "No sales this period yet." The lede: "Nothing sold yet this week[, so net profit is -₱740 after expenses]." plus "Last week net profit was ₱446 a day." (or "Nothing sold last week either."). Profit title, when there is no change to explain (first period, or nothing sold before): "With nothing sold yet, net profit is ₱0[: the week's expenses]." With sales before, the bridge title stays ("Net profit fell ₱446 against last week's pace, mostly from selling fewer pieces a day"). |
| Collect the late money | Uses `late_total`. `owed.late_sales` already counts both late buckets in the SQL (`age > late_after`), so the count was right; the recheck's `hand_vlate_only_m0` had `late_sales` 0 by hand, which the SQL can't give with ₱340 very late (set to 1 in round 2's copy). r3_owedlate now reads "₱1,360 is owed by 3 sales older than 26 days", matching the tile. |
| One-day period tiles | With `money.days` 1 and the period holding today, the three "a day" lines read "Today so far"; a past one-day period shows none. The tree's pieces line drops "a day now" then. |
| Cash title | Names every flow that moved, in whole pesos, so they add up to the end: "Cash went from ₱2,240 to ₱1,750: ₱16,890 came in; ₱12,408 went to stock, ₱740 to expenses and ₱4,232 to payouts." Owners' money: "₱5,000 was put in by the owners"; other changes signed; nothing moved: "Cash stayed at ₱6,170: no cash came in or went out yet." Chart note now explains Owners in and Expenses. |
| Stretch ended by a count or void | With `ended_by` count / void / other: "A count put stock back then; Batch 3 hadn't come yet." ("A voided sale put stock back then", "Stock not from a batch came back then"; no batch: just the first part). Rows without the field say nothing. |
| Wording | "17 sales not paid yet"; "83% of this period's sales were sold on credit (rung up as Not paid yet)." (credit_pct is the share rung up as Not paid yet, paid since or not); "₱340 owed more than 11 days"; "31 points" ("1 point"); the line title "sold ₱366 a day for each flavour on the shelf … the faster line sells more from the same shelf space"; the "Why the shelf was empty" heading is hidden when no stretch shows (the line above already says the shelf was never empty). |
| Stock title | "Sales follow the shelf: this period, 5.1 pieces a day with a full shelf, 1.0 with a thin one." |
| Untimed payment ahead | days_late under 0.05 with the money there after the latest on-time moment: ", so it went in about an hour or less after the money was there". A supplier part whose clock starts at an end-of-day payment: "…on the usual 7-day delivery, counting its payment from the end of Sat 28 Nov, but it hadn't come yet." |
| Small text | One period-line form: "(so far; the month ends Thu 31 Dec)" for every running period. Shelf empty all period: "The shelf was empty all month so far." (lede) and "The shelf was empty all month so far: 5.4 days with nothing to sell." (stock title); the lede's empty-shelf sentence then doesn't repeat it. Line colours: by name (the lines of both tables in name order), not by the ranking, so a line keeps its colour whenever the period has the same lines; the flavour legend lists only the lines in its table. |

### Variants and renders

- `fix3r2/r3p_build_r2.py` (recheck 3's flows on the round 2 SQL, DB `esc_r3p2`) rebuilt the 30 r3_ variants (forms at the
  real clock, 13:52) and added **r3_void_closed** (the sale that emptied the shelf on 26 Nov voided today, Batch 3 on the
  way: `ended_by` void). `assemble_variants.py` added the integration's 137 and `hand_vlate_only_m0`; int_live_* replaced
  by the 14:49 live rows: **168 variants**.
- All 168 × 390 light, 390 dark, 1100 light (`fix3r2/par_render.py`): 0 errors, `scrollWidth` 390 / 1100, nothing outside,
  cut or sticking out, no SVG text outside, no "—". `check.py` (round 2 copy: the "nothing to sell for 0" ban no longer
  matches "0.6 days", which gave 4 false hits): 14,830 marked numbers equal their cells, 0 problems; notes only "under an
  hour out" (9) and "23:59" (3 old rows without `counted_from_time_known`).
- Text regression against the round 3 page (`fix3r2/textdiff_r2.py`, `textdiff_r2.txt`): only the changes above, plus
  numbers in the rebuilt r3_ and int_live variants. Texts read for the recheck's failing cases (r3_known_7dec_w0/m0,
  r3_known_8dec_m0, r3_ahead_eod_6dec_m0, r3_count_closed/onoff/void_closed, r3_tiny_now_w0, int_live_w0/m0/m1,
  hand_vlate_only_m0, r3_owedlate_25dec_m0, r3_oneflav_m0, r3_gpneg_w0, r3_gpzero_w0, r3_prevnosales_2dec_w0).
- `harness/run.js` on the live rows: 0 errors, no sideways scroll, no "—" in 3 views; screenshots regenerated
  (`harness/shot-*.png`); element shots in `../fix-work/fix3r2/el/`.

### Store checks

The 7 `store/dataset-*.json` queries equal `queries.json`; `ops` and `gaps` equal `ops.v4.sql` and `gaps.v1.sql`; the 12
filled copies equal their templates; `store/index.json` text equals `index.html`. No query reads customer names.

### Left open (after round 2)

- Unchanged from round 3: replay pesos are consistent but not equal to an as-of copy when there were later same-day
  sales; the "voided after now" clause in D4's pieces; `due_at` for a batch with no order day paid ahead; money, owed and
  daily are not as of now(); D7 (recorded, not built).
- Line colours are fixed by name among the period's lines: a period with fewer lines (month 1 has one) can still give a
  line another colour. A truly fixed colour per line needs every line listed whatever the period (a lines query change).
- The recheck's earlier page notes stay: the double rounding (a stretch 6.8, the period 6.9); the line-table colour key
  above "TRANSPARENT V2 PODS" at 390 px; "Order before the shelf runs out" for any empty time. "This period it averaged
  19.0" in a one-day period's next move is left as it is.
- The repo copy `analysis/scorecard` is not synced; the main session publishes, commits and pushes.
