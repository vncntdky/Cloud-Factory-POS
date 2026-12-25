"""What the 3 repos offer this shop, tested on its own data (27 Oct to 24 Dec 2026, snapshot 25 Dec 08:38 Manila).
Run:  python3 methods.py          re-runs every number in methods.md from data/m_*.csv (about 20 seconds)
      python3 methods.py --pull   first re-reads vape_live, read only (about 90 seconds)
Own code. Ideas only from: cantaro86 1.2 (ranges, tests), 5.1/5.2 (Kalman), 6.1 (first time a level is reached),
7.1 (spreading a budget); Grzelak lectures 5 (random arrivals) and 9 (simulation); awesome-quant -> pyfolio, quantstats.
"4 in 5" = the figure that should be reached 80% of the time. Money in pesos. No names in the data."""
import csv, json, math, os, subprocess, sys, datetime as dt
from collections import defaultdict
import numpy as np
D='/tmp/claude-0/s/257144673784/scratchpad/dash/data/'; csv.field_size_limit(10**9); OUT={}
ENV={**os.environ,'PGHOST':'/tmp/pgcf/sock','PGPORT':'54329','PGUSER':'postgres'}; AT="'2026-12-25 00:38:01.753853+00'"
MNL=dt.timezone(dt.timedelta(hours=8)); DAY0=dt.date(2026,10,27); T0=dt.datetime(2026,10,27,tzinfo=MNL); ND=59   # days 0..58 = 27 Oct..24 Dec

# ---------------------------------------------------------------- the data, and the app's own forecasts replayed for each past day
MORN="lateral (select (d::date::timestamp at time zone 'Asia/Manila') + interval '1 second' as at) a"
PULL={
'm_lines':"select dense_rank() over (order by s.created_at, s.id) sale, s.created_at, s.business_date, product_kind(p.category_id) kind, dense_rank() over (order by p.created_at,p.id) product, i.quantity qty, i.line_total_cents/100.0 pesos, i.unit_cost_cents/100.0 cost, (s.payment_method='unpaid')::int credit, s.reseller::int reseller, s.status from sales s join sale_items i on i.sale_id=s.id join products p on p.id=i.product_id order by 1",
'm_pay':"select s.sale, s.created_at, s.business_date, s.total, s.credit, s.reseller, s.buyer, y.amount_cents/100.0 paid, y.business_date paid_on, y.created_at paid_at, y.payment_method, s.balance from (select s.id, dense_rank() over (order by s.created_at, s.id) sale, s.created_at, s.business_date, s.total_cents/100.0 total, (s.payment_method='unpaid')::int credit, s.reseller::int reseller, dense_rank() over (order by coalesce(s.customer_name,'')) buyer, s.balance_cents/100.0 balance from sales s where s.status='completed') s left join sale_payments y on y.sale_id=s.id order by 1, y.created_at",
'm_moves':"select m.created_at, product_kind(p.category_id) kind, m.kind move, m.delta, b.batch_no, dense_rank() over (order by p.created_at,p.id) product from stock_movements m join products p on p.id=m.product_id left join stock_batches b on b.id=m.batch_id order by 1, m.id",
'm_batches':"select b.batch_no, b.ordered_on, b.received_on, (select min(m.created_at) from stock_movements m where m.batch_id=b.id and m.kind in ('opening','restock')) at from stock_batches b order by 1",
'm_expenses':"select spent_on, category, amount_cents/100.0 amount, batch_id is not null has_batch from expenses order by 1",
'm_plan_replay':"select d::date dy, a.at, p->'pace'->>'pods' pace_pods, p->'pace'->>'devices' pace_devices, p->'on_hand'->>'pods' on_pods, p->'on_hand'->>'devices' on_devices from generate_series('2026-10-27'::date,'2026-12-24'::date,'1 day') d, lateral (select ((d::date+1)::timestamp at time zone 'Asia/Manila') as at) a, lateral (select batch_plan_at(a.at) p) x",
'm_collect3_replay':f"select d::date dy, h, sc, (select json_agg(json_build_array(o.cents/100.0, round(o.p::numeric,8)) order by o.cents) from collection_odds_at(a.at,h-1,sc) o) dist from generate_series('2026-11-10'::date,'2026-12-25'::date,'1 day') d, {MORN}, unnest(array[3,7,14]) h, unnest(array[1.5,1.0,0.75]) sc",
}
def pull():
    def copy(name,q): subprocess.run(['psql','-d','vape_live','-v','ON_ERROR_STOP=1','-qc',f"\\copy ({q}) to '{D}{name}.csv' csv header"],check=True,env=ENV)
    for k,q in PULL.items(): copy(k,q)
    v=[]                                     # the money odds: the app's fund_odds with a slow, a usual and a fast week
    for r in rows('m_plan_replay'):
        d=dt.date.fromisoformat(r['dy'])+dt.timedelta(1)
        if d>=dt.date(2026,11,10): v.append(f"('{d}'::date,{r['on_pods']},{r['pace_pods']},{r['on_devices']},{r['pace_devices']},{34000 if d<dt.date(2026,12,7) else 32000})")
    copy('m_three_replay',f"with v(d,np,pp,nd,pd,pr) as (values {','.join(v)}) select v.d dy, h, s.k, (b->>'fund0')::numeric/100 fund0, (select json_agg(json_build_array(round(z.v),z.w)) from (select a.v, sum(b2.w) w from (select (e)::numeric v, o from jsonb_array_elements_text(f->'mix_v') with ordinality t(e,o)) a join (select (e)::float8 w, o from jsonb_array_elements_text(f->'mix_w') with ordinality t(e,o)) b2 using(o) group by 1) z) mix from v, (values ('slow',1.5,0.6),('usual',1.0,1.0),('fast',0.75,1.4)) s(k,sc,m), unnest(array[7,14]) h, lateral (select money_basis_at((v.d::timestamp at time zone 'Asia/Manila')+interval '1 second', s.sc) b) x, lateral (select fund_odds(x.b, jsonb_build_object('cost_cents',0,'lead',h,'lead_lo',h,'lead_hi',h,'wait',false,'mixture',true,'lines',jsonb_build_array(jsonb_build_object('pieces',v.np,'pace',v.pp*s.m,'price_cents',v.pr),jsonb_build_object('pieces',v.nd,'pace',v.pd*s.m,'price_cents',35000)))) f) y")
