// CIV-8061: how many card lines each new wording would change. args: code root, dry-run folder, out, name, only
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
const [root, dir, OUT, name, only = '', busCode = '', busDir = ''] = process.argv.slice(2), I = (f: string) => import(`${root}/${f}.ts`) as any; mkdirSync(OUT, { recursive: true });
const [{ cardLines }, SC, SL, NORM, CFG, CS, FQ, { countEach }, DO, RM, DG, NT] = await Promise.all([I('scripts/audit/card-timetable/lines'), I('shared/stopCard'), I('shared/stopCardLines'), I('shared/routeFilterNormalize'), I('shared/config'), I('shared/combinedService'), I('shared/rules/frequency'), import(`${process.cwd()}/scripts/ops/countEach.ts`) as any, I('shared/routeCardRoute'), I('shared/routeCardRows'), I('shared/routeCardDirectionGroups'), I('shared/routeCardNotices')]);
const BASE = process.env.ATLAS_CLOUD_DATA; if (!BASE) throw new Error('no ATLAS_CLOUD_DATA');
const get = async (p: string) => { for (let i = 0; ; i++) { try { const q = await fetch(`${BASE}/${p}`); if (q.status === 404) return null; if (!q.ok) throw new Error('HTTP ' + q.status); return await q.json() as any; } catch (e) { if (i > 4) throw e; await new Promise(z => setTimeout(z, 2000 * (i + 1))); } } };
const VER = JSON.parse(readFileSync(process.env.VERSIONS ?? '/tmp/s97/job/versions.json', 'utf8')) as Record<string, { run: string | null; live: string | null }>, BUILT = process.env.BUILT ?? '/tmp/bb', WEEK = ['2027-01-04', '2027-01-10'];
/** The timetable the run itself read: its own copy, one built from the same file, or the live one where the refresh's record names the same file. Otherwise why not. */
const timetableOf = async (slug: string): Promise<{ tt?: any; from?: string; no?: string }> => {
  for (const d of [dir, BUILT]) { const f = `${d}/${slug}-timetable.json`; if (existsSync(f)) return { tt: JSON.parse(readFileSync(f, 'utf8')), from: d === dir ? 'the run' : 'built' }; }
  const v = VER[slug]; if (!v) return { no: 'not in the report' }; if (!v.run || !v.live) return { no: 'no record of the live version' }; if (v.run !== v.live) return { no: 'the live version differs' };
  const tt = await get(`atlas/${slug}-timetable.json`); return tt ? { tt, from: 'live' } : { no: 'no live timetable' }; };
