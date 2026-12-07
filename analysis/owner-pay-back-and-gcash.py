"""Owner money: paid back or kept in? And where the money sits (register or GCash). 8 Dec 2026 Manila.

Inputs are the shop's own records, read live and read-only on 8 Dec 2026 (05:00 Manila), as the owner inside
begin ... rollback (finance_report, batch_plan, risk_report), plus the money odds from the app's own engine
(fund_odds over money_basis_at(now()), the same call batch_plan makes). No names.

Standard library only. Run: python3 analysis/owner-pay-back-and-gcash.py
Amounts are in centavos (100 = P1), as the database stores them.
"""
from fractions import Fraction as F

P = lambda c: f"{'-' if c < 0 else ''}P{abs(c) / 100:,.2f}"  # noqa: E731

# ───────── Records (live, 8 Dec 2026 05:00 Manila) ─────────
# finance_report('2026-10-01', today) -> end
END = dict(cash=0, receivables=782000, inventory=953060, on_the_way=0, suppliers_ahead=0,
           tax_payable=0, suppliers_owed=0, capital=628300, capital_cash=0, paid_owner=628300, paid_investment=0,
           net_profit=1529960, distributions=423200, retained=1106760, collected=2565000, opex=74000,
           paid_company=2067800)
COLLECTED_BY_METHOD = {"cash": 2496000, "gcash": 69000}  # since opening; the only GCash receipt: 2 Dec, a collection
COLLECTED_BY_MONTH = {"2026-10": {"cash": 224000}, "2026-11": {"cash": 1859000},
                      "2026-12": {"cash": 413000, "gcash": 69000}}  # December = 1-7 Dec
REGISTER_EXPECTED_NOW = -69000  # finance_now().register.expected: the app takes every payment as paid from the drawer
REGISTER_COUNTED = 0            # the owner's count after Batch 4's pick-up (7 Dec)

# Owner money (batch_payments with source 'owner'); capital_contributions is empty.
OWNER_MONEY = [dict(what="Batch 1, paid by the owners", day="2026-10-27", cents=503900),
               dict(what="Batch 4, the owner's part of the pick-up", day="2026-12-07", cents=124400)]
BATCH4 = dict(cost=951400, company=[(30000, "2026-12-02"), (797000, "2026-12-07")], owner=124400)

# finance_now()
NOW = dict(cash=0, tax_reserve=0, supplier_reserve=0, inventory_reserve=223000, spare_cash=-223000,
           safe_to_distribute=0, retained=1106760)
NEEDS_RESERVE_DECISION = True  # funds_summary: Batch 4 (company-paid) was entered after the last decision (1 Dec)

# batch_plan(): Batch 5, the next batch (order by 20 Dec, pick-up about 25-29 Dec)
B5 = dict(minimum=527600, suggested=1264567, maximum=1264567, p20_pickup=2045153, mean_pickup=2119669)
RUNNING_COSTS_MONTH = 51628  # risk_report().payout.running_costs_month_cents
RISK_PAYOUT = dict(hold=51628, safe=0, suggested=0)

# fund_odds: the first day the fund (cash less tax and arrived batches' debts, plus what buyers likely pay and the
# shelf's own till sales, less running costs) covers an amount 9 times in 10 (cover_by, cover_p)
COVER = {124400: ("2026-12-08", 0.9418), 527600: ("2026-12-11", 0.9109), 652000: ("2026-12-12", 0.9326),
         1155900: ("2026-12-18", 0.9747), 1264567: ("2026-12-19", 0.9683), 1388967: ("2026-12-20", 0.9872),
         1440595: ("2026-12-20", 0.9109), 1892867: ("2026-12-24", 1.0), 1944495: ("2026-12-24", 1.0)}
