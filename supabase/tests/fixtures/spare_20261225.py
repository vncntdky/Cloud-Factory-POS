#!/usr/bin/env python3
"""The rules of 25 Dec 2026 (the order-by day with its spare, the money odds over three weeks, Can pay out) worked out
apart from the database, for the expected values in supabase/tests.

    python3 supabase/tests/fixtures/spare_20261225.py            # the golden shop of 30 Nov, and plan_test.sql's cases
    python3 supabase/tests/fixtures/spare_20261225.py --grid     # the rows of plan_test.sql's pods_out_first and
                                                                 # pods_empty_days checks

Nothing here reads the database or copies one of its answers. The functions are the strategy consultant's own
(analysis/key-dashboard.py: chance, add_up, till, fund, wanted, runs_out, order_by) and the plan's written rules
(supabase/migrations/20261130010000_batch_plan.sql, header), fed from the consultant's records in
make_shop_20261130.py. The chances use math.lgamma, where the database adds logarithms one pod at a time; --grid also
weighs the delivery by its exact triangle (4,000 slices) next to the database's 20. Standard library only.
"""
import importlib.util
import math
import os
import sys
from collections import defaultdict
from datetime import datetime, timedelta

sys.dont_write_bytecode = True                  # leave no __pycache__ next to the fixtures
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("make_shop", os.path.join(HERE, "make_shop_20261130.py"))
S = importlib.util.module_from_spec(spec)
spec.loader.exec_module(S)                      # its own checks run; nothing is written

DAY = timedelta(days=1)
WEEKS = ((1.5, 0.6), (1.0, 1.0), (0.75, 1.4))   # a slow, a usual, a fast week: buyers' days to pay x, the shelf's pace x
USUAL = ((1.0, 1.0),)
OUT = 0.10                                      # the pods may run out first 1 time in 10
DEV = "da86a284"
rhalf = lambda x: int(math.floor(x + 0.5 + 1e-9))
up = lambda x: int(math.ceil(max(0.0, x) - 1e-9))


# ----------------------------------------------------------------------------------- 1. the pods against the delivery
def wanted(n, mean, f):
    """Chance that at least n pods are wanted when `mean` are on average (negative binomial, variance = f x mean)."""
    if n <= 0:
        return 1.0
    if mean <= 0:
        return 0.0
    r, q = mean / (f - 1), 1 / f
    return max(0.0, 1 - math.fsum(math.exp(math.lgamma(r + j) - math.lgamma(r) - math.lgamma(j + 1) + r * math.log(q)
                                           + j * math.log(1 - q)) for j in range(n)))


def triangle(lo, usual, hi, slices=20):
    us = [lo + (hi - lo) * (i + 0.5) / slices for i in range(slices)]
    ws = [(u - lo) / (usual - lo) if u < usual else (hi - u) / (hi - usual) for u in us]
    return [(u, w / math.fsum(ws)) for u, w in zip(us, ws)]


def out_first(n, d, pace, swing, seen, tri):
    """Chance that n pods run out before a batch ordered d days from now comes."""
    n, seen = math.ceil(n - 1e-12), max(7, seen)
    return 1.0 if n <= 0 else math.fsum(w * wanted(n, pace * (d + u), swing * (1 + (d + u) / seen)) for u, w in tri if d + u > 0)


def empty_days(n, pace, swing, seen, lo, usual, hi, slices=4000):
    """The days the shelf is empty, on average, before a delivery that comes lo to hi days from now: the chance the pods are
    gone x the chance it isn't here yet, over the wait."""
    n, h, seen = math.ceil(n - 1e-12), hi / slices, max(7, seen)
    late = lambda t: 1.0 if t <= lo else (hi - t) ** 2 / (hi - lo) / (hi - usual) if t > usual else 1 - (t - lo) ** 2 / (hi - lo) / (usual - lo)
    ts = [h * (i + 0.5) for i in range(slices)]
    return h * math.fsum(wanted(n, pace * t, swing * (1 + t / seen)) * late(t) for t in ts)


