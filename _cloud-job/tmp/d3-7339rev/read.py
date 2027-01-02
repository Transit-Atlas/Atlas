import csv,io,json,sys,zipfile,glob,math,collections,datetime,os,urllib.request,re
csv.field_size_limit(10**9)
HERE=os.path.dirname(os.path.abspath(__file__))
P={'amPeak':(360,540),'midday':(540,900),'pmPeak':(900,1140),'evening':(1140,1380),'late':(1380,1560)}
DATA=os.environ.get('ATLAS_CLOUD_DATA'); READS=[0]
def get(p):
    READS[0]+=1
    req=urllib.request.Request(f'{DATA}/{p}',headers={'User-Agent':'atlas-check'})
    b=urllib.request.urlopen(req,timeout=60).read()
    if b[:2]==b'\x1f\x8b':
        import gzip; b=gzip.decompress(b)
    return json.loads(b)
def mins(s):
    s=(s or '').strip()
    if not s: return None
    h,m,x=s.split(':'); return int(h)*60+int(m)+int(x)/60
def tab(z,n):
    p=next((q for q in z.namelist() if q.split('/')[-1]==n and '__MACOSX' not in q),None)
    if not p: return
    r=csv.reader(io.TextIOWrapper(z.open(p),'utf-8-sig',errors='replace'),skipinitialspace=True); h=[c.strip() for c in next(r,[])]
    yield h
    for row in r:
        if row: yield [v.strip() for v in row]+['']*(len(h)-len(row))
def dicts(z,n):
    it=tab(z,n); h=next(it,None)
    if h:
        for r in it: yield dict(zip(h,r))
def dist(a,b):
    k=math.cos(math.radians(a[0])); return 111195*math.hypot(a[0]-b[0],(a[1]-b[1])*k)
def clk(t):
    t=int(t); return f'{t//60}:{t%60:02d}'
def norm(s): return re.sub(r'[^a-z0-9]','',s.lower())
def inper(t,per):
    a,b=P[per]
    if t<P['amPeak'][0]-240: t+=1440
    return a<=t<b
def fmt(times,per):
    a,b=P[per]; ts=sorted((t+1440 if t<120 else t, f) for t,f in times)
    ins=[(t,f) for t,f in ts if a<=t<b]; bef=[t for t,f in ts if t<a]; aft=[t for t,f in ts if t>=b]
    gaps=[int(y[0]-x[0]) for x,y in zip(ins,ins[1:])]
    body=' '.join(clk(t)+f for t,f in ins) if len(ins)<=30 else ' '.join(clk(t)+f for t,f in ins[:10])+' .. '+' '.join(clk(t)+f for t,f in ins[-8:])
    g=f' gaps {min(gaps)}-{max(gaps)} avg {sum(gaps)/len(gaps):.0f}' if gaps else ''
    if len(gaps)>2: g+=' seq '+','.join(map(str,gaps[:30]))
    return f'n={len(ins)} [prev {clk(bef[-1]) if bef else "-"}] {body} [next {clk(aft[0]) if aft else "-"}]{g}'

lines=list(csv.reader(open(f'{HERE}/fresh-read-jan2.tsv'),delimiter='\t'))[1:]
part=int(sys.argv[1]); nparts=int(sys.argv[2])
slugs=sorted({l[1] for l in lines})[part::nparts]
rel=get('atlas/release.json')['releaseId']
out=[f'release {rel}']
man=get(f'atlas/releases/{rel}/mcp/manifest.json')
def holder(slug):
    g=f'agencies/{slug}'; f='timetable/index.json'
    alone=(man.get('reuse') or {}).get(f'{g}/{f}')
    if alone: return alone
    h=(man.get('reuse') or {}).get(g)
    return h if h and f not in (man.get('ownFiles') or {}).get(g,[]) else rel
