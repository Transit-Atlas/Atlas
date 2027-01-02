/**
 * CIV-6875: an agency's timetable as its own GTFS says it, for the MCP test question generator (scripts/question-generator/generate.ts).
 * Only the zip parser is shared with Atlas. How trips are counted, grouped and spaced is worked out here on purpose, never
 * with Atlas's frequency code (Strategy's rule 5): a bug in both would hide itself.
 */
import type { GtfsData } from '../../types/gtfs';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';

/** One stop of a trip: minutes after midnight of the service day, whole minutes. */
export interface Visit { stop: string; arrive: number; depart: number; board: boolean; alight: boolean }
export interface Trip { id: string; route: string; service: string; direction: string | null; headsign: string; visits: Visit[]; /** Frequency-based trips: each start's shift from the trip's own times. */ shifts: number[] }
/** A route as a rider names it: every route_id with one public number is one route. */
export interface Route { name: string; longName: string; ids: string[]; type: number; trips: Trip[] }
export interface Stop { id: string; name: string; station: string; lat: number; lon: number }
/** A route whose trips can't be read, so no list of routes may be asked for where it runs. */
export interface Unread { name: string; why: 'blank times' | 'only midnight'; stops: ReadonlySet<string>; services: ReadonlySet<string> }
export interface Feed { routes: Route[]; /** CIV-8180: Fort Smith's Midland and Broome's 12 were missing from their stations' answers, and nothing said so. */ unread: Unread[]; stops: Map<string, Stop>; /** The service IDs running on a date (YYYYMMDD). */ servicesOn: (ymd: string) => ReadonlySet<string>; addDays: (ymd: string, n: number) => string; weekday: (ymd: string) => number }