def order_by(n, pace, swing, seen, lo, usual, hi):
    """Days from now: the last moment when n pods outlast the delivery 9 times in 10, never after the average day."""
    if n <= 0 or pace <= 0:
        return -hi
    tri, a, b = triangle(lo, usual, hi), -hi, n / pace - usual
    if out_first(n, b, pace, swing, seen, tri) <= OUT:
        return b
    for _ in range(45):
        m = (a + b) / 2
        a, b = (a, m) if out_first(n, m, pace, swing, seen, tri) > OUT else (m, b)
    return a


def order_at(pace, swing, seen, lo, usual, hi):
    """The fewest pods that outlast a delivery ordered now 9 times in 10."""
    tri = triangle(lo, usual, hi)
    return next(n for n in range(1, 100000) if out_first(n, 0, pace, swing, seen, tri) <= OUT)


def swing_of(sold):
    m = sum(sold) / len(sold) if sold else 0
    return max(1.2, sum((x - m) ** 2 for x in sold) / (len(sold) - 1) / m) if len(sold) >= 10 and m > 0 else 3.0 if len(sold) < 10 else 1.2


# ------------------------------------------------------------------------------------------- 2. the shop at a moment
class Shop:
    """The golden shop's records as they stood at `at` (Manila), and the plan's inputs from them."""

    def __init__(self, at):
        self.at, self.today = at, at.replace(hour=0, minute=0, second=0, microsecond=0)
        self.frac = (at - self.today) / DAY
        done = [s for s in S.sales.values() if s["ok"] and s["at"] <= at]
        pays = [p for p in S.pays if p[2] <= at]
        paid = defaultdict(int)
        last = {}
        for k, bd, _, a in pays:
            paid[k] += a
            last[k] = max(last.get(k, bd), bd)
        day = lambda t: datetime.fromisoformat(t) if isinstance(t, str) else t
        # money
        self.net = sum(s["tot"] for s in done)
        # Finance counts whole business days: at a past moment, that day's later sales and payments too
        by_day = [s for s in S.sales.values() if s["ok"] and day(s["bd"]) <= at]
        self.fund0 = (sum(s["tot"] for s in by_day if s["pm"] != "unpaid") + sum(p[3] for p in S.pays if day(p[1]) <= at)
                      - sum(a for _, a, d, src in S.BPAY if src == "company" and day(d) <= at)
                      - sum(e[2] for e in S.EXPENSES if day(e[0]) <= at) - sum(r[1] for r in S.RELEASES if day(r[0]) <= at))
        first = min(day(s["bd"]) for s in done)
        self.run_day = sum(e[2] for e in S.EXPENSES if day(e[0]) <= at) / ((self.today - first).days + 1)
        self.credit_share = sum(s["tot"] for s in done if s["pm"] == "unpaid") / self.net
        credit = [s for s in done if s["pm"] == "unpaid"]
        self.pool = sorted((day(last[s["k"]]) - day(s["bd"])).days for s in credit if paid[s["k"]] == s["tot"])
        rank = lambda q: self.pool[math.ceil(q * len(self.pool)) - 1]
        self.very_late = max(rank(0.95), rank(0.8) + 7)
        owing = sorted((s for s in credit if paid[s["k"]] < s["tot"]), key=lambda s: s["bd"])
        self.ages = [(self.today - day(s["bd"])).days for s in owing]
        self.steps = [math.ceil((s["tot"] - paid[s["k"]]) / 1000) for s in owing]
        # the shelf: pods and devices, their sales, the batches that came
        kind = lambda pid: "device" if pid == DEV else "pod"
        recs = [r for r in S.recs if r["t"] <= at]
        self.arr = {b: min(r["t"] for r in recs if r["batch"] == b) for b in sorted({r["batch"] for r in recs if r["batch"]})}
        self.moves = {k: sorted((r["t"], r["d"]) for r in recs if kind(r["pid"]) == k) for k in ("pod", "device")}
        self.level = lambda k, t: sum(d for m, d in self.moves[k] if m <= t)
        self.lines = [(S.sales[k]["at"], pid, q) for k in (s["k"] for s in done) for pid, q in S.items[k].items()]
        self.sold = {k: sorted((t, q) for t, pid, q in self.lines if kind(pid) == k) for k in ("pod", "device")}
        self.pods, self.devs = self.level("pod", at), self.level("device", at)
        self.full = []                          # pods sold on each full day that began with pods on the shelf
        d = min(self.arr.values()).replace(hour=0, minute=0, second=0, microsecond=0)
        while d < self.today:
            if self.level("pod", d - timedelta(microseconds=1)) > 0:
                self.full.append(sum(q for t, q in self.sold["pod"] if d <= t < d + DAY))
            d += DAY
        self.swing, self.seen = swing_of(self.full), len(self.full)
        self.steady(done)
        self.delivery()

    def steady(self, done):
        """The pods' and devices' steady pace (batch_plan.sql, 1a and 1b)."""
        nos = sorted(self.arr)
        cur, lives = nos[-1], []
        for a, b in zip(nos, nos[1:]):
            z = [(t, q) for t, q in self.sold["pod"] if self.arr[a] <= t < self.arr[b]]
            lives.append((sum(q for _, q in z), max(1.0, (max(t for t, _ in z) - self.arr[a]) / DAY)))
        mu = sum(x for x, _ in lives) / sum(y for _, y in lives)
        c = self.arr[cur]
        lvl, out = 0, None                      # when the whole shelf last ran out before this batch came
        for t, d in sorted(self.moves["pod"] + self.moves["device"]):
            if t < c:
                lvl += d
                if lvl <= 0 and d < 0:
                    out = t
        times = sorted({t for k in self.sold for t, _ in self.sold[k] if t >= c})
        burst = times[0] if times else None
        for x, y in zip(times, times[1:]):
            if y - x >= timedelta(hours=1):
                break
            burst = y
        since = [(t, q) for t, q in self.sold["pod"] if t >= c]
        wait = min((c - out) / DAY * mu, sum(q for t, q in since if burst and t <= burst))
        self.pace = (sum(q for _, q in since) - wait + 7 * mu) / ((self.at - c) / DAY + 7)
        dev = [(t, q) for t, q in self.sold["device"] if t >= c and t > (burst or c)]
        lvl, gone = 0, self.at
        for t, d in self.moves["device"]:
            lvl += d
            if lvl <= 0 and d < 0:
                gone = t
        if self.devs > 0:
            gone = self.at
        first = {}
        for s in done:
            b = S.buyer[s["k"]]
            first[b] = min(first.get(b, s["at"]), s["at"])
        nu = sum(self.arr[nos[-2]] <= t < c for t in first.values()) / lives[-1][1]
        self.pace_d = (sum(q for _, q in dev) + 7 * nu) / ((gone - (burst or c)) / DAY + 7)

    def delivery(self):
        days = [(datetime.fromisoformat(b["received"]) - datetime.fromisoformat(b["ordered"])).days for n, b in S.BATCHES.items()
                if b["ordered"] and n in self.arr]
        self.L = max(1.0, (sum(days) + 7) / (len(days) + 1))
        self.sd = max(0.25, math.sqrt((sum((x - self.L) ** 2 for x in days) + 2 * (self.L / 4) ** 2) / (len(days) + 1)))
        self.lo, self.hi = max(0.5, self.L - 2), self.L + 3
        order = sorted(datetime.fromisoformat(S.BATCHES[n]["ordered"] or S.BATCHES[n]["received"]) for n in self.arr)
        self.order_days = order
        self.R = min(30.0, max(7.0, (order[-1] - order[0]).days / (len(order) - 1)))
        per = {"pod": [], "device": []}
        for _, pid, q in self.lines:
            per["device" if pid == DEV else "pod"].append(q)
        self.lump = {k: sum(q * q for q in v) / sum(v) if v else 1.0 for k, v in per.items()}

    # ----------------------------------------------------------------------------------------- 3. the money, exactly
    def chance(self, age, pool, day):
        if day < 0 or age > self.very_late:
            return 0.0
        rest = [d for d in pool if d >= age]
        return sum(d <= age + day for d in rest) / len(rest) if rest else 0.0

    def add_up(self, pool, day):
        out = [1.0]
        for steps, age in zip(self.steps, self.ages):
            q = self.chance(age, pool, day)
            if q > 0:
                new = [0.0] * (len(out) + steps)
                for i, v in enumerate(out):
                    new[i] += v * (1 - q)
                    new[i + steps] += v * q
                out = new
        return out

    def till(self, x, j, pool, k, prices=(34000, 35000)):
        """The shelf's own sales by x days from now: the cash part at once, the credit part after the buyers' days."""
        c = 0.0
        for n, v, price in ((self.pods, self.pace * k, prices[0]), (self.devs, self.pace_d * k, prices[1])):
            if n <= 0 or v <= 0:
                continue
            c += min(n, v * x) * price * (1 - self.credit_share)
            for g in range(n):
                t = (g + 0.5) / v
                if t >= x:
                    break
                left = j - math.floor(self.frac + t)
                if left >= 0:
                    c += price * self.credit_share * sum(d <= left for d in pool) / len(pool)
        return c

    def money(self, x, j, sc, k, due=0, new=True, stretch=1.0):
        """{centavos: chance} in the fund x days from now, buyers' money counted to the end of day j."""
        pool = [math.ceil(math.ceil(d * stretch - 1e-9) * sc - 1e-9) for d in self.pool]
        base = self.fund0 - self.run_day * x - due + (self.till(x, j, pool, k) if new else 0)
        return [(base + i * 1000, q) for i, q in enumerate(self.add_up(pool, j)) if q > 0]

    def pickup_days(self, start, lo, usual, hi):
        if hi - lo < 1e-9:
            return [(math.floor(self.frac + start + usual), start + usual, 1.0)]
        pk = []
        for k in range(math.floor(self.frac + start + lo), math.ceil(self.frac + start + hi) + 1):
            x, u = k + 0.5 - self.frac, k + 0.5 - self.frac - start
            if lo < u < hi:
                pk.append((k, x, (u - lo) / (usual - lo) / (hi - lo) if u < usual else (hi - u) / (hi - usual) / (hi - lo)))
        t = sum(w for *_, w in pk)
        return [(k, x, w / t) for k, x, w in pk]

    def fund(self, cost, start=0.0, lead=None, due=0, weeks=WEEKS, stretch=1.0):
        """The odds on pick-up of a batch ordered `start` days from now, the weeks put together."""
        pk = self.pickup_days(start, *(lead or (self.lo, self.L, self.hi)))
        dist, wait = [], 0.0
        for sc, k_ in weeks:
            for k, x, w in pk:
                dist += [(v, q * w / len(weeks)) for v, q in self.money(x, k - 1, sc, k_, due, stretch=stretch)]
            cum, d = 0.0, pk[0][0]              # days waited: the chance it is short on the pick-up day and each day after
            while True:
                cum += sum(w for k, _, w in pk if k == d)
                s = sum(q for v, q in self.money(pk[0][1] + d - pk[0][0], d - 1, sc, k_, due, stretch=stretch) if v < cost)
                wait += cum * s / len(weeks)
                if d >= pk[-1][0] and (s < 0.001 or d >= pk[-1][0] + 60):
                    break
                d += 1
        dist.sort()
        at_least = lambda q: next(v for v, c in run(dist) if c >= q - 1e-12)
        return dict(mean=sum(v * w for v, w in dist), p5=at_least(0.05), p20=at_least(0.2), p50=at_least(0.5),
                    short=sum(w for v, w in dist if v < cost), gap=sum(max(0, cost - v) * w for v, w in dist), wait=wait,
                    first=self.today + pk[0][0] * DAY, last=self.today + pk[-1][0] * DAY, dist=dist)

    def paid_at_order(self, cost, weeks=WEEKS):
        """Days until the fund holds the cost, the shelf's own sales left out: the chance it is short at each day's end."""
        t = 0.0
        for sc, k_ in weeks:
            for d in range(61):
                s = sum(q for v, q in self.money(d + 1 - self.frac, d, sc, k_, new=False) if v < cost)
                t += s / len(weeks)
                if s < 0.001:
                    break
        return t

    def cover_day(self, cents):
        for d in range(61):
            p = sum(sum(q for v, q in self.money(d + 1 - self.frac, d, sc, k_) if v >= cents) for sc, k_ in WEEKS) / len(WEEKS)
            if p >= 0.9:
                return self.today + d * DAY, p
        return None, None

    # ----------------------------------------------------------------------------- 4. the plan: day, range, order
    def plan(self, otw=None):
        """otw: the batch on the way {pods, devices, due (days from now), owed}."""
        P = {}
        pods = self.pods + (otw["pods"] if otw else 0)
        P["average_by"] = pods / self.pace - self.L
        P["order_by"] = order_by(pods, self.pace, self.swing, self.seen, self.lo, self.L, self.hi)
        tri = triangle(self.lo, self.L, self.hi)
        P["out_first_now"] = out_first(pods, 0, self.pace, self.swing, self.seen, tri)
        P["order_at"] = order_at(self.pace, self.swing, self.seen, self.lo, self.L, self.hi)
        o = max(0.0, P["order_by"])
        P["order_in"] = o
        F = self.fund(0, start=o, due=otw["owed"] if otw else 0)
        P["fund"], cap = F, max(0.0, F["p20"])
        # what is left when it arrives: pod buyers wait, device buyers don't
        a, pre = o + self.L, []
        net = self.pods - self.pace * a + (otw["pods"] if otw and otw["due"] <= a else 0)
        lvl, prev = float(self.devs), 0.0
        if otw and otw["due"] <= a:
            lvl, prev = max(0.0, lvl - self.pace_d * otw["due"]) + otw["devices"], otw["due"]
        left_d = max(0.0, lvl - self.pace_d * (a - prev))
        spare = lambda v, k: 1.645 * math.sqrt((self.L + self.R) * v * self.lump[k] + v * v * self.sd ** 2)
        exact = (max(0.0, self.pace * self.R - net + spare(self.pace, "pod")), max(0.0, self.pace_d * self.R - left_d + spare(self.pace_d, "device")))
        need = (up(exact[0]), up(exact[1]))
        gap = max(7.0, self.L)
        least = [up(self.pace * gap - net), up(self.pace_d * gap - left_d)]
        fa, fb = 17400, 225                     # the fees' line over 30, 30 and 40 pieces: 239, 244 and 264 pesos
        margin = (self.pace * 17500 + self.pace_d * 15000) / (self.pace + self.pace_d)
        extra = max(0, up(fa / (0.1 * margin - fb)) - sum(least))          # the fee floor, added in the need's shape
        add = rhalf(extra * exact[0] / sum(exact)) if sum(exact) > 0 else extra
        least = [least[0] + add, least[1] + extra - add]
        most = [max(least[0], min(need[0], up(30 * self.pace - net))), max(least[1], min(need[1], up(30 * self.pace_d - left_d)))]
        cost = lambda q: q[0] * 16500 + q[1] * 20000 + (rhalf(fa + fb * sum(q)) if sum(q) else 0)

        def path(t):
            if t <= sum(least):
                q = rhalf(t * least[0] / sum(least))
            else:
                q = least[0] + rhalf((t - sum(least)) * (most[0] - least[0]) / (sum(most) - sum(least)))
            return q, t - q
        n = max(t for t in range(sum(most) + 1) if cost(path(t)) <= cap)
        order = path(n)
        after = lambda q: max(0.0, self.L + order_by(q[0] + net, self.pace, self.swing, self.seen, self.lo, self.L, self.hi)) + o
        P.update(cap=cap, need=need, need_cost=cost(need), min=tuple(least), min_cost=cost(least), max=tuple(most), max_cost=cost(most),
                 order=order, cost=cost(order), next_order_by=after(order), left_d=left_d, net=net,
                 status="short" if n < sum(least) else "at_max" if n == sum(most) else "at_min" if n == sum(least) else "between",
                 next_before_arrival=after(order) < a - 1e-9,
                 cover_80=max(0, cost(least) - F["p20"]), cover_95=max(0, cost(least) - F["p5"]),
                 needed=sum(w for v, w in F["dist"] if v < cost(least)), short=sum(w for v, w in F["dist"] if v < cost(order)),
                 split=self.split(order[0]))
        return P

    def split(self, n):
        """The pods by flavour (batch_plan.sql, step 7)."""
        c = self.arr[max(self.arr)]
        mine = sorted({r["pid"] for r in S.recs if r["batch"] == max(self.arr) and r["pid"] != DEV})
        level = {p: sum(r["d"] for r in S.recs if r["pid"] == p and r["t"] <= self.at) for p in mine}
        z = {p: [(t, q) for t, pid, q in self.lines if pid == p and t >= c] for p in mine}
        on = {p: ((max(t for t, _ in z[p]) if level[p] <= 0 else self.at) - c) / DAY for p in mine}
        bar = sum(q for p in mine for _, q in z[p]) / sum(on.values())
        speed = {p: (sum(q for _, q in z[p]) + 7 * bar) / (on[p] + 7) for p in mine}
        share = {p: speed[p] / sum(speed.values()) if any(speed.values()) else 1 / len(mine) for p in mine}
        want = {p: max(0.0, share[p] * (n + sum(level.values())) - level[p]) for p in mine}
        k = n / sum(want.values())
        got = {p: math.floor(want[p] * k) for p in mine}
        rest = sorted(mine, key=lambda p: (-round(want[p] * k - got[p], 9), max((t for t, _ in z[p]), default=self.at), S.prod[p]["name"]))
        for p in rest[:n - sum(got.values())]:
            got[p] += 1
        return {S.prod[p]["name"]: v for p, v in got.items()}


