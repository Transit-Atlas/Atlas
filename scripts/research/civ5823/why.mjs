// CIV-5823 study tag only: why a daily trip record step failed. The log is public: dates, counts and masked messages, no agency or route names.
import { existsSync, readFileSync } from 'node:fs';
const [label, review, slug] = process.argv.slice(2);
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
