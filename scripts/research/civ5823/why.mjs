// CIV-5823 study tag only: why a daily trip record step failed. The log is public: dates, counts and masked messages, no agency or route names.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
const [label, review, slug, data] = process.argv.slice(2);
const mask = s => s.replaceAll(slug, 'AGENCY').replace(/20\d\d-?\d\d-?\d\d/g, d => `<${d}>`).replace(/(route|routes left out \(no analysis\):).*/g, '$1 ...').replace(/\/\S+/g, 'PATH').slice(0, 220);
if (existsSync(`${review}/timetable-match.json`)) {
  const m = JSON.parse(readFileSync(`${review}/timetable-match.json`, 'utf8'));
  m.feeds.forEach((f, i) => console.log(`${label}: timetable ${i + 1} covers ${f.start} to ${f.end}`));
  for (const d of m.days) console.log(`${label}: ${d.date} trips seen ${d.total}, in the timetable ${d.matched}${d.others.length ? `, in others ${d.others.map(o => o.matched).join(' ')}` : ''}${d.problem ? `, PROBLEM ${mask(d.problem)}` : ''}`);
}
if (existsSync(`${review}/analyze-failed.txt`)) console.log(`${label}: routes failed ${new Set(readFileSync(`${review}/analyze-failed.txt`, 'utf8').split('\n').filter(Boolean)).size}`);
for (const n of ['timetable', 'analyse']) if (existsSync(`${review}/${n}.log`)) {
  const c = new Map(); for (const l of readFileSync(`${review}/${n}.log`, 'utf8').split('\n')) if (/error|cannot|no timetable|not |failed|throw|empty|missing/i.test(l)) { const k = mask(l); c.set(k, (c.get(k) ?? 0) + 1); }
  for (const [k, v] of [...c].slice(0, 25)) console.log(`${label} ${n}: ${v}x ${k}`);
}
// The last lines of a failed step's log, masked.
for (const n of ['timetable', 'analyse']) if (existsSync(`${review}/${n}.log`)) for (const l of readFileSync(`${review}/${n}.log`, 'utf8').split('\n').filter(Boolean).slice(-12)) console.log(`${label} ${n} end: ${mask(l)}`);
// December 25: trips the timetable has that day, against the trips the vehicles reported, by hour of the first report. Counts only.
const DAY = '2026-12-25', ymd = DAY.replaceAll('-', ''), dir = `${data}/gtfs/candidates/${slug}-feeds`, arch = `${data}/archive-${slug}`;
const csv = f => { const [h, ...r] = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); const k = h.split(',').map(x => x.trim()); return r.map(l => { const v = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '').trim()); return Object.fromEntries(k.map((x, i) => [x, v[i] ?? ''])); }); };
const seen = new Map(); // trip -> first report, route file
for (const f of readdirSync(arch).filter(f => /-2026-12-2[56]\.jsonl$/.test(f))) for (const l of readFileSync(`${arch}/${f}`, 'utf8').split('\n')) { if (!l) continue; const s = JSON.parse(l), t = new Date(s.ts * 1000), h = (s.ts - Date.parse(`${DAY}T11:00:00Z`) / 1000) / 3600; if (h < 0 || h >= 24) continue; for (const v of s.v) if (typeof v[1] === 'string' && v[1]) { const o = seen.get(v[1]) ?? { h, last: h, route: f.replace(/-2026.*/, ''), n: 0 }; o.last = h; o.n++; seen.set(v[1], o); } }
for (const [i, d] of readdirSync(dir).entries()) { if (!existsSync(`${dir}/${d}/trips.txt`)) continue;
  const on = new Set(), W = 'friday';
  if (existsSync(`${dir}/${d}/calendar.txt`)) for (const r of csv(`${dir}/${d}/calendar.txt`)) if (r.start_date <= ymd && r.end_date >= ymd && r[W] === '1') on.add(r.service_id);
  let ex = 0; if (existsSync(`${dir}/${d}/calendar_dates.txt`)) for (const r of csv(`${dir}/${d}/calendar_dates.txt`)) if (r.date === ymd) { ex++; r.exception_type === '1' ? on.add(r.service_id) : on.delete(r.service_id); }
  const trips = csv(`${dir}/${d}/trips.txt`), ids = new Map(trips.map(t => [t.trip_id, t])), run = trips.filter(t => on.has(t.service_id));
  const un = [...seen].filter(([t]) => !ids.has(t)), inn = [...seen].filter(([t]) => ids.has(t)), hrs = l => JSON.stringify(Object.fromEntries(Object.entries(Object.groupBy(l, ([, o]) => (6 + Math.floor(o.h)) % 24)).map(([k, v]) => [k, v.length])));
  console.log(`${label} timetable ${i + 1}: December 25 has ${on.size} services, ${run.length} trips (${ex} exceptions); vehicles reported ${seen.size}: ${inn.length} in the file, ${inn.filter(([t]) => on.has(ids.get(t).service_id)).length} of them due that day; ${un.length} not in it, on ${new Set(un.map(([, o]) => o.route)).size} routes`);
  console.log(`${label} timetable ${i + 1}: first report by hour, in the file ${hrs(inn)}, not in it ${hrs(un)}; reports per trip, middle one: ${inn.map(([, o]) => o.n).sort((a, b) => a - b)[inn.length >> 1]} and ${un.map(([, o]) => o.n).sort((a, b) => a - b)[un.length >> 1]}`);
}