def run(dist):
    c = 0.0
    for v, w in dist:
        c += w
        yield v, c


# ------------------------------------------------------------------------------------------------------ 5. the output
def grid():
    """Rows for plan_test.sql: pods, days, pace, swing, days seen, fastest, usual, slowest | 20 slices | the exact triangle."""
    cases = [(n, d, 2.763, 3.47, 52, 4.5, 6.5, 9.5) for n in (1, 10, 20, 32, 44, 70) for d in (-3, 0, 3.4783, 9)]
    cases += [(n, d, 3.045, 3, 4, 5, 7, 10) for n in (3, 13, 36) for d in (-6, 0, 2)]
    cases += [(12, 1, 0.4, 1.2, 30, 0.5, 1, 4), (0.4, 0, 1, 2, 10, 5, 7, 10), (150, 4, 12, 6, 20, 5, 7, 10),
              (60, 2, 5, 1.2, 200, 3, 3, 6), (900, 0, 120, 4, 40, 5, 7, 10), (3000, 0, 400, 8, 60, 5, 7, 10)]
    for c in cases:
        n, d, pace, swing, seen, lo, usual, hi = c
        t20 = triangle(lo, usual, hi) if usual > lo else [(u, w) for u, w in one_sided(lo, hi, 20)]
        exact = triangle(lo, usual, hi, 4000) if usual > lo else one_sided(lo, hi, 4000)
        print("  (" + ", ".join(str(x) for x in c) + f", {out_first(n, d, pace, swing, seen, t20):.9f}, "
              f"{out_first(n, d, pace, swing, seen, exact):.6f}),")
    print("the empty days: pods, pace, swing, days seen, fastest, usual, slowest | the average over the exact triangle")
    for c in [(n, 2.763, 3.47, 52, 4.5, 6.5, 9.5) for n in (0, 1, 10, 20, 32, 44, 70)] + [
            (13, 3.045, 4.2492, 28, 5, 7, 10), (12, 0.4, 1.2, 30, 0.5, 1, 4), (60, 5, 1.2, 200, 3, 3, 6), (900, 120, 4, 40, 5, 7, 10)]:
        print("  (" + ", ".join(str(x) for x in c) + f", {empty_days(*c):.5f}),")


