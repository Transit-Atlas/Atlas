// The listing-end safeguard (findListingEnd) and the feed-version date reader. Split out of serviceDays.ts (CIV-4132).
import type { GtfsCalendar, GtfsCalendarDate } from '../../types/gtfs.js';
import { dayNumber, ymdOf, dayIndex, runningServices, calendarRowsAndChanges } from './days.js';
import { isYmd } from '../../shared/feedAvailability.js';
import { type ServiceDayTableInput } from './types.js';

/**
 * Reference-date safeguard (CIV-1011, Ryan 2026-10-27): most of an agency's scheduled service stopped
 * being listed, and nothing replaced it. The map keeps the last full listed week and the agency shows
 * "This agency's scheduled service for most routes ended <date>, and they have not released updated
 * data." Dutchess: 11 main calendar rows end 2026-10-28 while its other rows run to placeholder years,
 * so the whole file never runs out and the "timetable ended" notice never shows.
 *
 * Read by service (calendar row or calendar_dates service): a service stopped being listed on D when D
 * is its last listed date on or before the end of the anchor week and it is not listed again: no later
 * date within RETURN_GAP_DAYS, and after a longer gap fewer than MIN_RETURN_DAYS days (SLO Transit's
 * weekday services stop on Aug 14 and come back only for Dec 14 to Jan 1, the file's last 19 days; a
 * break that returns for a term still counts as listed). Services, not route names: Dutchess' routes C, D and K keep a few trips each, but the
 * services that end on Oct 28 take 714 weekday trips down to 81. The listing ended on D when the
 * services that stopped on or before D carried more than LISTING_END_TRIP_SHARE of all trips in the 7
 * days ending D (the last full listed week), and other services bring back under
 * REPLACEMENT_TRIP_SHARE of those trips, both in the week after D and in the anchor week (a new
 * timetable, a renumbered board or a service already running that takes over replaces them), and the
 * file is no newer than D (fileDate; the manager 2026-10-27: an agency that publishes a file after the
 * routes stopped dropped them on purpose). Routes listed again later in the file (a seasonal pause)
 * are not stopped. Any age counts (the manager,
 * 2026-10-27): trips, not route counts, keep a few discontinued school expresses (Marathon County
 * X1-X9) from tripping it. A whole file that runs out (the rest of the service stops within
 * CONTINUING_DAYS of D, or nothing runs from the anchor on) keeps the "timetable ended" notice instead.
 */
export const LISTING_END_TRIP_SHARE = 0.5;
export const REPLACEMENT_TRIP_SHARE = 0.5;
/** #1253: a route that keeps this share of its trips after a listing end runs on unchanged (minorityRoutesRetired). */
export const KEPT_ROUTE_TRIP_SHARE = 0.9;
/** A service listed again within this many days was only paused (a weekend, a holiday week). */
export const RETURN_GAP_DAYS = 28;
/** After a longer gap, the days it must be listed again to count (not a fragment at the file's end). */
export const MIN_RETURN_DAYS = 28;
/** Days the rest of the service must keep running past the end, so a file that simply runs out is not flagged. */
export const CONTINUING_DAYS = 14;
/** How far after a listing end a later season in the same file is looked for. */
const SEASON_LOOKAHEAD_DAYS = 400;
/** How far back from the anchor week a listing end is looked for. */
const LISTING_LOOKBACK_DAYS = 730;
/** A service's last active day is searched at most this far back from its row's end (removals). */
const LAST_DAY_SEARCH_DAYS = 800;

export interface ListingEnd {
  /** The last date the ended routes are listed (YYYYMMDD). */
  date: string;
  endedRoutes: string[];
  /** Share of the trips in the 7 days ending `date` carried by the ended routes (0-1). */
  tripShare: number;
}

interface ServiceCalendar {
  servicesOn(day: number): string[];
  lastActiveDay(serviceId: string): number | null;
}

function serviceCalendar(calendar: readonly GtfsCalendar[], calendarDates: readonly GtfsCalendarDate[]): ServiceCalendar {
  const { rows, changesByDay } = calendarRowsAndChanges(calendar, calendarDates);
  const removed = new Set<string>();
  const lastAdded = new Map<string, number>();
  for (const [n, changes] of changesByDay) {
    for (const { id, add } of changes) {
      if (add) lastAdded.set(id, Math.max(lastAdded.get(id) ?? -Infinity, n));
      else removed.add(`${id}|${n}`);
    }
  }
  const servicesOn = (n: number): string[] => runningServices(rows, changesByDay, n);
  const lastActiveDay = (id: string): number | null => {
    let last = lastAdded.get(id) ?? null;
    for (const r of rows) {
      if (r.id !== id || !r.flags.some(Boolean)) continue;
      for (let n = r.end; n >= r.start && n > r.end - LAST_DAY_SEARCH_DAYS; n--) {
        if (last != null && n <= last) break;
        if (r.flags[dayIndex(n)] && !removed.has(`${id}|${n}`)) { last = n; break; }
      }
    }
    return last;
  };
  return { servicesOn, lastActiveDay };
}

