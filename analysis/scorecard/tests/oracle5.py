"""Independent recompute of the empty-shelf split, written from the RULES only (not from any SQL).
oracle5 (fix-work/fix3, 30 Nov): oracle3 (rule A) with the main session's decisions of 30 Nov:
  D1 payment step 0 (dated the order day and entered with the order -> at the order moment, even on a same-day arrival);
  D2 rule B exact (a group no batch restock ended: the earliest by order moment of the batches on the way at its end);
  D3 company due = full cost - every owner/investment payment entered by N, whatever its moment;
  D4 profit a piece = Finance's gross profit / the pieces of the same business days (gpp_pieces below);
  D5 the order lines of an on-the-way batch as they are now (not by their entry time);
  D6 each payment moment's 'known' flag (the first payment ahead's flag is counted_from_time_known).
oracle3 (fix-work/fix2, 29 Nov): recheck/oracle.py with the payment moment of RULE A (see the comment at "payment moments").
Brute force: each empty second is classified at its middle; where two neighbouring seconds differ, the switch is found by
bisection to 1e-6 s. The money-enough moment is found the same way.

  python3 -I split.py <raw.json> <N epoch> <today YYYY-MM-DD> [period back] [--ordered3 YYYY-MM-DD]

raw.json: the compact pull (rawB.json format). Everything is taken "as of N": rows created after N are dropped, a batch's
received_on counts only once its first restock movement is at or before N."""
import json, sys, bisect, math
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP

MNL = 8 * 3600
EPOCH0 = date(1970, 1, 1).toordinal()


def mdate(t):                      # Manila day of a moment
    return date.fromordinal(EPOCH0 + int(math.floor((t + MNL) / 86400)))


def mmid(d):                       # Manila midnight of a day, as epoch
    return (d.toordinal() - EPOCH0) * 86400 - MNL


def eod(d):                        # 23:59:59 Manila of a day
    return mmid(d) + 86400 - 1


def D(s):
    return date.fromisoformat(s) if s else None


def hround(x, nd=0):               # Postgres numeric round: half away from zero
    q = Decimal(1).scaleb(-nd)
    return float(Decimal(repr(x)).quantize(q, rounding=ROUND_HALF_UP))


def fmt(t):
    if t is None:
        return None
    d = mdate(t)
    s = (t + MNL) - math.floor((t + MNL) / 86400) * 86400
    return f"{d.isoformat()}T{int(s // 3600):02d}:{int(s % 3600 // 60):02d}"


def fmts(t):
    if t is None:
        return None
    d = mdate(t)
    s = (t + MNL) - math.floor((t + MNL) / 86400) * 86400
    return f"{d.isoformat()} {int(s // 3600):02d}:{int(s % 3600 // 60):02d}:{s % 60:06.3f}"


