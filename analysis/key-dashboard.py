#!/usr/bin/env python3
"""The key dashboard (Home) -- every number in analysis/key-dashboard.md comes from this script.

Run:  python3 analysis/key-dashboard.py          (standard library only, about 2 seconds, writes nothing)
      python3 analysis/key-dashboard.py --json   only Home's words and numbers, for a preview

Data: analysis/key-dashboard.json, the shop as it stood on Fri 25 Dec 2026, 08:38 Manila, from a local copy of the live
database (no buyer, staff or flavour names). The script rebuilds the app's figures from the records, re-does the money
odds in its own code, and stops if any check fails.

Sections:  1 checks   2 order-by day   3 payout figure   4 this batch, money coming in and how honest "4 times in 5" is
           5 this month   6 the to-do list   7 the dashboard as the owner would read it
Ideas (no code) from the three resources in .claude/agents/strategy-consultant.md, section H: the first time a level is
reached (cantaro86 6.1), lumpy arrivals and simulation (Grzelak 5, 9), ranges against luck (cantaro86 1.2) and the
one-page tear sheet (awesome-quant: pyfolio, quantstats).
"""
import json
import math
import os
import random
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
SCREEN = sys.stdout
if "--json" in sys.argv:
    sys.stdout = open(os.devnull, "w")
S = json.load(open(os.path.join(HERE, "key-dashboard.json"), encoding="utf-8"))
APP, BASIS, LN = S["app"], S["basis"], S["lines"]
PLAN, RISK, MONTH, LAST = APP["plan"], APP["risk"], APP["month"], APP["last_month"]
NOW = datetime(2026, 12, 25, 8, 38, 1)
TODAY = NOW.date()
CHECKS = 0

SAFE_CHANCE = 0.10                                  # order while the pods outlast the delivery 9 times in 10
SPEEDS = ((1.5, 0.6), (1.0, 1.0), (0.75, 1.4))      # a slow, a usual, a fast week: buyers' days to pay x, sales pace x


def ok(name, got, want, tol=0.5):
    global CHECKS
    CHECKS += 1
    if abs(got - want) > tol:
        raise SystemExit(f"CHECK FAILED  {name}: {got} against {want}")


def p(cents, dp=0):
    return ("-" if cents < 0 else "") + f"₱{abs(cents) / 100:,.{dp}f}"


def when(days):
    return (NOW + timedelta(days=days)).strftime("%a %-d %b %H:%M")


def one_in(x):
    return f"{x:.1%} (1 in {1 / x:.0f})" if x > 0.004 else f"{x:.1%}"


def head(t):
    print("\n" + t + "\n" + "-" * len(t))


# ---------------------------------------------------------------------------------------------------- 1. checks
head("1. The records rebuild the app's numbers")
D = date.fromisoformat
days = {D(r[0]): dict(n=r[1], pcs=r[2], net=r[3], credit=r[4]) for r in S["days"]}
between = lambda rows, a, b, k=2: sum(r[k] for r in rows if D(a) <= D(r[0]) <= D(b))
net = lambda a, b: sum(v["net"] for d, v in days.items() if a <= d <= b)

cash = (between(S["receipts"], "2026-10-27", "2026-12-25") - sum(r[2] for r in S["supplier_payments"] if r[3] == "company")
        - sum(r[2] for r in S["expenses"]) - sum(r[1] for r in S["payouts"]) - sum(r[1] for r in S["paid_back"]))
owed = sum(r[1] for r in S["open_balances"])
CR, PAY = RISK["credit"], RISK["payout"]
late_c = sum(r[1] for r in S["open_balances"] if CR["late_after"] < r[0] <= CR["very_late_after"])
vlate = [r for r in S["open_balances"] if r[0] > CR["very_late_after"]]
stock_dec = sum(r[2] for r in S["supplier_payments"] if r[0] >= "2026-12-01")
exp_dec = between(S["expenses"], "2026-12-01", "2026-12-25")
made = between(S["receipts"], "2026-12-01", "2026-12-25") - stock_dec - exp_dec
net30 = net(TODAY - timedelta(29), TODAY)
owed_days = owed / (net30 / 30)
week_net, week_credit = (sum(v[k] for d, v in days.items() if d >= date(2026, 12, 21)) for k in ("net", "credit"))