/** Routes by their public name, so a route_id renumbered each board (Calgary "1-20795") is one route. */
export type ListingRoutes = ReadonlyArray<{ route_id: string; route_short_name?: string; route_long_name?: string }>;

/** The safeguard's listing end for a feed at an anchor, or null (see LISTING_END_TRIP_SHARE). */
/**
 * A feed_version that is a date (SLO "2026-03-27T18:13:21Z", Trillium "UTC: 02-Jun-2026 18:30",
 * Connexionz "20250617") as YYYYMMDD, or null when it is not one ("124", "FY27 Blacksburg 1.8A", "1").
 */
export function feedVersionDate(version: string | null | undefined): string | null {
  const v = (version ?? '').trim();
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  m = v.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (m && months.includes(m[2].toLowerCase())) return `${m[3]}${String(months.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}${m[1].padStart(2, '0')}`;
  m = v.match(/^(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/);
  if (m) return v;
  return null;
}

export function findListingEnd(
  input: Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips' | 'anchor'> & {
    routes?: ListingRoutes;
    /**
     * When the file was published or first obtained (YYYYMMDD): the earliest of a date-like
     * feed_version and Atlas's first copy (archive upload). The safeguard trips only for a file older
     * than the end (Ryan's "they have not released updated data"); a file published after the routes
     * stopped dropped them on purpose. Unknown: it does not trip.
     */
    fileDate?: string | null;
  },
  /** The trip share that trips it; lower only to report cases near the line. */
  minShare: number = LISTING_END_TRIP_SHARE,
): ListingEnd | null {
  const cal = serviceCalendar(input.calendar, input.calendarDates);
  const nameOf = new Map((input.routes ?? []).map(r => [r.route_id, r.route_short_name?.trim() || r.route_long_name?.trim() || r.route_id]));
  const tripsOfService = new Map<string, number>();
  const routesOfService = new Map<string, Set<string>>();
  /** Trips per route (by public name) of each service. */
  const routeTripsOfService = new Map<string, Map<string, number>>();
  for (const t of input.trips) {
    tripsOfService.set(t.service_id, (tripsOfService.get(t.service_id) ?? 0) + 1);
    const name = nameOf.get(t.route_id) ?? t.route_id;
    const set = routesOfService.get(t.service_id) ?? new Set<string>();
    set.add(name);
    routesOfService.set(t.service_id, set);
    const byRoute = routeTripsOfService.get(t.service_id) ?? new Map<string, number>();
    byRoute.set(name, (byRoute.get(name) ?? 0) + 1);
    routeTripsOfService.set(t.service_id, byRoute);
  }
  const serviceLast = new Map<string, number>();
  for (const id of tripsOfService.keys()) {
    const last = cal.lastActiveDay(id);
    if (last != null) serviceLast.set(id, last);
  }
  if (serviceLast.size === 0) return null;
  const feedLast = Math.max(...serviceLast.values());
  const anchorDay = dayNumber(input.anchor);
  if (feedLast < anchorDay) return null;
  const anchorWeekEnd = anchorDay - dayIndex(anchorDay) + 6;

  const dayCache = new Map<number, string[]>();
  const servicesOn = (n: number): string[] => {
    let ids = dayCache.get(n);
    if (!ids) { ids = cal.servicesOn(n).filter(id => tripsOfService.has(id)); dayCache.set(n, ids); }
    return ids;
  };
  /** Trips per service over [from, to]. */
  const tripsIn = (from: number, to: number): Map<string, number> => {
    const counts = new Map<string, number>();
    for (let n = from; n <= to; n++) for (const id of servicesOn(n)) counts.set(id, (counts.get(id) ?? 0) + tripsOfService.get(id)!);
    return counts;
  };
  /** Trips per route over [from, to]. */
  const routeTripsIn = (from: number, to: number): Map<string, number> => {
    const counts = new Map<string, number>();
    for (let n = from; n <= to; n++) {
      for (const id of servicesOn(n)) for (const [route, trips] of routeTripsOfService.get(id) ?? []) counts.set(route, (counts.get(route) ?? 0) + trips);
    }
    return counts;
  };
  /**
   * #1253: a minority of routes stopped entirely while every other route keeps its own trips (at least
   * KEPT_ROUTE_TRIP_SHARE of them in the week after the end): a seasonal or retired route, not a timetable
   * the agency has not updated. Avon's summer-only BC Express ends Sep 13 while Red and Blue run on
   * unchanged; Wave Transit's UNCW shuttles (7 of 17 routes) end their term on Dec 11 2025 while the city
   * routes run on.
   */
  const minorityRoutesRetired = (d: number): boolean => {
    const before = routeTripsIn(d - 6, d), after = routeTripsIn(d + 1, d + 7);
    const stopped = [...before.keys()].filter(route => !after.has(route));
    if (stopped.length === 0 || stopped.length * 2 >= before.size) return false;
    return [...before].every(([route, trips]) => !after.has(route) || after.get(route)! >= KEPT_ROUTE_TRIP_SHARE * trips);
  };

  // Each service's last listed day on or before the anchor week, and whether it is listed afterwards.
  const lastBefore = new Map<string, number>();
  for (let n = anchorWeekEnd; n > anchorWeekEnd - LISTING_LOOKBACK_DAYS; n--) {
    for (const id of servicesOn(n)) if (!lastBefore.has(id)) lastBefore.set(id, n);
    if (lastBefore.size === serviceLast.size) break;
  }
  // Listed again later: a next listing within RETURN_GAP_DAYS (a weekend, a holiday week), or one
  // after a longer gap that lasts MIN_RETURN_DAYS (a term after a break). SLO's weekday services come
  // back after four months for 19 days at the file's end, which is not listed again.
  const listedAgain = (id: string, from: number): boolean => {
    const last = serviceLast.get(id) ?? -Infinity;
    let next: number | null = null;
    let days = 0;
    for (let n = from + 1; n <= last; n++) {
      if (!servicesOn(n).includes(id)) continue;
      if (next == null) { next = n; if (n - from <= RETURN_GAP_DAYS) return true; }
      if (++days >= MIN_RETURN_DAYS) return true;
    }
    return false;
  };
  const stoppedOn = new Map<string, number>();
  for (const [id, n] of lastBefore) if (n < anchorWeekEnd && !listedAgain(id, n)) stoppedOn.set(id, n);

  let best: (ListingEnd & { endedTrips: number }) | null = null;
  const fileDay = input.fileDate && isYmd(input.fileDate) ? dayNumber(input.fileDate) : null;
  if (fileDay == null) return null;
  for (const d of [...new Set(stoppedOn.values())].sort((a, b) => b - a)) {
    if (feedLast < d + CONTINUING_DAYS || fileDay > d) continue;
    const week = tripsIn(d - 6, d);
    const total = [...week.values()].reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const ended = [...week.keys()].filter(id => (stoppedOn.get(id) ?? Infinity) <= d);
    const endedTrips = ended.reduce((n, id) => n + (week.get(id) ?? 0), 0);
    const share = endedTrips / total;
    if (share <= minShare) continue;
    // Replaced: in the week after D, or in the anchor week riders face now, other services (new ones,
    // a renumbered board, or ones already running that take over, Pierce Transit's service 3 on Sep
    // 28) bring back at least REPLACEMENT_TRIP_SHARE of the ended services' trips.
    const totalIn = (from: number) => [...tripsIn(from, from + 6).values()].reduce((a, b) => a + b, 0);
    const after = Math.max(totalIn(d + 1), anchorWeekEnd - 6 > d + 1 ? totalIn(anchorWeekEnd - 6) : 0);
    if (after - (total - endedTrips) >= REPLACEMENT_TRIP_SHARE * endedTrips) continue;
    // A seasonal gap (the manager, 2026-10-27): the same file lists other services carrying that share
    // in some later week (Telluride's Oct 16 file: summer routes end Oct 25, the winter season starts
    // Nov 20 under other routes). The agency has released its next timetable: no notice.
    const endedSet = new Set(ended);
    let laterSeason = false;
    for (let from = d + 1; !laterSeason && from <= Math.min(feedLast, d + SEASON_LOOKAHEAD_DAYS); from += 7) {
      let others = 0;
      for (let n = from; n < from + 7; n++) for (const id of servicesOn(n)) if (!endedSet.has(id)) others += tripsOfService.get(id)!;
      laterSeason = others - (total - endedTrips) >= REPLACEMENT_TRIP_SHARE * endedTrips;
    }
    if (laterSeason) continue;
    if (minorityRoutesRetired(d)) continue;
    // The end that took the most trips (SLO Transit: its weekday services in August, not its one
    // trolley in October); the latest on a tie.
    if (!best || endedTrips > best.endedTrips) {
      const routes = new Set(ended.flatMap(id => [...(routesOfService.get(id) ?? [])]));
      best = { date: ymdOf(d), endedRoutes: [...routes].sort(), tripShare: share, endedTrips };
    }
  }
  if (!best) return null;
  const { endedTrips: _endedTrips, ...end } = best;
  return end;
}
