/**
 * A row's trips in a period and the hours they run, in the stop card's words ("2 trips from 7–9 PM"). Shared by the route
 * card's kept rows (CIV-3676) and the stop card's rows with no figure in the period (CIV-3966, Ryan 2026-12-04 picked 1).
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { isHourInPeriod, TIME_PERIODS } from './rules/periods';
import { joinList } from './overflowText';
import { totalDepartures } from './combinedService';
import { formatPeriodRangeLong, type PeriodKey } from './config';
import { stopRunsOnlyText } from './noticeCopy';
import { periodTripRanges } from './periodActiveRanges';
import { readCardAtMapStop } from './routeCardMapStop';

/**
 * The row's own trips in the period, or null where the data has no trips by hour. Counted at the map's stop where the row's
 * stretch is the row's alone (the stretch runs as many trips in the day as the row); on a stretch other rows share, the
 * stretch's count holds their trips too, so the row's own count is used.
 */
function byHourAtMapStop(feature: ShapeProperties): Record<number, number> | undefined {
  const atMap = readCardAtMapStop(feature);
  const ownStretch = atMap.departuresInDay != null && atMap.departuresInDay === feature.departuresInDay;
  return ownStretch ? atMap.departuresByHour : feature.departuresByHour;
}

/**
 * CIV-4537: the hours' trip counts with the stop's lone trips (RouteProperties.stopLoneDepartures, minutes of day) added: a trip
 * that runs alone on its pattern never counts in a row's own figures, but it is a trip at the stops it serves.
 */
export function withLoneTrips(byHour: Record<number, number> | undefined, loneMinutes: readonly number[] | undefined): Record<number, number> | undefined {
  if (!loneMinutes?.length) return byHour;
  const out: Record<number, number> = { ...byHour };
  for (const mins of loneMinutes) {
    const hour = Math.floor(mins / 60);
    out[hour] = (out[hour] ?? 0) + 1;
  }
  return out;
}

/** The trips by hour in the stop card's words ("2 trips from 7–9 PM"), or the no-number word where there are none in the period. */
export function tripsByHourWords(byHour: Record<number, number> | undefined, period: TimePeriod, noNumberWord: string, tripsAtStop?: number): string {
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (!byHour || period === 'all' || !bounds) return noNumberWord;
  const counted = totalDepartures(Object.entries(byHour).map(([hour, n]) => (isHourInPeriod(Number(hour), period) ? Number(n) || 0 : 0)));
  // CIV-5410: the count is the stop's own where the data has it; byHour counts trips by the hour
  // they leave their first stop, so a trip that starts after the period but passes the stop within it was left out (RIPTA 54
  // Greystone at Canal after Smith, midday: "1 trip from 2–3 PM" while 2 pass).
  const trips = tripsAtStop ?? counted;
  if (!trips) return noNumberWord;
  const ranges = periodTripRanges([{ departuresByHour: byHour }], bounds.startHour, bounds.endHour);
  // With no hour of the first-stop counts inside the period, the stop's trips are given across the whole period.
  const hours = ranges.length ? joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end))) : tripsAtStop ? formatPeriodRangeLong(bounds.startHour, bounds.endHour) : '';
  return hours ? stopRunsOnlyText(hours, trips) : noNumberWord;
}

/**
/**
 * CIV-4437 (#2272): a stop's own trips in a period (stopPeriodEdges: first, last, count) as one run of hours, from its first
 * trip's hour to its last's, for the hour words; the count is the stop's.
 */
function stopHours([first, last]: readonly [number, number, number]): Record<number, number> {
  const out: Record<number, number> = {};
  for (let hour = Math.floor(first / 60); hour <= Math.floor(last / 60); hour++) out[hour] = 1;
  return out;
}

/**
 * What a kept row reads: its trips and the hours they run in, in the stop card's words (CIV-3421, Ryan 2026-11-30: "2 trips
 * from 7-9 but bolded same style as every 29 until 804 etc"), or the card's no-number word where there are none. `atStop`: the
 * row's own trips at the stop card's stop where they differ from the map stop's (CIV-4437). CIV-4537: at a stop, the lone
 * trips there count too.
 */
export function keptRowWords(feature: ShapeProperties, period: TimePeriod, noNumberWord: string, atStop?: readonly [number, number, number], loneMinutes?: readonly number[], ownTripsAtStop?: number): string {
  // CIV-5410: without the stop's own edges, its own trip count (stopOwnDepartures) still counts, with its lone trips.
  const lone = (loneMinutes ?? []).filter(mins => isHourInPeriod(Math.floor(mins / 60), period)).length;
  if (!atStop) return tripsByHourWords(withLoneTrips(byHourAtMapStop(feature), loneMinutes), period, noNumberWord, ownTripsAtStop != null ? ownTripsAtStop + lone : undefined);
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (period === 'all' || !bounds) return noNumberWord;
  const trips = atStop[2] + (loneMinutes ?? []).filter(mins => isHourInPeriod(Math.floor(mins / 60), period)).length;
  if (!trips) return noNumberWord;
  const ranges = periodTripRanges([{ departuresByHour: withLoneTrips(stopHours(atStop), loneMinutes) ?? {} }], bounds.startHour, bounds.endHour);
  const hours = joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end)));
  return hours ? stopRunsOnlyText(hours, trips) : noNumberWord;
}

/**
 * CIV-6045 (Atlas-Internal#1868, #1870): a route's trips that leave a stop in a period, from its rows' own counts there: a row
 * whose trips only arrive (arriveOnlyStops) adds none. `stopIds`: the stop and its station's. Null where no row says, so a route's
 * whole count is never read as the stop's (TTC 320 at 11902, Late: "10 trips from 1–2 AM" where 3 leave).
 */
export function routeTripsAtStop(rows: readonly ShapeProperties[], stopIds: ReadonlySet<string>, period: TimePeriod, noNumberWord: string): { trips: number; text: string } | null {
  let trips = 0, known = false;
  let byHour: Record<number, number> = {};
  for (const p of rows) {
    const lone = new Set<number>();
    for (const id of stopIds) {
      for (const mins of p.stopLoneDepartures?.[id] ?? []) if (isHourInPeriod(Math.floor(mins / 60), period)) lone.add(mins);
      if (p.arriveOnlyStops?.includes(id)) { known = true; continue; }
      const own = p.stopOwnDepartures?.[id];
      if (!own) continue;
      known = true;
      const here = own[period as PeriodKey] ?? 0;
      if (!here) continue;
      trips += here;
      const edge = p.stopPeriodEdges?.[id]?.[period as PeriodKey];
      const hours = edge ? stopHours(edge) : byHourAtMapStop(p) ?? {};
      for (const [hour, n] of Object.entries(hours)) if (isHourInPeriod(Number(hour), period)) byHour[Number(hour)] = (byHour[Number(hour)] ?? 0) + Number(n);
    }
    if (lone.size) { known = true; trips += lone.size; byHour = withLoneTrips(byHour, [...lone]) ?? byHour; }
  }
  return known ? { trips, text: tripsByHourWords(byHour, period, noNumberWord, trips) } : null;
}

/** CIV-4537: a stop whose only service for the route's direction is lone trips: their count and hours, from the stop's minutes. */
export function loneTripWords(loneMinutes: readonly number[], period: TimePeriod, noNumberWord: string): string {
  return tripsByHourWords(withLoneTrips({}, loneMinutes), period, noNumberWord);
}