class Shop:
    def __init__(self, raw, N, ordered_override=None):
        self.N = N
        self.raw = raw
        mov = [m for m in raw['mov'] if m[5] <= N]          # [p, kind, delta, unit_cost, batch_no, at, sale]
        self.mov = mov
        sales = [list(s[:7]) for s in raw['sales'] if s[5] <= N]      # [k, bdate, status, total, method, at, voided_at]
        for s in sales:                                     # RECHECK: a sale voided after N was still completed at N
            if s[2] != 'completed' and s[6] is not None and s[6] > N:
                s[2] = 'completed'
        self.sales = sales
        comp = {s[0] for s in sales if s[2] == 'completed'}
        self.items = [i for i in raw['items'] if i[0] in {s[0] for s in sales}]
        spay = [p for p in raw['spay'] if p[3] <= N]
        bpay = [p for p in raw['bpay'] if p[4] <= N]        # [batch_no, amount, paid_on, source, at]
        exp = [x for x in raw['exp'] if x[3] <= N]          # [spent_on, category, amount, at]
        rel = [r for r in (raw['rel'] or []) if r[2] <= N]
        cap = [c for c in (raw['cap'] or []) if c[2] <= N]
        self.bp = raw['tax_bp']
        # batch restocks
        self.br = sorted([(m[5], m[4]) for m in mov if m[1] in ('opening', 'restock') and m[2] > 0 and m[4] is not None])
        arrival = {}
        for t, b in self.br:
            arrival.setdefault(b, t)
        # batches
        B = {}
        for no, rec, ordd, created, sh, tx, mo, ot in raw['batches']:
            if created > N and no not in arrival:          # RECHECK: entered by N, or its first restock is in by N
                continue
            if ordered_override and no in ordered_override:
                ordd = ordered_override[no]
            b = dict(no=no, received_on=D(rec) if no in arrival else None, ordered_on=D(ordd), created=created,
                     fees=sh + tx + mo + ot, arrival=arrival.get(no))
            o = b['ordered_on']
            b['O'] = None if o is None else (created if mdate(created) == o else mmid(o) + 12 * 3600)
            if b['arrival'] is not None:
                pcs = sum(m[2] * (m[3] or 0) for m in mov if m[4] == no and m[1] in ('opening', 'restock') and m[2] > 0)
            else:                                           # D5: the lines it has now (the batch is entered by N here)
                pcs = sum(l[2] * (l[3] or 0) for l in raw['lines'] if l[0] == no)
            b['cost'] = b['fees'] + pcs
            B[no] = b
        self.B = B
        # payment moments
        pays = []
        for no, amt, paid_on, src, at in bpay:
            a = B[no]['arrival'] if no in B else None
            po = D(paid_on)
            # RULE A (main session, 29 Nov, second change), the first that applies:
            #  1. dated the batch's arrival day (its received day, or the Manila day of its first restock) and the batch has
            #     arrived by N: at the arrival (paid on pick-up, never ahead; no exception for when it was entered)
            #  2. else dated the batch's order day and entered on a different day: at the order moment O (entry time if the
            #     batch was entered on its order day, else 12:00 Manila of the order day)
            #  3. else entered on the day it is dated: when entered
            #  4. else 23:59:59 Manila of the day it is dated.  A moment after N is not paid at N.
            #  D1 (30 Nov), before 1: 0. dated the batch's order day and entered with the order (the same entry time as the
            #     batch: the order form saves both at once): at the order moment O, even if the batch arrived that day.
            #  D6: 'known' = the moment's time is recorded: steps 0 and 2 -> as O's (false under the noon rule); 1, 3 -> true;
            #     4 (end of the day) -> false.
            b = B.get(no)
            if b is not None and b['ordered_on'] is not None and po == b['ordered_on'] and at == b['created']:
                mt, known = b['O'], mdate(b['created']) == b['ordered_on']
            elif a is not None and (po == mdate(a) or po == b['received_on']):
                mt, known = a, True
            elif b is not None and b['ordered_on'] is not None and po == b['ordered_on'] and mdate(at) != po:
                mt, known = b['O'], mdate(b['created']) == b['ordered_on']
            elif mdate(at) == po:
                mt, known = at, True
            else:
                mt, known = eod(po), False
            if mt > N:
                continue
            pays.append(dict(no=no, amt=amt, src=src, at=mt, known=known))
        self.pays = pays
        for no, b in B.items():
            lim = b['arrival'] if b['arrival'] is not None else N
            ah = [p for p in pays if p['no'] == no and p['src'] == 'company' and p['at'] < lim]
            b['ahead'] = sum(p['amt'] for p in ah)
            b['ahead_at'] = min(p['at'] for p in ah) if ah else None
            b['ahead_known'] = any(p['known'] for p in ah if p['at'] == b['ahead_at']) if ah else None
            # D3: every owner / investment payment entered by N (bpay is already 'entered by N'), whatever its moment
            b['company_due'] = b['cost'] - sum(p[1] for p in bpay if p[0] == no and p[3] in ('owner', 'investment'))
            b['pickup'] = max(0, b['company_due'] - b['ahead'])
            if b['O'] is not None:
                b['Oeff'] = max(b['O'], b['ahead_at']) if b['ahead'] > 0 else b['O']
            else:
                b['Oeff'] = b['ahead_at'] if b['ahead'] > 0 else None
            b['booked'] = b['O'] if b['O'] is not None else b['arrival']
            b['pay_list'] = sorted((p['at'], p['amt']) for p in pays if p['no'] == no)
        # fund entries
        fe = []
        for k, bd, st, tot, meth, at, _v in sales:
            if st == 'completed' and meth != 'unpaid':
                fe.append((min(at, eod(D(bd))), tot))
        for k, amt, bd, at in spay:
            if k in comp:
                fe.append((min(at, eod(D(bd))), amt))
        for amt, d, at in cap:
            fe.append((min(at, eod(D(d))), amt))
        for p in pays:
            if p['src'] == 'company':
                fe.append((p['at'], -p['amt']))
        for d, cat, amt, at, *_x in exp:
            fe.append((min(at, eod(D(d))), -amt))
        for amt, d, at in rel:
            fe.append((min(at, eod(D(d))), -amt))
        for m in mov:
            if m[4] is None and m[1] in ('opening', 'restock') and m[2] > 0:
                fe.append((m[5], -(m[2] * (m[3] or 0))))
        fe.sort()
        self.fe_t = [x[0] for x in fe]
        acc, self.fe_c = 0, []
        for x in fe:
            acc += x[1]
            self.fe_c.append(acc)
        ss = sorted((s[5], s[3]) for s in sales if s[2] == 'completed')
        self.ss_t = [x[0] for x in ss]
        acc, self.ss_c = 0, []
        for x in ss:
            acc += x[1]
            self.ss_c.append(acc)
        tp = sorted((x[3], x[2]) for x in exp if x[1] == 'tax')
        self.tp_t = [x[0] for x in tp]
        acc, self.tp_c = 0, []
        for x in tp:
            acc += x[1]
            self.tp_c.append(acc)
        # every moment available() can change (only used to state "the next moment available changes")
        mom = set(self.fe_t) | set(self.ss_t) | set(self.tp_t) | {p['at'] for p in pays}
        mom |= {b['booked'] for b in B.values() if b['booked'] is not None}
        self.av_moments = sorted(mom)
        self.shelf()

    @staticmethod
    def cum(ts, cs, x):
        i = bisect.bisect_right(ts, x)
        return cs[i - 1] if i else 0

    def owed(self, b, x):
        if b['booked'] is None or b['booked'] > x:
            return 0
        paid = sum(a for t, a in b['pay_list'] if t <= x)
        return max(0, b['cost'] - paid)

    def avail(self, x, own):
        fund = self.cum(self.fe_t, self.fe_c, x)
        sold = self.cum(self.ss_t, self.ss_c, x)
        tpaid = self.cum(self.tp_t, self.tp_c, x)
        tax = max(0, hround(sold * self.bp / 10000.0) - tpaid)
        other = sum(self.owed(b, x) for no, b in self.B.items() if no != own)
        return fund - tax - other

    # ── the shelf by the clock ──
    def shelf(self):
        lvl, onshelf = {}, set()
        times = []
        i, mv = 0, self.mov
        # stable order = the pull's order (created_at, id)
        order = sorted(range(len(mv)), key=lambda j: (mv[j][5], j))
        ev = []
        for j in order:
            p, kind, delta, uc, bno, at, sale = mv[j]
            lvl[p] = lvl.get(p, 0) + delta
            if lvl[p] > 0:
                onshelf.add(p)
            else:
                onshelf.discard(p)
            if ev and ev[-1][0] == at:
                ev[-1] = (at, len(onshelf))
            else:
                ev.append((at, len(onshelf)))
        self.st = [(ev[k][0], ev[k + 1][0] if k + 1 < len(ev) else self.N, ev[k][1]) for k in range(len(ev))]
        es = [(s, e) for s, e, n in self.st if n == 0 and e > s]
        groups = []
        for s, e in es:
            if not groups or any(groups[-1]['stretches'][-1][1] <= t <= s for t, b in self.br):
                groups.append(dict(stretches=[(s, e)]))
            else:
                groups[-1]['stretches'].append((s, e))
        for g in groups:
            g['g_s'] = g['stretches'][0][0]
            g['g_e'] = g['stretches'][-1][1]
            g['open'] = g['g_e'] >= self.N and self.st[-1][2] == 0
            # D2 (30 Nov): a group ended by a batch restock (one at its end moment) keeps that batch; any other group (open,
            # or ended by stock not from a batch) takes the earliest by order moment of the batches on the way at its end
            # (ordered by then: O <= end; not come by then); an open group ends at N. None if nothing was on the way.
            ended = [b for t, b in self.br if t == g['g_e']]
            if ended:
                g['batch'] = ended[0]
            else:
                way = [b for b in self.B.values() if b['O'] is not None and b['O'] <= g['g_e']
                       and (b['arrival'] is None or b['arrival'] > g['g_e'])]
                way.sort(key=lambda b: (b['O'], b['no']))
                g['batch'] = way[0]['no'] if way else None
            # round 2 (30 Nov): what ended a closed group: a restock of its batch at its end ('batch'), else the first movement
            # (pull order: created_at, id) that put a piece back at its end: a count, a void, or other stock; None while open
            if g['open']:
                g['ended_by'] = None
            elif ended:
                g['ended_by'] = 'batch'
            else:
                k = [mv[j][1] for j in order if mv[j][5] == g['g_e'] and mv[j][2] > 0]
                g['ended_by'] = (k[0] if k[0] in ('count', 'void') else 'other') if k else 'other'
            day = mdate(g['g_s'])
            rec = [b for b in self.B.values() if b['ordered_on'] and b['received_on'] and b['received_on'] >= b['ordered_on']
                   and b['no'] != g['batch'] and b['received_on'] <= day]
            rec.sort(key=lambda b: (b['received_on'], b['no']), reverse=True)
            rec = rec[:10]
            g['L'] = (sum((b['received_on'] - b['ordered_on']).days for b in rec) + 7) / (len(rec) + 1)
            g['guess'] = len(rec) == 0
        self.groups = groups
        co = [b for b in self.B.values() if b['company_due'] > 0 and b['booked'] is not None]
        co.sort(key=lambda b: (b['booked'], b['no']), reverse=True)
        self.last_cost = co[0]['cost'] if co else None

    def lead_today(self, today):
        rec = [b for b in self.B.values() if b['ordered_on'] and b['received_on'] and b['received_on'] >= b['ordered_on']
               and b['received_on'] <= today]
        rec.sort(key=lambda b: (b['received_on'], b['no']), reverse=True)
        rec = rec[:10]
        return (sum((b['received_on'] - b['ordered_on']).days for b in rec) + 7) / (len(rec) + 1), len(rec) == 0

    # ── the cause of one moment t in group g ──
    def cause(self, g, t):
        L = g['L'] * 86400
        tau = t - L
        for b in self.B.values():
            if b['Oeff'] is not None and b['Oeff'] <= tau and (b['arrival'] is None or b['arrival'] > t):
                return 'supplier'
        gb = self.B.get(g['batch']) if g['batch'] is not None else None
        N = self.N
        if gb is not None:
            if gb['company_due'] > 0:
                a1 = gb['ahead'] > 0 and tau < gb['ahead_at'] and self.avail(min(tau, N), gb['no']) < gb['ahead']
                a2 = False
                if gb['pickup'] > 0:
                    unpaid = gb['ahead'] if (gb['ahead_at'] is not None and gb['ahead_at'] > t) else 0
                    a2 = self.avail(min(t, N), gb['no']) - unpaid < gb['pickup']
                if a1 or a2:
                    return 'money'
            if gb['O'] is None:
                return 'unknown'
            return 'late'
        if self.last_cost is not None and self.avail(min(tau, N), None) < self.last_cost:
            return 'money'
        return 'late'

    def split(self, g, a, b):
        """seconds of each cause in [a, b): per-second samples, switches found by bisection"""
        out = {}
        if b <= a:
            return out, []
        k0, k1 = math.floor(a), math.ceil(b)
        samples = [(min(max(k + 0.5, a), b), k) for k in range(k0, k1)]
        runs = []                  # (start, cause)
        prev_c, prev_x = None, None
        for x, k in samples:
            c = self.cause(g, x)
            if prev_c is None:
                runs.append([a, c])
            elif c != prev_c:
                lo, hi = prev_x, x
                while hi - lo > 1e-6:
                    mid = (lo + hi) / 2
                    if self.cause(g, mid) == prev_c:
                        lo = mid
                    else:
                        hi = mid
                runs.append([hi, c])
            prev_c, prev_x = c, x
        res = []
        for i, (s, c) in enumerate(runs):
            e = runs[i + 1][0] if i + 1 < len(runs) else b
            res.append((s, e, c))
            out[c] = out.get(c, 0) + (e - s)
        return out, res

    def money_enough(self, g):
        gb = self.B.get(g['batch']) if g['batch'] is not None else None
        if gb is None or gb['ahead'] <= 0 or gb['Oeff'] is None:
            return None
        T = g['g_s'] - g['L'] * 86400
        Oe = gb['Oeff']
        if Oe <= T:
            return None
        own = gb['no']
        short = lambda x: self.avail(x, own) < gb['ahead']
        xs = [T] + [k + 0.5 for k in range(math.floor(T), math.ceil(Oe)) if T < k + 0.5 < Oe]
        last = None
        for x in xs:
            if short(x):
                last = x
        if last is None:
            return None
        # walk the moments available() changes after the last short sample: the first change to enough (or the first at/after Oe)
        x = last
        v = self.avail(x, own)
        for m in self.av_moments:
            if m <= x:
                continue
            w = self.avail(m, own)
            if w == v:
                continue
            if w >= gb['ahead'] or m >= Oe:
                return max(T, m)
            x, v = m, w
        return None


