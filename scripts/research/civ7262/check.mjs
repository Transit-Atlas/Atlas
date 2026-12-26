// CIV-7262 study only: is a changed start's new time right? Read from the bus's own reports along its line. Counts only, by agency number (public log).
//   check.mjs <label> <study dir> <out dir without the fix> <out dir with it>
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { delayStatus } from '../../../shared/liveDelayStatus.ts';
import { SEGMENT_DEFAULTS } from '../../../shared/segmentProjection.ts';
import { HOLD_DEFAULTS } from '../../../shared/segmentHolds.ts';
import { onTimeWindow } from '../../../shared/rules/live.ts';
const [label, study, o0, o1] = process.argv.slice(2);
const say = s => console.log(`${label}: ${s}`);
process.on('uncaughtException', e => { say(`stopped: ${e.name} at ${(e.stack ?? '').match(/check\.mjs:\d+/)?.[0] ?? '?'}`); process.exit(1); });
const read0 = readdirSync(study).filter(f => f.endsWith('.json')).flatMap((f, i) => JSON.parse(readFileSync(`${study}/${f}`, 'utf8')).map(r => ({ ...r, r: i })));
const rows = read0.filter(r => !r.gone), gone = read0.filter(r => r.gone);
if (!rows.length) { say('stopped: no runs read'); process.exit(1); }
const mid = v => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const min = s => (s / 60).toFixed(1);

/** From the reports alone: the last one before the bus drives off for good, and the next. "For good": the first time it is 200 m along. */
export function drove(pts, o) {
  const out = pts.findIndex(p => p[0] > o && p[1] > 200);
  if (out < 1) return null;
  let i = out;
  while (i > 0 && pts[i][1] - pts[i - 1][1] >= 15) i--; // back over the reports it was moving in
  return i === out ? null : { still: pts[i][0], moving: pts[i + 1][0], place: pts[i][1] };
}
/** The wait the new time rests on: where the bus was at its last report before it, and how long it had been there. */
export function wait(pts, n) {
  const i = pts.findLastIndex(p => p[0] < n);
  if (i < 0) return null;
  let j = i;
  while (j > 0 && Math.abs(pts[j - 1][1] - pts[i][1]) <= 15) j--;
  return { place: pts[i][1], sec: pts[i][0] - pts[j][0], from: j };
}
/** Where the bus drove off and came back to the stop before the new time, it is read from its last report back at the stop: that departure is the one that counts. */
export function cameBack(r) {
  const away = r.pts.findIndex(p => p[0] > r.o && p[1] > 200);
  if (away < 0) return null;
  const back = r.pts.findLastIndex((p, i) => i > away && p[0] <= r.n && Math.abs(p[1]) < 25);
  return back < 0 ? null : r.pts[back][0];
}
export const verdict = r => {
  const d = drove(r.pts, cameBack(r) ?? r.o);
  if (!d) return 'not clear from the reports';
  if (r.n > d.moving + 30) return 'too late';
  if (r.n >= d.still - 5) return 'right';
  return 'still too early, closer than before';
};
// Made-up buses with known answers. If one reads wrong, nothing below can be trusted.
const bus = (...p) => p.map(([t, a]) => [t, a, 0]);
const parked = bus([0, 0], [60, 40], [120, 40], [180, 40], [240, 40], [300, 300], [360, 700]);
const shuffle = bus([0, 0], [60, 40], [120, 40], [180, 40], [240, 80], [300, 80], [360, 80], [420, 80], [480, 500]);
const tests = [[{ o: 40, n: 246, pts: parked }, 'right'], [{ o: 40, n: 340, pts: parked }, 'too late'], [{ o: 40, n: 195, pts: shuffle }, 'still too early, closer than before'], [{ o: 40, n: 50, pts: bus([0, 0], [60, 40]) }, 'not clear from the reports']];
// Drove off, came back, stood, then left when the new time says; and the same bus with a new time long after it left.
const round = bus([0, 0], [60, 240], [120, 0], [180, 0], [240, 0], [300, 0], [360, 300], [420, 700]);
tests.push([{ o: 20, n: 305, pts: round }, 'right'], [{ o: 20, n: 415, pts: round }, 'too late']);
if (tests.some(([r, v]) => verdict(r) !== v) || wait(parked, 246).sec !== 180) { say('stopped: a made-up bus reads wrong'); process.exit(1); }