/** "25:07:30" → 1507; null when the feed leaves the time blank. */
export function clockMinutes(text: string | undefined): number | null {
  const m = text?.trim().match(/^(\d{1,3}):(\d{2})(?::\d{2})?$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const utc = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
export const addDays = (ymd: string, n: number) => new Date(utc(ymd) + n * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
/** 0 Sunday to 6 Saturday. */
export const weekday = (ymd: string) => new Date(utc(ymd)).getUTCDay();
const DAY_COLUMNS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

/** `from` and `to` bound the dates asked about: trips running on none of them are left out (big feeds hold a year of versions). */
export function readFeed(gtfs: GtfsData, from: string, to: string): Feed {
  const added = new Map<string, Set<string>>(), removed = new Map<string, Set<string>>();
  for (const c of gtfs.calendarDates ?? []) {
    const to = c.exception_type === '1' ? added : removed;
    (to.get(c.date) ?? to.set(c.date, new Set()).get(c.date)!).add(c.service_id);
  }
  // A calendar Atlas made up from calendar_dates (parseGtfs) is not the agency's: its added dates alone say what runs.
  const calendar = gtfs.calendarSynthesized ? [] : gtfs.calendar ?? [];
  const memo = new Map<string, ReadonlySet<string>>();
  const servicesOn = (ymd: string) => {
    const known = memo.get(ymd);
    if (known) return known;
    const col = DAY_COLUMNS[weekday(ymd)];
    const on = new Set(calendar.filter(c => c.start_date <= ymd && ymd <= c.end_date && String(c[col]) === '1').map(c => c.service_id));
    for (const s of added.get(ymd) ?? []) on.add(s);
    for (const s of removed.get(ymd) ?? []) on.delete(s);
    memo.set(ymd, on);
    return on;
  };

  const stops = new Map<string, Stop>();
  for (const s of gtfs.stops) stops.set(s.stop_id, { id: s.stop_id, name: (s.stop_name ?? '').trim(), station: s.parent_station?.trim() || s.stop_id, lat: Number(s.stop_lat), lon: Number(s.stop_lon) });

  const running = new Set<string>();
  for (let d = from; d <= to; d = addDays(d, 1)) for (const x of servicesOn(d)) running.add(x);
  const trips = gtfs.trips.filter(t => running.has(t.service_id)), kept = new Set(trips.map(t => t.trip_id));

  const visitsOf = new Map<string, Array<Visit & { seq: number }>>();
  const untimed = new Set<string>(), blankAt = new Map<string, string[]>();
  for (const st of gtfs.stopTimes) {
    if (!st.stop_id || !kept.has(st.trip_id)) continue;
    const arrive = clockMinutes(st.arrival_time) ?? clockMinutes(st.departure_time), depart = clockMinutes(st.departure_time) ?? arrive;
    if (arrive == null || depart == null) { untimed.add(st.trip_id); (blankAt.get(st.trip_id) ?? blankAt.set(st.trip_id, []).get(st.trip_id)!).push(st.stop_id); continue; }
    (visitsOf.get(st.trip_id) ?? visitsOf.set(st.trip_id, []).get(st.trip_id)!)
      .push({ stop: st.stop_id, arrive, depart, board: st.pickup_type !== '1', alight: st.drop_off_type !== '1', seq: Number(st.stop_sequence) });
  }
  // The rows are read; a big feed's are most of the memory.
  gtfs.stopTimes = [];
  const shiftsOf = new Map<string, number[]>();
  for (const f of gtfs.frequencies ?? []) {
    const start = clockMinutes(f.start_time), end = clockMinutes(f.end_time), every = Number(f.headway_secs) / 60;
    if (start == null || end == null || !(every > 0)) continue;
    const list = shiftsOf.get(f.trip_id) ?? shiftsOf.set(f.trip_id, []).get(f.trip_id)!;
    for (let t = start; t < end; t += every) list.push(Math.floor(t));
  }

  const nameOf = new Map<string, { name: string; longName: string; type: number }>();
  for (const r of gtfs.routes) {
    const name = (r.route_short_name ?? '').trim() || (r.route_long_name ?? '').trim();
    if (name) nameOf.set(r.route_id, { name, longName: (r.route_long_name ?? '').trim(), type: Number(r.route_type) });
  }
  const routes = new Map<string, Route>();
  for (const t of trips) {
    const r = nameOf.get(t.route_id);
    // A trip with a blank time anywhere is worked out by Atlas between its timed stops, so the feed alone can't check it.
    const visits = untimed.has(t.trip_id) ? undefined : visitsOf.get(t.trip_id)?.sort((a, b) => a.seq - b.seq);
    if (!r || !visits || visits.length < 2) continue;
    const route = routes.get(r.name) ?? routes.set(r.name, { name: r.name, longName: r.longName, ids: [], type: r.type, trips: [] }).get(r.name)!;
    if (!route.ids.includes(t.route_id)) route.ids.push(t.route_id);
    const starts = shiftsOf.get(t.trip_id);
    route.trips.push({
      id: t.trip_id, route: r.name, service: t.service_id, direction: t.direction_id?.trim() || null, headsign: (t.trip_headsign ?? '').trim(),
      visits: visits.map(({ seq: _seq, ...v }) => v), shifts: starts ? starts.map(s => s - visits[0].depart) : [0],
    });
  }
  // Names are left out where a trip was dropped for blank times: the route's counts would be short.
  const short = new Set(trips.filter(t => untimed.has(t.trip_id)).map(t => nameOf.get(t.route_id)?.name));
  // CIV-8180: every trip of every Duke route starts at 12 AM, which is a blank filled in, not a time.
  const midnight = new Set([...routes.values()].filter(r => !short.has(r.name) && r.trips.every(t => t.visits[0].depart === 0 && t.shifts.every(s => s === 0))).map(r => r.name));
  const tripsOf = new Map<string, typeof trips>();
  for (const t of trips) { const n = nameOf.get(t.route_id)?.name; if (n && (short.has(n) || midnight.has(n))) (tripsOf.get(n) ?? tripsOf.set(n, []).get(n)!).push(t); }
  const unread = [...tripsOf].map(([name, list]): Unread => ({
    name, why: short.has(name) ? 'blank times' : 'only midnight', services: new Set(list.map(t => t.service_id)),
    stops: new Set(list.flatMap(t => [...(visitsOf.get(t.trip_id) ?? []).map(v => v.stop), ...(blankAt.get(t.trip_id) ?? [])])),
  }));
  return { routes: [...routes.values()].filter(r => !short.has(r.name) && !midnight.has(r.name)), unread, stops, servicesOn, addDays, weekday };
}

/** One departure: minutes after midnight of the date asked about (1530 is 1:30 AM the next morning). */
export interface Departure { at: number; trip: Trip; index: number }

/**
 * Every trip of `trips` running in the clock window [start, end) of a date, at the visit (or each visit) `pick` names. A trip written at 25:30 on
 * this service day and one written at 1:30 on the next are the same time of night, so both are read (rule 2: 1:30 AM belongs
 * to the night before).
 */
export function tripsIn(feed: Feed, trips: readonly Trip[], ymd: string, start: number, end: number, pick: (t: Trip) => number | null | readonly number[]): Departure[] {
  const out: Departure[] = [];
  for (const offset of [-1, 0, 1]) {
    const on = feed.servicesOn(feed.addDays(ymd, offset));
    for (const t of trips) {
      if (!on.has(t.service)) continue;
      const picked = pick(t);
      if (picked == null) continue;
      for (const i of typeof picked === 'number' ? [picked] : picked) for (const shift of t.shifts) {
        const at = t.visits[i].depart + shift + offset * MINUTES_PER_DAY;
        if (at >= start && at < end) out.push({ at, trip: t, index: i });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Trips that leave close together, then nobody for a while (5, 55, 5, 55): the middle wait is one hardly anyone has (CIV-6971). */
const UNEVEN_TIMES = 1.5;
export const isUneven = (w: Pick<Wait, 'typical' | 'average'>): boolean => w.typical != null && w.average != null && w.average >= UNEVEN_TIMES * w.typical;
/** The wait an "every N" stands for: the middle wait, or the average where the trips leave unevenly. */
export const usualWait = (w: Pick<Wait, 'typical' | 'average'>): number | null => (isUneven(w) ? w.average : w.typical);

/** A gap this many times the typical wait is a long one (Strategy's T4, T5). */
export const LONG_GAP_TIMES = 1.7;
export const LONG_GAP_MORE_MIN = 15;
/** How far past the hours the next departure is looked for. */
const AFTER_MIN = 6 * 60;
/**
 * The wait in some hours. A departure at exactly the end of them ("9 AM to 3 PM", a 3 PM sailing) is in them for some readers and
 * for Atlas, so where counting it changes the answer both are saved (CIV-6971).
 */
export function waitIn(read: (start: number, end: number) => readonly Departure[], start: number, end: number): Wait {
  const wait = waitOf(read(start, end)), closed = waitOf(read(start, end + 1));
  if (closed.trips === wait.trips && wait.typical != null) {
    // CIV-8180: Omaha 200 leaves every 10 min from 9 to 9:58 AM and not again until 3:30 PM, so "longest wait 10 min from 9 AM to 3 PM" hides the break.
    const last = Math.max(...wait.times), next = read(end, end + AFTER_MIN)[0]?.at, minutes = next == null ? null : next - last;
    if (minutes != null && minutes > wait.longest! && minutes >= LONG_GAP_TIMES * wait.typical && minutes >= wait.typical + LONG_GAP_MORE_MIN) return { ...wait, across: { from: last, to: next!, minutes } };
  }
  return closed.trips === wait.trips ? wait : { ...wait, atEnd: { trips: closed.trips, longest: closed.longest, longestFrom: closed.longestFrom } };
}

/** How many trips of the list run on a date. */
export const tripCountOn = (feed: Feed, trips: readonly Trip[], ymd: string): number => {
  const on = feed.servicesOn(ymd);
  return trips.filter(t => on.has(t.service)).flatMap(t => t.shifts).length;
};

/** The first visit to one of these stops that riders can board at and that goes on to another stop (rule 3). */
export const firstBoarding = (stops: ReadonlySet<string>) => (t: Trip): number | null => {
  const i = t.visits.findIndex((v, k) => stops.has(v.stop) && v.board && k < t.visits.length - 1);
  return i < 0 ? null : i;
};
/** CIV-7294: every pass a rider can board at (Athens OWL drives its loop twice a trip); a wait at the stop itself is one pass. */
export const everyBoarding = (stops: ReadonlySet<string>) => (t: Trip): number[] =>
  t.visits.flatMap((v, k) => (stops.has(v.stop) && v.board && k < t.visits.length - 1 && t.visits[k + 1].stop !== v.stop ? [k] : []));
/** The passes that start the same lap again: they go on to the same next stop as the first. A stop passed out and back is one departure. */
export const everyLap = (stops: ReadonlySet<string>) => (t: Trip): number[] => {
  const all = everyBoarding(stops)(t);
  return all.filter(k => t.visits[k + 1].stop === t.visits[all[0] + 1].stop);
};

/**
 * The numbers saved with every wait (rule 4). CIV-6971: `average` is the time between the first and last departure shared out;
 * `atEnd` is the same reading with a departure at exactly the end of the hours counted, where that changes it.
 */
export interface Wait { trips: number; typical: number | null; average: number | null; longest: number | null; longestFrom: number | null; times: number[]; atEnd?: { trips: number; longest: number | null; longestFrom: number | null }; /** CIV-8180: a far longer wait from the last departure in the hours to the next one after them. */ across?: { from: number; to: number; minutes: number } }

/** Trips count every departure; waits count departures in the same minute once, between the first and last in the window. */
export function waitOf(departures: readonly Departure[]): Wait {
  const all = departures.map(d => d.at), times = [...new Set(all)].sort((a, b) => a - b);
  const gaps = times.slice(1).map((t, i) => t - times[i]), sorted = [...gaps].sort((a, b) => a - b), mid = sorted.length >> 1;
  const longest = gaps.length ? sorted[sorted.length - 1] : null;
  return {
    trips: all.length, times: all, average: gaps.length ? (times[times.length - 1] - times[0]) / gaps.length : null, longest, longestFrom: longest == null ? null : times[gaps.indexOf(longest)],
    typical: !gaps.length ? null : sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
  };
}