const order = DO.routeCardDirectionOrder;
const DAYS = ['Weekday', 'Saturday', 'Sunday'], PM = CFG.PERIOD_MINUTES as any, PER = ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'];
const clean = (s: string) => (s ?? '').replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' '), nm = (x: string) => clean(x ?? '').toLowerCase().replace(/-?\s*exact f(are)?$/, '').replace(/^\d+[a-z]{0,2} +(?=\D)/, '').replace(/ station\b/g, '').replace(/\s+/g, ' ').trim(), med = (a: number[]) => { const s = [...a].sort((x, y) => x - y), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const span = (per: string) => { const { start, end } = PM[per]; return [start, end] as [number, number]; };
const T = '\\d{1,2}(?::\\d\\d)? [AP]M', ONE = new RegExp(`^every (\\d+) min((?: from ${T})?(?: until ${T})?)$`), RNG = /^every (\d+)[–-](\d+) min$/;
/** in the part of the day, with the bus before and the bus after it */
function win(ts: number[], per: string) { const [a, b] = span(per), all = [...new Set(ts.flatMap(t => [t - 1440, t, t + 1440]))].sort((x, y) => x - y), t = all.filter(x => x >= a && x < b); return { t, prev: all.filter(x => x < a).pop() ?? null, next: all.find(x => x >= b) ?? null, a, b }; }
const gaps = (t: number[]) => t.slice(1).map((x, i) => x - t[i]);
export function judge(words: string, ts: number[], per: string): any {
  const w = clean(words), one = ONE.exec(w), r = RNG.exec(w); if (!one && !r) return null; const { t, prev, next, a, b } = win(ts, per); if (t.length < 2) return { un: 'under 2 buses found' }; const g = gaps(t);
  if (r) { const hi = +r[2]; if (t.length < 3) return { un: 'range, under 3 buses' }; const lim = hi + FQ.nearMissGrace(hi), far = (x: number | null, y: number) => x == null || (Math.abs(x - y) > 60 && Math.abs(x - y) > hi);
    const e = b - t[t.length - 1] > lim && far(next, t[t.length - 1]), s = t[0] - a > lim && far(prev, t[0]); return { ok: 'range', p3: e && s ? 'both' : e ? 'end' : s ? 'start' : null, off: Math.abs(Math.max(...g) - hi) > 1 ? 1 : 0, t }; }
  const n = +one![1], timed = !!one![2]; if (n < Math.min(...g) - 1 || n > Math.max(...g) + 1) return { un: 'number not among the waits found' };
  const out: any = { ok: 'one', t };
  for (const [side, h] of [['end', [...g].reverse()], ['start', g]] as const) for (let k = 2; k <= h.length - 3; k++) { const rest = h.slice(k), m = med(rest), slow = h.slice(0, k);
    if (!slow.every(x => x >= 1.5 * m && x >= m + 5) || h[k] >= 1.5 * m) continue; const M = Math.ceil(Math.max(...rest)), L = Math.ceil(Math.max(...slow)), q = med(slow); if (Math.max(...rest) > 1.5 * m || L > 60 || q < 1.5 * M || q < M + 10) break;
    const grp = side === 'start' && L > 2 * M ? 4 : n >= .95 * Math.min(...slow) ? (timed ? 2 : 1) : n <= M + 1 ? 3 : 5; out.p1 = { side, grp, slow: L, fast: M, n, up: Math.min(L, M) < n ? 1 : 0, timed: timed ? 1 : 0 }; break; }
  if (timed && t.length >= 4) { const G = Math.max(...g), i = g.indexOf(G), o = g.filter((_, j) => j !== i), O = Math.ceil(Math.max(...o)); if (G <= 60 && G >= 1.5 * O && G >= O + 10 && n > O + 1) { const mo = o.reduce((x, y) => x + y, 0) / o.length;
    out.p2 = { gap: G, now: O, n, up: O < n ? 1 : 0, uneven: CS.pooledListIsEven(G, CS.averageGap(t), O) ? 0 : 1, unevenRest: CS.pooledListIsEven(Math.max(...o), mo, Math.max(med(o), mo)) ? 0 : 1 }; } }
  return out;
}
const isAgency = (f: string) => /^[a-z0-9-]+\.json$/.test(f) && !/-(timetable|stop-edges|corridors|day-\w+|sections|stops|stops-meta|stretches|trips)\.json$/.test(f), have = readdirSync(dir).filter(isAgency).map(f => f.slice(0, -5)).filter(s => !only || only.split(',').includes(s)).sort(), slugs = have, noTT: string[] = [];
const all = await countEach(slugs, async (slug: string) => {
  const C: Record<string, number> = {}, H: any[] = [], S4: any[] = [], U: any[] = [], inc = (k: string, n = 1) => { C[k] = (C[k] ?? 0) + n; };
  const fc = JSON.parse(readFileSync(`${dir}/${slug}.json`, 'utf8')), { tt, from, no } = await timetableOf(slug), ef = [`${dir}/stop-edges/${slug}-stop-edges.json`, `${dir}/${slug}-stop-edges.json`].find(existsSync), edges = ef ? JSON.parse(readFileSync(ef, 'utf8')) : null;
  const named = new Map<string, Set<string>>(), sn = new Map<string, string>(); for (const f of fc.features) { const p = f.properties; if (p?.routeId != null && p.stopId == null && !p.isCorridor) { const k = String(p.routeShortName || p.routeId); sn.set(String(p.routeId), k); (named.get(k) ?? named.set(k, new Set()).get(k)!).add(String(p.routeId)); } }
  if (!tt) return { C: { [`NOT COUNTED ${no}`]: 1 }, H, S4, U, no, from: null, days: null };
  inc(`AGENCIES timetable from ${from}`); const ds = JSON.stringify([tt.referenceDate, tt.datesRead ?? tt.days]), read = (tt.datesRead ?? []).flatMap((d: any) => Object.values(d)).filter(Boolean).map((d: any) => String(d).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')); inc(`AGENCIES timetable days ${!read.length ? 'not dated' : read.every((d: string) => d >= WEEK[0] && d <= WEEK[1]) ? "in the run's week" : 'in another week'}`);
  const nop = new Set<string>(); for (let i = 0; i < (tt.noPickup ?? []).length; i += 2) nop.add(tt.noPickup[i] + ':' + tt.noPickup[i + 1]);
  const child = new Map<string, string[]>(); for (const [x, q] of Object.entries(tt.childStops ?? {}) as any) for (let i = 0; i < q.length; i += 2) { const k = q[i] + ':' + q[i + 1]; (child.get(k) ?? child.set(k, []).get(k)!).push(x); }
  const at = new Map<string, any[]>();
  tt.trips.forEach((tr: any, i: number) => { const v = tr[3], rid = String(tt.routes[tr[0]][0]), hs = tr[1] < 0 ? '' : nm(tt.headsigns[tr[1]]), d = tt.tripDirections?.[i] ?? 0; for (let k = 0; k + 3 < v.length; k += 3) { const key = i + ':' + k / 3; if (nop.has(key)) continue; for (const x of new Set([tt.places[v[k]], ...(child.get(key) ?? [])])) { const q = `${x}|${rid}`; (at.get(q) ?? at.set(q, []).get(q)!).push([i, v[k + 1], tr[2], d, hs]); } } });
  const buses = (ids: Iterable<string>, day: string, rids: Set<string>, dir: number, sign: string | null, alone: boolean) => { const bit = 1 << DAYS.indexOf(day), seen = new Map<number, any>(); for (const x of ids) for (const r of rids) for (const q of at.get(`${x}|${r}`) ?? []) if (q[2] & bit && q[3] === dir && !seen.has(q[0])) seen.set(q[0], q); const L = [...seen.values()]; if (sign == null) return L.map(q => q[1]); const e = L.filter(q => q[4] === nm(sign)); return (e.length || !alone ? e : L).map(q => q[1]); };
  const why = (_: any) => null, off = { get: (_: string) => [] as number[] };
  const elsewhere = (ts: number[], per: string) => { const [a, b] = span(per); return ts.some(t => ![t - 1440, t, t + 1440].some(x => x >= a && x < b)); };
  const rec = (kind: string, l: any, ts: number[], dirCount?: number) => { const j = judge(l.words, ts, l.per); if (!j) return; const o = l.per === 'overnight' ? 'N ' : ''; if (j.un) { inc(`${o}${kind} not judged: ${j.un}`); if (/under 2/.test(j.un) && U.length < 60 && Math.random() < .02) U.push([kind, l, ts.length, why(l)]); return; } inc(`${o}${kind} judged ${j.ok}`); if (j.off) inc(`${o}${kind} range top differs from the longest wait found`);
    const p: any = {}; if (j.p1) { p.p1 = j.p1; inc(`${o}${kind} P1 g${j.p1.grp} ${j.p1.side}${j.p1.up ? ' up' : ''}`); } if (j.p2) { p.p2 = j.p2; inc(`${o}${kind} P2${j.p2.up ? ' up' : ''}`); if (j.p2.uneven) inc(`${o}${kind} P2 fails evenness with the gap`); if (j.p2.unevenRest) inc(`${o}${kind} P2 other waits fail evenness`); } if (j.p3) { p.p3 = j.p3; inc(`${o}${kind} P3 ${j.p3}${j.off ? ' (top differs)' : ''}`); }
    if (Object.keys(p).length || (kind === 'route' && l.r === '900' && slug === 'drt')) H.push({ k: kind, ...l, ...p, t: j.t }); };
  // route cards
  // cardLines normalizes the features, as every page does
  for (const l of cardLines(fc.features)) { inc('route lines'); const w = clean(l.words); if (/runs only/i.test(w)) continue; if (!/^every/.test(w)) continue; if (!l.stop) { inc('route not judged: no stop named'); continue; }
    rec('route', { r: l.route, id: l.routeId, d: l.directionId, day: l.day, per: l.period, st: l.stop, label: clean(l.label), words: w, line: l.line }, buses([l.stop], l.day, new Set([l.routeId]), l.directionId ?? 0, l.line === 'shared' || l.alone ? null : l.headsign ?? '', false)); }
  // stop cards
  const layers = { [slug]: fc }, E = edges ? { [slug]: edges } : {}, pts = new Map<string, any>(); for (const f of fc.features) if (f.geometry?.type === 'Point' && f.properties?.stopId != null) pts.set(f.properties.stopId, f.properties);
  for (const [id, p] of pts) { if (p.parentStation && p.parentStation !== id && pts.has(p.parentStation)) continue; const st = SC.openStop(layers, `${slug}::${id}`); if (!st) { inc('stops not opened'); continue; } inc('stops'); const ids = new Set<string>([id, ...((st.cardSiblingIdsByAgency ?? {})[slug] ?? [])]), read = SC.stopCardReader(layers, st, E);
    for (const day of DAYS) for (const per of PER) for (const { route: r, noNumber, lines } of SC.stopCardLines(st, read(day, per), per)) { const rids = named.get(String(r.shortName)) ?? new Set<string>((r.branches ?? []).map((b: any) => String(b.routeId)));
      if (noNumber != null) continue;
      for (const l of lines) { inc('stop lines'); const w = clean(SL.stopCardLineText?.(l) ?? SC.stopCardLineText?.(l) ?? ''); if (!/^every/.test(w)) continue; const sign = l.kind === 'shared' ? null : l.branch?.headsign ?? '', alone = lines.filter((x: any) => x.directionId === l.directionId && x.kind !== 'shared').length === 1;
        rec('stop', { r: r.shortName, d: l.directionId, day, per, st: id, label: clean(l.label), words: w, line: l.kind }, buses(ids, day, rids, l.directionId, sign, alone)); } } }
  return { C, H, S4, U, no: null, from, days: ds };
}, { name, jobs: 1 });
writeFileSync(`${OUT}/${name}.jsonl`, [...all].map(([s, r]: any) => JSON.stringify({ s, ...r })).join('\n') + '\n'); const tot: Record<string, number> = {}; for (const [, r] of all as any) for (const [k, n] of Object.entries(r.C) as any) tot[k] = (tot[k] ?? 0) + n;
for (const [s, r] of all as any) if (r.no) console.log('NOT COUNTED', s, r.no); if (all.size < 30) for (const [s, r] of all as any) console.log('READ', s, r.from, r.days); console.log('agencies', all.size, 'without a bus list', noTT.length, noTT.join(' ')); for (const k of Object.keys(tot).sort()) console.log('T', tot[k], k);
