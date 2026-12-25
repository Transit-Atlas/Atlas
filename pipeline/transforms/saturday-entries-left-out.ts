import type { GtfsData } from '../../types/gtfs.js';

/**
 * CIV-5430 (Strategy, 2026-12-25): Duke's C1 runs two services on Saturday. TL-32 is Saturday's own; TL-31 runs Tuesday to Saturday,
 * and its daytime entries look like weekday buses filed under the wrong days, so Atlas counted 292 trips where Duke lists 102. These
 * entries stop running on Saturday; the service's other days, and its entries just after midnight, stay as published.
 * An entry applies only while the feed still shows exactly this: `service` runs on Saturday with timed-by-interval trips on `route`
 * that start at `startsFrom` or later, and `besideService` has such trips there on Saturday too, so its day is never left empty. Otherwise the feed is left as
 * published and the entry shows up as stale. No general rule: every entry is listed and checked by hand.
 */
export interface SaturdayEntriesLeftOut {
  /** The route_id, exactly. */
  route: string;
  /** The service_id whose daytime trips don't belong on Saturday. */
  service: string;
  /** Saturday's own service_id on the same route. */
  besideService: string;
  /** Trips whose frequencies.txt rows all start at this time or later (HH:MM:SS) are left out. */
  startsFrom: string;
}

export interface SaturdayEntriesLeftOutResult {
  gtfs: GtfsData;
  /** The trip_ids that no longer run on Saturday. */
  trips: string[];
  /** Entries the feed no longer matches. */
  stale: SaturdayEntriesLeftOut[];
}

export function leaveOutSaturdayEntries(gtfs: GtfsData, entries: readonly SaturdayEntriesLeftOut[]): SaturdayEntriesLeftOutResult {
  const stale: SaturdayEntriesLeftOut[] = [], left: string[] = [];
  const starts = new Map<string, string[]>();
  for (const f of gtfs.frequencies ?? []) starts.set(f.trip_id, [...(starts.get(f.trip_id) ?? []), f.start_time.trim().padStart(8, '0')]);
  let out = gtfs;
  for (const entry of entries) {
    const runsSaturday = (id: string) => (out.calendar ?? []).some(c => c.service_id === id && c.saturday === '1');
    const onRoute = (id: string) => (out.trips ?? []).filter(t => t.route_id === entry.route && t.service_id === id);
    const daytimeOf = (id: string) => onRoute(id).filter(t => starts.get(t.trip_id)?.every(s => s >= entry.startsFrom)).map(t => t.trip_id);
    const daytime = new Set(daytimeOf(entry.service));
    if (!runsSaturday(entry.service) || !runsSaturday(entry.besideService) || !daytimeOf(entry.besideService).length || !daytime.size) { stale.push(entry); continue; }
    // The same service without its Saturday, for these trips only.
    const other = `${entry.service}-not-saturday`;
    const dates = (out.calendarDates ?? []).filter(d => d.service_id === entry.service);
    out = {
      ...out,
      calendar: [...out.calendar, ...out.calendar.filter(c => c.service_id === entry.service).map(c => ({ ...c, service_id: other, saturday: '0' }))],
      ...(dates.length ? { calendarDates: [...out.calendarDates, ...dates.map(d => ({ ...d, service_id: other }))] } : {}),
      trips: out.trips.map(t => (daytime.has(t.trip_id) ? { ...t, service_id: other } : t)),
    };
    left.push(...daytime);
  }
  return { gtfs: out, trips: left, stale };
}