ok("cash", cash, APP["finance"]["now"]["cash"])
ok("cash by place", sum(APP["finance"]["places"].values()), cash)
ok("owed", owed, CR["owed_cents"])
ok("owed on Finance", owed, APP["finance"]["end"]["receivables"])
ok("late", late_c, CR["late_cents"])
ok("very late", sum(r[1] for r in vlate), CR["very_late_cents"])
ok("buyers who owe", len({r[2] for r in S["open_balances"]}), CR["owed_buyers"])
ok("net sales this month", net(date(2026, 12, 1), TODAY), MONTH["cur"]["net_cents"])
ok("net sales last month", net(date(2026, 11, 1), date(2026, 11, 30)), LAST["cur"]["net_cents"])
ok("net sales since opening", sum(v["net"] for v in days.values()), APP["finance"]["end"]["net"])
ok("sold today", days.get(TODAY, {"net": 0})["net"], APP["sales_today"]["net_cents"])
ok("sold yesterday", days[date(2026, 12, 24)]["net"], APP["sales_yesterday"]["net_cents"])
ok("expenses this month", exp_dec, MONTH["cur"]["expenses_cents"])
ok("cash from running the shop", made, MONTH["cash"]["made_cents"])
ok("net profit = gross profit - expenses", MONTH["cur"]["gross_profit_cents"] - exp_dec, MONTH["cur"]["net_profit_cents"])
ok("owed in days of sales", owed_days, CR["days_of_sales"], 0.006)
ok("same on the Scorecard", owed_days, MONTH["owed_days"]["at_end"], 0.006)
ok("sold this week", week_net, APP["week"]["cur"]["net_cents"])
f = APP["finance"]
ok("the balance balances", f["end"]["receivables"] + f["end"]["inventory"] + f["now"]["cash"], f["end"]["capital"] + f["now"]["retained"])
print(f"cash {p(cash)} | owed {p(owed)}, very late {p(sum(r[1] for r in vlate))} | sold this month {p(MONTH['cur']['net_cents'])} | "
      f"cash from running the shop {p(made)} | owed {owed_days:.2f} days of sales")


# The money odds, own code: each open balance is paid by a day or not (its chance from how long paid sales took), added up exactly
def chance(age, pool, day):
    if day < 0 or age > BASIS["very_late_after"]:
        return 0.0
    rest = [d for d in pool if d >= age]
    return sum(d <= age + day for d in rest) / len(rest) if rest else 0.0


def add_up(pool, day):
    out = [1.0]
    for steps, age in zip(BASIS["steps"], BASIS["ages"]):
        q = chance(age, pool, day)
        if q > 0:
            new = [0.0] * (len(out) + steps)
            for i, v in enumerate(out):
                new[i] += v * (1 - q)
                new[i + steps] += v * q
            out = new
    return out


def pool_at(scale):
    return [math.ceil(d * scale - 1e-9) for d in BASIS["pool"]]


LO, LEAD, HI = (float(PLAN["delivery"][k]) for k in ("lo_days", "lead_days", "hi_days"))
PACE, PACE_D = float(PLAN["pace"]["pods"]), float(PLAN["pace"]["devices"])
PODS, DEVS = PLAN["on_hand"]["pods"], PLAN["on_hand"]["devices"]
FRAC, SHARE = float(BASIS["frac"]), float(BASIS["credit_share"])


def till(day, j, pool, k):
    """Cash from the shelf's own sales by pick-up: the cash part at once, the credit part after the buyers' days."""
    paid = lambda g: sum(q <= g for q in pool) / len(pool)
    c = 0.0
    for n, v, price in ((PODS, PACE * k, LN["price_pod"]), (DEVS, PACE_D * k, LN["price_device"])):
        c += min(n, v * day) * price * (1 - SHARE)
        for g in range(n):
            t = (g + 0.5) / v
            if t >= day:
                break
            if j - math.floor(FRAC + t) >= 0:
                c += price * SHARE * paid(j - math.floor(FRAC + t))
    return c


def fund(start, speeds):
    """What the fund may hold on pick-up of a batch ordered `start` days from now: [(centavos, chance)]."""
    pk = []
    for k in range(math.floor(FRAC + start + LO), math.ceil(FRAC + start + HI) + 1):
        x = k + 0.5 - FRAC
        u = x - start
        if LO < u < HI:
            pk.append((k, x, (u - LO) / (LEAD - LO) if u < LEAD else (HI - u) / (HI - LEAD)))
    tot = sum(w for *_, w in pk) * len(speeds)
    out = []
    for sc, k_ in speeds:
        pool = pool_at(sc)
        for k, x, w in pk:
            base = till(x, k - 1, pool, k_) + BASIS["fund0"] - BASIS["run_day"] * x
            out += [(base + s * BASIS["step_cents"], q * w / tot) for s, q in enumerate(add_up(pool, k - 1)) if q > 0]
    return sorted(out), (TODAY + timedelta(pk[0][0]), TODAY + timedelta(pk[-1][0]))


def at_least(dist, q):
    c = 0.0
    for v, w in dist:
        c += w
        if c >= q - 1e-12:
            return v


average = lambda dist: sum(v * w for v, w in dist)
short = lambda dist, cost: sum(w for v, w in dist if v < cost)
USUAL = ((1.0, 1.0),)

app_by = PODS / PACE - LEAD                          # the app's order-by: the batch lands on the average run-out day
one, _ = fund(app_by, USUAL)
nb = RISK["next_batch"]["pickup"]
ok("4 in 5 on pick-up, one speed (the app's own way)", at_least(one, 0.2), nb["p20_cents"], 60)
ok("19 in 20 on pick-up", at_least(one, 0.05), nb["p5_cents"], 60)
ok("average on pick-up", average(one), nb["mean_cents"], 250)


def owed_in(day, speeds):
    d = defaultdict(float)
    for sc, _ in speeds:
        for s, q in enumerate(add_up(pool_at(sc), day)):
            d[s * BASIS["step_cents"]] += q / len(speeds)
    return sorted(d.items())


