# Per-batch restock: a minimum and a maximum for each batch (revised 1 Dec)

The owner asked: *"Let consultant have a maximum amount and minimum amount on per batch restock."*

**As of Tuesday 1 Dec 2026, 03:38 Manila**, on the live records. I read them as the owner, read-only, inside begin …
rollback.

- **Batch 4 was recorded at 03:18.** It is 30 BLXCK pods (3 of each of the 10 flavours) and 10 devices, ₱7,214
  (goods ₱6,950 + fees ₱264). It is on the way, due about Tue 8 Dec, and nothing is paid yet.
- Nothing else was entered after 30 Nov 19:37.
- This replaces the version of 30 Nov 20:39, when Batch 4 was not recorded yet. An independent check found that version
  out of date and asked for fixes. Every fix I agree with is in; see "What changed after the check".

Every number below comes from `analysis/batch-order-range.py`:

- `python3 analysis/batch-order-range.py` runs offline in about a second and writes `_metrics.json`.
- **It checks itself 953 ways, and all 953 agree:**
  - the records against Finance at 30 Nov 18:45 and 20:39, and 1 Dec 03:38;
  - the plan at 18:45, exactly: pace 3.045 / 1.088, need 84.40, cap ₱5,574.34, order 22 + 8 = ₱5,471.50, flavours;
  - the independent check's own figures at 20:39, 02:25 and 03:30: minimum, maximum and what the fund pays. The cap
    agrees within ₱25 and Batch 5's order-by within 15 minutes; Batch 4's pick-up odds agree too;
  - on 17 cases: the suggestion never above the maximum, nor above the money cap, and below the minimum exactly when
    the status is "short". Every peso total is pods × ₱165 + devices × ₱200 + ₱174 + ₱2.25 a piece. The odds in the
    two hint lines hold;
  - 8 hand-checkable test cases for the app's SQL function (`RANGE.md`).
- No Monte Carlo: the money odds and the sell-out odds are exact. No buyer names.

## Bottom line

1. **Batch 5, live now: order by Sat 5 Dec, between ₱4,795 (27 pieces: 24 pods, 3 devices) and ₱12,978 (73 pieces:
   56 pods, 17 devices). We suggest ₱5,701 (32 pieces: 27 pods, 5 devices).** Status: On track.
   - ₱5,701 is the most the fund pays on Batch 5's pick-up 4 times in 5. Batch 5 arrives about Sat 12 Dec, and the
     fund then has ₱5,816 4 times in 5, after paying Batch 4's ₱7,214 first.
   - Batch 4 will still be on the way when Batch 5 is ordered: two bills about four days apart.
   - The app as designed counts only today's shelf in that money. Counting Batch 4's own sales before Batch 5's
     pick-up too, the fund has ₱9,116 4 times in 5, and the suggestion is ₱9,054 (51 pieces: 41 pods, 10 devices).
     That is change D6 below.
2. **Batch 4 on its own pick-up (Sun 6 to Thu 10 Dec): the fund pays its ₱7,214 about 4 times in 5.**
   - The fund falls short of ₱7,214 about 1 time in 5 (20%). When it does, the gap is usually about ₱518.
   - Owner money: ₱42 covers it 4 times in 5, and ₱1,162 covers it 19 times in 20.
3. **Batch 4 was recorded below its minimum.**
   - At 03:18 its range was ₱8,148 (46: 38 pods, 8 devices) to ₱17,202 (97). The fund paid ₱7,109 (40: 33 pods,
     7 devices) 4 times in 5.
   - The order (30 pods + 10 devices, ₱7,214) followed the money, as the owner's rule says.
   - But 30 pods last about 4.6 days after they arrive. That is why Batch 5 is due on Sat 5 Dec, before Batch 4
     arrives.
