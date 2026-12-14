#!/usr/bin/env npx tsx
/**
 * CIV-2897: a Live route's setup read from data, never typed by hand.
 *
 *   npx tsx scripts/live/live-route-setup.ts headways [--write] [--date YYYYMMDD] [--gtfs <slug>=<zip>] [--detail]
 *     Each Live route's scheduled headway (scheduledHeadwayMin) for the agencies in HEADWAY_FROM_SCHEDULE: its midday
 *     wait at its Live target stops in the agency's GTFS on a weekday (headwayAtTargetStops, CIV-5729), written to
 *     shared/data/live-scheduled-headways.json, which shared/livePollingConfig.ts reads. A route with no midday service takes
 *     its AM (else PM) peak figure, listed under peakOnly.
 *   npx tsx scripts/live/live-route-setup.ts stops <gtfs.zip> <route short name> <YYYYMMDD>
 *     The route's target stops and their minutes from the start of the trip, per direction, from the feed's longest
 *     pattern that day: its first stop, the stop nearest the middle of the trip and its last stop.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import Papa from 'papaparse';

const [mode, ...rest] = process.argv.slice(2);

const parsed = new WeakMap<JSZip, Map<string, Promise<Record<string, string>[]>>>();
/** A feed file's rows, parsed once per zip. */
function feedFile(zip: JSZip, n: string): Promise<Record<string, string>[]> {
  const files = parsed.get(zip) ?? parsed.set(zip, new Map()).get(zip)!;
  if (!files.has(n)) files.set(n, zip.file(n)!.async('string').then(t => Papa.parse<Record<string, string>>(t.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true }).data));
  return files.get(n)!;
}

/**
 * A feed's trips for one route on one day, with each trip's stop times (minutes after midnight). The route is its short
 * name, or (CIV-5729) a Live route's ids as Live reads them (liveConfigRouteIds: the listed ids plus every id the route
 * file gives its short name).
 */