week_in = owed_in(6, SPEEDS)
sql = APP["sql_check"]["in_7_days"]
for k, got in (("mean", average(week_in)), ("p20", at_least(week_in, 0.2)), ("p10", at_least(week_in, 0.1)), ("p90", at_least(week_in, 0.9))):
    ok(f"money in from buyers in 7 days, {k}, against SQL", got / 100, sql[k], 1)
ok("4 in 5, ordered 29 Dec, three speeds, against SQL", at_least(fund(4, SPEEDS)[0], 0.2) / 100, APP["sql_check"]["fund_ordered_29_dec_p20"], 5)


# The size of a batch ordered `d` days from now: the app's own rule (what one batch needs, plus its spare, less what is left)
def batch(d):
    R, sd = float(PLAN["delivery"]["rhythm_days"]), math.sqrt((sum((x - LEAD) ** 2 for x in (7, 6, 6)) + 2 * (LEAD / 4) ** 2) / 4)
    a = d + LEAD
    left_p, wait_p = max(0, PODS - PACE * a), max(0, PACE * a - PODS)
    left_d = max(0, DEVS - PACE_D * a)
    spare = lambda v, lump: 1.645 * math.sqrt((LEAD + R) * v * lump + v * v * sd * sd)
    up = lambda x: math.ceil(max(0, x) - 1e-9)
    need = up(PACE * R + wait_p + spare(PACE, LN["lump_pods"]) - left_p), up(PACE_D * R + spare(PACE_D, LN["lump_devices"]) - left_d)
    least = up(PACE * 7 + wait_p - left_p), up(PACE_D * 7 - left_d)
    fees = [b["fees"] for b in S["batches"]], [b["pieces"] for b in S["batches"]]
    mx, my = sum(fees[1]) / 5, sum(fees[0]) / 5
    slope = sum((x - mx) * (y - my) for y, x in zip(*fees)) / sum((x - mx) ** 2 for x in fees[1])
    cost = lambda q: q[0] * LN["cost_pod"] + q[1] * LN["cost_device"] + round(my - slope * mx + slope * sum(q))
    return need, cost(need), least, cost(least)


need, cost, least, least_cost = batch(app_by)
ok("the app's order: pods", need[0], PLAN["order"]["pods"], 0)
ok("the app's order: devices", need[1], PLAN["order"]["devices"], 0)
ok("the app's order: cost", cost, PLAN["order"]["cost_cents"], 1)
ok("the app's Minimum: cost", least_cost, PLAN["range"]["min"]["cost_cents"], 1)

# ---------------------------------------------------------------------------------------------- 2. the order-by day
head("2. By when to order Batch 6")
T = datetime.fromisoformat
moves, sold = [(T(a), q) for a, q in S["pod_moves"]], [(T(a), q) for a, q in S["pod_sales"]]
level = lambda t: sum(q for a, q in moves if a <= t)
ok("pods on the shelf", level(NOW), PODS, 0)
full = []                                            # pods sold on each full day that started with pods on the shelf
d0 = datetime(2026, 10, 27)
while d0 + timedelta(1) <= datetime(2026, 12, 25):
    if level(d0) > 0:
        full.append(sum(q for a, q in sold if d0 <= a < d0 + timedelta(1)))
    d0 += timedelta(1)
MEAN = sum(full) / len(full)
LUMP = max(1.2, sum((x - MEAN) ** 2 for x in full) / (len(full) - 1) / MEAN)
print(f"pods sold a day over {len(full)} days with stock: {MEAN:.2f} on average, swings {LUMP:.2f} times what pure luck gives, "
      f"no sale on {sum(x == 0 for x in full)} of them")
SLICES = [LO + (HI - LO) * (i + 0.5) / 40 for i in range(40)]
WEIGHT = [(u - LO) / (LEAD - LO) if u < LEAD else (HI - u) / (HI - LEAD) for u in SLICES]
WEIGHT = [w / sum(WEIGHT) for w in WEIGHT]


def wanted(n, mean, swing):
    """Chance that at least n pods are wanted when `mean` are on average (negative binomial, variance = swing x mean)."""
    if n <= 0:
        return 1.0
    if mean <= 0:
        return 0.0
    r, q = mean / (swing - 1), 1 / swing
    return max(0.0, 1 - sum(math.exp(math.lgamma(r + j) - math.lgamma(r) - math.lgamma(j + 1) + r * math.log(q) + j * math.log(1 - q)) for j in range(n)))


def runs_out(d, n=PODS, pace=PACE, lump=None, slower=0.0):
    """Chance that the pods run out before a batch ordered d days from now comes."""
    lump = lump or LUMP
    return sum(w * wanted(n, pace * (d + u + slower), lump * (1 + (d + u + slower) / len(full))) for u, w in zip(SLICES, WEIGHT))


def order_by(target=SAFE_CHANCE, **k):
    a, b = 0.0, 14.0
    if runs_out(0, **k) > target:
        return 0.0
    for _ in range(40):
        m = (a + b) / 2
        a, b = (a, m) if runs_out(m, **k) > target else (m, b)
    return a