def rate_and_gpp(sh, today, period, back):
    """the existing pace and profit a piece, recomputed from the rules in ops.v3 (for the peso check)"""
    first = min([D(s[1]) for s in sh.sales if s[2] == 'completed'] + [mdate(m[5]) for m in sh.mov])
    if period == 'month':
        y, m = today.year, today.month - back
        while m <= 0:
            m += 12; y -= 1
        f = date(y, m, 1)
        l = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1))
    elif period == 'week':
        f = today - timedelta(days=today.weekday()) - timedelta(days=7 * back)
        l = f + timedelta(days=6)
    else:
        qm = (today.month - 1) // 3 * 3 + 1 - 3 * back
        y = today.year
        while qm <= 0:
            qm += 12; y -= 1
        f = date(y, qm, 1)
        nm, ny = qm + 3, y
        if nm > 12:
            nm -= 12; ny += 1
        l = date(ny, nm, 1) - timedelta(days=1)
    e = min(l, today)
    rs = mmid(max(e - timedelta(days=89), first))
    re = min(mmid(e + timedelta(days=1)), sh.N)
    cs = mmid(f)
    open_d = sum(max(0, min(en, re) - max(s, rs)) for s, en, n in sh.st if n > 0) / 86400
    pcs = 0
    net = 0
    comp = {s[0]: s for s in sh.sales if s[2] == 'completed'}
    for k, s in comp.items():
        if rs <= s[5] < re:
            q = sum(i[2] for i in sh.items if i[0] == k)
            pcs += q
            net += sum(i[3] for i in sh.items if i[0] == k)
    # D4 (30 Nov): the pieces profit a piece is divided by = those of the business days Finance covers, max(e - 89, first)
    # to e: every sale with such a business day that is completed now, or voided after N (whenever it was entered)
    lo_d = max(e - timedelta(days=89), first)
    pcs_bd = 0
    for s in sh.raw['sales']:
        k, bd, st, tot, meth, at, vo = s[:7]
        if lo_d <= D(bd) <= e and (st == 'completed' or (vo is not None and vo > sh.N)):
            pcs_bd += sum(i[2] for i in sh.raw['items'] if i[0] == k)
    return dict(f=f, e=e, rs=rs, re=re, cs=cs, open_rate=pcs / open_d if open_d else None, pcs=pcs, net=net, open_d=open_d,
                pcs_bd=pcs_bd, gpp_from=lo_d)