def rows(f): return list(csv.DictReader(open(D+f+'.csv')))
if '--pull' in sys.argv: pull()
def ts(s): return dt.datetime.fromisoformat(s.replace('+00','+00:00') if s.endswith('+00') else s)
def day(t): return (t-T0).total_seconds()/86400
def dn(s): return (dt.date.fromisoformat(s)-DAY0).days
lines=[r for r in rows('m_lines') if r['status']=='completed']; ARR=[day(ts(b['at'])) for b in rows('m_batches')]
def steps(kind):
    lv=0; o=[]
    for m in rows('m_moves'):
        if m['kind']==kind: lv+=int(m['delta']); o.append((day(ts(m['created_at'])),lv))
    return o
ST={k:steps(k) for k in ('pod','device')}
def level(kind,x): return next((l for t,l in reversed(ST[kind]) if t<=x),0)
def in_stock(kind,a,b):
    st=ST[kind]; return sum(max(0,min(st[i+1][0] if i+1<len(st) else ND,b)-max(t,a)) for i,(t,l) in enumerate(st) if l>0)
def sold(kind):
    y=np.zeros(ND)
    for r in lines:
        if r['kind']==kind and r['reseller']=='0': y[dn(r['business_date'])]+=int(r['qty'])      # reseller orders left out, as the app's pace does
    return y
y=sold('pod'); e=np.array([min(1,in_stock('pod',d,d+1)) for d in range(ND)]); yd=sold('device'); ed=np.array([min(1,in_stock('device',d,d+1)) for d in range(ND)])
app=np.array([float(r['pace_pods']) for r in rows('m_plan_replay')]); EV=[(day(ts(r['created_at'])),int(r['qty'])) for r in lines if r['kind']=='pod' and r['reseller']=='0']
lump=lambda z:z.var(ddof=1)/z.mean(); PHI=lump(y[e>.9]); LAM=y.sum()/e.sum(); rng=np.random.default_rng(7)
def head(t): print('\n'+t+'\n'+'-'*len(t))