BY = order_by()
left_at = max(n for n in range(1, 60) if runs_out(0, n) > SAFE_CHANCE) + 1
rows = {}
print("\nordered on        pods run out first   order (app's own size)      money on pick-up 4 in 5   short of money")
for d in (0, 1, 2, BY, 4, 5, 7, app_by):
    (np_, nd_), c, *_ = batch(d)
    dist, days_ = fund(d, SPEEDS)
    rows[d] = dict(out=runs_out(d), pods=np_, devs=nd_, cost=c, p20=at_least(dist, 0.2), short=short(dist, c), dist=dist, pick=days_, mean=average(dist))
    tag = "  <- 9 times in 10" if d == BY else "  <- the app's order-by now" if d == app_by else ""
    print(f"{when(d):17s} {one_in(rows[d]['out']):18s} {np_:3d} pods + {nd_} devices {p(c):>8s}      {p(rows[d]['p20']):>8s}            {rows[d]['short']:6.1%}{tag}")
ok("pods run out first, ordered 29 Dec, against SQL", runs_out(4), APP["sql_check"]["pods_out_first_29_dec"], 0.01)
q = APP["sql_check"]["new_order_by"]
for name, got, want, tol in (("order-by, days from now", BY, q["days_from_now"], 0.002), ("pods", rows[BY]["pods"], q["pods"], 0), ("devices", rows[BY]["devs"], q["devices"], 0),
                             ("cost", rows[BY]["cost"], q["cost_cents"], 1), ("Minimum", batch(BY)[3], q["min_cost_cents"], 1), ("fund 4 in 5", rows[BY]["p20"] / 100, q["fund_p20"], 2),
                             ("fund average", rows[BY]["mean"] / 100, q["fund_mean"], 3), ("short", rows[BY]["short"], q["short"], 0.0005),
                             ("short after a payout of 3,799.50", short(rows[BY]["dist"], rows[BY]["cost"] + 379950), q["short_after_paying_out_3799_50"], 0.002),
                             ("short after a payout of 5,767", short(rows[BY]["dist"], rows[BY]["cost"] + 576700), q["short_after_paying_out_5767"], 0.002)):
    ok("new order-by against the database's own functions: " + name, got, want, tol)
print(f"\norder sooner if the shelf gets to {left_at} pods | pick-up {rows[BY]['pick'][0]:%a %-d %b} to {rows[BY]['pick'][1]:%a %-d %b}")
print("the day moves with: pace 25% slower " + when(order_by(pace=PACE * 0.75)) + ", 25% faster " + when(order_by(pace=PACE * 1.25))
      + f"; calmer sales (swings {LUMP - 1:.1f}) " + when(order_by(lump=LUMP - 1)) + f", wilder ({LUMP + 1:.1f}) " + when(order_by(lump=LUMP + 1)))
print("if New Year slows the delivery by " + ", ".join(f"{x} day{'s' * (x > 1)}: order by {when(order_by(slower=x))} (ordered 28 Dec: {runs_out(BY, slower=x):.0%} run out first)" for x in (1, 2, 3)))

print("\nWhat each rule would have said, morning by morning (own chance, from the records up to that day)")
first = {}
for r in S["replay"]:
    day, n, pace, lo, lead, hi, by, st, otw, no = r
    t = T(day + "T08:00:00")
    past = [sum(q for a, q in sold if x <= a < x + timedelta(1)) for x in (datetime(2026, 10, 27) + timedelta(i) for i in range((t - datetime(2026, 10, 27)).days)) if level(x) > 0]
    m = sum(past) / len(past)
    sw = max(1.2, sum((x - m) ** 2 for x in past) / (len(past) - 1) / m)
    u_ = [lo + (hi - lo) * (i + 0.5) / 40 for i in range(40)]
    w_ = [(u - lo) / (lead - lo) if u < lead else (hi - u) / (hi - lead) for u in u_]
    c = sum(w * wanted(n, pace * u, sw * (1 + u / len(past))) for u, w in zip(u_, w_)) / sum(w_)
    if otw == 0 and n > 0:
        if c > SAFE_CHANCE:
            first.setdefault((no, "new"), day)
        if st == "red":
            first.setdefault((no, "app"), day)
out_at = {4: "Tue 22 Dec 12:40", 3: None, 2: "Thu 26 Nov 11:16"}
real = {2: "21 Nov", 3: "1 Dec", 4: "17 Dec"}
for no in (2, 3, 4):
    f_ = lambda k: f"{D(first[(no, k)]):%a %-d %b}" if (no, k) in first else "-"
    print(f"   while Batch {no} was selling: the 9-in-10 rule says order on {f_('new')}, the app's order-by had passed on {f_('app')}, ordered {real[no]}"
          + (f", pods ran out {out_at[no]}" if out_at[no] else ""))

# The long run: 30-day months, demand drawn from the shop's own days, delivery and size as the app has them
R_, SD_ = float(PLAN["delivery"]["rhythm_days"]), 1.23


def deliver(rng):
    u, c = rng.random(), (LEAD - LO) / (HI - LO)
    return LO + math.sqrt(u * (HI - LO) * (LEAD - LO)) if u < c else HI - math.sqrt((1 - u) * (HI - LO) * (HI - LEAD))


