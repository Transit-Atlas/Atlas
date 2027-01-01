/**
 * CIV-5823: the lasting trip record. Per agency per service date, every trip Live's analysis rated (date, trip id, vehicle
 * id, and the actual time and lateness at each stop) plus the runs that matched no timetable trip, as one gzipped JSON
 * file at `trips/<agency>/<date>.json.gz` in the private Live bucket. This file is the pure part (grouping, which dates are
 * complete, the never-overwrite write plan); scripts/live/live-trip-record.ts reads the analysis and does the I/O.
 */
import { LIVE_TRIP_RECORD_PREFIX } from './rules/live';

/** What scripts/live/live-segment-delay.ts --obs-out writes for one route (schema 2). */
export interface ObsFile {
  schema: 2;
  agency: string;
  route: string;
  runs: { date: string; directionId: number; tripId: string; vehicleId?: string; stops: { stopId: string; t: number; delaySec: number }[] }[];
  unmatched: { date: string; tripId: string; vehicleId: string; firstT: number; lastT: number }[];
}

export interface TripRecordTrip {
  route: string; tripId: string; directionId: number; vehicleId: string | null;
  /** [stop id, epoch seconds the vehicle left the stop, seconds late (negative: early)], in travel order. */
  stops: [string, number, number][];
}
export interface TripRecordUnmatched { route: string; tripId: string; vehicleId: string; firstT: number; lastT: number }
export interface TripRecordDay {
  schema: 1; agency: string; date: string;
  trips: TripRecordTrip[];
  /** Vehicles seen on a trip number the timetable does not have. */
  unmatched: TripRecordUnmatched[];
  /** CIV-7602: routes whose trips mostly aren't in the day's timetable, so they are in `unmatched`, without lateness. Absent when there are none. */
  routesSetAside?: string[];
}

/** What the trip record reads of the timetable check's report (live-gtfs-for-window.ts --report). */
export interface RouteSetAside { route: string; matched: number; total: number }
export interface SetAsideReport { days: { date: string; routesSetAside?: RouteSetAside[]; /** CIV-8092: why the record leaves the day out. */ leftOut?: string; /** CIV-8098: why the day fails its own timetable check. */ problem?: string | null }[] }

/** The dates never saved: left out by name (CIV-8092), or failing their own timetable check (CIV-8098). */
export const datesNotSaved = (report: SetAsideReport): Set<string> => new Set(report.days.filter(d => d.leftOut || d.problem).map(d => d.date));

/** Each date's routes the timetable check set aside (CIV-7602); a date with none isn't in it. */
export function setAsideByDate(report: SetAsideReport): Map<string, RouteSetAside[]> {
  return new Map(report.days.filter(d => d.routesSetAside?.length).map(d => [d.date, d.routesSetAside!] as const));
}

/** The routes a day says it set aside while holding none of their trips. Such a day is never saved: it could not be corrected. */
export function setAsideWithoutTrips(day: TripRecordDay): string[] {
  return (day.routesSetAside ?? []).filter(route => !day.unmatched.some(u => u.route === route));
}

export const tripRecordKey = (agency: string, date: string) => `${LIVE_TRIP_RECORD_PREFIX}${agency}/${date}.json.gz`;

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The service dates the observations cover whose day is over: every date before the newest one seen (the newest may still
 * be filling), or, with `through`, every date up to and including it (a backfill of a window known to be whole).
 */
export function completeDates(obs: readonly ObsFile[], through?: string, from?: string): string[] {
  const all = new Set<string>();
  for (const o of obs) { for (const r of o.runs) all.add(r.date); for (const u of o.unmatched) all.add(u.date); }
  // A stray trip dated before the first day read would make a near-empty file for that day, and a saved day is never replaced.
  const dates = [...all].sort().filter(d => !from || d >= from);
  if (through) return dates.filter(d => d <= through);
  return dates.slice(0, -1);
}

/** One file's content per complete service date, in a fixed order so a rerun builds the same bytes. `setAside`: each date's routes left out of the timetable check. */
export function buildTripRecords(obs: readonly ObsFile[], through?: string, from?: string, setAside?: ReadonlyMap<string, readonly string[]>): Map<string, TripRecordDay> {
  const out = new Map<string, TripRecordDay>();
  const agency = obs[0]?.agency;
  if (!agency) return out;
  for (const date of completeDates(obs, through, from)) {
    const trips: TripRecordTrip[] = [], unmatched: TripRecordUnmatched[] = [];
    for (const o of obs) {
      for (const r of o.runs) if (r.date === date) trips.push({ route: o.route, tripId: r.tripId, directionId: r.directionId, vehicleId: r.vehicleId ?? null, stops: r.stops.map(s => [s.stopId, Math.round(s.t), Math.round(s.delaySec)]) });
      for (const u of o.unmatched) if (u.date === date) unmatched.push({ route: o.route, tripId: u.tripId, vehicleId: u.vehicleId, firstT: u.firstT, lastT: u.lastT });
    }
    trips.sort((a, b) => byText(a.route, b.route) || byText(a.tripId, b.tripId) || byText(a.vehicleId ?? '', b.vehicleId ?? '') || (a.stops[0]?.[1] ?? 0) - (b.stops[0]?.[1] ?? 0));
    unmatched.sort((a, b) => byText(a.route, b.route) || byText(a.tripId, b.tripId) || byText(a.vehicleId, b.vehicleId) || a.firstT - b.firstT);
    const aside = setAside?.get(date);
    out.set(date, { schema: 1, agency, date, trips, unmatched, ...(aside?.length ? { routesSetAside: [...aside].sort(byText) } : {}) });
  }
  return out;
}

export interface TripRecordSink {
  /** Whether the key already holds an object. */
  exists(key: string): Promise<boolean>;
  /** Writes the key; must refuse (throw) when it already exists. */
  put(key: string, body: Uint8Array): Promise<void>;
}

export interface WriteReport { written: string[]; skipped: string[] }

/** Writes each day's file to the sink, never to a key that exists: an existing key is skipped and listed. */
export async function writeTripRecords(files: ReadonlyMap<string, Uint8Array>, agency: string, sink: TripRecordSink): Promise<WriteReport> {
  const report: WriteReport = { written: [], skipped: [] };
  for (const [date, body] of [...files].sort((a, b) => byText(a[0], b[0]))) {
    const key = tripRecordKey(agency, date);
    if (await sink.exists(key)) { report.skipped.push(key); continue; }
    await sink.put(key, body);
    report.written.push(key);
  }
  return report;
}

/**
 * The windows a backfill reads, newest first: each ends on a service date and spans `chunkDays`, together covering at least
 * `keptDays` back from `lastDate`, the agency's last finished service date (the recordings that are kept). Dates before the recorder started simply have nothing in them.
 */
export function backfillWindows(lastDate: string, keptDays: number, chunkDays: number): { through: string; days: number }[] {
  const out: { through: string; days: number }[] = [];
  const day = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  for (let covered = 0; covered < keptDays; covered += chunkDays) out.push({ through: day(lastDate, -covered), days: chunkDays });
  return out;
}

/** The windows with a day not saved yet, so a backfill that ran out of time goes on where it stopped. */
export async function windowsLeft<W extends { through: string; days: number }>(windows: readonly W[], saved: (date: string) => Promise<boolean>): Promise<W[]> {
  const left: W[] = [];
  for (const w of windows) {
    const dates = Array.from({ length: w.days }, (_, i) => new Date(Date.parse(`${w.through}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10));
    if (!(await Promise.all(dates.map(saved))).every(Boolean)) left.push(w);
  }
  return left;
}
