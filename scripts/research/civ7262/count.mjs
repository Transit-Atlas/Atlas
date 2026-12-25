// CIV-7262 study only: trip starts and other stops, timed as today and when the bus moves off. Counts only, by agency number (public log).
import { readFileSync, readdirSync } from 'node:fs';
const [label, o0, o1, o2, archive, feeds] = process.argv.slice(2);
process.on('uncaughtException', e => { console.log(`${label}: stopped: ${e.name} at ${(e.stack ?? '').match(/count\.mjs:\d+/)?.[0] ?? '?'}`); process.exit(1); });
const load = dir => { const m = new Map(); for (const f of readdirSync(dir).filter(x => x.endsWith('-obs.json'))) { const j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')); for (const r of j.runs) for (const s of r.stops) { if (!Number.isFinite(s.t) || !Number.isFinite(s.delaySec)) throw new Error('a stop without a time'); m.set(`${j.route}|${r.date}|${r.tripId}|${r.vehicleId}|${s.stopId}`, s); } } return m; };
const a = load(o0), b = load(o1), c = load(o2);
if (!a.size || !b.size || !c.size) { console.log(`${label}: stopped: no runs read`); process.exit(1); }
const kind = s => (s.delaySec / 60 <= -1.5 ? 'early' : s.delaySec / 60 > 5.5 ? 'late' : 'on time');
const table = (name, m, keep) => { const n = { early: 0, 'on time': 0, late: 0 }; let all = 0; for (const [k, s] of m) if (keep(s, k)) { n[kind(s)]++; all++; } console.log(`${label} ${name}: ${all} counted, early ${n.early}, on time ${n['on time']} (${(100 * n['on time'] / all).toFixed(1)}%), late ${n.late}`); };
table('starts, today', a, s => s.tripStart); table('starts, when it moves off', b, s => s.tripStart);
table('other stops, today', a, s => !s.tripStart); table('other stops, first-stop fix', b, s => !s.tripStart); table('other stops, when it moves off (every stop)', c, s => !s.tripStart);
const moves = (name, x, y, keep) => { const n = {}; let ch = 0, sum = 0; const mins = []; for (const [k, s] of x) { const t = y.get(k); if (!t || !keep(s) || t.t === s.t) continue; ch++; mins.push((t.t - s.t) / 60); const w = `${kind(s)} to ${kind(t)}`; n[w] = (n[w] ?? 0) + 1; } mins.sort((p, q) => p - q); console.log(`${label} ${name}: ${ch} changed, middle ${mins.length ? mins[mins.length >> 1].toFixed(1) : '-'} min, longest ${mins.length ? mins.at(-1).toFixed(0) : '-'} min; ${JSON.stringify(n)}`); };
moves('starts', a, b, s => s.tripStart); moves('other stops under the first-stop fix', a, b, s => !s.tripStart); moves('other stops under every-stop', a, c, s => !s.tripStart);
const gone = [...a.keys()].filter(k => !b.has(k)).length, came = [...b.keys()].filter(k => !a.has(k)).length;
console.log(`${label}: stop times only in today's ${gone}, only in the fix's ${came}`);
// Twenty changed starts against the bus's own positions: metres from the stop before and after the new time. No names, ids or places.
const cell = l => { const out = []; let q = false, v = ''; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(v); v = ''; } else v += ch; } return [...out, v]; };
const place = new Map();
for (const d of readdirSync(feeds)) { const [h, ...rows] = readFileSync(`${feeds}/${d}/stops.txt`, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean); const H = cell(h).map(x => x.trim()), i = x => H.indexOf(x); for (const r of rows.map(cell)) for (const id of [r[i('stop_id')], r[i('stop_code')]]) if (id && !place.has(id)) place.set(id, [+r[i('stop_lat')], +r[i('stop_lon')]]); }
const changed = [...a].filter(([k, s]) => s.tripStart && b.get(k) && b.get(k).t !== s.t);
const pick = Array.from({ length: Math.min(20, changed.length) }, (_, i) => changed[Math.floor((i + 0.5) * changed.length / Math.min(20, changed.length))]);
const want = new Map(changed.map(([k]) => [k.split('|')[3], []]));
for (const f of readdirSync(archive).filter(x => x.endsWith('.jsonl'))) for (const line of readFileSync(`${archive}/${f}`, 'utf8').split('\n')) if (line) { const j = JSON.parse(line); for (const [veh, , la, lo, t] of j.v) want.get(String(veh))?.push([t ?? j.ts, la, lo]); }
const dist = (p, s) => Math.hypot((p[1] - s[0]) * 111320, (p[2] - s[1]) * 111320 * Math.cos(p[1] * Math.PI / 180));
const near = (k, from, to) => { const [, , , veh, stop] = k.split('|'), st = place.get(stop); return st ? [...new Map((want.get(veh) ?? []).map(p => [p[0], p])).values()].filter(p => p[0] >= from && p[0] <= to).sort((x, y) => x[0] - y[0]).map(p => [p[0], Math.round(dist(p, st))]) : null; };
let ok = 0, bad = 0, unread = 0;
for (const [k, s] of changed) { const t = b.get(k).t, w = near(k, s.t, t), after = near(k, t, t + 300); if (!w?.length || !after?.length) { unread++; continue; } if (w.every(p => p[1] <= 100) && after.some(p => p[1] > 100)) ok++; else bad++; }
console.log(`${label}: changed starts against positions: ${ok} stayed within 100 m until the new time and then left, ${bad} did not, ${unread} not read`);
pick.forEach(([k, s], i) => { const t = b.get(k).t, w = near(k, s.t - 120, t + 240); console.log(`${label} start ${i + 1}: today ${(s.delaySec / 60).toFixed(1)} min, fix ${(b.get(k).delaySec / 60).toFixed(1)} min; metres from the stop by minutes after the new time: ${w ? w.filter((_, j) => w.length <= 24 || j % Math.ceil(w.length / 24) === 0).map(([q, m]) => `${((q - t) / 60).toFixed(1)}:${m}`).join(' ') : 'stop not found'}`); });