say(`starts the fix gives no time, the bus never seen moving off: ${gone.length}; of them, timed at the last stop too ${gone.filter(r => r.arrived).length}`);
const changed = rows.filter(r => r.o !== r.n);
const tally = (list, f) => { const m = {}; for (const x of list) { const k = f(x); m[k] = (m[k] ?? 0) + 1; } return JSON.stringify(m); };
say(`${rows.length} runs with a first-stop time, ${changed.length} changed by the fix`);
say(`new time against the reports along the line: ${tally(changed, verdict)}`);

// Red lights: the wait was 25 to 100 m past the stop and under 2 minutes.
const lights = changed.filter(r => { const w = wait(r.pts, r.n); return w && w.place >= 25 && w.place <= 100 && w.sec < 120; });
const samePlace = r => { const w = wait(r.pts, r.n).place; return changed.filter(x => x !== r && x.r === r.r && x.p === r.p && Math.abs((wait(x.pts, x.n)?.place ?? -999) - w) <= 15).length; };
const stoodFirst = r => { const w = wait(r.pts, r.n), b = r.pts.slice(0, w.from).filter(p => Math.abs(p[1]) < 25); return b.length > 1 && b.at(-1)[0] - b[0][0] >= 60; };
const early = r => r.due != null && r.n - r.due < -30;
say(`possible red lights (waited 25 to 100 m past the stop, under 2 min): ${lights.length} of ${changed.length}; of them, stood at the stop first ${lights.filter(stoodFirst).length}, a known signal within 60 m ${lights.filter(r => r.signalM != null && r.signalM <= 60).length} (signals known: ${changed.some(r => r.signalM != null) ? 'yes' : 'no'}), left before its time even so ${lights.filter(early).length}, old time was on time or late and the new one is later ${lights.filter(r => r.due != null && r.o >= r.due - 30).length}`);

// A real pause: at least a minute at one place 25 to 100 m on (the fix itself counts no shorter wait). It may be a light where the bus stood at the stop first
// and wasn't early when it pulled out: then today's time is the better one. An early bus that pulls up and waits for its time is what the fix is for.
const paused = lights.filter(r => wait(r.pts, r.n).sec >= 55), left = r => r.due != null && r.o - r.due >= -60;
const maybeLight = paused.filter(r => stoodFirst(r) && left(r));
say(`paused a minute or more there: ${paused.length}; stood at the stop first and pulled out no more than a minute early: ${maybeLight.length}; those with a signal within 60 m ${maybeLight.filter(r => r.signalM != null && r.signalM <= 60).length}; middle move ${maybeLight.length ? min(mid(maybeLight.map(r => r.n - r.o))) : '?'} min; at a place where 5 or more others paused too ${maybeLight.filter(r => samePlace(r) >= 5).length}`);
say(`would cross from on time to late with the new time: ${maybeLight.filter(r => (r.o - r.due) / 60 <= 5.5 && (r.n - r.due) / 60 > 5.5).length}`);
say(`too late, by how much after it was seen moving: ${tally(changed.filter(r => verdict(r) === 'too late'), r => { const x = (r.n - drove(r.pts, cameBack(r) ?? r.o).moving) / 60; return x < 1 ? 'under 1 min' : x < 2 ? '1 to 2 min' : '2 min or more'; })}`);