# The fund on fixed days ahead (P20 = 4 times in 5, P50 = the middle): days -> (date, P20, P50)
FUND_PATH = {3: ("2026-12-11", 442464, 543464), 7: ("2026-12-15", 898404, 982404), 10: ("2026-12-18", 1155246, 1224246),
             14: ("2026-12-22", 1648658, 1682658), 18: ("2026-12-26", 2039470, 2039470)}

# The 25 Nov payout (fund_releases) and the money at that moment (finance at the end of 24 Nov, reserve then)
PAYOUT_25NOV = dict(cents=423200, owner=282133, manager=141067)
AT_PAYOUT = dict(cash=1144600, tax=0, suppliers_owed=721400, reserve=0)
SPLIT = (2, 1)

# GCash fees (external): gcash.com/terms-and-conditions/fees, updated 10 Mar 2026: partner cash-out 2% of the
# amount; RCBC Scan to Withdraw P18 a transaction. GCash Pera Outlets: suggested 2%, set by each outlet.
GCASH_OUTLET_FEE = F(2, 100)
GCASH_RCBC_FEE = 1800

checks = 0


def check(cond, msg):
    global checks
    assert cond, msg
    checks += 1


# ───────── 0. The records agree with Finance ─────────
assets = END["cash"] + END["receivables"] + END["inventory"] + END["on_the_way"] + END["suppliers_ahead"]
claims = END["tax_payable"] + END["suppliers_owed"] + END["capital"] + END["retained"]
check(assets == claims == 1735060, "Finance's balance adds up today")
check(sum(m["cents"] for m in OWNER_MONEY) == END["paid_owner"] == END["capital"], "owner capital = owner payments")
check(BATCH4["owner"] + sum(c for c, _ in BATCH4["company"]) == BATCH4["cost"], "Batch 4 paid in full")
check(END["retained"] == END["net_profit"] - END["distributions"], "profit kept")
check(sum(COLLECTED_BY_METHOD.values()) == END["collected"], "collected by method")
check(END["cash"] == END["capital_cash"] + END["collected"] - END["paid_company"] - END["opex"] - END["distributions"],
      "cash formula")
check(PAYOUT_25NOV["owner"] + PAYOUT_25NOV["manager"] == PAYOUT_25NOV["cents"], "payout split")
check(NOW["spare_cash"] == NOW["cash"] - NOW["tax_reserve"] - NOW["supplier_reserve"] - NOW["inventory_reserve"], "spare")


# ───────── 1. Paid back or kept in: the balance under each choice ─────────
def balance(owed_owner):
    """Owed to the owner becomes a debt; owner capital keeps the rest. Cash and profit do not move."""
    capital = END["capital"] - owed_owner
    right = END["tax_payable"] + END["suppliers_owed"] + owed_owner + capital + END["retained"]
    check(right == assets, "assets = owed + owners' share with Owed to the owner")
    return dict(owed_owner=owed_owner, capital=capital, right=right)


SCEN = {
    "today (all kept in)": balance(0),
    "A: Batch 4 paid back, Batch 1 kept in (assumed)": balance(124400),
    "B: both paid back": balance(628300),
}
print("1. Balance (8 Dec): total assets", P(assets))
for k, v in SCEN.items():
    print(f"   {k:50s} owed to the owner {P(v['owed_owner']):>11s}  owner capital {P(v['capital']):>11s}")


# ───────── 2. The waterfall: what the cash pays, in order ─────────
def waterfall(cash, tax, suppliers, reserve, owed_owner, retained):
    spare_before_owner = cash - tax - suppliers - reserve
    can_pay_back = max(0, min(owed_owner, spare_before_owner))
    spare = spare_before_owner - owed_owner
    safe = max(0, min(retained, spare))
    return dict(spare_before_owner=spare_before_owner, can_pay_back=can_pay_back, spare=spare, safe=safe)


w_now = waterfall(NOW["cash"], NOW["tax_reserve"], NOW["supplier_reserve"], NOW["inventory_reserve"], 124400,
                  NOW["retained"])
