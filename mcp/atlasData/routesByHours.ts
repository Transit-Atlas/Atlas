// CIV-7373: routes by the hours they run on a day, for routes_by_hours.
import { MINUTES_PER_DAY, TIME_PERIODS } from '../../shared/rules/periods';
import type { McpAgency, RouteSummary, ShorterTrip } from '../../shared/mcpStore';
import type { DayType } from '../../shared/rules/days';
import { compareRouteNumber } from '../../shared/sortCompare';
import { serviceClockMinutes, shorterTripsOf } from './figures';
import { runsThroughNight } from './night';
import { serviceClock } from './serviceSpan';
import { routeName as mapRouteName } from '../routeName';
import { routeList } from './routes';

/**
 * #1629 (CIV-5270): a route whose first trip is after midnight (a night route, TTC 301 at 12:55 AM) starts in the early
 * morning, not late in the day: against a starts_after in the morning hours before the service day's first part (6 AM)
 * it reads on the clock (0:55), so it is never "starting after 5 AM". From 6 AM on, the service day's minutes are read
 * as before, so a night route still starts after "22:00".
 */
export function startsAfterClock(first: number, startsAfter: number): number {
  return first >= MINUTES_PER_DAY && startsAfter < TIME_PERIODS[0].startHour * 60 ? first - MINUTES_PER_DAY : first;
}

/** CIV-5510 (Atlas-Internal#1712 F4): the all-night routes a starts_after filter leaves out, named apart (service_amounts' runsAllNight rule). */
export async function allNightRoutesByHours(agency: McpAgency, day: DayType, startsAfter: number | null): Promise<string[]> {
  if (startsAfter == null) return [];
  return (await routeList(agency, day)).filter(r => r.bounds && runsThroughNight(r.night)).map(r => r.name).sort(compareRouteNumber);
}

/**
 * Routes by their hours on a day: those whose last trip leaves before `endsBefore`, or whose first leaves after
 * `startsAfter` (minutes; the last trip of the night after midnight counts as 24:00 and later). Each with its first and last trips.
 */
export async function routesByHours(agency: McpAgency, day: DayType, endsBefore: number | null, startsAfter: number | null, spanOf: (r: RouteSummary) => Promise<RouteSummary['span']> = async r => r.span, endsAfter: number | null = null, arrivalOf: (r: RouteSummary, leftBefore: number) => Promise<number | null> = async () => null) {
  const out: Array<{ route: string; name: string | null; first: string | null; last: string | null; stillRunningUntil?: string; shorterTripsFirst?: ShorterTrip[]; runsAllNight?: true; occasional?: true }> = [];
  for (const r of await routeList(agency, day)) {
    if (!r.bounds) continue;
    // CIV-5510: a route that runs all night has no first trip to start after (first and last read null): named in allNightRoutes.
    if (startsAfter != null && runsThroughNight(r.night)) continue;
    // CIV-4464: the first trip as route_frequency gives it (spanOf: the timetable's first departure, so a trip before Atlas's
    // 5 AM day start counts: PRT 1 at 4:30 AM, Mason Transit 21 at 3:25 AM), and the filter reads that time.
    const span = await spanOf(r);
    const exactFirst = span?.first != null ? serviceClockMinutes(span.first) : null;
    // #1629 (CIV-5270): the last trip is read as the answer gives it too (span.last), so a route listed as ending 10:05 PM
    // is never kept by one cutoff and left out by another (TTC 960 against 162 and 929 at "22:00").
    const exactLast = span?.last != null ? serviceClockMinutes(span.last) : null;
    const first = exactFirst ?? r.bounds.first, last = exactLast ?? r.bounds.last;
    if (endsBefore != null && !(last != null && last < endsBefore)) continue;
    if (startsAfter != null && !(first != null && startsAfterClock(first, startsAfter) > startsAfter)) continue;
    // CIV-5536 (Atlas-Internal#1721): "which routes run later than 1:30 AM" reads the last trip, as the answer gives it.
    // CIV-7373: a trip leaving at the time asked counts (TransLink 319 at 2:00), and a route whose last trip left before it
    // but is still running then is kept, marked with when that trip reaches its last stop (STM 86).
    let stillOut: number | null = null;
    // A route that runs all night has no last trip to have left: it runs then, and is said so (runsAllNight).
    const allNight = span?.first == null && span?.last == null && runsThroughNight(r.night);
    if (endsAfter != null && !allNight && !(last != null && last >= endsAfter)) {
      stillOut = await arrivalOf(r, endsAfter);
      if (stillOut == null || stillOut <= endsAfter) continue;
    }
    out.push({ route: r.name, name: mapRouteName(agency, r.name, r.longName), first: span?.first ?? null, last: span?.last ?? null, ...(stillOut != null ? { stillRunningUntil: serviceClock(stillOut) } : {}), ...shorterTripsOf(span), ...(allNight ? { runsAllNight: true as const } : {}), ...(r.occasional ? { occasional: true as const } : {}) });
  }
  return out.sort((a, b) => compareRouteNumber(a.route, b.route, a.name, b.name));
}