// Live's own early, on time and late, by the agency's window.
const obs = dir => readdirSync(dir).filter(f => f.endsWith('-obs.json')).map(f => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
const today = obs(o0), withFix = obs(o1);
// With none saved (LIVE_TRIP_RECORD off) the table read 0 starts and the TTC's window fell back to the default (third count, 2026-12-25).
if (!today.length || !withFix.length) throw new Error('no saved starts to read: run live-analyze.sh with LIVE_TRIP_RECORD=1');
const window = onTimeWindow(today[0]?.agency);
const kind = (t, due) => delayStatus((t - due) / 60, window);
const table = (name, files) => { const n = { early: 0, on_time: 0, late: 0 }; for (const j of files) for (const r of j.runs) for (const s of r.stops) if (s.tripStart) n[delayStatus(s.delaySec / 60, window)]++; const all = n.early + n.on_time + n.late; say(`starts ${name}: ${all} counted, early ${n.early}, on time ${n.on_time} (${(100 * n.on_time / all).toFixed(1)}%), late ${n.late}`); return { all, onTime: n.on_time, n }; };
table('today', today); const fixed = table('with the fix', withFix);
// The same share where some starts keep today's early time instead (Strategy, 2026-12-25): each stops being on time.
export const shareWithout = ({ all, onTime }, k) => ({ asBuilt: 100 * onTime / all, kept: 100 * (onTime - k) / all });
{ const t = shareWithout({ all: 1000, onTime: 800 }, 5); if (t.asBuilt !== 80 || t.kept !== 79.5) { say('stopped: the made-up share reads wrong'); process.exit(1); } }

// Early by the window, a short pause 25 to 100 m on, and now on time: a red light there would hide an early departure.
const hid = lights.filter(r => r.due != null && kind(r.o, r.due) === 'early' && kind(r.n, r.due) === 'on_time');
say(`early to on time after a pause under 2 minutes 25 to 100 m on: ${hid.length}; stood at the stop first ${hid.filter(stoodFirst).length}; a known signal within 60 m ${hid.filter(r => r.signalM != null && r.signalM <= 60).length}; waited a minute or more there ${hid.filter(r => wait(r.pts, r.n).sec >= 55).length}`);
// Only those the table counts: found there by the second they left and how late that was. The rest (other days, dropped trips) aren't in its share.
const inTable = new Map();
for (const f of withFix) for (const r of f.runs) for (const x of r.stops) if (x.tripStart) { const k = `${Math.round(x.t)}|${Math.round(x.delaySec)}`; inTable.set(k, (inTable.get(k) ?? 0) + 1); }
// A fresh reader per question, since two runs can share a second and a delay.
const reader = () => { const left = new Map(inTable); return r => { const k = `${Math.round(r.n)}|${Math.round(r.n - r.due)}`, n = left.get(k) ?? 0; if (n) left.set(k, n - 1); return n > 0; }; };
const stood = hid.filter(stoodFirst), counted = stood.filter(reader()).length;
const sh = shareWithout(fixed, counted);
say(`on-time share with the fix ${sh.asBuilt.toFixed(2)}%; with those that stood at the stop first keeping today's time ${sh.kept.toFixed(2)}%; apart ${(sh.asBuilt - sh.kept).toFixed(3)} of a point; of those starts ${counted} are in the table, ${stood.length - counted} not (window ${JSON.stringify(window)})`);
// The narrower fix (Strategy, 2026-12-25): a bus that stood at its first stop and left keeps that time, early or not. Every changed start of that kind goes
// back to today's time, whichever way it moved. Two readings: only where the second wait was 25 to 100 m on and under 2 minutes, or any second wait 25 m or more on.
const goBack = (t, list, isIn) => { const n = { ...t.n }; let k = 0; for (const r of list) if (r.due != null && Math.abs(r.o - r.due) <= 3600 && isIn(r)) { n[kind(r.n, r.due)]--; n[kind(r.o, r.due)]++; k++; } return { n, k }; };
{ const t = goBack({ n: { early: 1, on_time: 2, late: 1 } }, [{ due: 1000, o: 700, n: 1000 }, { due: 1000, o: 1000, n: 2000 }, { due: 1000, o: 700, n: 1000, out: true }], r => !r.out); if (JSON.stringify(t) !== '{"n":{"early":2,"on_time":2,"late":0},"k":2}') { say('stopped: the made-up narrower fix reads wrong'); process.exit(1); } }
const further = changed.filter(r => { const w = wait(r.pts, r.n); return w && w.place >= 25 && stoodFirst(r); });
for (const [name, list] of [['a second wait 25 to 100 m on and under 2 minutes', lights.filter(stoodFirst)], ['any second wait 25 m or more on', further]]) {
  const { n, k } = goBack(fixed, list, reader()), all = n.early + n.on_time + n.late;
  say(`narrower fix, ${name}: ${list.length} starts go back to today's time, ${k} of them in the table; early ${n.early}, on time ${n.on_time} (${(100 * n.on_time / all).toFixed(2)}%), late ${n.late}; against ${sh.asBuilt.toFixed(2)}% as built`);
}
// Strategy, 2026-12-26: a bus that stood at its stop first (two reports in a row in one place before the 25 m point) keeps today's time; must be 0. Apart from
// that, one that stood there again before it went out of the stop's reach is still waiting, and starts when it last left. Read here from the reports alone.
const standsOf = r => { const v = r.pts.filter(p => p[2] <= SEGMENT_DEFAULTS.maxPerpM), near = x => Math.abs(x) <= HOLD_DEFAULTS.nearM, at = x => near(x) && x < 25; const gone = v.find((p, i) => p[0] > r.o && !near(p[1]) && !(v[i + 1] && near(v[i + 1][1])))?.[0] ?? Infinity; return v.filter((q, i) => i > 0 && q[0] < gone && at(v[i - 1][1]) && at(q[1]) && Math.abs(q[1] - v[i - 1][1]) <= HOLD_DEFAULTS.stillM && q[0] - v[i - 1][0] <= HOLD_DEFAULTS.maxGapSec).map(q => q[0]); };
export const stoodAtStop = r => standsOf(r).some(t => t <= r.o), stoodAgain = r => standsOf(r).some(t => t > r.o);
{ const A = { o: 200, pts: bus([0, 10], [60, 10], [120, 10], [180, 10], [240, 34], [300, 34]) }, B = { o: 38, pts: bus([0, 0], [60, 40], [120, 40]) }, C = { o: 90, pts: bus([0, 0], [60, 0], [120, 50], [180, 0], [240, 0], [360, 600]) }, D = { o: 67, pts: bus([0, 0], [60, 0], [120, 200], [180, 200], [240, 0], [300, 0]) };
  if ([A, B, C, D].map(r => `${+stoodAtStop(r)}${+stoodAgain(r)}`).join() !== '10,00,11,10') { say('stopped: a made-up stand reads wrong'); process.exit(1); } }
const stay = changed.filter(r => stoodAtStop(r) && !stoodAgain(r)), again = changed.filter(stoodAgain);
say(`stood at the stop first and still moved by the fix (must be 0): ${stay.length}`);
say(`came back and stood at the stop again, so timed from the last time it left: ${again.length}; stood there before it first pulled out ${again.filter(stoodAtStop).length}; early to on time ${again.filter(r => r.due != null && kind(r.o, r.due) === 'early' && kind(r.n, r.due) === 'on_time').length}; against the reports ${tally(again, verdict)}`);
say(`too late: ${changed.filter(r => verdict(r) === 'too late').length} of ${changed.length}`);
say(`early to on time ${rows.filter(r => r.due != null && kind(r.o, r.due) === 'early' && kind(r.n, r.due) === 'on_time').length}`);
// For CIV-7581 only: the shares with a wait from 60 seconds, with a stop under 25 m on read as still waiting, and with both.
for (const [k, name] of [['a', 'a wait from 60 seconds'], ['b', 'a stop under 25 m on is still waiting'], ['c', 'both']]) {
  const other = rows.filter(r => r[k] != null && r[k] !== r.n), { n, k: inIt } = goBack(fixed, other.map(r => ({ ...r, o: r[k] })), reader()), all = n.early + n.on_time + n.late, moved = rows.filter(r => r[k] != null && r[k] !== r.o);
  say(`for CIV-7581, ${name}: ${other.length} starts read differently, ${inIt} of them in the table, ${rows.filter(r => r[k] == null).length} with no time; early ${n.early}, on time ${n.on_time} (${(100 * n.on_time / all).toFixed(2)}%), late ${n.late}; against ${sh.asBuilt.toFixed(2)}% as built; moved ${moved.length}, of them stood at the stop first ${moved.filter(stoodAtStop).length}`);
}
// Over 0.1 of a point apart, the starts are to be read by hand. Counts only here: the log is public.
if (sh.asBuilt - sh.kept > 0.1) {
  const w = r => wait(r.pts, r.n), band = (v, ...edges) => { const k = edges.findIndex(e => v < e); return k < 0 ? `${edges.at(-1)} or more` : k ? `${edges[k - 1]} to under ${edges[k]}` : `under ${edges[0]}`; };
  if (band(9, 10, 20) !== 'under 10' || band(10, 10, 20) !== '10 to under 20' || band(20, 10, 20) !== '20 or more') { say('stopped: the groups read wrong'); process.exit(1); }
  say(`starts to read: ${stood.length}`);
  say(`to read, seconds waited there: ${tally(stood, r => band(w(r).sec, 15, 30, 60, 90))}`);
  say(`to read, metres past the stop: ${tally(stood, r => band(w(r).place, 40, 55, 70, 85))}`);
  say(`to read, other changed starts that waited at the same place: ${tally(stood, r => band(samePlace(r), 1, 5, 20))}`);
  say(`to read, minutes early by today's time: ${tally(stood, r => band((r.due - r.o) / 60, 1, 2, 3, 5))}`);
  say(`to read, all three together (seconds, metres, others): ${tally(stood, r => `${band(w(r).sec, 30, 60)} s, ${band(w(r).place, 55)} m, ${band(samePlace(r), 5)} others`)}`);
}

// Trip times, both ways, by route and direction.
const by = new Map();
for (const r of rows) { const k = `${r.r}|${r.dir}`; (by.get(k) ?? by.set(k, []).get(k)).push(r); }
const med = [...by.values()].map(v => { const a = v.map(r => r.tripO).filter(x => x != null), b = v.map(r => r.tripN).filter(x => x != null); return { n: a.length, d: a.length && b.length ? mid(b) - mid(a) : 0, was: mid(a) }; }).filter(x => x.n >= 10);
const over = s => med.filter(x => Math.abs(x.d) >= s).length;
const both = rows.filter(r => r.tripO != null && r.tripN != null);
say(`trip times: ${both.length} trips timed both ways, ${both.filter(r => r.tripO !== r.tripN).length} change; ${rows.filter(r => r.tripO != null && r.tripN == null).length} lose their time, ${rows.filter(r => r.tripO == null && r.tripN != null).length} gain one; all trips together ${min(both.reduce((s, r) => s + r.tripO, 0) / both.length)} to ${min(both.reduce((s, r) => s + r.tripN, 0) / both.length)} min`);
say(`middle trip time by route and direction (10 or more trips): ${med.length} read, changed by 15 s or more ${over(15)}, 30 s ${over(30)}, 1 min ${over(60)}, 2 min ${over(120)}; largest: ${[...med].sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 5).map(x => `${min(x.was)} to ${min(x.was + x.d)} min`).join(', ')}`);

// Starts that lose their time.
const lost = changed.filter(r => r.due != null && Math.abs(r.o - r.due) <= 3600 && Math.abs(r.n - r.due) > 3600);
say(`starts moved past the 60-minute limit, so not counted: ${lost.length}`);

// The files themselves: Speed, and which figures in the analysis change.
const strip = (k, v) => (/^(generated|built|analy[sz]ed)(At)?$/.test(k) ? undefined : v);
const read = p => JSON.parse(readFileSync(p, 'utf8'), strip);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const speed = readdirSync(o0).filter(f => f.endsWith('-speed.json'));
const nums = (x, path = '', out = new Map()) => { if (typeof x === 'number') out.set(path, x); else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) nums(v, `${path}/${k}`, out); return out; };
const size = {};
let speedDiff = 0;
for (const f of speed) { if (!existsSync(`${o1}/${f}`)) { speedDiff++; continue; } const a = read(`${o0}/${f}`), b = read(`${o1}/${f}`); if (same(a, b)) continue; speedDiff++; const A = nums(a), B = nums(b); for (const [k, v] of A) { const w = B.get(k); if (w == null || w === v) continue; const name = k.split('/').filter(x => x && !/^\d+$/.test(x)).at(-1).replace(/[^A-Za-z]/g, ''); const s = size[name] ??= { changed: 0, biggest: 0 }; s.changed++; s.biggest = Math.max(s.biggest, Math.round(100 * Math.abs(w - v) / (Math.abs(v) || 1)) / 100); } }
{ const list = []; for (const f of speed) { if (!existsSync(`${o1}/${f}`)) continue; const A = nums(read(`${o0}/${f}`)), B = nums(read(`${o1}/${f}`)); for (const [k, v] of A) { const w = B.get(k); if (w != null && w !== v) list.push([k.split('/').filter(x => x && !/^\d+$/.test(x)).at(-1).replace(/[^A-Za-z]/g, ''), v, w]); } } list.sort((a, b) => Math.abs(b[2] - b[1]) / (Math.abs(b[1]) || 1) - Math.abs(a[2] - a[1]) / (Math.abs(a[1]) || 1)); say(`Speed figures that change: ${list.length}; the five largest by share: ${JSON.stringify(list.slice(0, 5))}`); }
say(`Speed files: ${speed.length} read, ${speedDiff} differ; figures that change and the largest share: ${JSON.stringify(size)}`);
const keys = {};
const seg = readdirSync(o0).filter(f => f.endsWith('-segments.json'));
for (const f of seg) { if (!existsSync(`${o1}/${f}`)) continue; const a = read(`${o0}/${f}`), b = read(`${o1}/${f}`); for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) keys[k] = (keys[k] ?? 0) + 1; }
say(`analysis files: ${seg.length} read; parts that differ, by number of routes: ${JSON.stringify(keys)}`);