4. **The rule, revised after the check:**
   - **Minimum = the bridge.** It is what keeps the shelf selling until a batch ordered a week later can arrive (or
     the delivery time, if that is longer). It counts the pod buyers who wait, with no spare. Even at the minimum, the
     pods sell out before that batch arrives about 1 time in 2 (53–57% in every case).
   - **Maximum = one batch's need, rounded up for pods and devices separately.** It is the sales until the next batch,
     plus the waiting buyers and a 95% spare, less what is left at arrival. It is never more than 30 days of sales. It
     is the same box the plan reports as its need. At the maximum, the pods last until the next batch at the usual
     rhythm 19 times in 20 (they sell out first 4–7% of the time).
   - **Suggested = what the fund pays on pick-up 4 times in 5, never above the maximum.** This is the owner's 30 Nov
     rule: size the batch, then cut it to what the fund pays.
   - **"Short" = the suggestion is below the minimum.** The card then gives two choices:
     - order the suggestion, and the next batch sooner (by the day it shows);
     - or order the minimum with owner money ready. The card gives that money as odds: what covers it 4 times in 5,
       and what covers it 19 times in 20.

**Decisions needed (owner):**

1. Approve the rule for the **Next batch** card (point 4).
2. Batch 4's pick-up: have owner money ready in case the fund is short. ₱1,162 covers the gap 19 times in 20 (₱42 covers
   it 4 times in 5). It counts as owner capital.
3. Set the inventory reserve again. Finance shows ₱0, because Batch 4's order used it up. Set it to Batch 5's
   suggestion, ₱5,701, and at least its minimum, ₱4,795.

## What changed after the check

| # | The check's finding | Verdict | What changed |
|---|---|---|---|
| 1 | Must fix: the live answer was out of date (Batch 4 recorded at 03:18) | Agree | Re-read at 03:38. Now: Batch 5's range, Batch 4's pick-up, and Batch 4's own range at its order moment. The Batch 4 choice and the pod-line question are gone: Batch 4 is BLXCK, 3 of each flavour |
| 2 | Must fix: "add up to ₱1,388" is not an upper bound | Agree | Owner money is given as odds. Minimum − P20 covers it 4 times in 5; minimum − P5 covers it 19 times in 20; plus how often any is needed. At 20:39 that read ₱1,388, ₱2,428 and about 5 times in 10 |
| 3 | Should fix: when short, the suggestion went above the money cap | Agree | The suggestion is what the fund pays in every status, the same as the plan's order. Below the minimum is "short", with two choices. One "order this" number. The check is now "below the minimum exactly when short" |
| 4 | Should fix: the maximum was 1–2 pieces above the need | Agree | The need is one box, rounded up per kind. The maximum is that box unless the 30-day guard or a floor says otherwise. 18:45: 62 + 23 = 85. Live: 56 + 17 = 73 |
| 5 | Should fix: the hint lines overstated the bounds | Agree | Both odds computed exactly. At the minimum, sold out before a batch a week later 53–57%. At the maximum, sold out before the next batch at the rhythm 4–7%. The words now say so |
| 6 | Should fix: SQL guards and contracts | Agree, all five | (a) round on numeric; (b) no fee floor when the margin can't pay it; (c) the next order-by never before this order; (d) no range before a first batch has a day on the shelf; (e) the odds at the minimum come from the money mixture M2 already has, so M1 needs no change. The supplier-minimum setting is left out of this build |
| 7 | Note: "a week" equals the delivery only while it is 7 days | Agree | gap = max(7 days, the delivery). At the minimum, the next batch is never due before this one arrives. The card says when two batches are on the way |
| 8 | Note: the shop orders in flavour sets | Partly | The range stays in pieces, because the supplier's terms are unknown. The card adds "about N of each flavour". Ask the supplier whether it sells single pieces |
| 9 | Note: the arithmetic holds | — | The check's figures are now regression checks in the script |
| 10 | Note: ₱136 vs ₱565 was partial; device empties don't show | Agree | The comparison is gone (Batch 4 is recorded). The card says "No devices on the shelf since Mon 30 Nov 08:14" |

Two things I found while re-running:

