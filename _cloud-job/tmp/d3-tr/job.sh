R=$PWD; C=$PWD/tmp/also/74470d041e; export NODE_OPTIONS="$NODE_OPTIONS --max-old-space-size=5000"; npm run -s build:agency-index >/dev/null
mkdir -p $C/public/data $C/shared/data $C/tmp; cp -Rn public/data/. $C/public/data/ 2>/dev/null; cp -Rn shared/data/. $C/shared/data/ 2>/dev/null; [ -e $C/node_modules ] || ln -s $R/node_modules $C/node_modules; [ -e $C/tmp/feeds ] || ln -s $R/tmp/feeds $C/tmp/feeds; cd $C; npm run -s build:agency-data >/dev/null 2>&1
python3 - <<'P'
for p,a in (('pipeline/stopDataPublish.ts',"    for (const pk of longestWaitFilled(ownMarks, "),('pipeline/absorbedStopValues.ts',"        const marks = Object.entries(found)")):
    s=open(p).read(); assert s.count(a)==1
    m='ownMarks' if 'stopData' in p else 'found'
    f="const T = (x: readonly number[] = []) => [...x].sort((p, q) => p - q).map(m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`).join(' '); "
    s=s.replace(a,"    if ((process.env.TR ?? '').split(',').includes(stopId)) { "+f+"console.log(['TR', '"+('row' if 'stopData' in p else 'absorbed')+"', stopId, feature.properties.routeId, feature.properties.day, feature.properties.directionId, feature.properties.headsign, 'marks ' + JSON.stringify("+m+"), 'own ' + T(own), 'every ' + T(every), 'leftOut ' + T(leftOut)].join(' | ')); }\n"+a); open(p,'w').write(s)
P
for a in gptc muncie brownsville octranspo; do TR=3,167,77656341,30061671,TL-225,TL-621,3057_stn,9547,9546 ATLAS_RUN_AT=2027-01-04T06:00:00Z npx tsx pipeline/process-gtfs.ts tmp/feeds/$a.zip $a --dry-run > /tmp/$a.log 2>&1; echo "BUILD $a $?"; grep "^TR " /tmp/$a.log | grep -v "| Sunday |" | cut -c1-1500 | sed "s/^/$a /"; grep -i error /tmp/$a.log | head -2; done; echo END