def one_sided(lo, hi, slices):
    us = [lo + (hi - lo) * (i + 0.5) / slices for i in range(slices)]
    t = math.fsum(hi - u for u in us)
    return [(u, (hi - u) / t) for u in us]


def show(name, sh, P):
    t = lambda d: (sh.at + d * DAY).strftime("%a %-d %b %H:%M")
    F = P["fund"]
    print(f"\n{name}: {sh.at:%a %-d %b %H:%M}, {sh.pods} pods and {sh.devs} devices on the shelf")
    print(f"  pods {sh.pace:.4f} a day, devices {sh.pace_d:.4f}; swing {sh.swing:.4f} over {sh.seen} days; delivery {sh.lo}-{sh.L}-{sh.hi}, spread {sh.sd:.2f}, every {sh.R} days")
    print(f"  order by {t(P['order_by'])} ({P['order_by']:.4f} days), on average {t(P['average_by'])}; run out first, ordered now {P['out_first_now']:.4f}; order at {P['order_at']} pods")
    print(f"  need {P['need']} {P['need_cost'] / 100:,.2f} | Minimum {P['min']} {P['min_cost'] / 100:,.2f} | Maximum {P['max']} {P['max_cost'] / 100:,.2f} | "
          f"order {P['order']} {P['cost'] / 100:,.2f} ({P['status']}, next before arrival: {P['next_before_arrival']}), batch after by {t(P['next_order_by'])}")
    print(f"  fund on pick-up {F['first']:%-d %b} to {F['last']:%-d %b}: mean {F['mean'] / 100:,.2f}, P5 {F['p5'] / 100:,.2f}, P20 {F['p20'] / 100:,.2f}, P50 {F['p50'] / 100:,.2f}; short of the order {P['short']:.4f}")
    print(f"  owner money for the Minimum: {P['cover_80'] / 100:,.2f} (4 in 5), {P['cover_95'] / 100:,.2f} (19 in 20), needed {P['needed']:.4f}")
    print("  flavours: " + ", ".join(f"{k} {v}" for k, v in sorted(P["split"].items(), key=lambda x: (-x[1], x[0]))) + f"; devices {P['order'][1]}")


