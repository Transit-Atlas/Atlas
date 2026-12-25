/**
 * CIV-6292 (Ryan: search says "Not running, back Jan 4"): the routes out for a holiday week or a break, and the first day each runs
 * again. Same proof as the temporary note (CIV-6069, temporaryServiceByLine): out every weekday of the week read, and back in the
 * agency's own file for a full week. A route out for a season or for good isn't one. Carried in the agency's own file beside
 * resumingRoutes; the search index reads it from there.
 */
import type { GtfsStop, GtfsStopTime } from '../types/gtfs.js';
import { lineKeyOf } from './dropGuard.js';
import { lineTripsByDay, type LineServiceInput } from './ordinaryService.js';
import { calendarRowsAndChanges, dayNumber, runningServices, ymdOf } from './service-days/days.js';
import type { temporaryServiceByLine } from './temporaryService.js';
import { readStopTimes } from './stopTimesView.js';

/** `lat` / `lon`: the centre of its stops, to 3 decimals like the search index. `backOn`: YYYY-MM-DD. */
export interface StoppedRoute { routeId: string; shortName: string; longName: string; routeType: number; lat: number; lon: number; backOn: string }

type RouteRow = { route_id: string; route_short_name?: string; route_long_name?: string; route_type?: string | number };

/** How far past the break's last day the first running day may be: a public holiday, or a route that skips some weekdays. */
const MAX_DAYS_TO_FIRST_RUN = 7;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** One entry per line out all week, under the route id with the most trips on its first day back. Pure. */
export function stoppedRoutes(
  temporary: ReturnType<typeof temporaryServiceByLine>,
  input: LineServiceInput & { trips: ReadonlyArray<{ trip_id: string; route_id: string; service_id: string }>; routes: readonly RouteRow[] },
  stopTimes: readonly GtfsStopTime[],
  stops: readonly GtfsStop[],
): StoppedRoute[] {
  const out = Object.entries(temporary).filter(([, days]) => days.Weekday?.now === 0);
  if (out.length === 0) return [];
  const { tripsOn } = lineTripsByDay(input);
  const { rows, changesByDay } = calendarRowsAndChanges(input.calendar, input.calendarDates);
  const runs = (line: string, day: number) => (tripsOn(day).get(line) ?? 0) > 0;
  const week = input.weekDates.filter((d): d is string => d != null).map(dayNumber);
  const routeById = new Map(input.routes.map(r => [r.route_id, r]));
  const chosen: Array<{ route: RouteRow; backOn: number; trips: Set<string> }> = [];
  for (const [line, { Weekday }] of out) {
    const last = dayNumber(Weekday!.until.replaceAll('-', ''));
    let backOn = last + 1;
    while (backOn <= last + MAX_DAYS_TO_FIRST_RUN && !runs(line, backOn)) backOn++;
    if (!runs(line, backOn)) continue;
    // A weekend trip this week, or a day it runs before it is back for good: not stopped until then, so no one date is true.
    let between = week.some(d => runs(line, d));
    for (let d = Math.max(...week) + 1; d < backOn && !between; d++) between = runs(line, d);
    if (between) continue;
    const services = new Set(runningServices(rows, changesByDay, backOn));
    const byRoute = new Map<string, Set<string>>();
    for (const t of input.trips) {
      const route = services.has(t.service_id) ? routeById.get(t.route_id) : undefined;
      if (!route || lineKeyOf({ routeId: route.route_id, routeShortName: route.route_short_name }) !== line) continue;
      (byRoute.get(t.route_id) ?? byRoute.set(t.route_id, new Set()).get(t.route_id)!).add(t.trip_id);
    }
    const [most] = [...byRoute].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]));
    if (most) chosen.push({ route: routeById.get(most[0])!, backOn, trips: most[1] });
  }
  if (chosen.length === 0) return [];
  const wanted = new Map(chosen.flatMap(c => [...c.trips].map(trip => [trip, c] as const)));
  const stopsOf = new Map<(typeof chosen)[number], Set<string>>(chosen.map(c => [c, new Set()]));
  for (const st of readStopTimes({ stopTimes })) {
    const c = wanted.get(st.trip_id);
    if (c) stopsOf.get(c)!.add(st.stop_id);
  }
  const stopById = new Map(stops.map(s => [s.stop_id, s]));
  return chosen.flatMap(c => {
    const at = [...stopsOf.get(c)!].map(id => stopById.get(id)).filter(s => s != null && s.stop_lat != null && s.stop_lon != null);
    const lats = at.map(s => Number(s!.stop_lat)).filter(n => Number.isFinite(n) && n !== 0), lons = at.map(s => Number(s!.stop_lon)).filter(n => Number.isFinite(n) && n !== 0);
    if (!lats.length || !lons.length) return [];
    const centre = (v: number[]) => round3((v.reduce((a, b) => Math.min(a, b)) + v.reduce((a, b) => Math.max(a, b))) / 2);
    const ymd = ymdOf(c.backOn);
    return [{
      routeId: c.route.route_id, shortName: c.route.route_short_name ?? '', longName: c.route.route_long_name ?? '', routeType: Number(c.route.route_type ?? 3),
      lat: centre(lats), lon: centre(lons), backOn: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}`,
    }];
  }).sort((a, b) => a.routeId.localeCompare(b.routeId));
}