check(w_now["can_pay_back"] == 0 and w_now["safe"] == 0, "nothing can be paid back or out today")
check(max(0, min(NOW["retained"], NOW["spare_cash"])) == NOW["safe_to_distribute"] == RISK_PAYOUT["safe"], "safe")
print("\n2. Today: cash", P(NOW["cash"]), "| reserve kept", P(NOW["inventory_reserve"]),
      "(left from the 1 Dec decision after Batch 4 used P8,270; Finance is asking for Batch 5's)")
print("   Can pay back now", P(w_now["can_pay_back"]), "| Safe to distribute", P(w_now["safe"]))

# When can the owner be paid back? (9 times in 10), by the reserve the owner sets for Batch 5
print("\n   First day the fund covers the reserve + what is owed, 9 times in 10 (the app's money odds):")
rows = []
for res_name, res in (("Minimum", B5["minimum"]), ("Suggested", B5["suggested"])):
    for owed_name, owed in (("Batch 4 only", 124400), ("Batches 1 + 4", 628300)):
        need = res + owed
        day, p = COVER[need]
        rows.append((res_name, owed_name, need, day, p))
        print(f"   reserve at {res_name:9s} {P(res):>11s} + {owed_name:13s} {P(owed):>10s} = {P(need):>11s}"
              f" -> {day} ({p:.0%})")
check(COVER[B5["suggested"] + RUNNING_COSTS_MONTH + 124400][0] == "2026-12-20", "a month of running costs too")
# Paying back before the pick-up does not cut Batch 5: its Suggested is its Maximum, and P20 on pick-up less the
# pay-back still covers it
for owed in (124400, 628300):
    check(B5["p20_pickup"] - owed >= B5["suggested"], "pay-back before pick-up leaves Batch 5 whole 4 times in 5")
print("   Batch 5 is still paid in full on pick-up 4 times in 5 after either pay-back:",
      P(B5["p20_pickup"] - 124400), "and", P(B5["p20_pickup"] - 628300), "against", P(B5["suggested"]))


# ───────── 3. Fairness: pay back first, or profit first? ─────────
def split(amount):
    manager = round(F(amount * SPLIT[1], sum(SPLIT)))
    return amount - manager, manager


def two_rounds(s1, s2, owed, first):
    """Two payout rounds with spare cash s1 then s2 (before the owner's debt); returns what each person gets."""
    own = man = 0
    left_owed = owed
    for i, s in enumerate((s1, s2)):
        if first == "pay back":
            pb = min(left_owed, s)
        else:  # profit first: the debt is paid only in the last round
            pb = left_owed if i == 1 else 0
        left_owed -= pb
        o, m = split(s - pb)
        own += pb + o
        man += m
    check(left_owed == 0, "the debt is paid by the end")
    return own, man


print("\n3. Fairness (illustration: two payout rounds of P5,000 and P7,000 of spare cash):")
for owed in (124400, 628300):
    a = two_rounds(500000, 700000, owed, "pay back")
    b = two_rounds(500000, 700000, owed, "profit")
    check(a[0] + a[1] == b[0] + b[1] == 1200000, "same total")
    # same per person after both rounds (to a centavo of rounding per round): only the timing differs
    check(abs(a[1] - b[1]) <= 1, "same totals per person after both rounds")
    o1, m1 = split(500000 - min(owed, 500000))
    o2, m2 = split(500000)
    print(f"   owed {P(owed)}: after round 1 the manager has {P(m1)} (pay back first) or {P(m2)} (profit first);"
          f" after both rounds {P(a[1])} either way. Moved earlier to the manager: {P(m2 - m1)}")
