import type { GtfsData } from '../../types/gtfs.js';

/**
 * CIV-5430 (Strategy, 2026-12-25): Duke's C1 runs two services on Saturday. TL-32 is Saturday's own; TL-31 runs Tuesday to Saturday,
 * and its daytime entries look like weekday buses filed under the wrong days, so Atlas counted 292 trips where Duke lists 102. These
 * entries stop running on Saturday; the service's other days, and its entries just after midnight, stay as published.
 * An entry applies only on Saturdays when both services run, and only while `besideService` runs all through the hours it takes out,
 * so Saturday never loses its day: a Saturday without `besideService` keeps every bus. Otherwise the feed is left as published and
 * the entry shows up as stale. No general rule: every entry is listed and checked by hand.
 */
export interface SaturdayEntriesLeftOut {
  /** The route_id, exactly. */
  route: string;
  /** The service_id whose daytime trips don't belong on Saturday. */
  service: string;
  /** Saturday's own service_id on the same route. */
  besideService: string;
  /** Trips whose frequencies.txt rows all start from this time up to midnight (HH:MM:SS) are left out. One written 24:00 or later is a bus after midnight, and stays. */
  startsFrom: string;
  /** When Saturday's own service starts: it has to run from here to the end of what is left out. */
  besideFrom: string;
}

export interface SaturdayEntriesLeftOutResult {
  gtfs: GtfsData;
  /** The trip_ids that no longer run on Saturday. */
  trips: string[];
  /** Entries the feed no longer matches. */
  stale: SaturdayEntriesLeftOut[];
}

const MIDNIGHT = '24:00:00';
const clock = (t: string) => t.trim().padStart(8, '0');

/** Every Saturday a service runs, YYYYMMDD: its calendar, with calendar_dates' changes. */
function saturdaysOf(gtfs: GtfsData, service: string): Set<string> {
  const out = new Set<string>();
  for (const c of gtfs.calendar ?? []) {
    if (c.service_id !== service || c.saturday !== '1') continue;
    const day = new Date(`${c.start_date.replace(/(....)(..)(..)/, '$1-$2-$3')}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + (6 - day.getUTCDay()));
    for (let d = ymd(day); d <= c.end_date; day.setUTCDate(day.getUTCDate() + 7), d = ymd(day)) out.add(d);
  }
  for (const d of gtfs.calendarDates ?? []) {
    if (d.service_id !== service || !isSaturday(d.date)) continue;
    if (d.exception_type === '1') out.add(d.date); else out.delete(d.date);
  }
  return out;
}
const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '');
const isSaturday = (date: string) => new Date(`${date.replace(/(....)(..)(..)/, '$1-$2-$3')}T00:00:00Z`).getUTCDay() === 6;

/** Whether the spans, taken together, run from `from` to `to` without a break. */
function cover(spans: readonly [string, string][], from: string, to: string): boolean {
  let reached = from;
  for (const [start, end] of [...spans].sort((a, b) => (a[0] < b[0] ? -1 : 1))) if (start <= reached && end > reached) reached = end;
  return reached >= to && spans.some(([start]) => start <= from);
}

export function leaveOutSaturdayEntries(gtfs: GtfsData, entries: readonly SaturdayEntriesLeftOut[]): SaturdayEntriesLeftOutResult {
  const stale: SaturdayEntriesLeftOut[] = [], left: string[] = [];
  const spans = new Map<string, [string, string][]>();
  for (const f of gtfs.frequencies ?? []) spans.set(f.trip_id, [...(spans.get(f.trip_id) ?? []), [clock(f.start_time), clock(f.end_time)]]);
  let out = gtfs;
  for (const entry of entries) {
    const onRoute = (id: string) => (out.trips ?? []).filter(t => t.route_id === entry.route && t.service_id === id);
    const daytimeOf = (id: string) => onRoute(id).filter(t => spans.get(t.trip_id)?.every(([s]) => s >= entry.startsFrom && s < MIDNIGHT)).map(t => t.trip_id);
    const daytime = new Set(daytimeOf(entry.service));
    const beside = onRoute(entry.besideService).flatMap(t => spans.get(t.trip_id) ?? []);
    const stillRuns = [...daytime].flatMap(id => spans.get(id)!).every(([s, e]) => cover(beside, s > entry.besideFrom ? s : entry.besideFrom, e));
    const saturdays = saturdaysOf(out, entry.service), own = saturdaysOf(out, entry.besideService);
    if (!daytime.size || !beside.length || !stillRuns || ![...saturdays].some(d => own.has(d))) { stale.push(entry); continue; }
    // The same service for these trips only, on Saturday just where Saturday's own service doesn't run.
    const other = `${entry.service}-not-saturday`;
    const dates = [...(out.calendarDates ?? []).filter(d => d.service_id === entry.service && !isSaturday(d.date)),
      ...[...saturdays].filter(d => !own.has(d)).map(date => ({ service_id: entry.service, date, exception_type: '1' }))];
    out = {
      ...out,
      calendar: [...out.calendar, ...out.calendar.filter(c => c.service_id === entry.service).map(c => ({ ...c, service_id: other, saturday: '0' }))],
      ...(dates.length ? { calendarDates: [...(out.calendarDates ?? []), ...dates.map(d => ({ ...d, service_id: other }))] } : {}),
      trips: out.trips.map(t => (daytime.has(t.trip_id) ? { ...t, service_id: other } : t)),
    };
    left.push(...daytime);
  }
  return { gtfs: out, trips: left, stale };
}