def odds(name, f):
    print(f"  {name}: mean {f['mean'] / 100:,.2f}, P5 {f['p5'] / 100:,.2f}, P20 {f['p20'] / 100:,.2f}, P50 {f['p50'] / 100:,.2f}, short {f['short']:.4f}, gap {f['gap'] / 100:,.2f}, wait {f['wait']:.4f} days")


def register(sh, short_at_order, odds_, gone=0.0):
    """Risk's register: expected pesos by risk (the likelihoods of R3, R5 and R6 assumed at 50%, 5% and 10%)."""
    E = 334351 / 7                              # an empty day, unrounded (golden_test.sql: a week without a delivery)
    lead = (sh.lo - gone, sh.L - gone, sh.hi - gone)                   # gone: days since a batch on the way was ordered
    p = out_first(sh.pods, 0, sh.pace, sh.swing, sh.seen, triangle(*lead))
    empty = empty_days(sh.pods, sh.pace, sh.swing, sh.seen, *lead)
    print(f"  the pods run out before the next delivery {p:.4f}: {empty:.4f} empty days on average, {empty / p:.4f} when it happens = {empty / p * E / 100:,.2f}")
    r = dict(R1=empty * E, R2=odds_["wait"] * E, R3=0.5 * rhalf(0.03 * sh.net), R4=0.6 * E, R5=0.05 * 334351,
             R6=0.1 * min(423200, short_at_order), R7=22229)
    rank = sorted(r, key=lambda k: (-rhalf(r[k]), k))
    print("  register: " + ", ".join(f"{k} {r[k] / 100:,.2f}" for k in rank) + f" = {sum(rhalf(v) for v in r.values()) / 100:,.2f}")