# ---------------------------------------------------------------- 1. how fast do we sell, and is it changing
head('1. Pace of pods: the app blend, plain averages, a Kalman filter (5.1, 5.2), burst then tail (jumps, lecture 5)')
print(f'{y.sum():.0f} pods in {e.sum():.1f} days with stock = {LAM:.2f} a day, 80% sure between {LAM-1.2816*math.sqrt(PHI*LAM/e.sum()):.1f} and {LAM+1.2816*math.sqrt(PHI*LAM/e.sum()):.1f}; lumpiness {PHI:.2f} (1 = pure luck), days with no sale {int((y[e>.9]==0).sum())} of {int((e>.9).sum())}')
def ewma(h):
    a=b=0; o=[]; g=.5**(1/h)
    for i in range(ND): a=a*g+y[i]; b=b*g+e[i]; o.append(a/b if b else 0)
    return np.array(o)
def last(k): return np.array([y[max(0,i-k+1):i+1].sum()/max(e[max(0,i-k+1):i+1].sum(),1) for i in range(ND)])
def kalman(q,r,upto=ND,m=3.,P=4.):                    # level moves by a random step (variance q); a day's sales = level x days in stock + noise (r)
    ll=0; o=[]
    for i in range(upto):
        P+=q
        if e[i]>.05: S=e[i]**2*P+r; v=y[i]-e[i]*m; K=P*e[i]/S; ll-=.5*(math.log(2*math.pi*S)+v*v/S); m+=K*v; P*=1-K*e[i]
        o.append(m)
    return o,ll
def fit(upto): return max(((kalman(q,r,upto)[1],q,r) for r in np.geomspace(1,60,25) for q in [0]+list(np.geomspace(1e-4,10,26))),key=lambda x:x[0])
L0=max(kalman(0,r)[1] for r in np.geomspace(1,60,60)); print('Kalman, all days: best "how much the pace moves" q = %g; q = 0.1 fits worse by %.1f, q = 1 by %.1f (so no sign of a changing pace)'%(fit(ND)[1],L0-max(kalman(.1,r)[1] for r in np.geomspace(1,60,60)),L0-max(kalman(1,r)[1] for r in np.geomspace(1,60,60))))
km=np.array([kalman(*fit(i+1)[1:],i+1)[0][-1] if i>=10 else 3. for i in range(ND)])
since=lambda x:x-max([a for a in ARR if a<=x],default=0.)
hr=np.array([in_stock('pod',u/24,(u+1)/24) for u in range(ND*24)]); hq=np.zeros(ND*24)
for x,q in EV: hq[int(x*24)]+=q
ag=np.array([since((u+.5)/24) for u in range(ND*24)]); aq=np.array([since((u+.99)/24) for u in range(ND*24)])
def burst(i,split=4.,k=3.):                           # two paces, both pulled towards the plain one by k days, from the past only
    U=(i+1)*24; Sb=hq[:U][aq[:U]<split].sum(); So=hq[:U].sum()-Sb; Eb=hr[:U][ag[:U]<split].sum(); Eo=hr[:U].sum()-Eb; l=(Sb+So)/max(Eb+Eo,1); return (Sb+k*l)/(Eb+k),(So+k*l)/(Eo+k)
def burst_fc(i,h,split=4.,k=3.): rb,ro=burst(i,split,k); U=(i+1)*24; return (hr[U:U+h*24]*np.where(ag[U:U+h*24]<split,rb,ro)).sum()
def boot(d,b):
    n=len(d); return np.quantile([d[np.concatenate([np.arange(s,s+b) for s in rng.integers(0,n-b+1,size=math.ceil(n/b))])[:n]].mean() for _ in range(3000)],[.05,.95])
for h in (7,14):
    I=np.arange(14,ND-h); act=np.array([y[i+1:i+1+h].sum() for i in I]); ex=np.array([e[i+1:i+1+h].sum() for i in I]); A=np.abs(app[I]*ex-act)
    print(f'next {h} days ({len(I)} evenings from 10 Nov, about {len(I)/h:.0f} separate windows, {act.mean():.1f} pods on average)')
    M={'App now':app[I]*ex,'Plain average per day with stock':np.array([y[:i+1].sum()/max(e[:i+1].sum(),1) for i in I])*ex,'Last 7 days':last(7)[I]*ex,'EWMA, half-life 14 days':ewma(14)[I]*ex,'Kalman, settings learned':km[I]*ex,'Kalman, step fixed at 0.1':np.array(kalman(.1,9.)[0])[I]*ex,'Burst (4 days) then tail':np.array([burst_fc(i,h) for i in I])}
    for k,f in M.items(): z=np.abs(f-act); lo,hi=boot(z-A,h); print(f'   {k:34s} average miss {z.mean():5.2f} pods   against the app {z.mean()-A.mean():+5.2f} (90%: {lo:+.2f} to {hi:+.2f})'); OUT[f'pace_{h}_{k}']=round(float(z.mean()),2)
    print('   Burst cut anywhere from 2 to 5 days: average miss',[round(float(np.abs(np.array([burst_fc(i,h,s) for i in I])-act).mean()),2) for s in (2,3,4,5)])
