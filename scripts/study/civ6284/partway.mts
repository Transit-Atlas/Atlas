/**
 * CIV-6284 study, read-only: weekday stretches where buses that start partway along a route at least double its service, and
 * whether the route's card shows it. A bus starts partway when its first stop is on the longest pattern to the same destination
 * but isn't that pattern's first, and it makes under SHORT_TURN_LEN_RATIO of the pattern's stops (the settled short-turn line, counted in stops
 * here, not metres). Prints totals only; --list names routes and is refused in CI.
 *   ATLAS_PUBLIC_DATA=<address or local copy> npx tsx scripts/study/civ6284/partway.mts [--part=i/n] [slug ...] [--list]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { PERIOD_MINUTES } from '../../../shared/rules/periods.js';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize.js';
import { cardLinesFor } from '../../../mcp/atlasData/cardLines.js';
import { DAY_BIT } from '../../../shared/timetable.js';
import { SHORT_TURN_LEN_RATIO } from '../../../shared/rules/limits.js';
import { MIN_SCHEDULE_DEPARTURES } from '../../../shared/rules/frequency.js';

const BASE = process.env.ATLAS_PUBLIC_DATA!.replace(/\/$/, '') + '/atlas/';
const args = process.argv.slice(2);
const LIST = args.includes('--list');
if (process.env.CI && LIST) throw new Error('--list names routes; never in CI');
const DAY = 'Weekday', PERIODS = ['amPeak', 'midday', 'pmPeak', 'evening'] as const;
/** The card counts as hiding the service where its best figure is at least this many times the stretch's typical gap (UX's line, for this count). */
const HIDDEN_FROM = 1.5;
const total: Record<string, number> = {};
const inc = (k: string, n = 1) => { total[k] = (total[k] ?? 0) + n; };

