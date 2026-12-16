/**
 * CIV-6243 study, read-only: the destinations a stop card leaves out although 3 or more of their own buses stop there in that
 * part of the day, how evenly those buses come, and how much longer the cards would get with them. Rows come from the app's own
 * buildStopRoutes, one route at one stop, each stop on its own (no sibling stops). Prints totals only; --list names rows and is
 * refused in CI.
 *   ATLAS_PUBLIC_DATA=<address or local copy> npx tsx scripts/study/civ6243/rows.mts [--part=i/n] [slug ...] [--list]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize.js';
import { buildStopRoutes, stopOwnTripsFigure } from '../../../shared/stopRoutes.js';
import { hasRegularServiceInPeriod } from '../../../shared/regularService.js';
import { pooledListIsEven } from '../../../shared/combinedService.js';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../../../shared/rules/periods.js';
import { DAY_TYPES } from '../../../shared/rules/days.js';
import { DAY_BIT } from '../../../shared/timetable.js';
import { cleanHeadsign } from '../../../shared/cleanHeadsign.js';
import { MIN_SCHEDULE_DEPARTURES } from '../../../shared/rules/frequency.js';

const BASE = process.env.ATLAS_PUBLIC_DATA!.replace(/\/$/, '') + '/atlas/';
const args = process.argv.slice(2);
const LIST = args.includes('--list');
if (process.env.CI && LIST) throw new Error('--list names routes; never in CI');
const PERIODS = PERIOD_KEYS.filter(p => p !== 'overnight');
const total: Record<string, number> = {};
const inc = (k: string, n = 1) => { total[k] = (total[k] ?? 0) + n; };
let longest = 0;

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

/** The stored timetable's departures by "stop|route|direction|day", each [minute, headsign]. */
async function departures(root: string): Promise<Map<string, Array<[number, string]>> | null> {
  const ix = await get(`${root}timetable/index.json`);
  if (!ix) return null;
  const last = new Map<number, number>();
  const visits: Array<[string, number, number, number]> = [];
  const minuteAt = new Map<string, number>();
  for (let s = 0; s < ix.shards; s++) {
    const shard = await get(`${root}timetable/${s}.json`);
    for (const [place, v] of Object.entries<number[]>(shard?.places ?? {})) for (let i = 0; i < v.length; i += 4) {
      visits.push([place, v[i], v[i + 1], v[i + 2]]);
      last.set(v[i], Math.max(last.get(v[i]) ?? -1, v[i + 1]));
      minuteAt.set(`${v[i]}:${v[i + 1]}`, v[i + 2]);
    }
    // A station's own bays, each its own stop on the map.
    for (const [stop, v] of Object.entries<number[]>(shard?.childStops ?? {})) for (let i = 0; i < v.length; i += 2) visits.push([stop, v[i], v[i + 1], -1]);
  }
  for (const [stop, v] of Object.entries<number[]>(ix.childStops ?? {})) for (let i = 0; i < v.length; i += 2) visits.push([stop, v[i], v[i + 1], -1]);
  const out = new Map<string, Array<[number, string]>>();
  for (const [place, trip, pos, at] of visits) {
    if (pos === last.get(trip)) continue;
    const t = ix.trips[trip];
    const minute = at >= 0 ? at : minuteAt.get(`${trip}:${pos}`);
    if (minute === undefined) continue;
    for (const day of DAY_TYPES) if (t[2] & DAY_BIT[day]) {
      const k = `${place}|${ix.routes[t[0]][0]}|${ix.tripDirections?.[trip] ?? 0}|${day}`;
      (out.get(k) ?? out.set(k, []).get(k)!).push([minute, ix.headsigns[t[1]] ?? '']);
    }
  }
  return out;
}