J=[i for i in range(ND-1) if e[i]>.9 and e[i+1]>.9]; print(f'Does today tell about tomorrow (5.2, AR(1))? correlation {np.corrcoef(y[J],y[[j+1 for j in J]])[0,1]:.2f}, luck alone reaches +/-{1.96/math.sqrt(len(J)):.2f}')
s=math.sqrt(PHI*LAM/14); print(f'A change between two 14-day averages must be over {1.2816*s*2**.5/LAM:.0%} to beat luck (80%)')

# ---------------------------------------------------------------- 2. better, or just luck
head('2. Is this week better, or just luck (1.2: ranges and tests; the pyfolio cone)')
M=np.zeros(ND)
for r in lines:
    if r['reseller']=='0': M[dn(r['business_date'])]+=float(r['pesos'])
wk=[M[a:a+7].sum() for a in range(6,55,7)]; m,sd=M.mean(),M.std(ddof=1)
print('Week-on-week change shown so far:',[f'{b/a-1:+.0%}' for a,b in zip([M[0:6].sum()/6]+[w/7 for w in wk],[w/7 for w in wk]+[M[55:].sum()/4])],f'| a change under +/-{1.2816*sd*14**.5/(7*m):.0%} is within luck (80%); for a month +/-{1.2816*sd*60**.5/(30*m):.0%}')
def band(h,n): K=len(h); w=1.2816*h.std(ddof=1)*math.sqrt(n+n*n/K); return max(0,n*h.mean()-w),n*h.mean()+w
I=range(14,ND-6); print(f'80% range for the next 7 days, made each morning: held {np.mean([band(M[:i],7)[0]-1e-9<=M[i:i+7].sum()<=band(M[:i],7)[1]+1e-9 for i in I]):.0%} of {len(I)} times (should be 80%)')
lo,hi=band(M[:55],4); lo7,hi7=band(M[:55],7); print(f'This week after 4 days: P{M[55:].sum():.0f}; usual P{4*M[:55].mean():.0f}, range P{lo:.0f} to P{hi:.0f}; a full week P{lo7:.0f} to P{hi7:.0f}')
pw=[y[a:a+7].sum() for a in range(6,55,7)]; b7=[sum(q for x,q in EV if a<=x<min(a+7,ARR[i+1])) for i,a in enumerate(ARR[:4])]
print(f'Spread between calendar weeks: {np.std(pw,ddof=1)/np.mean(pw):.0%} in pods, {np.std(wk,ddof=1)/np.mean(wk):.0%} in pesos. Between the first 7 days of each batch, in pods {b7}: {np.std(b7,ddof=1)/np.mean(b7):.0%}, lumpiness {lump(np.array(b7,float)):.2f}')
now=ND+(8*60+38)/1440; g=now-ARR[4]; same=[sum(q for x,q in EV if a<=x<min(a+g,ARR[i+1] if i<4 else now)) for i,a in enumerate(ARR)]; print(f'Batch 5 after {g:.1f} days: {same[4]} pods; earlier batches by the same moment {same[:4]}'); OUT['batch5']=same

# ---------------------------------------------------------------- 3. when does the shelf run out
head('3. When does the shelf run out, before or after the next batch comes (6.1: the first time a level is reached)')
def tail(n,mean,f):                                    # chance that at least n pieces are wanted: average `mean`, variance f x mean (negative binomial)
    if n<=0: return 1.
    if mean<=0: return 0.
    f=max(f,1.001); r=mean/(f-1); p=1/f; return max(0.,1-sum(math.exp(math.lgamma(r+j)-math.lgamma(r)-math.lgamma(j+1)+r*math.log(p)+j*math.log(1-p)) for j in range(n)))