def size(n, v):
    x = v * R_ + max(0, v * LEAD - n) + 1.645 * math.sqrt((LEAD + R_) * v * LN["lump_pods"] + v * v * SD_ * SD_) - max(0, n - v * LEAD)
    return math.ceil(max(0, x) - 1e-9)


def long_run(at, true=1.0, months=1500):
    rng = random.Random(11)
    n, due, q, lost, held, empty, orders = PODS, None, 0, 0, 0, 0, 0
    for t in range(months * 30):
        if due is not None and t >= due:
            n, due = n + q, None
        w = rng.choice(full) * true
        w = int(w) + (rng.random() < w - int(w))
        got = min(n, w)
        lost, empty, n, held = lost + w - got, empty + (n == 0), n - got, held + n - got
        if due is None and n <= at:
            due, q, orders = t + round(deliver(rng) + 0.36), size(n, MEAN), orders + 1
    return lost / months, empty / months, held / months / 30, orders / months


at_avg = round(MEAN * LEAD)
at_9 = max(n for n in range(1, 60) if runs_out(0, n, MEAN) > SAFE_CHANCE) + 1
at_19 = max(n for n in range(1, 60) if runs_out(0, n, MEAN) > 0.05) + 1
profit_pod = LN["price_pod"] - LN["cost_pod"]
FEE = 11183                                          # the fixed part of an order's fees
print(f"\nThe long run, pods only (a pod earns {p(profit_pod)}; an order costs {p(FEE)} in fixed fees; money tied up costs 3% a month)")
saves = {}
for true in (1.0, 0.75, 1.25):
    base = None
    for name, at in (("the average day", at_avg), ("9 times in 10", at_9), ("19 times in 20", at_19)):
        lost, empty, held, orders = long_run(at, true)
        c = lost * profit_pod + held * LN["cost_pod"] * 0.03 + orders * FEE
        base = base or c
        saves[(true, name)] = base - c, held * LN["cost_pod"]
        print(f"   real pace {true:4.0%}, order for {name:15s} ({at} left): empty {empty:.1f} days a month, {p(lost * profit_pod):>7s} lost, "
              f"{p(held * LN['cost_pod']):>7s} in pods on the shelf, {orders:.1f} orders | saves {p(base - c)} a month")

s9, s19, s0 = saves[(1.0, "9 times in 10")], saves[(1.0, "19 times in 20")], saves[(1.0, "the average day")]
print(f"9 times in 10 keeps {p(round(s9[1], -2) - round(s0[1], -2))} more in pods; 19 times in 20 adds {p(round(s19[0], -2) - round(s9[0], -2))} a month to what it saves")

# ------------------------------------------------------------------------------------------- 3. the payout figure
head("3. Can pay out now: one figure")
c6, run_month = rows[BY]["cost"], PAY["running_costs_month_cents"]
least6 = batch(BY)[3]
fin = APP["finance"]["now"]


def can_pay_out(cash_, reserve, minimum, suggested, tax=0, suppliers=0, owed_owner=0, kept=fin["retained"]):
    """Cash after tax, suppliers and the next batch; 0 while the owner is owed. The next batch = its Suggested cost (its
    Minimum when the fund can't pay that much), or what the owners set aside when that is more."""
    keep = max(reserve, suggested, minimum)
    return 0 if owed_owner > 0 else max(0, min(kept, cash_ - tax - suppliers - keep))


NOW_PAY = can_pay_out(cash, PAY["reserve_cents"], least6, c6)
ok("Safe to distribute on Finance", fin["safe_to_distribute"], cash - PAY["reserve_cents"])
ok("Risk's suggested payout", max(0, min(fin["safe_to_distribute"], cash - max(0, PLAN["order"]["cost_cents"] - (nb["p20_cents"] - cash)) - run_month)), PAY["suggested_cents"])
corrected = max(0, min(cash, cash - max(0, c6 - (rows[BY]["p20"] - cash)) - run_month))
print(f"Finance now: Safe to distribute {p(fin['safe_to_distribute'])} | Risk now: Suggested {p(PAY['suggested_cents'], 2)} | Risk's rule with the "
      f"28 Dec order and honest odds {p(corrected)} | Home: cash {p(cash)} - Batch 6 {p(c6)} = {p(NOW_PAY)}")
ok("the same once the reserve is set to the Suggested", can_pay_out(cash, c6, least6, c6), NOW_PAY)
print(f"Batch 6's Minimum {p(least6)}: a reserve set at it would let the app's own limit reach {p(cash - least6)}")
print(f"with the app's order as it is now (Batch 6 {p(PLAN['order']['cost_cents'])}): {p(can_pay_out(cash, 0, PLAN['range']['min']['cost_cents'], PLAN['order']['cost_cents']))}")
print(f"taking {p(corrected)} two weeks early is worth {p(corrected * 0.03 * 14 / 30)} at 3% a month")
print("chance Batch 6's pick-up is short if paid out today: " + ", ".join(f"{p(x)} {short(rows[BY]['dist'], c6 + x):.1%}" for x in (0, corrected, PAY["suggested_cents"], cash)))


