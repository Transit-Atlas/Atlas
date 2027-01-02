import json,glob,gzip,os,re,sys,shutil,collections as C,subprocess
J,run=sys.argv[1],sys.argv[2]; rc=0
W={'hamilton': ['*'], 'octranspo': ['*'], 'rtc': ['*'], 'tarta': ['*'], 'lacmta': ['232', '662', '4'], 'cta': ['8', '28', '54', 'Brn', '79'], 'mbta': ['19', '238', '1', '57'], 'njt': ['400', '167', '113', '165', '505', '163', '606', '1', 'M&E', 'MNE', 'MNEG', 'Morris', 'Gladstone'], 'septa': ['51', '95', '97', '1', '63'], 'via': ['2', '100', '275', '28', '552'], 'lirr': ['*'], 'rock-county': ['*'], 'cttransit': ['83'], 'vvta': ['*'], 'dart-first-state': ['014', '14'], 'metro-transit': ['4'], 'smart': ['710'], 'centro': ['Sy 16'], 'pace-bus': ['234'], 'rtd-denver': ['31'], 'cdta': ['605', '100'], 'stjoseph-mo': ['*'], 'riverside': ['*'], 'gptc': ['*'], 'omahametro': ['*'], 'athens-oh': ['*'], 'wichita': ['*'], 'brownsville': ['*'], 'winter-park': ['*'], 'muncie': ['*'], 'uga': ['*'], 'racine': ['*'], 'youngstown-wrta': ['*'], 'edmonton': ['109', '560'], 'calgary': ['51']}
os.makedirs(J+'/out/timetables',exist_ok=True); want=set()
for side in ('base','change'):
    os.makedirs(f'{J}/out/{side}',exist_ok=True)
    for a,routes in W.items():
        f=[p for p in glob.glob(f'tmp/dry-run/{run}/{side}*/**/*.json',recursive=True) if re.fullmatch(re.escape(a)+r'(-stop-edges)?\.json',os.path.basename(p))]
        print(side,a,f)
        for p in f:
            with open(p,'rb') as i, gzip.open(f'{J}/out/{side}/{os.path.basename(p)}.gz','wb',9) as o: shutil.copyfileobj(i,o)
            if side=='base' or p.endswith('-stop-edges.json'): continue
            for x in json.load(open(p)).get('features',[]):
                q=x.get('properties') or {}; n=str(q.get('routeShortName') or ''); l=str(q.get('routeLongName') or '')
                if q.get('stopOrder') and (routes==['*'] or n in routes or any(r in l for r in routes if len(r)>3)):
                    for s in q['stopOrder']: want.add((a,str(q['routeId']),str(s)))
                    for s in {'omahametro':['9599'],'mbta':['404','4023']}.get(a,[]): want.add((a,str(q['routeId']),s))
with open(J+'/want.tsv','w') as o:
    o.write('agency\troute\tstop\n'); [o.write('\t'.join(w)+'\n') for w in sorted(want)]
print('stops asked',C.Counter(w[0] for w in want))
days=[('M','04'),('T','05'),('W','06'),('R','07'),('F','08'),('s','09'),('S','10')]
r=subprocess.run(['python3',J+'/feedbuses.py',run,J+'/want.tsv',J+'/buses.tsv']+[f'{d}=2027-01-{n}' for d,n in days]); rc|=r.returncode
rows=[l.rstrip('\n').split('\t') for l in open(J+'/buses.tsv')]; print('head',rows[0]); print('sample',rows[1:3]); h=rows[0]
ix={k:h.index(k) for k in h}; col=lambda r,k:r[ix[k]] if k in ix else ''
day=[k for k in h if k in('day','date','label','when')][0]; G=C.defaultdict(lambda:C.defaultdict(set))
for r in rows[1:]: G[(col(r,'agency'),col(r,'route'),col(r,'stop'),col(r,'direction'),col(r,'sign'),col(r,'last_stop'),col(r,'board'))][int(float(col(r,'minute')))].add(col(r,day))
by=C.defaultdict(list)
for k,t in sorted(G.items()): by[k[0]].append('\t'.join(k[1:])+'\t'+' '.join(f'{m//60}:{m%60:02d}'+''.join(d if d in t[m] else '-' for d,_ in days) for m in sorted(t)))
for a,l in by.items():
    with gzip.open(f'{J}/out/timetables/{a}-buses-jan4-10.txt.gz','wt') as o: o.write('route\tstop\tdirection\tsign\tlast stop\tcan board\ttimes, each with the days it runs (MTWRFsS, - = not that day)\n'+'\n'.join(l)+'\n')
    print(a,len(l),'lists')
if os.path.exists(J+'/buses.tsv.missing'): print(open(J+'/buses.tsv.missing').read()[:1500])
[print('size',os.path.relpath(p,J),os.path.getsize(p)) for p in sorted(glob.glob(J+'/out/*/*'))]
os.remove(J+'/buses.tsv'); sys.exit(rc)

