/**
 * CIV-6855 (Strategy, on #1857's rule): the rows of a card that would have none in a part of the day while the route's list gives a
 * figure (TTC 354 weekday 6-9 AM: its list read "every 10 min until 6:26 AM" and its card had no row). The list's figure is the
 * direction's main-stretch start or end (stretchPeriodEdge), which no row carried, so each direction with one keeps one row read from it.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_MINUTES, PUBLIC_TIER_MAXES, type PeriodKey } from './config';
import { directionStretch } from './measuringStop';
import { edgeHasTimes } from './periodEdge';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { departuresInPeriodClockHours } from './routeRuns';
import { isHourInPeriod } from './rules/periods';
import { readCardAtMapStop } from './routeCardMapStop';
import { rowHasNoOwnTrips } from './ownDepartures';

/** Keyed agency::route short name::day::part of the day, from the timetable check of all 29 cards (#2060, 2026-12-23). */
type NamedCards = ReadonlySet<string>;
/**
 * Cards whose list figure is true of no one place's buses: each place's row gives its own trips and the list reads "Irregular". Centro
 * Sy974: four buses to four addresses at 7:13-7:15. Sault Ste. Marie 3: 7:44, 8:10 and 8:14, on two loops run opposite ways.
 */
export const OWN_TRIPS_CARDS: NamedCards = new Set(['centro::Sy974::Weekday::amPeak', 'sault-ste-marie::3::Sunday::amPeak']);
/**
 * Cards whose list figure isn't true, so the card doesn't repeat it: it counts buses that end at the stop it is read at (Texarkana 1, 6 and
 * 7, The Rapid 0; #2215 takes them off here) or both ways at once (MTD 50), or the timetable has more buses after its end time (GPTC R-BMX, SMAT 30).
 */
export const UNTRUE_FIGURE_CARDS: NamedCards = new Set([
  'texarkana::1::Weekday::pmPeak', 'texarkana::1::Saturday::pmPeak', 'texarkana::6::Weekday::pmPeak', 'texarkana::6::Saturday::pmPeak',
  'texarkana::7::Weekday::pmPeak', 'texarkana::7::Saturday::pmPeak',
  'the-rapid::0::Sunday::evening', 'mtd-champaign::50::Saturday::late',
  'gptc::R-BMX::Weekday::evening', 'smat::30::Weekday::amPeak',
]);
const isNamed = (cards: NamedCards, rows: readonly ShapeProperties[], period: TimePeriod) => rows.some(d => cards.has(`${d.agencySlug}::${d.routeShortName}::${d.day}::${period}`));
export const readsOwnTripsOnly = (rows: readonly ShapeProperties[], period: TimePeriod): boolean => isNamed(OWN_TRIPS_CARDS, rows, period);

const signOf = (d: ShapeProperties) => (d.headsign ?? '').trim();
const ownTripsIn = (d: ShapeProperties, period: PeriodKey) => departuresInPeriodClockHours([{ departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour }], period);
/** The direction's lines with a destination and a bus of their own in the period, at any of their stops. */
const runningLines = (direction: readonly ShapeProperties[], period: PeriodKey) => direction.filter(d => signOf(d) && !rowHasNoOwnTrips(d, period)
  && (ownTripsIn(d, period) > 0 || Object.values(d.stopOwnDepartures ?? {}).some(at => (at[period] ?? 0) > 0)));

/** The hour a line's own buses start, not the shared stretch's (Westmoreland 2F: Latrobe's leave from 5 PM, though its stretch has a 7:11 AM bus). */
const firstOwnHour = (d: ShapeProperties) => Math.min(...Object.entries(d.ownDeparturesByHour ?? d.departuresByHour ?? {}).filter(([, n]) => n > 0).map(([h]) => Number(h)));

