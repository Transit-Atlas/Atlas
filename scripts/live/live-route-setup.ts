#!/usr/bin/env npx tsx
/**
 * CIV-2897: a Live route's setup read from data, never typed by hand.
 *
 *   npx tsx scripts/live/live-route-setup.ts stops <gtfs.zip> <route short name> <YYYYMMDD>
 *     The route's target stops and their minutes from the start of the trip, per direction, from the feed's longest
 *     pattern that day: its first stop, the stop nearest the middle of the trip and its last stop.
 */
import { readFileSync } from 'node:fs';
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

/** The weekday names of a feed's calendar.txt, Sunday first, as Date.getDay() counts. */
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
/** Whether any of the feed's services runs on the date (calendar.txt, then calendar_dates.txt's exceptions). */
async function servicesOn(zip: JSZip, ymd: string): Promise<Set<string>> {
  const dow = DAY_NAMES[new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T12:00:00`).getDay()];
  const active = new Set((zip.file('calendar.txt') ? await feedFile(zip, 'calendar.txt') : []).filter(c => c.start_date <= ymd && ymd <= c.end_date && c[dow] === '1').map(c => c.service_id));
  if (zip.file('calendar_dates.txt')) for (const c of await feedFile(zip, 'calendar_dates.txt')) if (c.date === ymd) (c.exception_type === '1' ? active.add(c.service_id) : active.delete(c.service_id));
  return active;
}
/** A feed's trips for one route short name on one day, with each trip's stop times (minutes after midnight). */
async function feedDay(zip: JSZip, short: string, ymd: string) {
  const read = (n: string) => feedFile(zip, n);
  const active = await servicesOn(zip, ymd);
  const routeIds = new Set((await read('routes.txt')).filter(r => r.route_short_name === short).map(r => r.route_id));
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

if (mode === 'stops') {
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
  console.error('Usage: live-route-setup.ts stops <gtfs.zip> <short name> <YYYYMMDD>');
  process.exit(1);
}