const fold = (s: unknown) => String(s ?? '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

/** How evenly a list comes: the settled evenness test, then the longest gap against the row's figure. */
function evenness(times: number[], figure: number): string {
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const longestGap = Math.max(...gaps), mean = (times.at(-1)! - times[0]) / gaps.length;
  if (pooledListIsEven(longestGap, mean, figure)) return 'even';
  return longestGap < 2 * figure ? 'somewhat uneven' : longestGap < 3 * figure ? 'very uneven (longest gap 2-3x the figure)' : 'very uneven (longest gap 3x the figure or more)';
}
const figureBand = (n: number) => (n <= 15 ? 'a: 15 min or less' : n <= 30 ? 'b: 16-30 min' : n <= 60 ? 'c: 31-60 min' : 'd: over 60 min');
const gainBand = (n: number) => (n >= 6 ? '6 or more' : String(n));

async function one(slug: string, rel: string): Promise<void> {
  const fc = await get(`releases/${rel}/agencies/${slug}.json`);
  if (!fc) return;
  inc('agencies read');
  normalizeRouteFilterFeatures(fc.features);
  const deps = await departures(`releases/${rel}/mcp/agencies/${slug}/`);
  if (!deps) inc('agencies with no stored timetable');
  const byRouteDay = new Map<string, any[]>();
  for (const f of fc.features) { const p = f.properties; if (p.routeId && p.day && p.stopOrder) { const k = `${p.routeId}|${p.day}`; (byRouteDay.get(k) ?? byRouteDay.set(k, []).get(k)!).push(f); } }
  const routes = new Set<string>();
  const cards = new Map<string, { rows: number; lines: number }>();
  for (const [key, features] of byRouteDay) {
    const day = features[0].properties.day, routeId = features[0].properties.routeId;
    if (!(DAY_TYPES as readonly string[]).includes(day)) continue;
    const layer = { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection;
    const stops = new Set<string>(features.flatMap((f: any) => Object.keys(f.properties.stopOwnDepartures ?? {})));
    for (const stop of stops) for (const period of PERIODS) {
      const want = new Map<string, any>();
      for (const f of features) {
        const p = f.properties, n = p.stopOwnDepartures?.[stop]?.[period] ?? 0;
        if (n < MIN_SCHEDULE_DEPARTURES || p.stopOwnPeriodHeadways?.[stop]?.[period] == null || p.arriveOnlyStops?.includes(stop) || p.stopOrder.at(-1) === stop) continue;
        const k = `${p.directionId ?? 0}|${p.headsign ?? ''}`, was = want.get(k);
        if (!was || (was.stopOwnDepartures[stop][period] ?? 0) < n) want.set(k, p);
      }
      if (!want.size) continue;
      const shown = buildStopRoutes({ siblingIdsByAgency: { [slug]: new Set([stop]) }, routesByAgency: { [slug]: new Set([routeId]) }, layers: { [slug]: layer }, day, period }).flatMap(r => r.branches);
      let added = 0;
      for (const [k, p] of want) {
        if (shown.some(b => `${b.directionId}|${b.headsign ?? ''}` === k)) continue;
        added++;
        inc('ROWS left out');
        routes.add(routeId);
        inc(`ROWS by cause: ${hasRegularServiceInPeriod(p, period) ? 'another reason' : 'the route card has no regular frequency (#750)'}`);
        const figure = stopOwnTripsFigure(p, stop, period)!;
        const { start, end } = PERIOD_MINUTES[period];
        const counted = p.stopOwnDepartures[stop][period];
        const here = (deps?.get(`${stop}|${routeId}|${p.directionId ?? 0}|${day}`) ?? []).filter(([m]) => m >= start && m < end);
        const minutes = (keep: (h: string) => boolean) => [...new Set(here.filter(([, h]) => keep(h)).map(([m]) => m))].sort((x, y) => x - y);
        const name = fold(p.headsign), routeName = String(p.routeShortName ?? '');
        // The row's buses, by its destination as the feed or the app words it; kept only where their number is the row's own count.
        const own = [minutes(h => fold(h) === name || fold(cleanHeadsign(h, routeName)) === name), minutes(h => fold(h).endsWith(name) || name.endsWith(fold(h))), minutes(() => true)].find(l => l.length === counted) ?? [];
        const how = own.length === counted ? evenness(own, figure) : 'not matched to the timetable';
        inc(`EVENNESS: ${how}`);
        inc(`FIGURE ${how} | ${figureBand(figure)}`);
        inc(`BUSES ${how} | ${counted >= 6 ? '6 or more' : counted}`);
        if (LIST) console.log([p.routeShortName, p.headsign, stop, day, period, `every ${figure}`, how, own.map(m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`).join(' '), `count ${counted} timetable ${here.map(([m, h]) => `${m}:${h}`).join(',')}`, `variant ${p.routeVariant ?? '-'} role ${p.stretchRole ?? '-'} regular ${hasRegularServiceInPeriod(p, period)}`, `shown ${shown.map(b => `${b.directionId}:${b.headsign}`).join(',')}`].join(' | '));
      }
      if (!added) continue;
      if (!shown.length) inc('ROWS where the route has no row there', added); else inc('ROWS beside another row of the route', added);
      const ck = `${stop}|${day}|${period}`, c = cards.get(ck) ?? { rows: 0, lines: 0 };
      // A route with no row keeps one line without a number today, so its first new row replaces that line.
      c.rows += added; c.lines += added - (shown.length ? 0 : 1);
      cards.set(ck, c);
    }
  }
  if (routes.size) inc('agencies with a row left out');
  inc('routes with a row left out', routes.size);
  const stopsHit = new Set<string>();
  for (const [k, c] of cards) {
    stopsHit.add(k.split('|').slice(0, -2).join('|'));
    inc('CARDS with a new row');
    if (c.lines > 0) inc('CARDS that get longer');
    inc(`CARDS longer by ${gainBand(c.lines)} line(s)`);
    longest = Math.max(longest, c.lines);
  }
  inc('STOPS with a changed card', stopsHit.size);
}

const [part, parts] = (args.find(a => a.startsWith('--part='))?.slice(7) ?? '0/1').split('/').map(Number);
const named = args.filter(a => !a.startsWith('--'));
const all = readdirSync('config/agencies').filter(f => f.endsWith('.json') && f !== 'order.json').map(f => f.slice(0, -5)).sort();
const slugs = named.length ? named : all.filter((_, i) => i % parts === part);
const release = (await get('release.json')).releaseId;
for (const s of slugs) try { await one(s, release); } catch (e) { inc('agencies that failed'); console.error(LIST ? `${s}: ${(e as Error).stack}` : `one agency failed: ${(e as Error).message.slice(0, 120)}`); }
for (const [k, v] of Object.entries(total)) console.log(`TOTAL ${v} ${k}`);
console.log(`MAX ${longest} most lines any one card gains`);
