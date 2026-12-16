import csv,io,sys,zipfile,collections
def load(p):
    z=zipfile.ZipFile(p)
    def rows(n):
        m=[x for x in z.namelist() if x.split('/')[-1]==n]
        return list(csv.DictReader(io.TextIOWrapper(z.open(m[0]),'utf-8-sig',errors='replace'))) if m else []
    R={r['route_id']:r.get('route_short_name') or r['route_long_name'] for r in rows('routes.txt')}
    cal={c['service_id']:('wk' if c['wednesday']=='1' else 'sat' if c['saturday']=='1' else 'sun' if c['sunday']=='1' else 'other') for c in rows('calendar.txt')}
    import datetime
    run=collections.defaultdict(set)
    for d in rows('calendar_dates.txt'):
        if d['exception_type'].strip()=='1': run[d['service_id']].add(datetime.date(int(d['date'][:4]),int(d['date'][4:6]),int(d['date'][6:])).weekday())
    for k,v in run.items():
        if cal.get(k,'other')=='other': cal[k]='days'+''.join(map(str,sorted(v)))
    first={};last={};stops=collections.defaultdict(set)
    for s in rows('stop_times.txt'):
        t=s['trip_id'];q=int(s['stop_sequence']);d=s['departure_time'].strip() or s['arrival_time'].strip()
        if t not in first or q<first[t][0]: first[t]=(q,d)
        if t not in last or q>last[t][0]: last[t]=(q,s['arrival_time'].strip())
        stops[t].add(s['stop_id'])
    out=collections.defaultdict(list);st=collections.defaultdict(set)
    for t in rows('trips.txt'):
        k=(R[t['route_id']],cal.get(t['service_id'],'dates')); out[k].append((first[t['trip_id']][1],last[t['trip_id']][1])); st[k[0]]|=stops[t['trip_id']]
    return {k:sorted(v) for k,v in out.items()},st
a,sa=load(sys.argv[1]);b,sb=load(sys.argv[2])
names=sorted({k[0] for k in set(a)|set(b)})
n=lambda r:f'route {names.index(r)+1}'
print('RESULT extra: routes',len({k[0] for k in a}),'->',len({k[0] for k in b}),'trips',sum(map(len,a.values())),'->',sum(map(len,b.values())))
for k in sorted(set(a)|set(b)):
    x,y=a.get(k,[]),b.get(k,[])
    if x!=y: print('RESULT extra:',n(k[0]),k[1],len(x),'->',len(y),'gone',[v for v in x if v not in y][:5],'new',[v for v in y if v not in x][:5])
for r in sorted(set(sa)|set(sb)):
    if sa.get(r)!=sb.get(r): print('RESULT extra: stops',n(r),'removed',len(sa.get(r,set())-sb.get(r,set())),'added',len(sb.get(r,set())-sa.get(r,set())))