export interface EmptyCardRow {
  feature: ShapeProperties;
  /** Where its buses go: one place, or two on one row ("A / B", as a renamed row names them, CIV-6940). */
  places: string[];
  /** The row gives its own trips, not the figure (OWN_TRIPS_CARDS): the stretch's first and last hour at the map's stop and the row's trips there, or null where the data doesn't say. */
  ownTrips?: readonly [number, number, number] | null;
}

/** The rows an empty card's direction keeps. None where the list has no figure for it, or one slower than every 60 min, or its buses go to more than two places. */
export function emptyCardRows(direction: readonly ShapeProperties[], period: TimePeriod): EmptyCardRow[] {
  if (period === 'all' || period === 'overnight' || isNamed(UNTRUE_FIGURE_CARDS, direction, period)) return [];
  const read = direction.filter(d => {
    const edge = d.stretchPeriodEdge?.[period];
    return edgeHasTimes(edge) && (edge.stretch === undefined || edge.stretch === 'main') && edge.every <= PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1];
  });
  const from = read.find(d => d.stretchRole === 'main') ?? read[0];
  const main = from && directionStretch(from);
  if (!main) return [];
  const running = runningLines(direction, period);
  if (readsOwnTripsOnly(direction, period)) {
    const hours = Object.entries((main.departuresByHour ?? {}) as Record<string, number>).filter(([h, n]) => n > 0 && isHourInPeriod(Number(h), period)).map(([h]) => Number(h) * 60);
    return running.map(d => {
      const trips = main.refStop != null ? d.stopOwnDepartures?.[main.refStop]?.[period] : undefined;
      // Read as a line of its own, so a branch hidden for the period (#1115) still gives its trips.
      return { feature: { ...d, stretchRole: undefined, stretchIndex: undefined }, places: [signOf(d)], ownTrips: trips && hours.length > 0 ? [Math.min(...hours), Math.max(...hours), trips] : null };
    });
  }
  if (departuresInPeriodClockHours([{ departuresByHour: main.departuresByHour as Record<string, number> | undefined }], period) < MIN_SCHEDULE_DEPARTURES) return [];
  // With no line counted in the period (its buses pass this stop later than their own), any whose buses have started by its end.
  const lines = running.length > 0 ? running : direction.filter(d => signOf(d) && firstOwnHour(d) * 60 < PERIOD_MINUTES[period].end);
  const places = [...new Set(lines.map(signOf))];
  if (places.length === 0 || places.length > 2) return [];
  const named = places.length === 1 ? lines.find(d => read.includes(d)) ?? from : from;
  const feature = readCardAtMapStop({
    ...named, headsign: places.join(' / '),
    stretchRole: 'main', stretchIndex: undefined, stretchCovers: ['main'],
    // The row speaks for the main stretch's buses, not for one-off trips, which never get a number (CIV-1959).
    tier: named.tier === 'span' ? 'infrequent' : named.tier,
    noOwnServiceByPeriod: named.noOwnServiceByPeriod?.filter(k => k !== period),
  });
  return [{ feature, places }];
}

/** Whether every direction with buses to board in the period has a row on the card (TTC 320 late: its northbound has buses and no row). */
export function everyRunningDirectionHasRow(directions: readonly ShapeProperties[], groups: ReadonlyArray<{ dirId: number; rows: readonly unknown[] }>, period: TimePeriod): boolean {
  return [...new Set(directions.map(d => d.directionId ?? 0))].every(dir => groups.some(g => g.dirId === dir && g.rows.length > 0)
    || !directionRunsIn(directions.filter(d => (d.directionId ?? 0) === dir), period));
}

/** Whether a direction beside those rows has any bus in the period; one with none gets no row (TTC 354 westbound, after 6 AM). */
export function directionRunsIn(direction: readonly ShapeProperties[], period: TimePeriod): boolean {
  return period !== 'all' && (runningLines(direction, period).length > 0
    || direction.some(d => departuresInPeriodClockHours([{ departuresByHour: directionStretch(d)?.departuresByHour as Record<string, number> | undefined }], period) > 0));
}
