/**
 * CIV-6775 (Strategy, 2026-12-24): where a direction's shared stretch runs more buses in a part of the day than all its rows together, the
 * data keeps no row for some of them, so a row's count may leave its own out: the pipeline keeps one pattern's row where several share a
 * destination (WMATA F50 to Ballston, weekday evening: "1 trip" where 6 leave). CIV-7054 is the pipeline's side.
 */
import type { ShapeProperties } from './cardTypes';
import { totalDepartures } from './combinedService';
import { ownDeparturesInPeriod } from './ownDepartures';
import { directionStretch } from './measuringStop';
import { PERIOD_KEYS, type PeriodKey } from './rules/periods';

const byHour = (hours: ShapeProperties['departuresByHour']) => (hours ?? {}) as Record<string, number>;

/** The parts of the day where the stretch has more buses than the direction's rows add up to; a row drawn in several pieces counts once. */
function periodsWithBusesInNoRow(rows: readonly ShapeProperties[]): PeriodKey[] {
  const stretch = rows.map(row => directionStretch(row)?.departuresByHour).find(hours => hours != null);
  if (!stretch) return [];
  const once = [...new Map(rows.map(row => [JSON.stringify([row.headsign, row.stretchRole, row.departuresByHour, row.tripStartFirst, row.tripStartLast]), row])).values()];
  return PERIOD_KEYS.filter(period => period !== 'overnight'
    && ownDeparturesInPeriod(byHour(stretch), period) > totalDepartures(once.map(row => ownDeparturesInPeriod(byHour(row.departuresByHour), period))));
}

/** The route's rows as published, each marked with the parts of the day its direction's rows leave buses out of (read by ownTripsKnown). */
export function markTripsLeftOut(rows: readonly ShapeProperties[]): ShapeProperties[] {
  const directions = new Map<string, ShapeProperties[]>();
  const direction = (row: ShapeProperties) => JSON.stringify([row.routeId ?? null, row.day ?? null, row.directionId ?? null]);
  for (const row of rows) directions.set(direction(row), [...(directions.get(direction(row)) ?? []), row]);
  const leftOut = new Map([...directions].map(([key, own]) => [key, periodsWithBusesInNoRow(own)]));
  return rows.map(row => {
    const tripsLeftOut = leftOut.get(direction(row))!;
    return tripsLeftOut.length > 0 ? { ...row, tripsLeftOut } : row;
  });
}

/**
 * Whether a direction's rows on the card run every bus of its stretch's day, so a bus they leave out only passes the stretch's stop in another
 * part of the day (Marin 68). Never where a destination of the direction has buses in the period and no row on the card: those are the buses
 * left out (NJ Transit 119 to New York, Saturday late: "1 trip", with the 119J's buses in no row).
 */
export function rowsRunWholeStretch(shown: readonly ShapeProperties[], directions: readonly ShapeProperties[], stretch: ShapeProperties['departuresByHour'], period: PeriodKey): boolean {
  const own = (row: ShapeProperties) => byHour(row.ownDeparturesByHour ?? row.departuresByHour);
  const inDay = (hours: Record<string, number>) => totalDepartures(Object.values(hours).map(n => Number(n) || 0));
  const named = new Set(shown.map(row => row.headsign ?? null));
  const direction = shown[0]?.directionId ?? 0;
  if (directions.some(row => (row.directionId ?? 0) === direction && !named.has(row.headsign ?? null) && ownDeparturesInPeriod(own(row), period) > 0)) return false;
  return totalDepartures(shown.map(row => inDay(own(row)))) >= inDay(byHour(stretch));
}