- **The plan as built treats device buyers as waiting when a batch is on the way.**
  - Its step 4 takes the device sales of the empty days before Batch 4 arrives off Batch 4's 10 devices. So it sees
    0 devices left at Batch 5's arrival.
  - Device buyers don't wait [A4]. With lost sales, about 5 are left.
  - So the plan as built counts 22 devices in Batch 5's need instead of 17 (about ₱1,000 more at the top of the range).
    Its order would be 22 pods + 9 devices (₱5,674) instead of 27 + 5 (₱5,701). Fix D1 in `RANGE.md`.
- **A batch ordered on its order-by day sells out before the next one arrives a little over half the time.**
  - The order-by day keeps no spare. Live: if Batch 6 is ordered on its order-by day, the pods sell out first 56% of
    the time, for about 1.2 days (₱612) a batch.
  - Ordering it 3.8 days earlier keeps a spare for the delivery: 9.5%, 0.11 days (₱53).
  - This is not part of the range, and it needs its own look. An earlier order means an earlier pick-up, with less
    money in by then.

## Situation, complication, resolution

- **Situation.** The owner plans one batch at a time: size it from what it sells before the next batch, then cut it
  to what the fund pays. The plan gives one number.
- **Complication.** One number hides two limits: what the shelf needs and what the fund pays.
  - Batch 4 followed the money and came in below its minimum, so Batch 5 is due before Batch 4 arrives.
  - The card showed none of this.
- **Resolution.** Show the range from the shelf's side and the suggestion from the money's side. A status and plain
  words say which limit binds and what to do.

## Issue tree

- **What should each per-batch restock be, in pesos and pieces, for pods and devices?**
  - **The minimum (shelf)** ★
    - Last until the next batch can be on the shelf → **the bridge to a batch max(7 days, the delivery) later (used)**
    - Fees: ₱174 an order spread over too few pieces → the fee floor (12 pieces; under the bridge)
    - The supplier's smallest order → unknown; not in this build
    - Sell only until the next order-by day → rejected: it builds in about a week empty
  - **The maximum (shelf)** ★
    - One batch's need at the steady pace, rounded up per kind → **used**
    - The need at the high-end pace → rejected (±50% on 3 batches)
    - 30 days of sales → kept as a guard
  - **Where the suggestion sits (money)** ★
    - The fund on pick-up, 4 times in 5 (P20) → **used**; P5 and P50 shown, not used
    - Owner money → how a short minimum gets paid, given as odds, not a bound
    - The inventory reserve → a payout guard, not money in the fund
  - **Cases:** the fund below the minimum; a batch on the way; devices against pods; floors and guards
- Left out on purpose (80/20): limits per flavour (step 7 splits any total); the January excise; price changes; the
  supplier's terms (open questions).

★ = prioritised.

## The bounds for Batch 5, and why the others are not the bound

Live inputs:

- Pace: 3.35 pods and 1.09 devices a day. Delivery 7 days (5–7–10). Rhythm 11.7 days. On the shelf: 9 pods, no
  devices.
- Batch 4 brings 30 pods and 10 devices about Tue 8 Dec.
- Batch 5 is ordered Sat 5 Dec (18:53 at today's pace) and arrives about Sat 12 Dec. At its arrival, no pod buyers
  are waiting, no pods are left and about 4.9 devices are left.

**Minimum candidates**

| Candidate | Rule (per kind) | Live | Verdict |
|---|---|---|---|
| **The bridge** | pace × max(7, delivery) + waiting − left; no spare | 23.5 pods + 2.7 devices → **24 + 3 = 27 pcs, ₱4,795** | **Used** [A1]. Its pods last 7.2 days after arrival |
| Fee floor | the smallest order whose fees are no more than 10% of the profit a piece: ₱174 ÷ (10% × ₱168.88 − ₱2.25) | 12 pcs | A floor under the bridge [A3]. It binds only for a slow line (pods at 0.3 a day: 14). At 5% it would be 29 |
| The supplier's smallest order | a setting | unknown | Not in this build. The rule is ready (added in the need's shape) |
| Sell until the next order-by day | pace × (R − delivery) + waiting − left | 16 + 1 = 17 pcs, ₱3,052 | **Rejected**: the next batch then arrives about 7 days after the shelf empties (₱3,462 at ₱495 an empty day) |