def futures(runs=3000, horizon=45):
    """When does the figure turn positive? Simulated futures: a slow, a usual and a fast week, Batch 6 and the next ones."""
    rng = random.Random(5)
    firsts, track = [], defaultdict(list)
    lift = PACE / MEAN
    for _ in range(runs):
        sc, k = rng.choice(SPEEDS)
        pool = pool_at(sc)
        c, come = cash / 100, defaultdict(float)
        for s, a in zip(BASIS["steps"], BASIS["ages"]):
            rest = [x for x in pool if x >= a]
            if rest and a <= BASIS["very_late_after"]:
                come[rng.choice(rest) - a] += s * 10
        pods, dev, due, bill, first_ = PODS, DEVS, None, 0.0, None
        for t in range(horizon):
            if due is not None and t >= due:
                pods, dev, c, bill, due = pods + qp, dev + qd, c - bill, 0.0, None
            w = rng.choice(full) * lift * k
            a, b = min(pods, int(w) + (rng.random() < w - int(w))), min(dev, sum(rng.random() < PACE_D * k / 4 for _ in range(4)))
            pods, dev = pods - a, dev - b
            for price in [320] * a + [350] * b:
                if rng.random() < SHARE:
                    come[t + rng.choice(pool)] += price
                else:
                    c += price
            c += come[t] - float(BASIS["run_day"]) / 100
            wait = max(0, (pods - left_at) / PACE)
            dev_then = max(0, dev - PACE_D * wait)
            q2 = lambda n, dv: (size(n, PACE), max(0, math.ceil(PACE_D * (LEAD + R_) + 8.3 - dv)))
            bill_of = lambda q: (q[0] * 145 + q[1] * 165) + 112 + 4.2 * sum(q)
            if due is None and pods <= left_at:
                qp, qd = q2(pods, dev)
                bill, due = bill_of((qp, qd)), t + round(deliver(rng) + 0.36)
            nxt = bill_of(q2(min(pods, left_at), dev_then) if due is None else q2(left_at, 10))
            can = max(0, min(fin["retained"] / 100, c - bill - nxt))
            track[t].append(can)
            if first_ is None and can >= 3000:
                first_ = t
        firsts.append(first_ if first_ is not None else 99)
    q = lambda x, z: sorted(x)[int(z * (len(x) - 1))]
    return [TODAY + timedelta(q(firsts, z)) for z in (0.2, 0.5, 0.8)], q(track[20], 0.5), q(track[20], 0.2)


(first_20, first_50, first_80), mid, low = futures()
print(f"it should reach ₱3,000 or more: 1 time in 5 by {first_20:%a %-d %b}, half the time by {first_50:%a %-d %b}, 4 in 5 by {first_80:%a %-d %b}; on 14 Jan about ₱{mid:,.0f} (4 in 5: ₱{low:,.0f} or more)")

# --------------------------------------------------------------------- 4. this batch, and money coming in from buyers
head("4. This batch against the ones before, and money coming in")
arr = [T(b["arrived"][:19]) + timedelta(hours=8) for b in S["batches"]]        # stored in UTC, shown in Manila time
age = NOW - arr[-1]
same = [sum(q for a, q in sold if s <= a < min(s + age, arr[i + 1] if i + 1 < len(arr) else NOW)) for i, s in enumerate(arr)]
lo_, hi_ = min(same[:-1]), max(same[:-1])
verdict = "Faster" if same[-1] > hi_ else "Slower" if same[-1] < lo_ else "Usual"
print(f"Batch {len(arr)}: {same[-1]} pods in {age.total_seconds() / 86400:.1f} days; Batches 1 to 4 by the same moment: {same[:-1]} -> {verdict}")
for d in (3, 5, 7, 9, 10, 12):
    n = sum(1 for i, s in enumerate(arr[:-1]) if s + timedelta(d) <= arr[i + 1] and level(s + timedelta(d)) > 0)
    print(f"   after {d} days: {n} earlier batches still had pods to sell" + ("" if n >= 3 else "  -> too few to compare, hide the range"))
until = TODAY + timedelta(6)
print(f"of {p(owed)} owed, by {until:%a %-d %b}: about {p(average(week_in))}; at least {p(at_least(week_in, 0.2))} 4 times in 5; range {p(at_least(week_in, 0.1))} to {p(at_least(week_in, 0.9))}")


def replay(day, horizon, speeds):
    """What the odds said on the morning of `day` about buyers' payments in the next `horizon` days, and what came."""
    pool, open_, came = [], [], 0
    for sold_on, total, pays in S["credit_sales"]:
        s_ = D(sold_on)
        if s_ >= day:
            continue
        left = total - sum(c for d, c in pays if D(d) < day)
        came += sum(c for d, c in pays if day <= D(d) < day + timedelta(horizon))
        if left <= 0:
            pool.append((max(D(d) for d, _ in pays) - s_).days)
        else:
            open_.append(((day - s_).days, math.ceil(left / 1000)))
    pool.sort()
    rank = lambda z: pool[math.ceil(z * len(pool)) - 1]
    very_late = max(rank(0.95), rank(0.8) + 7) if len(pool) >= 10 else 30
    dist = defaultdict(float)
    for sc, _ in speeds:
        out = [1.0]
        for age, steps in open_:
            rest = [x for x in (math.ceil(d * sc - 1e-9) for d in pool) if x >= age]
            q = sum(x <= age + horizon - 1 for x in rest) / len(rest) if rest and age <= very_late else 0.0
            if q > 0:
                new = [0.0] * (len(out) + steps)
                for i, v in enumerate(out):
                    new[i] += v * (1 - q)
                    new[i + steps] += v * q
                out = new
        for i, v in enumerate(out):
            dist[i * 1000] += v / len(speeds)
    return sorted(dist.items()), came