for slug in slugs:
    mine=[(i,l) for i,l in enumerate(lines,1) if l[1]==slug]
    try:
        CACHE=json.load(open(f'{HERE}/dates.json'))
        need=[l for _,l in mine if f'{slug}|{l[3]}' not in CACHE]
        dmap={}
        if need:
            idx=get(f'atlas/releases/{holder(slug)}/mcp/agencies/{slug}/timetable/index.json')
            ref=str(idx.get('referenceDate')).replace('-',''); dr=idx.get('datesRead'); days=idx['days']
            for l in need:
                day=l[3]
                if dr and dr[0].get(day): dmap[day]=(str(dr[0][day]).replace('-',''),ref)
                else:
                    nm=days[day] or {'Weekday':'Wednesday'}.get(day,day)
                    r=datetime.datetime.strptime(ref,'%Y%m%d'); mon=r-datetime.timedelta(days=r.weekday())
                    wk=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].index(nm)
                    dmap[day]=((mon+datetime.timedelta(days=wk)).strftime('%Y%m%d'),ref)
            del idx
        z=zipfile.ZipFile(f'tmp/feeds/{slug}.zip')
        if not any(n.split('/')[-1]=='stop_times.txt' for n in z.namelist()):
            zs=[zipfile.ZipFile(io.BytesIO(z.read(n))) for n in z.namelist() if n.lower().endswith('.zip')]
        else: zs=[z]
        stops={};names={};routes={};trips={};cal={};exc=collections.defaultdict(dict);freq=collections.defaultdict(list);raw=[]
        for k,z in enumerate(zs):
            for s in dicts(z,'stops.txt'):
                try: stops[s['stop_id']]=(float(s['stop_lat']),float(s['stop_lon']))
                except Exception: continue
                names[s['stop_id']]=s.get('stop_name','')
        for i,l in mine:
            _,_,place,day,per,route,was,now,ids,rids=l
            ids=json.loads(ids); rids=json.loads(rids)
            at=now.rsplit(', at ',1)[-1]
            date,ref=CACHE.get(f'{slug}|{day}') or dmap[day]
            date2=(datetime.datetime.strptime(date,'%Y%m%d')+datetime.timedelta(days=14)).strftime('%Y%m%d')
            rn=set(); seeds=[stops[x] for x in ids if x in stops]
            wd=datetime.datetime.strptime(date,'%Y%m%d').strftime('%A').lower()
            o=[f'\n#{i} {l[0]} {slug} | {place} | {day} {per} | rt {route} | LIVE: {was} | NEW: {now}', f'  date {date} {wd} (ref {ref}); ordinary-week check {date2}']
            z=zs[0]
            allr=[]
            hits=[]
            for z in zs:
                R=list(dicts(z,'routes.txt'))
                m=[r for r in R if r['route_id'] in rids] or [r for r in R if route in (r.get('route_short_name'),r.get('route_long_name'),r['route_id'])]
                if not m: m=[r for r in R if norm(route) in (norm(r.get('route_short_name','')),norm(r.get('route_long_name','')),norm(r.get('route_short_name','')+r.get('route_long_name','')))]
                # same shown name can be several route ids
                m2=[r for r in R if route in (r.get('route_short_name'),r.get('route_long_name'))]
                mi={r['route_id'] for r in m+m2}
                if not mi: continue
                cal={c['service_id']:c for c in dicts(z,'calendar.txt')}; ex={}
                for c in dicts(z,'calendar_dates.txt'):
                    if c['date'] in (date,date2): ex[c['service_id'],c['date']]=c['exception_type']
                def on(s,dt):
                    if (s,dt) in ex: return ex[s,dt]=='1'
                    c=cal.get(s); return bool(c and c['start_date']<=dt<=c['end_date'] and c[wd]=='1')
                T={}
                for t in dicts(z,'trips.txt'):
                    if t['route_id'] in mi:
                        fl=(on(t['service_id'],date),on(t['service_id'],date2))
                        if any(fl): t['_f']=fl; T[t['trip_id']]=t
                if not T: o.append(f'  NO TRIPS that date for routes {sorted(mi)} in this zip'); continue
                fr=collections.defaultdict(list)
                for f in dicts(z,'frequencies.txt'):
                    if f['trip_id'] in T: fr[f['trip_id']].append((mins(f['start_time']),mins(f['end_time']),float(f['headway_secs'])/60))
                if fr: o.append(f'  frequencies.txt used: {sum(map(len,fr.values()))} rows')
                calls=collections.defaultdict(list); it=tab(z,'stop_times.txt'); h=next(it); ix={c:n for n,c in enumerate(h)}
                g=lambda r,c:r[ix[c]] if c in ix else ''
                for r in it:
                    t=r[ix['trip_id']]
                    if t in T: calls[t].append((int(r[ix['stop_sequence']]),g(r,'stop_id'),mins(g(r,'departure_time') or g(r,'arrival_time')),g(r,'pickup_type')))
                for t,c in calls.items():
                    c.sort(); ti=[n for n,x in enumerate(c) if x[2] is not None]
                    if not ti: continue
                    base=c[ti[0]][2]; starts=[0]
                    if fr.get(t):
                        starts=[]
                        for s,e,hw in fr[t]:
                            x=s
                            while hw>0 and x<e-1e-9: starts.append(x-base); x+=hw
                    end=names.get(c[-1][1],'')
                    for n,x in enumerate(c):
                        tm=x[2]; flag=''
                        if tm is None:
                            lo=[j for j in ti if j<n]; hi=[j for j in ti if j>n]
                            if not lo or not hi: continue
                            a,b=lo[-1],hi[0]; tm=c[a][2]+(c[b][2]-c[a][2])*(n-a)/(b-a); flag='*'
                        for of in starts:
                            hits.append((x[1],T[t].get('direction_id',''),T[t].get('trip_headsign') or ('to '+end),tm+of,flag,n==len(c)-1,x[3]=='1',T[t]['route_id'],T[t]['_f']))
            if not seeds: o.append('  seed stops not in file'); out+=o; continue
            def near(s,rad): return s in stops and any(dist(stops[s],q)<=rad for q in seeds)
            named=[s for s in stops if norm(names.get(s,''))==norm(at) and near(s,800)]
            both=hits
            hits=[h for h in both if h[8][0]]
            def sig(k): return collections.Counter((h[0],h[1],int(h[3])) for h in both if h[8][k] and h[0] in named and not h[5] and not h[6] and inper(h[3],per))
            s1,s2=sig(0),sig(1)
            if not any(h[0] in named for h in hits):
                hits=[h for h in both if h[8][1]]; o.append(f'  ** nothing at that name on {date}; SHOWING {date2}')
            elif s1!=s2:
                o.append(f'  ** ordinary week {date2} differs at that name:')
                for sid,d in sorted({(a,b) for a,b,_ in s2}):
                    o.append(f'     {date2} AT {sid} dir{d}: '+fmt([(h[3],h[4]) for h in both if h[8][1] and h[0]==sid and h[1]==d and not h[5] and not h[6]],per))
            H=[h for h in hits if h[0] in named]
            if not H: o.append(f'  NO VISITS at name "{at}" within 800m; named ids {named}')
            ways=collections.defaultdict(list)
            for h in H: ways[(h[0],h[1])].append(h)
            for (sid,d),v in sorted(ways.items()):
                dep=[(h[3],h[4]) for h in v if not h[5] and not h[6]]
                nl=sum(h[5] and inper(h[3],per) for h in v); np_=sum(h[6] and not h[5] and inper(h[3],per) for h in v)
                hs=collections.Counter(h[2] for h in v if inper(h[3],per))
                o.append(f'  AT {sid} dir{d} {dict(hs.most_common(4))} rts{sorted({h[7] for h in v})}'+(f' endHere={nl}' if nl else '')+(f' noPickup={np_}' if np_ else ''))
                o.append(f'     {fmt(dep,per)}')
            bydir=collections.defaultdict(set)
            for (sid,d) in ways: bydir[d].add(sid)
            for d,s in bydir.items():
                if len(s)>1:
                    o.append(f'  COMBINED dir{d} {sorted(s)}: {fmt([(h[3],h[4]) for h in H if h[1]==d and not h[5] and not h[6]],per)}')
            oth=collections.defaultdict(list)
            for h in hits:
                if h[0] not in named and near(h[0],450) and not h[5] and not h[6]: oth[(names.get(h[0]),h[1])].append(h)
            ranked=sorted(oth.items(),key=lambda kv:min(dist(stops[h[0]],q) for h in kv[1][:1] for q in seeds))[:6]
            for (nm,d),v in ranked:
                dd=int(min(dist(stops[v[0][0]],q) for q in seeds))
                listed='(seed)' if any(h[0] in ids for h in v) else ''
                s=fmt([(h[3],h[4]) for h in v],per)
                o.append(f'   near {dd}m {listed} "{nm}" dir{d}: {s[:230]}')
            out+=o
    except Exception as e:
        import traceback
        out.append(f'\nFAIL {slug} lines {[i for i,_ in mine]}: {traceback.format_exc()[-600:]}')
    print(slug,'done',flush=True)
out.append(f'reads {READS[0]}')
open(f'{HERE}/full.txt','w').write('\n'.join(out))
print('reads',READS[0])