if __name__ == '__main__':
    args = sys.argv[1:]
    ov = {}
    if '--ordered3' in args:
        i = args.index('--ordered3')
        ov[3] = args[i + 1]
        del args[i:i + 2]
    gpp = None
    if '--gpp' in args:
        i = args.index('--gpp')
        gpp = float(args[i + 1])
        del args[i:i + 2]
    raw = json.load(open(args[0]))
    N = float(args[1])
    today = date.fromisoformat(args[2])
    period, back = (args[3], int(args[4])) if len(args) > 4 else ('month', 0)
    sh = Shop(raw, N, ov)
    rg = rate_and_gpp(sh, today, period, back)
    print('N', fmts(N), 'today', today, period, back, 'period', rg['f'], rg['e'])
    print('open_rate %.6f pcs/day (%d pcs / %.6f d), net %d' % (rg['open_rate'], rg['pcs'], rg['open_d'], rg['net']))
    for no, b in sorted(sh.B.items()):
        print(f" batch {no}: ordered {b['ordered_on']} recv {b['received_on']} O {fmts(b['O'])} arrival {fmts(b['arrival'])} "
              f"cost {b['cost']} due {b['company_due']} ahead {b['ahead']} at {fmts(b['ahead_at'])} pickup {b['pickup']} "
              f"Oeff {fmts(b['Oeff'])} booked {fmts(b['booked'])}")
    print(' last_cost', sh.last_cost, ' lead today', sh.lead_today(today))
    tot = {}
    res_groups = []
    for gi, g in enumerate(sh.groups):
        g_tot, g_per, g_all = {}, {}, {}
        runs_all = []
        for s, e in g['stretches']:
            parts, runs = sh.split(g, s, e)
            runs_all += runs
            for c, v in parts.items():
                g_all[c] = g_all.get(c, 0) + v
            a, b2 = max(s, rg['cs']), min(e, rg['re'])
            if b2 > a:
                pp, _ = sh.split(g, a, b2)
                for c, v in pp.items():
                    g_per[c] = g_per.get(c, 0) + v
                    tot[c] = tot.get(c, 0) + v
        gb = sh.B.get(g['batch']) if g['batch'] is not None else None
        exp_at = None
        proj = {}
        if g['open'] and gb is not None and gb['Oeff'] is not None:
            exp_at = max(N, gb['Oeff'] + g['L'] * 86400)
            if exp_at > N:
                proj, pr = sh.split(g, N, exp_at)
                runs_all += [(x, y, c + '*') for x, y, c in pr]
        T = g['g_s'] - g['L'] * 86400
        me = sh.money_enough(g)
        dl = None
        if gb is not None and gb['Oeff'] is not None:
            dl = max(0, gb['Oeff'] - max(T, me if me is not None else T)) / 86400
        print(f"group {gi + 1}: {fmts(g['g_s'])} -> {fmts(g['g_e'])} open {g['open']} stretches {len(g['stretches'])} batch {g['batch']} "
              f"L {g['L']} guess {g['guess']} T {fmts(T)} money_enough {fmts(me)} days_late {dl} expected {fmts(exp_at)}")
        for x, y, c in runs_all:
            print(f"    {c:9s} {fmts(x)} -> {fmts(y)}  {(y - x) / 86400:.6f} d")
        print('    all  ', {c: round(v / 86400, 6) for c, v in g_all.items()})
        print('    period', {c: round(v / 86400, 6) for c, v in g_per.items()})
        if proj:
            ta = dict(g_all)
            for c, v in proj.items():
                ta[c] = ta.get(c, 0) + v
            print('    to arrival', {c: round(v / 86400, 6) for c, v in ta.items()})
        res_groups.append(dict(g=g, per=g_per, all=g_all, proj=proj, me=me, dl=dl, exp=exp_at, T=T))
    print('PERIOD', {c: round(v / 86400, 6) for c, v in tot.items()}, 'sum', round(sum(tot.values()) / 86400, 6))
    emp = sum(max(0, min(e, rg['re']) - max(s, rg['cs'])) for s, e, n in sh.st if n == 0) / 86400
    print('empty (shelf by the clock, in period) %.6f d' % emp)
    if gpp:
        r = rg['open_rate'] * gpp
        print('rate x gpp = %.6f a day' % r)
        for c, v in tot.items():
            print(f'  {c}: {v / 86400:.6f} d  ₱{hround(v / 86400 * r)}')
        print('  lost_profit_low ₱%s' % hround(emp * r))
        for gi, x in enumerate(res_groups):
            print(f"  group {gi + 1} period cost ₱{hround(sum(x['per'].values()) / 86400 * r)} parts "
                  + ", ".join(f"{c} ₱{hround(v / 86400 * r)}" for c, v in x['per'].items()))
            if x['proj']:
                ta = dict(x['all'])
                for c, v in x['proj'].items():
                    ta[c] = ta.get(c, 0) + v
                print(f"    so far " + ", ".join(f"{c} ₱{hround(v / 86400 * r)}" for c, v in x['all'].items())
                      + f" | to arrival ₱{hround(sum(ta.values()) / 86400 * r)}: " + ", ".join(f"{c} ₱{hround(v / 86400 * r)}" for c, v in ta.items()))
