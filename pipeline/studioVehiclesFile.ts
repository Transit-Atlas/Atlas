/**
 * CIV-3176: Atlas Studio's buses-needed file (shared/studioVehicles.ts) from one processed feed's service days, the
 * input processGtfsBuffer reports through onServiceDays. One builder for both callers: scripts/studio/vehicles-needed.ts (a
 * zip on its own) and the rebuild's reprocess (pipeline/reprocess-derived-artifacts.ts), which builds it in the same
 * pass as the map's files, so buses needed can never read a different feed or week than the map.
 */
import { pickRepresentativeWeekday } from './representativeWeekday.js';
import { tripRunsForDay } from './vehiclesNeeded.js';
import { periodPatterns, type Places } from './vehiclePatterns.js';
import { vehicleGroupRows } from './vehicleGroups.js';
import { effectiveMode } from '../shared/modes.js';
import type { StudioVehiclesFile } from '../shared/studioVehicles.js';
import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/config.js';
import { WEEKDAYS, type DayName, type GtfsData } from '../types/gtfs.js';

/** CIV-5234: the weekend days the file carries besides the weekday (shared/studioVehicles.ts `days`). */
const WEEKEND_DAYS = ['Saturday', 'Sunday'] as const satisfies readonly DayName[];

export type ServiceDays = { gtfs: GtfsData; referenceDate: string; activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>> };

/** The weekday analysis both callers read: runs per weekday, each route's runs per weekday, names, modes and the period patterns. */
export function vehicleAnalysis({ gtfs, activeServiceIdsByCalendarDay }: ServiceDays, slug?: string) {
  // Runs per weekday (days with identical service share one pass).
  const runsByDay = new Map<DayName, ReturnType<typeof tripRunsForDay>>();
  const runsByServiceKey = new Map<string, ReturnType<typeof tripRunsForDay>>();
  for (const day of [...WEEKDAYS, ...WEEKEND_DAYS]) {
    const ids = activeServiceIdsByCalendarDay.get(day) ?? new Set<string>();
    const key = [...ids].sort().join('\u0000');
    if (!runsByServiceKey.has(key)) runsByServiceKey.set(key, tripRunsForDay(gtfs, ids, { withStops: true }));
    runsByDay.set(day, runsByServiceKey.get(key)!);
  }
  const countsByRoute = new Map<string, number[]>();
  WEEKDAYS.forEach((day, i) => {
    for (const run of runsByDay.get(day)!) {
      const counts = countsByRoute.get(run.routeId) ?? [0, 0, 0, 0, 0];
      counts[i]++;
      countsByRoute.set(run.routeId, counts);
    }
  });
  const places: Places = {
    coords: new Map(gtfs.stops.map(s => [s.stop_id, { lat: Number(s.stop_lat), lon: Number(s.stop_lon) }])),
    parentOf: new Map(gtfs.stops.filter(s => s.parent_station).map(s => [s.stop_id, s.parent_station!])),
  };
  const shortNameOf = new Map((gtfs.routes ?? []).map(r => [r.route_id, r.route_short_name || r.route_long_name || r.route_id]));
  const nameOf = (routeId: string) => shortNameOf.get(routeId) ?? routeId;
  // The map's mode for each route (its listed corrections and light-rail rules too), for the Studio file's wording (CIV-2002).
  const modeById = new Map((gtfs.routes ?? []).map(r => [r.route_id, effectiveMode({ routeType: r.route_type, routeShortName: r.route_short_name, routeLongName: r.route_long_name, agencySlug: slug })]));
  const modeOf = (routeId: string) => modeById.get(routeId);
  const cache = new Map<string, ReturnType<typeof periodPatterns>>();
  const analysis = (day: DayName, period: PeriodKey) => {
    const key = `${day}|${period}`;
    if (!cache.has(key)) cache.set(key, periodPatterns(runsByDay.get(day)!, PERIOD_MINUTES[period], places));
    return cache.get(key)!;
  };
  const routeIds = [...countsByRoute.keys()].sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }));
  /** The route's representative weekday (pickRepresentativeWeekday), or null when it has none. */
  const dayOf = (routeId: string): DayName | null => {
    const index = pickRepresentativeWeekday(countsByRoute.get(routeId)!, true);
    return index == null ? null : WEEKDAYS[index];
  };
  /** CIV-5234: the routes with service on a weekend day, in route order (each weekend day is read as it is: no representative day). */
  const routesOn = (day: DayName) => routeIds.filter(id => runsByDay.get(day)!.some(r => r.routeId === id));
  return { routeIds, nameOf, modeOf, analysis, dayOf, routesOn };
}

/** The Studio page's rows (every period, by interlined route group; see pipeline/vehicleGroups.ts), with the schedule's layover. */
export function buildStudioVehiclesFile(days: ServiceDays, slug: string, feed: string, a = vehicleAnalysis(days, slug)): StudioVehiclesFile {
  const file: StudioVehiclesFile = { slug, feed, referenceDate: days.referenceDate, periods: {} };
  // CIV-4421: each route's mode by route_id, read from the feed's routes (the map's mode), for the recorder's per-mode count.
  const routeModes = (days.gtfs.routes ?? []).flatMap(r => { const m = a.modeOf(r.route_id); return m == null ? [] : [[r.route_id, m] as const]; });
  if (routeModes.length) file.routeModes = Object.fromEntries(routeModes);
  for (const period of PERIOD_KEYS) {
    const routes = a.routeIds.flatMap(routeId => {
      const day = a.dayOf(routeId);
      return day == null ? [] : [{ routeId, analysis: a.analysis(day, period) }];
    });
    file.periods[period] = vehicleGroupRows(routes, a.nameOf, a.modeOf);
  }
  // CIV-5234: Saturday and Sunday the same way, from that day's own service (a day with none has empty rows: built, no service).
  file.days = {};
  for (const day of WEEKEND_DAYS) {
    const rows: NonNullable<StudioVehiclesFile['days']>[typeof day] = {};
    for (const period of PERIOD_KEYS) {
      rows[period] = vehicleGroupRows(a.routesOn(day).map(routeId => ({ routeId, analysis: a.analysis(day, period) })), a.nameOf, a.modeOf);
    }
    file.days[day] = rows;
  }
  return file;
}

/**
 * Where the rebuild's reprocess writes each agency's buses-needed file (<slug>-vehicles.json), for every agency it
 * processes. scripts/studio/studio-builds.ts copies only the approved agencies' files from here into tmp/studio, the folder
 * the MCP files and Studio's upload read; the rest are never uploaded: the repository is public, so a run's artifacts are too (CIV-1716).
 */
export const STUDIO_VEHICLES_PASS_DIR = 'tmp/studio-vehicles';