**Maximum candidates**

| Candidate | Rule (per kind) | Live | Verdict |
|---|---|---|---|
| **One batch's need** | pace × R + waiting + 1.645 × √((delivery + R) × pace × lump + pace² × spread²) − left, rounded up | 55.4 + 16.5 → **56 + 17 = 73 pcs, ₱12,978** | **Used.** Pods last 16.7 days |
| 30 days of sales | pace × 30 + waiting − left | 100.6 pods, 27.7 devices | A guard [A2]. It binds for a slow line (devices at 0.1 a day) |
| The need at the high-end pace | the need at the paces' 90% top (+50%) | 128 pcs, ₱22,562 | **Rejected.** Each batch is re-planned from its own sales; a fast pace brings the next order-by forward |
| Economic order size (a cross-check) | √(2 × 4.44 pieces a day × ₱174 ÷ (₱173 × 3% ÷ 30)) | 94 pcs | Up to about 94, bigger batches cost less a piece. **Only money argues for less than the maximum** |
| The fund on pick-up | P5 / **P20** / P50 | ₱4,703 / **₱5,816** / ₱6,846 → 26 / **32** / 38 pcs | **Not a bound: it places the suggestion** |
| Inventory reserve | the owners' set-aside | ₱0 (used up by Batch 4) | Not a bound: it stops payouts taking the next order's money. Set it inside the range |

**Why the need is never below the bridge:** need − bridge = pace × (R − gap) + spare. The rhythm is kept at 7 days or
more, so with a 7-day gap this is never negative. Only a floor can lift the minimum above the need. Then minimum =
maximum, and the card says to order less often.

## The status rule and the owner's words

| Status | When | Chip | The card says |
|---|---|---|---|
| `at_max` | the fund pays the whole maximum 4 times in 5 | green "On track" | "Order ₱Y (M pcs: p pods, d devices) for Batch n: a whole batch. The fund pays it on pick-up 4 times in 5." |
| `between` | the fund pays more than the minimum, less than the maximum | green "On track" | "Order ₱S (…) for Batch n: the most the fund pays on pick-up 4 times in 5. The range is ₱X (N pcs) to ₱Y (M pcs)." |
| `at_min` | the fund pays the minimum and not one piece more | amber "Watch" | "Order ₱X (…) for Batch n: the minimum, and all the fund pays on pick-up 4 times in 5. Collect what's owed before the next order." |
| `short` | the minimum costs more than the fund pays 4 times in 5 | red "Act now" | "The fund pays ₱S (…) on pick-up 4 times in 5. That is below the minimum, ₱X (N pcs). Choose one: order ₱S and order Batch n+1 by D; or order the minimum with owner money ready on pick-up: ₱T covers it 4 times in 5, ₱U 19 times in 20 (any is needed about k times in 10). Owner money counts as owner capital." |

Extra lines when they apply:

- "Batch n−1 is still on the way when Batch n is due: two bills close together (Risk → Money)."
- "No devices on the shelf since …"
- "The maximum is cut to 30 days of sales."
- A floor above the need: order less often.

Hint lines under the two numbers:

- **Minimum:** "Less than this is expected to run out before a batch ordered a week later arrives. Even at this amount
  it does about 1 time in 2."
- **Maximum:** "One batch plus its safety stock: it lasts until the next batch at the usual rhythm about 19 times in 20.
  More is stock for the batch after." The fund's figure goes beside it, so "maximum" is not read as money available.

**The live card (03:38):**