outs=[t for t,l in ST['pod'] if l==0]; RS=[day(ts(r['created_at'])) for r in lines if r['reseller']=='1']; rec=[]; off=[]
def two_mean(i,h): rb,ro=burst(i); a=since(i+1-1e-6); b=max(0,min(h,4-a)); return b*rb+(h-b)*ro
for i in range(7,ND):
    n=level('pod',i+1-1e-9); nx=min([t for t in outs if t>i+1],default=None); ar=min([a for a in ARR if a>i+1],default=None)
    if n<=0: continue
    z=y[:i+1][e[:i+1]>.9]; f=max(1.,lump(z)) if len(z)>5 else 3.
    for h in (3,5,7,10):
        if i+1+h>ND or (ar and ar<i+1+h and (nx is None or ar<nx)) or any(i+1<x<i+1+h for x in RS): continue
        rec.append((h,float(nx is not None and nx<i+1+h),float(app[i]*h>=n),tail(n,app[i]*h,f),tail(n,two_mean(i,h),f)))
    if nx and not (ar and ar<nx) and not any(i+1<x<nx for x in RS):
        rb,ro=burst(i); b=max(0,4-since(i+1-1e-6)); off.append((n/app[i]-(nx-i-1),(n/rb if n<=b*rb else b+(n-b*rb)/ro)-(nx-i-1)))
R=np.array(rec)
for h in (3,5,7,10): B=R[R[:,0]==h]; w=B[:,1]; print(f'runs out within {h:2d} days? {len(B)} forecasts, {int(w.sum())} came true. Error score (lower is better): the date alone {np.mean((B[:,2]-w)**2):.3f}, chance with real lumpiness {np.mean((B[:,3]-w)**2):.3f}, with burst/tail {np.mean((B[:,4]-w)**2):.3f}'); OUT[f'runout_{h}']=[round(float(np.mean((B[:,k]-w)**2)),3) for k in (2,3,4)]
off=np.array(off); print(f'The run-out day, {len(off)} forecasts over 3 run-outs: the app is off by {np.abs(off[:,0]).mean():.1f} days ({-off[:,0].mean():.1f} too early); burst/tail by {np.abs(off[:,1]).mean():.1f}')
lo,mid,hi=4.5,6.5,9.5; u=lo+(hi-lo)*(np.arange(20)+.5)/20; w=np.where(u<mid,(u-lo)/(mid-lo),(hi-u)/(hi-mid)); w/=w.sum(); ES=e.sum()     # the app's delivery days
def order_day(d,n,mf,f,es): return sum(a*tail(n,mf(d+x),f*(1+(d+x)/es)) for x,a in zip(u,w))
def empty_days(d,n,mf,f,es): return sum(a*sum(tail(n,mf(t),f*(1+t/es)) for t in np.arange(.125,d+x,.25))*.25 for x,a in zip(u,w))
rb,ro=burst(ND-1); a0=now-ARR[4]; bt=lambda t:min(t,max(0,4-a0))*rb+max(0,t-max(0,4-a0))*ro; pp=lambda t:2.764*t; gp,gd,hold=2.764*175,.864*185,10804*.03/30
print(f'Now 44 pods, 8 devices. An empty pod day costs P{gp:.0f}, a day without devices P{gd:.0f}, paying a day earlier P{hold:.1f}')
for d in (0,3,4,5,7,9):
    p=order_day(d,44,pp,PHI,ES); em=empty_days(d,44,pp,PHI,ES); p2=order_day(d,44,bt,PHI,ES); dv=order_day(d,8,lambda t:.864*t,3.5,1e9)
    print(f'   ordered {dt.date(2026,12,25)+dt.timedelta(d):%a %d %b}: pods run out first {p:.0%} (burst/tail {p2:.0%}), {em:.2f} empty days = P{em*gp:.0f}; devices run out first {dv:.0%}'); OUT[f'order_{d}']=[round(p,3),round(p2,3),round(em*gp),round(dv,3)]