print("how honest is '4 times in 5'? buyers' payments over the next 7 days, replayed each morning from 10 Nov to 18 Dec")
honest = {}
for name, sp in (("one speed, as the app does now", USUAL), ("slow / usual / fast", SPEEDS)):
    got = [replay(date(2026, 11, 10) + timedelta(i), 7, sp) for i in range(39)]
    hit = sum(came >= at_least(d, 0.2) - 1 for d, came in got) / len(got)
    miss = sum(abs(average(d) - came) for d, came in got) / len(got)
    honest[name] = hit
    print(f"   {name:31s} the '4 in 5' figure was reached {hit:.0%} of {len(got)} mornings; the average was off by {p(miss)}")
turn = defaultdict(int)
for a, c, _ in S["open_balances"]:
    if a <= CR["late_after"]:
        turn[TODAY + timedelta(CR["late_after"] + 1 - a)] += c
soon = sorted(turn.items())[:4]
print("turns late next: " + ", ".join(f"{d:%a %-d %b} {p(c)}" for d, c in soon) + f", {p(sum(c for _, c in soon))} in all")

# ---------------------------------------------------------------------------------------------------- 5. this month
head("5. This month, 1 to 25 December")
O, OL = APP["opp_month"], APP["opp_last_month"]
tax3 = round(APP["finance"]["end"]["net"] * 0.03)
ok("tax at 3% so far", tax3, RISK["tax"]["at_3pct_to_date_cents"])
big = max(S["expenses"], key=lambda r: r[2])
all_exp = sum(r[2] for r in S["expenses"])
word = {"green": "On track", "amber": "Watch", "red": "Act now", None: ""}
month_rows = [
    ("Net profit", p(MONTH["cur"]["net_profit_cents"]), p(LAST["cur"]["net_profit_cents"]), None),
    ("Sold a day", p(MONTH["per_day"]["net_cents"]), p(LAST["per_day"]["net_cents"]), None),
    ("Gross margin", f"{MONTH['ratios']['margin_pct']}%", f"{LAST['ratios']['margin_pct']}%", None),
    ("Lost to empty shelves", "about " + p(O["lost"]["low_cents"]), "about " + p(OL["lost"]["low_cents"]), O["status"]["lost"]),
    ("Cash from running the shop", p(made), p(LAST["cash"]["made_cents"]), MONTH["cash"]["made_status"]),
    ("Owed, in days of sales", f"{owed_days:.1f} days", f"{MONTH['owed_days']['at_prev_end']:.1f} days", MONTH["owed_days"]["status"]),
]
for r in month_rows:
    print(f"   {r[0]:28s} {r[1]:>12s}   November {r[2]:>13s}   {word[r[3]]}")
wk = APP["week"]["cur"]
print(f"this week so far: gross profit {p(wk['gross_profit_cents'])}, net profit {p(wk['net_profit_cents'])}, because of one 'Other' expense of {p(big[2])} on {D(big[0]):%-d %b} "
      f"({big[2] / all_exp:.0%} of all expenses since opening, {p(all_exp)}); without it a month of running costs is {p((all_exp - big[2]) / 60 * 30)}, not {p(run_month)}")
week_got = between(S["receipts"], "2026-12-21", "2026-12-25")
ok("received this week", week_got, APP["week"]["cash"]["in_cents"])
print(f"sold this week {p(week_net)}, on credit {week_credit / week_net:.0%}; received {p(week_got)} | tax at 3% so far {p(tax3)}")
GP_SALES = APP["month_gross_profit_on_sales_page_cents"]
print(f"gross profit in December: {p(MONTH['cur']['gross_profit_cents'])} after delivery fees (Scorecard), {p(GP_SALES)} before them (Sales, Dashboard)")
nov = [r for r in S["receipts"] if r[0] <= "2026-11-10"]
cash_nov = (sum(r[2] for r in nov) - sum(r[2] for r in S["supplier_payments"] if r[0] <= "2026-11-10" and r[3] == "company")
            - sum(r[2] for r in S["expenses"] if r[0] <= "2026-11-10"))
print(f"cash at the end of 10 Nov, the day after Batch 2 was paid: {p(cash_nov)}")

# ---------------------------------------------------------------------------------------------------- 6. to do
head("6. To do today: the rules, most urgent first")