/** The weekday names of a feed's calendar.txt, Sunday first, as Date.getDay() counts. */
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const ymdOf = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '');
/** Whether any of the feed's services runs on the date (calendar.txt, then calendar_dates.txt's exceptions). */
async function servicesOn(zip: JSZip, ymd: string): Promise<Set<string>> {
  const dow = DAY_NAMES[new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T12:00:00`).getDay()];
  const active = new Set((zip.file('calendar.txt') ? await feedFile(zip, 'calendar.txt') : []).filter(c => c.start_date <= ymd && ymd <= c.end_date && c[dow] === '1').map(c => c.service_id));
  if (zip.file('calendar_dates.txt')) for (const c of await feedFile(zip, 'calendar_dates.txt')) if (c.date === ymd) (c.exception_type === '1' ? active.add(c.service_id) : active.delete(c.service_id));
  return active;
}
/**
 * CIV-5729: the first Tuesday from today that the feed runs (a feed published ahead, Burlington's from Jan 11, starts
 * later), within 120 days; null where none.
 */
async function firstTuesdayRun(zip: JSZip, from = new Date()): Promise<string | null> {
  const d = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate(), 12));
  d.setUTCDate(d.getUTCDate() + ((2 - d.getUTCDay() + 7) % 7));
  for (let i = 0; i < 18; i++, d.setUTCDate(d.getUTCDate() + 7)) if ((await servicesOn(zip, ymdOf(d))).size) return ymdOf(d);
  return null;
}

async function feedDay(zip: JSZip, route: string | ((routes: ReadonlyMap<string, { shortName: string }>) => string[]), ymd: string) {
  const read = (n: string) => feedFile(zip, n);
  const active = await servicesOn(zip, ymd);
  const routeRows = await read('routes.txt');
  const routeIds = new Set(typeof route === 'string' ? routeRows.filter(r => r.route_short_name === route).map(r => r.route_id)
    : route(new Map(routeRows.map(r => [r.route_id, { shortName: r.route_short_name }]))));
  const trips = new Map((await read('trips.txt')).filter(t => routeIds.has(t.route_id) && active.has(t.service_id)).map(t => [t.trip_id, t]));
  const mins = (t: string) => { const [h, m, s] = t.split(':').map(Number); return h * 60 + m + (s || 0) / 60; };
  const byTrip = new Map<string, Array<{ seq: number; stop: string; t: number }>>();
  for (const st of await read('stop_times.txt')) {
    if (!trips.has(st.trip_id)) continue;
    const t = st.departure_time || st.arrival_time; if (!t) continue;
    (byTrip.get(st.trip_id) ?? byTrip.set(st.trip_id, []).get(st.trip_id)!).push({ seq: Number(st.stop_sequence), stop: st.stop_id, t: mins(t) });
  }
  return { read, routeIds, trips, byTrip };
}

if (mode === 'headways') {
  // CIV-5729: read from each agency's GTFS at the route's Live target stops (headwayAtTargetStops) on a weekday, never the
  // route card's best stretch. --date YYYYMMDD picks the weekday (default: each feed's first Tuesday from today); --gtfs slug=path reads a saved zip.
  const { headwayAtTargetStops } = await import('./liveHeadwayAtStops');
  const { TIME_PERIODS } = await import('../../shared/rules/periods');
  const { LIVE_POLLING_ROUTES, HEADWAY_FROM_SCHEDULE, liveConfigRouteIds } = await import('../../shared/livePollingConfig');
  const arg = (name: string) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };
  const saved = new Map(rest.flatMap((a, i) => (rest[i - 1] === '--gtfs' ? [a.split('=') as [string, string]] : [])));
  const out: Record<string, Record<string, number>> = {};
  const peakOnly: Record<string, Record<string, string>> = {};
  const feeds: Record<string, string> = {};
  for (const slug of HEADWAY_FROM_SCHEDULE) {
    const feedUrl = (JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as { feedUrl: string }).feedUrl;
    const zip = await JSZip.loadAsync(saved.has(slug) ? readFileSync(saved.get(slug)!) : Buffer.from(await (await fetch(feedUrl)).arrayBuffer()));
    const ymd = arg('--date') ?? await firstTuesdayRun(zip);
    if (!ymd) { console.error(`${slug}: its feed runs on no Tuesday in the next 120 days`); process.exitCode = 1; continue; }
    feeds[slug] = `${saved.has(slug) ? 'saved zip' : feedUrl}, read on ${ymd}`;
    for (const cfg of LIVE_POLLING_ROUTES.filter(r => r.slug === slug && !r.vehiclesOnly)) {
      const { trips, byTrip } = await feedDay(zip, routes => liveConfigRouteIds(cfg, routes), ymd);
      const departures = ['0', '1'].flatMap(direction => Object.keys(cfg.targetStops).map(stop => ({
        direction, stop,
        minutes: [...byTrip].filter(([id]) => (trips.get(id)!.direction_id || '0') === direction).flatMap(([, st]) => st.filter(s => s.stop === stop).map(s => s.t)),
      })));
      // CIV-5307: a route that runs only at rush hour (MiWay's 108, 126, 135) has no midday figure; it takes its AM peak
      // figure, or else its PM peak one, and the file names the period it used.
      const figure = (key: 'midday' | 'amPeak' | 'pmPeak') => { const p = TIME_PERIODS.find(x => x.key === key)!; return headwayAtTargetStops(departures, p.startHour * 60, p.endHour * 60); };
      const period = (['midday', 'amPeak', 'pmPeak'] as const).find(p => figure(p) != null);
      const wait = period ? figure(period) : null;
      if (wait == null || !period) { console.error(`${slug} ${cfg.displayRouteShortName}: no midday or peak figure at its target stops on ${ymd}`); process.exitCode = 1; continue; }
      if (period !== 'midday') (peakOnly[slug] ??= {})[cfg.displayRouteShortName] = period;
      // --detail: each target stop's own figure, to check a change by hand.
      if (rest.includes('--detail')) { const p = TIME_PERIODS.find(x => x.key === period)!; console.error(`${slug} ${cfg.displayRouteShortName} ${period}: ${departures.map(d => `${d.direction}/${d.stop}=${headwayAtTargetStops([d], p.startHour * 60, p.endHour * 60) ?? '-'}(${d.minutes.filter(t => t >= p.startHour * 60 && t < p.endHour * 60).length})`).join(' ')}`); }
      (out[slug] ??= {})[cfg.displayRouteShortName] = wait;
    }
  }
  const text = `${JSON.stringify({ period: 'midday', atTargetStops: true, feeds, headways: out, ...(Object.keys(peakOnly).length ? { peakOnly } : {}) }, null, 2)}\n`;
  if (rest.includes('--write')) writeFileSync('shared/data/live-scheduled-headways.json', text);
  console.log(text);
} else if (mode === 'stops') {
  const [zipPath, short, ymd] = rest;
  const { read, routeIds, trips, byTrip } = await feedDay(await JSZip.loadAsync(readFileSync(zipPath)), short, ymd);
  const names = new Map((await read('stops.txt')).map(s => [s.stop_id, s.stop_name]));
  const result: Record<string, { routeIds: string[]; stops: Record<string, string>; offsets: Record<string, number> }> = {};
  for (const dir of ['0', '1']) {
    const list = [...byTrip.entries()].filter(([id]) => (trips.get(id)!.direction_id || '0') === dir).map(([, s]) => s.sort((a, b) => a.seq - b.seq));
    if (!list.length) continue;
    const longest = list.reduce((a, b) => (b.length > a.length ? b : a));
    const pattern = longest.map(s => s.stop).join('>');
    const same = list.filter(s => s.map(x => x.stop).join('>') === pattern);
    const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const at = (i: number) => Math.round(median(same.map(s => s[i].t - s[0].t)));
    const mid = longest.findIndex(s => s.t - longest[0].t >= (longest.at(-1)!.t - longest[0].t) / 2);
    const picks = [0, mid, longest.length - 1];
    result[dir] = {
      routeIds: [...routeIds],
      stops: Object.fromEntries(picks.map(i => [longest[i].stop, names.get(longest[i].stop) ?? longest[i].stop])),
      offsets: Object.fromEntries(picks.map(i => [longest[i].stop, at(i)])),
    };
  }
  console.log(JSON.stringify(result, null, 2));
} else {
  console.error('Usage: live-route-setup.ts headways [--write] | stops <gtfs.zip> <short name> <YYYYMMDD>');
  process.exit(1);
}