def golden():
    A = Shop(datetime(2026, 11, 30, 18, 45))
    PA = A.plan()
    show("State A", A, PA)
    print("one usual week on Batch 4 as advised (the figures golden_test.sql had before 25 Dec):")
    odds("5,639, 5-7-10", A.fund(563900, weeks=USUAL))
    print("three weeks:")
    odds("5,639, 5-7-10", A.fund(563900))
    odds("5,639, a fixed 5 days", A.fund(563900, lead=(5, 5, 5)))
    odds("5,639, buyers 1.5 times slower", A.fund(563900, stretch=1.5))
    f = A.fund(PA["cost"], start=PA["order_in"])
    odds("the plan's order", f)
    print(f"  short at order {(PA['cost'] - A.fund0) / 100:,.2f}; paid at order {A.paid_at_order(PA['cost']):.4f} days")
    register(A, PA["cost"] - A.fund0, f)
    soon = [sum(i * 1000 * q for i, q in enumerate(A.add_up([math.ceil(d * sc - 1e-9) for d in A.pool], 6))) for sc, _ in WEEKS]
    print(f"  buyers should pay within 7 days: {sum(soon) / 3 / 100:,.2f} of {sum(A.steps) * 10:,}")
    # the night after Batch 3 came, 30 pods on the shelf: the order-by day is still ahead
    H = Shop(datetime(2026, 11, 29, 4, 0))
    PH = H.plan()
    show("29 Nov 04:00", H, PH)
    odds("the plan's order", H.fund(PH["cost"], start=PH["order_in"]))
    # Batch 4 on the way: 23 pods + 8 devices, 5,639 owed, ordered at 18:46
    B = Shop(datetime(2026, 11, 30, 18, 47))
    B.order_days = B.order_days + [datetime(2026, 11, 30)]
    B.R = min(30.0, max(7.0, (B.order_days[-1] - B.order_days[0]).days / (len(B.order_days) - 1)))
    gone = 1 / 1440
    PB = B.plan(dict(pods=23, devices=8, due=B.L - gone, owed=563900))
    show("State B (Batch 5)", B, PB)
    print(f"  devices left when Batch 5 comes {PB['left_d']:.2f}")
    f = B.fund(563900, lead=(B.lo - gone, B.L - gone, B.hi - gone))
    odds("Batch 4's 5,639 on pick-up", f)
    w = B.paid_at_order(563900)
    print(f"  paid at order {w:.4f} days = {w * 334351 / 7 / 100:,.2f}; both batches paid by {B.cover_day(563900 + PB['cost'])}")
    register(B, 563900 - B.fund0, f, gone)
    # State C (e2e/fixtures/make.sh): a bigger Batch 4 (50 pods + 10 devices, 10,494) and 8,000 of the owner's money kept in
    B.fund0 += 800000
    PC = B.plan(dict(pods=50, devices=10, due=B.L - gone, owed=1049400))
    show("State C (Batch 5)", B, PC)
    print(f"  devices left when Batch 5 comes {PC['left_d']:.2f}")
    odds("Batch 4's 10,494 on pick-up", B.fund(1049400, lead=(B.lo - gone, B.L - gone, B.hi - gone)))
    print(f"  both batches paid by {B.cover_day(1049400 + PC['cost'])}")


def cases():
    """plan_test.sql's shop: three batches, pods sold on 10 full days that began with pods."""
    sold = [2, 0, 3, 0, 5, 4, 0, 4, 1, 2]
    pace, sw = (3 + 7 * 18 / (98 / 12)) / (31 / 12 + 7), swing_of(sold)
    print(f"\nplan_test.sql: {len(sold)} days, swing {sw:.4f}, pace {pace:.4f}, order at {order_at(pace, sw, 10, 5, 7, 10)} pods")
    for n in (3, 15, 43, 60):
        print(f"  {n} pods: order by {order_by(n, pace, sw, 10, 5, 7, 10):+.4f} days, on average {n / pace - 7:+.4f}; run out first, ordered now "
              f"{out_first(n, 0, pace, sw, 10, triangle(5, 7, 10)):.4f}")
    for name, n in (("4 pods for 10.46 buyers waiting", 4), ("25 pods", 25), ("the Maximum's 47", 47)):
        left = n - (7 * pace - 3)
        print(f"  the batch after {name}: {max(0, 7 + order_by(left, pace, sw, 10, 5, 7, 10)):.4f} days on")


if __name__ == "__main__":
    if "--grid" in sys.argv:
        grid()
    else:
        golden()
        cases()