def todo():
    left = BY
    out = []
    order = "red" if left <= 0 else "amber" if left <= 3 else "green"
    if order == "red":
        out.append(("red", "Order Batch 6 today"))
    for b in RISK["stock"]["late_batches"]:
        out.append((b["status"], f"Batch {b['batch_no']} is late: ask the supplier"))
    s6 = rows[BY]["short"]
    if s6 >= 0.10:
        out.append(("red" if s6 > 0.30 else "amber", "Batch 6's pick-up may be short of money: collect first"))
    kept = PAY["reserve_cents"]
    if kept < max(c6, least6):
        out.append(("red" if kept < least6 else "amber", "Set money aside for Batch 6" if kept < least6 else "Set more aside for Batch 6"))
    if CR["very_late_cents"] + CR["late_cents"] > 0:
        out.append((CR["status"]["buckets"], f"Collect {p(CR['very_late_cents'])}: {CR['very_late_sales']} sale is very late" if CR["very_late_cents"] else f"Collect {p(CR['late_cents'])}: late"))
    if order == "amber":
        out.append(("amber", f"Order Batch 6 by {when(BY)[:-6]}"))
    if PAY["can_pay_back_cents"] > 0:
        out.append(("amber", f"Pay the owner back {p(PAY['can_pay_back_cents'])}"))
    if RISK["tax"]["status"] == "amber":
        out.append(("amber", "Confirm the tax rate"))
    return sorted(out, key=lambda x: x[0] != "red")


TODO = todo()
for s, t in TODO:
    print(f"   {word[s]:8s} {t}")

# ------------------------------------------------------------------------------------------------ 7. the dashboard
b6, B6 = rows[BY], PLAN["target"]["batch_no"]
floor100 = lambda c: math.floor(c / 10000) * 10000
nearest100 = lambda c: round(c / 10000) * 10000
TAP = {"Set": "/sales/pnl#next-restock", "Collect": "/collectibles", "Confirm": "/sales/pnl#settings", "Order": "/restock", "Pay": "/sales/pnl#owed", "Batch": "/restock"}
HOME = {
    "as_of": f"{TODAY:%a %-d %b}, 8:38 am",
    "to_do": [{"status": word[s_], "text": t, "tap": TAP[t.split()[0]]} for s_, t in TODO[:3]],
    "more_to_do": max(0, len(TODO) - 3),
    "tiles": [
        {"label": "Can pay out", "value": p(NOW_PAY), "hint": f"Batch {B6} comes first", "tap": "/sales/pnl#distributions"},
        {"label": "Cash on hand", "value": p(cash), "hint": "all in the register", "tap": "/sales/pnl#register"},
        {"label": "Sold today", "value": p(APP["sales_today"]["net_cents"]), "hint": f"yesterday {p(APP['sales_yesterday']['net_cents'])}", "tap": "/sales"},
        {"label": "Owed by buyers", "value": p(owed), "hint": f"about {p(nearest100(average(week_in)))} by {until:%a %-d %b}", "tap": "/collectibles"},
    ],
    "next_batch": {
        "status": "On track" if BY > 3 else "Watch" if BY > 0 else "Act now",
        "title": f"Order Batch {B6} by {when(BY)[:-6]}",
        "hint": f"Or sooner, when {left_at} pods are left ({PODS} now). That way the pods outlast the delivery 9 times in 10.",
        "order": f"{b6['pods']} pods + {b6['devs']} devices", "cost": p(b6["cost"]),
        "money_by_pick_up": f"{p(floor100(b6['p20']))} or more", "money_hint": "4 times in 5",
        "money_status": "On track" if b6["short"] < 0.10 else "Watch" if b6["short"] <= 0.30 else "Act now", "tap": "/restock",
    },
    "this_batch": {
        "title": f"Batch {len(arr)} so far", "status": verdict, "value": f"{same[-1]} pods sold in {age.total_seconds() / 86400:.1f} days",
        "hint": f"Earlier batches had sold {lo_} to {hi_} by this time.", "sold": same[-1], "low": lo_, "high": hi_, "tap": "/restock?view=batches",
    },
    "month": {"title": "December so far", "before": "November",
              "rows": [{"label": a, "value": b, "before": c, "status": word[d] or None} for a, b, c, d in month_rows]},
    "last_line": {"text": "Weekly review", "tap": "/sales/scorecard"},
}
head("7. Home, " + HOME["as_of"])
for x in HOME["to_do"]:
    print(f"  [{x['status']}] {x['text']}")
print("  " + " | ".join(f"{x['label'].upper()} {x['value']} ({x['hint']})" for x in HOME["tiles"]))
n = HOME["next_batch"]
print(f"  NEXT BATCH [{n['status']}] {n['title']}. {n['hint']}\n     {n['order']} {n['cost']} | money by pick-up {n['money_by_pick_up']}, {n['money_hint']} [{n['money_status']}]")
b = HOME["this_batch"]
print(f"  {b['title'].upper()} [{b['status']}] {b['value']}. {b['hint']}")
print("  DECEMBER SO FAR  " + " | ".join(f"{r['label']} {r['value']} (Nov {r['before']})" + (f" [{r['status']}]" if r["status"] else "") for r in HOME["month"]["rows"]))
print(f"\n{CHECKS} checks, 0 failures")
if SCREEN is not sys.stdout:
    print(json.dumps(HOME, ensure_ascii=False, indent=1), file=SCREEN)
