import type { ShapeProperties, TimePeriod } from './cardTypes';
import { totalDepartures } from './combinedService';
import type { PeriodKey } from './config';
import type { DayType } from './dayTypes';
import { countLeavesOneOut, routeLeavesIn, type LeavingByAgency } from './leavingHours';
import { buildRouteFacts } from './routeFacts';
import { ownTripsAtStop } from './stopOwnTripsRows';
import type { StopReads } from './stopThreeTrips';

/**
 * CIV-6924 (Strategy, 2027-01-01): stop card lines, by name, that keep main's wait because the trips would be fewer than leave and the stop's file doesn't show
 * it (fileHasMoreBuses). Omaha 106 to 22nd & Cuming NE at 9599, weekday 3-7 PM: 4 leave and the line counts 3.
 * agency::short name::direction|day|part of the day|destination|stop. They go when CIV-7277 step 3.2 gives each stop one list of its buses.
 */
const named = (lines: readonly string[], stops: readonly string[]): string[] => lines.flatMap(line => stops.map(stop => `${line}|${stop}`));

export const TRIPS_KEPT_AS_WAIT: ReadonlySet<string> = new Set([
  // 4:13, 5:48, 6:13 and 6:43 PM leave. At eleven of these stops the hours aren't saved, and at 9606 the other signs' buses are counted twice.
  ...named(['omahametro::106::0|Weekday|pmPeak|22nd & Cuming NE'], ['9599', '9601', '9602', '9603', '9604', '9605', '9606', '9607', '9608', '9609', '9610', '9611']),
  // Six leave, and the line counts the 3 of one direction. CIV-7566's evenness test gave these trips.
  ...named(['stjoseph-mo::4::0|Weekday|amPeak|DT Transfer Center'], ['77']),
  // Six leave, and the line counts the 3 of one direction: 6:18, 6:48, 7:21, 7:53, 8:31 and 8:56 AM at 1041.
  ...named(['riverside::8::1|Weekday|amPeak|Wildomar & Lake Elsinore'], ['1041', '1226', '2309']),
  // Four leave, and a bus counted under both signs hides the one the line misses.
  ...named(['vvta::64::1|Weekday|pmPeak|Super Target / Main + Cataba via Escondido'], ['3119714']),
]);

/** A stop card line, as the check reads it. */
export interface CheckedLine { dirKey: string; directionId: number; headsign: string | null; stopReads?: StopReads }

/** What the check reads the stop's buses from: the stop-edges file's hours, and every pattern of the card's routes (by agency::route::direction). */
export interface StopBuses { leavingByAgency?: LeavingByAgency; directionFeaturesByKey: ReadonlyMap<string, readonly ShapeProperties[]>; siblingIds: ReadonlySet<string>; slug: string; shortName: string; day: DayType; period: PeriodKey }

/**
 * Whether, at a stop the line's buses leave, the stop's file has more of the route's buses leaving than this line and the route's other signs count, or has one
 * its hours leave out (a trip's second call): then the line's trips may be too few. LIRR to Babylon at Woodside (214), weekday 7-11 PM: 9 trains leave, 3 to
 * Penn Station, and the line counts only the 3 from Grand Central. The file holds no signs, so the others' buses are taken off. Not known: false.
 */
export function fileHasMoreBuses(line: CheckedLine, c: StopBuses): boolean {
  const hours = c.leavingByAgency?.[c.slug]?.hours;
  if (!hours || !line.stopReads) return false;
  const rows = [...c.directionFeaturesByKey].filter(([key]) => key.startsWith(`${c.slug}::`)).flatMap(([, list]) => list).filter(p => buildRouteFacts(p, c.slug).shortName === c.shortName);
  const others = rows.filter(p => (p.headsign ?? '') !== (line.headsign ?? '') || (p.directionId ?? 0) !== line.directionId);
  return [...line.stopReads].some(([stop, read]) => {
    if (!read.buses) return false;
    const routeIds = [...new Set(rows.map(p => p.routeId!))].filter(id => hours[id]?.[stop]);
    if (countLeavesOneOut(hours, routeIds, [stop], c.day, c.period)) return true;
    const leaving = routeIds.length ? routeLeavesIn(hours, routeIds, [stop], () => null, c.day, c.period) : null;
    return leaving != null && totalDepartures(Object.values(leaving)) - totalDepartures(others.map(p => ownTripsAtStop(p, stop, c.period) ?? 0)) > read.buses;
  });
}

/** Whether the line is one of the named ones at a stop the card lists. */
export const tripsKeptByName = (line: Pick<CheckedLine, 'directionId' | 'headsign'>, c: Pick<StopBuses, 'slug' | 'shortName' | 'siblingIds' | 'day'>, period: TimePeriod): boolean =>
  [...c.siblingIds].some(stop => TRIPS_KEPT_AS_WAIT.has(`${c.slug}::${c.shortName}::${line.directionId}|${c.day}|${period}|${line.headsign ?? ''}|${stop}`));