a1,a2=[(empty_days(d,44,pp,PHI,ES)*gp,empty_days(d,44,bt,PHI,ES)*ro*175) for d in (4,9)]; per=30/12.75
print(f'Ordering on 29 Dec instead of 3 Jan saves on pods P{a2[0]-a1[0]:.0f} a batch (burst/tail: P{a2[1]-a1[1]:.0f}); after P{5*hold:.0f} for paying 5 days earlier, P{a2[1]-a1[1]-5*hold:.0f} to P{a2[0]-a1[0]-5*hold:.0f} a batch, P{(a2[1]-a1[1]-5*hold)*per:.0f} to P{(a2[0]-a1[0]-5*hold)*per:.0f} a month at {per:.2f} batches')
# ---------------------------------------------------------------- 4. how much of what is owed comes in, will the money be there
head('4. Money in: the exact odds of the app, and the same odds for a slow, a usual and a fast week (lecture 9)')
S={}
for r in rows('m_pay'):
    s=S.setdefault(int(r['sale']),dict(d=dn(r['business_date']),t=day(ts(r['created_at'])),total=float(r['total']),credit=r['credit']=='1',re=r['reseller']=='1',pays=[]))
    if r['paid']: s['pays'].append((day(ts(r['paid_at'])),float(r['paid'])))
CR=[s for s in S.values() if s['credit']]; bal=lambda s,T:s['total']-sum(a for t,a in s['pays'] if t<T); opn=lambda T:[s for s in CR if s['t']<T and bal(s,T)>.004]
got=lambda T,h:sum(a for s in opn(T) for t,a in s['pays'] if T<=t<T+h); EXP=[(dn(r['spent_on']),float(r['amount'])) for r in rows('m_expenses')]
def money_in(T,h): return sum(s['total'] for s in S.values() if not s['credit'] and not s['re'] and T<=s['t']<T+h)+sum(a for s in CR for t,a in s['pays'] if T<=t<T+h)-sum(x for d,x in EXP if T<=d<T+h)
def mixq(gs):
    v=np.concatenate([g[0] for g in gs]); p=np.concatenate([g[1]/g[1].sum()/len(gs) for g in gs]); o=np.argsort(v,kind='stable'); v,p=v[o],p[o]; c=np.cumsum(p); q=lambda x:v[min(np.searchsorted(c,x-1e-12),len(v)-1)]; return (v*p).sum(),q(.05),q(.1),q(.2),q(.9)
def score(tag,A): a,m,p5,p10,p20,p90=np.array(A).T; print(f'   {tag:24s} said P{m.mean():5.0f}, came P{a.mean():5.0f}, average miss P{np.abs(a-m).mean():4.0f}; "4 in 5" figure reached {np.mean(a>=p20-1e-9):.0%}; inside the 80% range {np.mean((a>=p10-1e-9)&(a<=p90+1e-9)):.0%}; under the 1-in-20 figure {np.mean(a<p5-1e-9):.0%}'); return [round(float(x),2) for x in (m.mean(),a.mean(),np.abs(a-m).mean(),np.mean(a>=p20-1e-9),np.mean((a>=p10-1e-9)&(a<=p90+1e-9)))]
G=defaultdict(dict)
for r in rows('m_collect3_replay'): d=json.loads(r['dist']) if r['dist'] else [[0,1]]; G[(int(r['h']),dn(r['dy']))][float(r['sc'])]=(np.array([float(a) for a,b in d]),np.array([float(b) for a,b in d]))
for h in (3,7,14):
    K=[i for (hh,i) in sorted(G) if hh==h and i+h<=ND and opn(float(i))]; print(f'Buyers\' payments over the next {h} days, {len(K)} mornings from 10 Nov (about {len(K)/h:.0f} separate windows)')
    OUT[f'owed_{h}_app']=score('App now',[(got(float(i),h),*mixq([G[(h,i)][1.]])) for i in K]); OUT[f'owed_{h}_three']=score('Slow / usual / fast',[(got(float(i),h),*mixq([G[(h,i)][k] for k in (1.5,1.,.75)])) for i in K])
F=defaultdict(dict)
for r in rows('m_three_replay'): z=json.loads(r['mix']); F[(int(r['h']),dn(r['dy']))][r['k']]=(np.array([float(a) for a,b in z])/100-float(r['fund0']),np.array([float(b) for a,b in z]))
for h in (7,14):
    K=[i for (hh,i) in sorted(F) if hh==h and i+h<=ND and i>=14 and not any(i<x<i+h for x in ARR)]; print(f'All money in over the next {h} days (sales + payments - costs), {len(K)} mornings with no delivery inside')
    OUT[f'fund_{h}_app']=score('App now',[(money_in(float(i),h),*mixq([F[(h,i)]['usual']])) for i in K]); OUT[f'fund_{h}_three']=score('Slow / usual / fast',[(money_in(float(i),h),*mixq([F[(h,i)][k] for k in ('slow','usual','fast')])) for i in K])