> Order ₱5,701 (32 pcs: 27 pods, 5 devices) for Batch 5: the most the fund pays on pick-up 4 times in 5. The range is
> ₱4,795 (27 pcs) to ₱12,978 (73 pcs).
> Batch 4 is still on the way when Batch 5 is due: two bills close together (Risk → Money).
> No devices on the shelf since Mon 30 Nov 08:14.

**What the card would have said at 03:18, for Batch 4:**

> The fund pays ₱7,109 (40 pcs: 33 pods, 7 devices) on pick-up 4 times in 5. That is below the minimum, ₱8,148
> (46 pcs). Choose one: order ₱7,109 and order Batch 5 by Sun 6 Dec; or order the minimum with owner money ready on
> pick-up: ₱975 covers it 4 times in 5, ₱2,096 19 times in 20 (any is needed about 4 times in 10).

## Live values

| | Range (minimum → maximum) | Fund on pick-up, 4 times in 5 | Status | Suggested | Owner money for the minimum (4 in 5 / 19 in 20 / any) | The next batch by |
|---|---|---|---|---|---|---|
| **Now: Batch 5** (order by Sat 5 Dec) | **₱4,795 (24 + 3 = 27) → ₱12,978 (56 + 17 = 73)** | ₱5,816 after Batch 4's ₱7,214 (P5 ₱4,703, P50 ₱6,846) | between | **₱5,701 (27 + 5 = 32)** | ₱0 / ₱92 / 7% | Batch 6 by Sun 13 Dec |
| Now, counting Batch 4's own sales (D6) | the same | ₱9,116 | between | ₱9,054 (41 + 10 = 51) | ₱0 / ₱0 / 0% | Batch 6 by Thu 17 Dec |
| Batch 4 at its order moment (03:18) | ₱8,148 (38 + 8 = 46) → ₱17,202 (74 + 23 = 97) | ₱7,172 | short | ₱7,109 (33 + 7 = 40); recorded 30 + 10 = ₱7,214 | ₱975 / ₱2,096 / 37% | Batch 5 by Sun 6 Dec (as recorded: Sat 5 Dec) |
| Golden test A (30 Nov 18:45) | ₱6,810 (30 + 8 = 38) → ₱15,195 (62 + 23 = 85) | ₱5,574 | short | ₱5,402 (24 + 6 = 30) | ₱1,235 / ₱2,335 / 48% | Batch 5 by Sat 5 Dec |
| Golden test B (18:47, Batch 4 as advised, 23 + 8) | ₱4,865 (22 + 5 = 27) → ₱12,379 (50 + 19 = 69) | ₱6,402 after ₱5,639 | between | ₱6,308 (27 + 8 = 35) | ₱0 / ₱0 / 2% | Batch 6 by Mon 14 Dec |
| 30 Nov 20:39 (the first version's moment) | ₱8,482 (40 + 8 = 48) → ₱17,537 (76 + 23 = 99) | ₱7,094 | short | ₱6,907 (33 + 6 = 39) | ₱1,388 / ₱2,428 / 48% | Batch 5 by Sat 5 Dec |

**Batch 4 on its own pick-up** (₱7,214, pick-up days Sun 6 to Thu 10 Dec, from the shelf's own sales):

- The fund then: P5 ₱6,052, P20 ₱7,172, P50 ₱8,812, mean ₱9,032. Short at ₱7,214: 20%.
- Owner money: ₱42 covers it 4 times in 5, ₱1,162 19 times in 20. When short: median ₱518, mean ₱715.

**So what:**

- Batch 5 is affordable inside its range: the fund pays 5 pieces above the minimum 4 times in 5. The minimum needs
  owner money only 7% of the time.
- The money risk this week is Batch 4's own pick-up (1 time in 5), not Batch 5.
- The two bills come about four days apart (Batch 4 about Tue 8 Dec, Batch 5 about Sat 12 Dec). The second is priced
  after the first.

## The cases

- **Fund below the minimum (`short`).** Today only in the stress cases; it was live for Batch 4. In order of
  preference:
  1. **Pay on pick-up.** The suggestion assumes it.
  2. **Owner money for the minimum**, as odds. At 03:18 for Batch 4: ₱975 covers it 4 times in 5, ₱2,096 19 times
     in 20. It is owner capital and is never paid back (owner decision).
  3. **Order what the fund pays, and the next batch sooner.** This is the default suggestion. It means two batches on
     the way.
  4. **Chase what buyers owe.** ₱9,610 is owed, ₱8,250 of it from 29–30 Nov.
- **A batch already on the way (live).**
  - The range is for the batch after it, ordered on its order-by day.
  - The waiting pod buyers are served by the batch on the way. Its devices count until they sell out (lost sales).
  - The money cap takes its bill off first.
  - The app as designed leaves out its own sales before the next pick-up (D6: ₱5,816 → ₱9,116 live).
- **Devices against pods.** Each kind has its own minimum and maximum, at its own pace.
  - Pods: 3.35 a day. Their buyers wait for the next batch.
  - Devices: 1.09 a day, bought once by new buyers who don't wait.
  - Below the minimum the suggestion keeps the minimum's shape, pods first. Above it, both kinds move towards their
    maximum.
  - Devices have been out since 30 Nov 08:14. Their pace stays at 1.09 while they are out, because lost sales are not
    counted as no demand.
- **The need below the minimum.** It can't happen from the shelf side while the rhythm is at least the gap. Only a
  floor can do it: a supplier minimum of 120 gives minimum = maximum = 120 (₱21,084).

**Stress cases** (Batch 5 live unless named; every status, floor and guard is tested):

| Case | Minimum | Suggested | Maximum | Cap | Status |
|---|---|---|---|---|---|
| Fund ₱0 now | 27, ₱4,795 | 12, ₱2,216 | 73, ₱12,978 | ₱2,366 | short |
| Fund set so the cap just pays the minimum | 27, ₱4,795 | 27, ₱4,795 | 73, ₱12,978 | ₱4,845 | at_min |
| Fund ₱10,000 now | 27, ₱4,795 | 69, ₱12,274 | 73, ₱12,978 | ₱12,366 | between |
| Fund ₱50,000 now | 27, ₱4,795 | 73, ₱12,978 | 73, ₱12,978 | ₱52,366 | at_max |
| Pods at 0.3 a day (the fee floor binds) | 14, ₱2,866 | 29, ₱5,759 | 30, ₱5,962 | ₱5,866 | between |
| Batch 4 at 03:18, devices at 0.1 a day (the 30-day guard binds) | 39, ₱6,732 | 41, ₱7,066 | 77, ₱13,157 | ₱7,172 | between |
| A supplier minimum of 120 (not in this build) | 120, ₱21,084 | 32, ₱5,736 | 120, ₱21,084 | ₱5,816 | short, floor over need |
| Devices stop selling (made up: the data can't produce it) | 24, ₱4,188 | 33, ₱5,693 | 56, ₱9,540 | ₱5,816 | between |
| 40 more pods on the shelf | 32, ₱5,806 | 78, ₱13,990 | 78, ₱13,990 | ₱20,276 | at_max |
| Batch 4 at 03:18, fund ₱0 / ₱50,000 | 46, ₱8,148 | 20, ₱3,624 / 97, ₱17,202 | 97, ₱17,202 | ₱3,722 / ₱53,722 | short / at_max |

## Sensitivity (Batch 5, live)

| Driver | Minimum | Suggested | Maximum | Cap | Status | Order by |
|---|---|---|---|---|---|---|
| Pods' pace 2.22 (Batches 1–2 only) | 24, ₱4,468 | 40, ₱7,354 | 61, ₱11,146 | ₱7,366 | between | Fri 11 Dec |
| Pods' pace 3.05 (the 18:45 value) | 26, ₱4,662 | 36, ₱6,440 | 69, ₱12,344 | ₱6,506 | between | Sun 6 Dec |
| **Pods' pace 3.35 (live)** | **27, ₱4,795** | **32, ₱5,701** | **73, ₱12,978** | **₱5,816** | **between** | **Sat 5 Dec** |
| Pods' pace 4.0 | 29, ₱5,059 | 23, ₱4,056 | 81, ₱14,246 | ₱4,165 | short | Thu 3 Dec |
| Gap 10 days instead of a week | 40, ₱7,074 | 32, ₱5,701 | 73, ₱12,978 | ₱5,816 | short | Sat 5 Dec |
| Delivery 5 days | 29, ₱5,199 | 32, ₱5,736 | 74, ₱13,216 | ₱5,816 | between | Mon 7 Dec |
| Delivery 10 days (the gap becomes 10) | 37, ₱6,467 | 33, ₱5,798 | 71, ₱12,539 | ₱5,816 | short | Wed 2 Dec |

A 5-day gap changes nothing: the gap can't be shorter than the 7-day delivery.

**So what:**

- **The pace sets both bounds and the order-by.** A faster pace raises the minimum and brings the order earlier, when
  less money is in (4.0 a day → short).
- **The delivery time moves the order-by, not the money.** The pick-up date stays about the same, so the cap does too.
  A longer delivery raises the minimum through the gap.
- **The "week" matters.** At 10 days the minimum rises 13 pieces (₱2,279) and the batch turns short.

## In the app

The build delta is `RANGE.md` (the build's scratchpad):

- the formulas for `batch_plan().range` from the plan's own inputs, as a pure SQL function `batch_range_at(p jsonb)`;
- the JSON shape;
- the card's words;
- 8 test cases with hand-checkable values;
- the Help and SOP 14 lines;
- the live values.

Six changes go with it in M2:

- **D1:** devices at arrival with lost sales.
- **D2:** the need as one rounded box.
- **D3:** compose along the range's path, so the plan's order = the suggestion.
- **D4:** the next order-by never before this order.
- **D5:** count the pick-up from the planned order also when nothing is on the way.
- **D6 (optional, M1):** the batch on the way's own sales.

## Recommendations (ranked by pesos × feasibility)

| # | What | Pesos | Owner | When | First step | KPI |
|---|---|---|---|---|---|---|
| 1 | **Batch 4's pick-up: owner money ready; ₱1,162 covers the gap 19 times in 20** | The fund is short 1 time in 5 (usually about ₱518). The money avoids a wait at ₱495 an empty day | Owner | By Sun 6 Dec | Decide who brings it | Batch 4 paid on pick-up |
| 2 | **Build `range` into `batch_plan()` with D1–D5** and the card's words | Batch 5 as 27 pods + 5 devices (₱5,701), against 22 + 9 (₱5,674) as built: 5 more pods where buyers wait. 5 fewer devices at the top of the range (about ₱1,000). Every short batch shows its owner-money odds | Lead engineer | This build | `RANGE.md` | Every recorded order inside the range, or knowingly short |
| 3 | **Order Batch 5 by Sat 5 Dec at the card's suggestion** (₱5,701 now), and recheck the card that morning | Keeps the shelf going from about 12 Dec; the minimum needs owner money only 7% of the time | Owner | Sat 5 Dec | Open Restock → Next batch | Ordered on the order-by day, inside the range |
| 4 | **D6: count the batch on the way's own sales** in the next batch's money | +₱3,301 of cap for Batch 5 (51 pieces instead of 32; Batch 6 due 17 Dec instead of 13 Dec) | Lead engineer | This build or next (M1 lines get a start day and a burst) | Add `start` and `burst` to `fund_odds` lines | The cap against the money actually held at pick-up |
| 5 | **Set the inventory reserve** to Batch 5's suggestion, ₱5,701 (at least ₱4,795) | Stops a payout taking Batch 5's money once Batch 4 is paid | Owner | Today | Finance → Inventory reserve | Reserve inside the next batch's range |
| 6 | **Look again at the order-by day's spare** (a separate analysis) | About ₱560 a batch of empty shelf when ordered on the day itself (₱612 → ₱53) | Consultant, then main session | Before the 4 Jan review | Model an earlier order with an earlier pick-up | Empty days a batch |

## Risks, and what would prove this wrong

- **The pace moves with a few sales.** Four evening pods lifted it 14% on 30 Nov. Overnight with no sales it drifts
  down (3.46 → 3.35), and the order-by moves with it. The card is worked out again each time it is opened.
  - *Wrong if:* Batch 5 at its minimum still sells out before a batch ordered a week later more often than about
    1 time in 2.
- **Waiting buyers [A4].** If pod buyers don't come back, the bridge holds that many pods too many. Live there are none
  at Batch 5's arrival (Batch 4 serves them), so it doesn't move today.
- **Two bills close together.** Batch 4's pick-up is short 1 time in 5. If owner money is not ready, Batch 4 waits.
  Then Batch 5's money is lower too, because Batch 4's sales come later.
- **D6 not built.** The suggestion stays at the shelf-only money (₱5,701) while about ₱9,116 is expected. That is safe
  but small: Batch 6 would then be due about 13 Dec instead of 17 Dec.
- **The order-by day keeps no spare** (found above). Ordering on the day itself leaves about a 56% chance of a short
  empty spell.
- **Not a professional opinion.** Owner top-ups become owner capital. Confirm their tax and accounting treatment with
  the accountant.

## Next 30 / 60 / 90 days

- **30 days:**
  - Batch 4 paid on pick-up (6–10 Dec), with owner money ready.
  - Batch 5 ordered by Sat 5 Dec, inside the range.
  - `range` built (D1–D5; D6 if it fits).
  - The reserve set.
  - Each batch's status recorded at order time.
- **60 days (the monthly review, about 4 Jan):**
  - How often was each status hit, and how much owner money went in?
  - Did any batch at or above its minimum sell out before the batch a week later arrived?
  - The order-by spare question (recommendation 6).
- **90 days (the switch at Batch 7):** the pace-based plan keeps the same bounds, the bridge and the need. Decide
  whether "a week" becomes an owner setting.

## Assumptions, open questions, sources

**Assumptions:**

- [A1] The next batch is ordered no sooner than a week after this one, nor before this one is expected to arrive:
  gap = max(7 days, the delivery). At the minimum, at most one batch is then on the way.
- [A2] No kind holds more than 30 days of its steady pace.
- [A3] Fees no more than 10% of the profit a piece. The profit a piece is the list price less the current cost (₱175
  a pod, ₱150 a device), weighted by pace: ₱168.88 live, which gives 12 pieces. The batches so far paid ₱6.6–8.1 a
  piece.
- [A4] Pod buyers who find the shelf empty wait for the next batch; device buyers don't (`batch4-order-size.md`).
- [A5] The money cap is P20 of the fund on pick-up, on whole pick-up days (the app's version). The design counts only
  today's shelf sales.
- [A6] Batch 4: ordered 1 Dec 03:18:19 (entered on its order day), due 7 days later, paid on pick-up from the company
  fund.
- [A7] Pods cost ₱165 (BLXCK; XBLACK MAX ₱160) and devices ₱200. Fees are ₱174 an order + ₱2.25 a piece; Batch 4's
  ₱264 sits exactly on that line. The cost of money is 3% a month.

**Open questions:**

1. Owner: approve the rule; owner money for Batch 4's pick-up (₱1,162 covers it 19 times in 20); the reserve.
2. The supplier: its smallest order, payment on pick-up, selling by the piece rather than in flavour sets.
3. For the build: D1–D5 now; D6 now or next.
4. Should "a week" be an owner setting?
5. The order-by day's spare (recommendation 6).

**Sources:** the shop's own records only (live, read-only: 30 Nov 19:40 and 20:39, 1 Dec 02:25 and 03:38); the
independent check (`check_range.py`, 1 Dec 02:31–03:20); `risk-and-opportunity.*`, `batch4-order-size.*`,
`MEMORY.md`. No external figures.