check(split(124400)[1] == 41467 and split(628300)[1] == 209433, "a third of each debt")
# The 25 Nov payout under the new rule
spare_then = AT_PAYOUT["cash"] - AT_PAYOUT["tax"] - AT_PAYOUT["suppliers_owed"] - AT_PAYOUT["reserve"]
check(spare_then == PAYOUT_25NOV["cents"], "the 25 Nov payout took exactly the spare cash")
print(f"   25 Nov payout {P(PAYOUT_25NOV['cents'])} = spare cash then. If Batch 1 were owed back, spare cash would have"
      f" been {P(spare_then - 503900)}: refused; the manager's {P(PAYOUT_25NOV['manager'])} came before the owner's"
      " P5,039. It stands (no clawback); a reason to leave Batch 1 kept in.")

# Interest at the owners' 3% a month (the WACC assumption), simple, by days
for owed, d0, d1, days in ((124400, "7 Dec", "20 Dec", 13), (503900, "27 Oct", "24 Dec", 58)):
    i = round(F(owed * 3 * days, 100 * 30))
    print(f"   interest at 3% a month on {P(owed)} from {d0} to {d1} ({days} days): {P(i)}"
          f" (the manager would carry a third, {P(round(F(i, 3)))})")


# ───────── 4. Where the money sits ─────────
gshare_all = F(COLLECTED_BY_METHOD["gcash"], END["collected"])
dec = COLLECTED_BY_MONTH["2026-12"]
gshare_dec = F(dec["gcash"], sum(dec.values()))
nov = sum(COLLECTED_BY_MONTH["2026-11"].values())
print(f"\n4. GCash: {P(COLLECTED_BY_METHOD['gcash'])} of {P(END['collected'])} collected since opening"
      f" ({float(gshare_all):.1%}); 1-7 Dec {float(gshare_dec):.1%}.")
for name, sh in (("since-opening share", gshare_all), ("December share", gshare_dec)):
    g = round(nov * sh)
    fee = round(g * GCASH_OUTLET_FEE)
    print(f"   at the {name}, a November-sized month brings {P(g)} by GCash; cashing it all out at 2% costs {P(fee)}")
print(f"   cashing out the P690 at a partner outlet: {P(round(69000 * GCASH_OUTLET_FEE))};"
      f" RCBC Scan to Withdraw {P(GCASH_RCBC_FEE)}; a swap with the owner's own cash: P0.00")
# The register card today
check(REGISTER_EXPECTED_NOW == END["cash"] - COLLECTED_BY_METHOD["gcash"], "register = fund - GCash in")
gcash_implied = END["cash"] - REGISTER_COUNTED
check(gcash_implied == 0, "fund P0 = register P0 + GCash P0")
print(f"   Register card today: 'Should be in the register' {P(REGISTER_EXPECTED_NOW)} (impossible) against a count of"
      f" {P(REGISTER_COUNTED)}: the P690 was spent or moved, but the app doesn't know. With GCash tracked and counted at"
      f" P0, the register should hold fund - GCash = {P(END['cash'] - gcash_implied)} = the count.")
for y in (0, 69000):
    company = sum(c for c, _ in BATCH4["company"]) - y
    owner = BATCH4["owner"] + y
    check(company + owner == BATCH4["cost"], "Batch 4 still paid in full")
    print(f"   if GCash holds {P(y)} of shop money now: Batch 4 = {P(company)} company fund + {P(owner)} owner;"
          f" owed to the owner {P(owner)}; Finance's cash {P(END['cash'] + y)} = register P0 + GCash {P(y)}")

# ───────── 5. The cash walk with a pay-back (Scorecard) ─────────
# start + collected + owners in - stock - expenses - payouts - paid back = end; made = collected - all stock - costs
start, collected, owners_in, stock, costs, payouts, paid_back = 0, 1400000, 0, 0, 0, 0, 124400
end = start + collected + owners_in - stock - costs - payouts - paid_back
made = collected - stock - costs
check(made - payouts - paid_back + owners_in == end - start, "walk adds up with a pay-back step")
print(f"\n5. Scorecard walk, illustration: collect {P(collected)}, pay back {P(paid_back)} -> cash {P(end)};"
      f" Cash from running the shop stays {P(made)} (the pay-back is financing, like a payout)")

print(f"\n{checks} checks passed")