mu=mixq([G[(7,59)][k] for k in (1.5,1.,.75)]) if (7,59) in G else None; one=mixq([G[(7,59)][1.]]) if (7,59) in G else None
print('From this morning to the end of 31 Dec, of P9,850 owed: app now average P%.0f, 4 in 5 P%.0f; slow/usual/fast average P%.0f, 4 in 5 P%.0f, range P%.0f to P%.0f'%(one[0],one[3],mu[0],mu[3],mu[2],mu[4]))

# the cross-check: 3,000 simulated futures (own code), against the three exact runs in methods.sql query A
def curve(T):                                          # chance to be paid at each age, the sales still open counted too (as 6.1 warns: some paths never get there)
    paid=[(math.floor(max(t for t,a in s['pays'] if t<T))-s['d'],1) if bal(s,T)<=.004 else (int(T)-s['d'],0) for s in CR if s['t']<T]
    return np.array([(lambda n,k:k/n if n else .03)(sum(1 for a,x in paid if (a>=g if x else a>g)),sum(1 for a,x in paid if x and a==g)) for g in range(61)])
def simulate(N=3000,H=16):
    hz=curve(float(ND)); days=[d for d in range(ND) if e[d]>.5]; tk={d:[(s['total'],s['credit']) for s in S.values() if s['d']==d and not s['re']] for d in days}; ow=[(bal(s,float(ND)),ND-s['d']) for s in opn(float(ND))]; X=np.zeros((N,H))-sum(x for d,x in EXP)/ND
    for m in range(N):
        h=1-(1-hz)**rng.choice([.45,1.,1.6]); left=44*330+8*350
        for b,a in ow:
            for k in range(H):
                if rng.random()<(h[a+k] if a+k<61 else .03): X[m,k]+=b; break
        for d in range(H):
            for amt,c in tk[days[rng.integers(len(days))]]:
                amt=min(amt,left); left-=amt
                if not c: X[m,d]+=amt; continue
                for k in range(H-d):
                    if rng.random()<h[k]: X[m,d+k]+=amt; break
    return X.cumsum(1)
X=simulate(); L=rng.choice(u,size=len(X),p=w); print('Simulated chance the fund is short on pick-up:',', '.join(f'{dt.date(2026,12,25)+dt.timedelta(d):%d %b} {np.mean(5767+X[np.arange(len(X)),np.clip(np.floor(d+L+.36).astype(int)-1,0,15)]<10804):.0%}' for d in range(0,7)),'(exact slow/usual/fast: 34%, 27%, 21%, 14%, 9%, 4%, 1%)')

# ---------------------------------------------------------------- 5. flavours
head('5. Splitting a batch across flavours (7.1: spreading a budget)')
P=[(day(ts(r['created_at'])),int(r['product']),int(r['qty'])) for r in lines if r['kind']=='pod' and r['reseller']=='0']; pr=sorted({p for x,p,q in P if x<ARR[1]})
c1=np.array([sum(q for x,p,q in P if p==k and x<ARR[0]+4) for k in pr]); c4=np.array([sum(q for x,p,q in P if p==k and ARR[3]<=x<46.6) for k in pr])
for nm,c in (('Batch 1, first 4 days',c1),('Batch 4, before the reseller order',c4)): E=c.sum()/len(c); x2=((c-E)**2/E).sum(); print(f'{nm}: {c.tolist()} pods by flavour; luck alone spreads them this much {np.mean(((rng.multinomial(c.sum(),np.ones(len(c))/len(c),20000)-E)**2/E).sum(1)>=x2-1e-9):.0%} of the time')
r0=np.corrcoef(c1,c4)[0,1]; print(f'Fast in Batch 1 = fast in Batch 4? correlation {r0:.2f}; luck gives that or more {np.mean([np.corrcoef(c1,rng.permutation(c4))[0,1]>=r0 for _ in range(4000)]):.0%} of the time')
json.dump(OUT,open(D+'methods_results.json','w'),indent=1)