async function get(key: string): Promise<any> {
  if (BASE.startsWith('/')) {
    if (!existsSync(BASE + key)) return null;
    const b = readFileSync(BASE + key);
    return JSON.parse((b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString('utf8'));
  }
  const r = await fetch(BASE + key);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status} ${key}`);
  return r.json();
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

async function one(slug: string, rel: string): Promise<void> {
  const fc = await get(`releases/${rel}/agencies/${slug}.json`);
  if (!fc) return;
  inc('agencies read');
  normalizeRouteFilterFeatures(fc.features);
  const root = `releases/${rel}/mcp/agencies/${slug}/`, ix = await get(`${root}timetable/index.json`);
  if (!ix) { inc('agencies with no stored timetable'); return; }
  const stopsOf = new Map<number, Array<[number, string, number]>>();
  for (let s = 0; s < ix.shards; s++) {
    const shard = await get(`${root}timetable/${s}.json`);
    for (const [place, v] of Object.entries<number[]>(shard?.places ?? {})) for (let i = 0; i < v.length; i += 4) if (ix.trips[v[i]][2] & DAY_BIT[DAY]) (stopsOf.get(v[i]) ?? stopsOf.set(v[i], []).get(v[i])!).push([v[i + 1], place, v[i + 2]]);
  }
  const groups = new Map<string, Array<Array<[number, string, number]>>>();
  for (const [trip, stops] of stopsOf) {
    const key = `${ix.routes[ix.trips[trip][0]][0]}|${ix.tripDirections?.[trip] ?? 0}|${ix.headsigns[ix.trips[trip][1]] ?? ''}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(stops.sort((a, b) => a[0] - b[0]));
  }
  const rows = new Map<string, any[]>();
  for (const { properties: p } of fc.features) if (p.day === DAY && p.routeId && p.stopId == null) { const k = `${p.routeId}|${p.directionId ?? 0}`; (rows.get(k) ?? rows.set(k, []).get(k)!).push(p); }
  const found = new Map<string, Set<string>>();
  const mark = (what: string, route: string) => (found.get(what) ?? found.set(what, new Set()).get(what)!).add(route);
  for (const [key, trips] of groups) {
    const route = key.split('|')[0], cards = rows.get(key.split('|').slice(0, 2).join('|'));
    if (!cards) continue;
    mark('a: all routes checked', route);
    const line = trips.reduce((a, b) => (b.length > a.length ? b : a)).map(s => s[1]);
    const at = new Map(line.map((place, i) => [place, i]));
    const partway = (t: Array<[number, string, number]>) => (at.get(t[0][1]) ?? 0) > 0 && t.length < line.length * SHORT_TURN_LEN_RATIO;
    const shorts = new Set(trips.filter(partway));
    if (!shorts.size) continue;
    mark('b: has buses that start partway', route);
    for (const period of PERIODS) {
      const { start, end } = PERIOD_MINUTES[period];
      const own = line.map(() => [] as number[]), all = line.map(() => [] as number[]);
      for (const t of trips) for (let i = 0; i + 1 < t.length; i++) {
        const j = at.get(t[i][1]), m = t[i][2];
        if (j === undefined || at.get(t[i + 1][1]) !== j + 1 || m < start || m >= end) continue;
        all[j].push(m);
        if (shorts.has(t)) own[j].push(m);
      }
      // Stretches where they at least double the service, and, wider, where they add at least half again (Ottawa 39's middays: 12 + 9).
      for (const [name, times_] of [['double', 2], ['half again', 1.5]] as const) {
      const doubled = line.map((_, i) => i).filter(i => own[i].length >= MIN_SCHEDULE_DEPARTURES && all[i].length >= (all[i].length - own[i].length) * times_ && all[i].length > own[i].length);
      if (doubled.length < 2) continue;
      mark(`${name} c: on a stretch of 2 or more stops`, route);
      if (cards.some(p => String(p.routeVariant ?? '').startsWith('from '))) { mark(`${name} d1: the card already has a row for where they start`, route); continue; }
      const i = doubled.reduce((a, b) => (all[b].length > all[a].length ? b : a));
      const times = all[i].sort((a, b) => a - b), gap = median(times.slice(1).map((m, n) => m - times[n]));
      // What a person reads: the fastest figure on the card's own lines for this direction, its Shared stretch line included.
      const lines = cardLinesFor({ rows: cards }, period).flatMap(d => d.lines.map(l => l.value));
      const shown = lines.map(v => Number(/every (\d+)/.exec(v)?.[1])).filter(n => n > 0);
      const best = shown.length ? Math.min(...shown) : null;
      const what = best == null ? 'd4: the card has no figure then' : best >= gap * HIDDEN_FROM ? 'd3: the card shows a wait 1.5 times the real one or more' : 'd2: the card shows about the real wait';
      mark(`${name} ${what}`, route);
      if (what > 'd2z') { mark(`${name} e: hidden, ${period}`, route); mark(`${name} f: hidden, the stretch is ${doubled.length >= 10 ? '10 or more' : doubled.length >= 5 ? '5 to 9' : '2 to 4'} stops`, route); mark(`${name} ${gap <= 15 ? 'g: hidden, buses really come every 15 min or less' : 'g: hidden, every 16 min or more'}`, route); }
      if (LIST) console.log(slug, key, name, period, what, 'from', line[doubled[0]], `${doubled.length} of ${line.length} stops`, 'card', best, 'real', gap, `${own[i].length} of ${all[i].length} buses`);
      }
    }
  }
  for (const [what, routes] of found) { inc(`ROUTES ${what}`, routes.size); inc(`AGENCIES ${what}`); }
}

const [part, parts] = (args.find(a => a.startsWith('--part='))?.slice(7) ?? '0/1').split('/').map(Number);
const named = args.filter(a => !a.startsWith('--'));
const all = readdirSync('config/agencies').filter(f => f.endsWith('.json') && f !== 'order.json').map(f => f.slice(0, -5)).sort();
const slugs = named.length ? named : all.filter((_, i) => i % parts === part);
const release = (await get('release.json')).releaseId;
for (const s of slugs) try { await one(s, release); } catch (e) { inc('agencies that failed'); console.error(LIST ? `${s}: ${(e as Error).stack}` : `one agency failed: ${(e as Error).message.slice(0, 120)}`); }
for (const [k, v] of Object.entries(total)) console.log(`TOTAL ${v} ${k}`);
