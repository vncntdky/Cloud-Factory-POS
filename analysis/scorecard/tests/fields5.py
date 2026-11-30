"""fields5 (fix-work/fix3, 30 Nov): fields3 on oracle5 (decisions D1-D6), plus the D6 fields: run_at (ops, gaps), due_at /
now_due_at (the delivery clock's start O_eff + the usual delivery L, not capped; none without O_eff), counted_from_time_known /
now_counted_from_time_known (none without counted_from; else the 'known' flag of the first payment ahead, which gives it).
fields3 (fix-work/fix2, 29 Nov): recheck/fields.py as a function, on oracle3 (RULE A payment moments).
Written from the rules, not from the SQL.
  python3 -I fields3.py <raw.json> <N epoch> <today> <period> <back> <gp_per_pc unrounded> [--literal-batch]"""
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from oracle5 import Shop, rate_and_gpp, hround, fmt, fmts, mdate
from datetime import date


def compute(raw, N, today, period, back, gpp, literal=False):
    sh = Shop(raw, N)
    if literal:                      # the rule's text: only an OPEN group takes the batch on the way
        for g in sh.groups:
            nxt = [(t, b) for t, b in sh.br if t >= g['g_e']]
            if not nxt and not g['open']:
                g['batch'] = None
    rg = rate_and_gpp(sh, today, period, back)
    r = rg['open_rate'] * gpp
    D = 86400.0


    def peso(d):
        return 0 if not d else hround(d * r)


    def r2(x):
        return hround(x or 0, 2)


    per_tot = {}
    rows = []
    detail = []
    now_fields = None
    for g in sh.groups:
        gb = sh.B.get(g['batch']) if g['batch'] is not None else None
        g_all, g_per, runs_all = {}, {}, []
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
        exp_at, proj = None, {}
        if g['open'] and gb is not None and gb['Oeff'] is not None:
            exp_at = max(N, gb['Oeff'] + g['L'] * D)
            if exp_at > N:
                proj, pr = sh.split(g, N, exp_at)
                runs_all += [(x, y, c + '*') for x, y, c in pr]
        T = g['g_s'] - g['L'] * D
        me = sh.money_enough(g)
        dl = None
        if gb is not None and gb['Oeff'] is not None:
            dl = max(0, gb['Oeff'] - max(T, me if me is not None else T)) / D
        ta = dict(g_all)
        for c, v in proj.items():
            ta[c] = ta.get(c, 0) + v
        counted_from = None
        cf_known = None
        if gb is not None and gb['ahead'] > 0 and (gb['O'] is None or gb['ahead_at'] > gb['O']):
            counted_from = fmt(gb['Oeff'])
            cf_known = gb['ahead_known']
        due = None if gb is None or gb['Oeff'] is None else gb['Oeff'] + g['L'] * D
        known = None
        if gb is not None and gb['ordered_on'] is not None:
            known = mdate(gb['created']) == gb['ordered_on']
        overl = g['g_s'] < rg['re'] and g['g_e'] > rg['cs']
        for c, v in g_per.items():
            per_tot[c] = per_tot.get(c, 0) + v
        row = dict(started_at=fmt(g['g_s']), ended_at=None if g['open'] else fmt(g['g_e']), is_open=g['open'], ended_by=g['ended_by'],
                   batch_no=gb['no'] if gb else None, ordered_on=gb['ordered_on'].isoformat() if gb and gb['ordered_on'] else None,
                   counted_from=counted_from, counted_from_time_known=cf_known, order_time_known=known,
                   latest_on_time=fmt(T), money_enough_at=fmt(me), days_late=None if dl is None else hround(dl, 1),
                   lead_days=hround(g['L'], 1), lead_guess=g['guess'],
                   days=r2(sum(g_per.values()) / D), late_days=r2(g_per.get('late', 0) / D), money_days=r2(g_per.get('money', 0) / D),
                   unknown_days=r2(g_per.get('unknown', 0) / D), supplier_days=r2(g_per.get('supplier', 0) / D),
                   cost=peso(sum(g_per.values()) / D), late_cost=peso(g_per.get('late', 0) / D), money_cost=peso(g_per.get('money', 0) / D),
                   unknown_cost=peso(g_per.get('unknown', 0) / D), supplier_cost=peso(g_per.get('supplier', 0) / D),
                   expected_arrival=fmt(exp_at), due_at=fmt(due),
                   to_arrival_cost=None if exp_at is None else peso(sum(ta.values()) / D),
                   to_arrival_late_cost=None if exp_at is None else peso(ta.get('late', 0) / D),
                   to_arrival_money_cost=None if exp_at is None else peso(ta.get('money', 0) / D),
                   to_arrival_supplier_cost=None if exp_at is None else peso(ta.get('supplier', 0) / D),
                   run_at=fmt(N))
        if overl:
            rows.append(row)
        detail.append(dict(start=fmts(g['g_s']), end=fmts(g['g_e']), batch=g['batch'], L=g['L'], T=fmts(T), me=fmts(me), dl=dl,
                           all={c: v / D for c, v in g_all.items()}, per={c: v / D for c, v in g_per.items()},
                           proj={c: v / D for c, v in proj.items()},
                           runs=[(fmts(x), fmts(y), c, round((y - x) / D, 6)) for x, y, c in runs_all], overlaps=overl))
        if g['open'] and sh.st[-1][2] == 0:
            now_fields = dict(now_batch_no=row['batch_no'], now_ordered_on=row['ordered_on'], now_counted_from=counted_from,
                              now_counted_from_time_known=cf_known, now_due_at=row['due_at'],
                              now_order_time_known=known, now_latest_on_time=row['latest_on_time'], now_money_enough_at=row['money_enough_at'],
                              now_days_late=row['days_late'], now_lead_days=row['lead_days'], now_lead_guess=row['lead_guess'],
                              now_late_cost=peso(g_all.get('late', 0) / D), now_money_cost=peso(g_all.get('money', 0) / D),
                              now_unknown_cost=peso(g_all.get('unknown', 0) / D), now_supplier_cost=peso(g_all.get('supplier', 0) / D),
                              expected_arrival=row['expected_arrival'], to_arrival_cost=row['to_arrival_cost'],
                              to_arrival_late_cost=row['to_arrival_late_cost'], to_arrival_money_cost=row['to_arrival_money_cost'],
                              to_arrival_supplier_cost=row['to_arrival_supplier_cost'],
                              empty_since=row['started_at'], empty_now_days=hround(sum(g_all.values()) / D, 1),
                              empty_now_cost=hround(sum(g_all.values()) / D * r))
    emp = sum(max(0, min(e, rg['re']) - max(s, rg['cs'])) for s, e, n in sh.st if n == 0) / D
    lt, lg = sh.lead_today(today)
    ops = dict(empty_late_days=r2(per_tot.get('late', 0) / D), empty_money_days=r2(per_tot.get('money', 0) / D),
               empty_unknown_days=r2(per_tot.get('unknown', 0) / D), empty_supplier_days=r2(per_tot.get('supplier', 0) / D),
               lost_profit_late=peso(per_tot.get('late', 0) / D), lost_profit_money=peso(per_tot.get('money', 0) / D),
               lost_profit_unknown=peso(per_tot.get('unknown', 0) / D), lost_profit_supplier=peso(per_tot.get('supplier', 0) / D),
               plan_saved_low=peso(per_tot.get('late', 0) / D),
               plan_saved_high=peso((per_tot.get('late', 0) + per_tot.get('unknown', 0)) / D),
               lost_profit_low=hround(emp * r), cost_per_empty_day=hround(r), empty_days=hround(emp, 1),
               lead_days=hround(lt, 1), lead_guess=lg, cost_of_ordering_at_sellout=hround(lt * r),
               empty_now=now_fields is not None, run_at=fmt(N))
    keys_now = ['now_batch_no', 'now_ordered_on', 'now_counted_from', 'now_counted_from_time_known', 'now_due_at', 'now_order_time_known', 'now_latest_on_time', 'now_money_enough_at',
                'now_days_late', 'now_lead_days', 'now_lead_guess', 'now_late_cost', 'now_money_cost', 'now_unknown_cost', 'now_supplier_cost',
                'expected_arrival', 'to_arrival_cost', 'to_arrival_late_cost', 'to_arrival_money_cost', 'to_arrival_supplier_cost',
                'empty_since', 'empty_now_days', 'empty_now_cost']
    for k in keys_now:
        ops[k] = now_fields[k] if now_fields else None
    return dict(dict(ops=ops, gaps=rows, detail=dict(period=[str(rg['f']), str(rg['e'])], open_rate=rg['open_rate'], r=r,
                                                           empty_exact=emp, per_exact={c: v / D for c, v in per_tot.items()},
                                                           groups=detail, last_cost=sh.last_cost,
                                                           batches={no: dict(O=fmts(b['O']), Oeff=fmts(b['Oeff']), arrival=fmts(b['arrival']),
                                                                             ahead=b['ahead'], ahead_at=fmts(b['ahead_at']), ahead_known=b['ahead_known'], cost=b['cost'],
                                                                             due=b['company_due'], pickup=b['pickup'],
                                                                             received_on=str(b['received_on']), pays=[(fmts(t), a) for t, a in b['pay_list']])
                                                                    for no, b in sh.B.items()})))


if __name__ == '__main__':
    args = sys.argv[1:]
    literal = '--literal-batch' in args
    args = [a for a in args if a != '--literal-batch']
    res = compute(json.load(open(args[0])), float(args[1]), date.fromisoformat(args[2]), args[3], int(args[4]), float(args[5]), literal)
    print(json.dumps(res, indent=1, default=str))
