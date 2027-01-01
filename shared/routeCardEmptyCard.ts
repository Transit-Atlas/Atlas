/**
 * CIV-6855 (Strategy, on #1857's rule): the rows of a card, or of one direction of it (CIV-7057), that would have none in a part of the day while the route's list gives a
 * figure (TTC 354 weekday 6-9 AM: its list read "every 10 min until 6:26 AM" and its card had no row). The list's figure is the
 * direction's main-stretch start or end (stretchPeriodEdge), which no row carried, so each direction with one keeps one row read from it.
 */
import { partWeekRowsLeavingIn } from './partWeekRows';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_MINUTES, PUBLIC_TIER_MAXES, type PeriodKey } from './config';
import { directionStretch } from './measuringStop';
import { edgeHasTimes } from './periodEdge';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { departuresInPeriodClockHours, ownTripsInPeriod } from './routeRuns';
import { isHourInPeriod, TIME_PERIODS } from './rules/periods';
import { readCardAtMapStop } from './routeCardMapStop';
import { rowHasNoOwnTrips } from './ownDepartures';
import { rowGivesFrequency } from './routeCardRowHelpers';
import type { CardGroup } from './routeCardRowTypes';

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
/**
 * Cards whose second direction has no bus then, though its data counts one (CIV-7056's timetable check of every added direction, 2026-12-24):
 * Ontario Northland's one bus from Matheson to Cochrane leaves its last stop before 6 AM and only arrives at 6:20. And GO 30 at weekends,
 * 6-9 AM, whose line would give 1 trip of the 3 (6:40, 8:30 and 8:35), so the card keeps its hours: "runs only from 6–7 AM and 8–9 AM".
 */
export const NO_BUS_CARDS: NamedCards = new Set(['ontario-northland::North Bay - Timmins::Weekday::amPeak', 'ontario-northland::North Bay - Timmins::Saturday::amPeak',
  'go::30::Saturday::amPeak', 'go::30::Sunday::amPeak']);
const isNamed = (cards: NamedCards, rows: readonly ShapeProperties[], period: TimePeriod) => rows.some(d => cards.has(`${d.agencySlug}::${d.routeShortName}::${d.day}::${period}`));
export const readsOwnTripsOnly = (rows: readonly ShapeProperties[], period: TimePeriod): boolean => isNamed(OWN_TRIPS_CARDS, rows, period);

const signOf = (d: ShapeProperties) => (d.headsign ?? '').trim();
/** The direction's lines with a destination and a bus of their own in the period, at any of their stops. */
const runningLines = (direction: readonly ShapeProperties[], period: PeriodKey) => direction.filter(d => signOf(d) && !rowHasNoOwnTrips(d, period)
  && (ownTripsInPeriod(d, period) > 0 || Object.values(d.stopOwnDepartures ?? {}).some(at => (at[period] ?? 0) > 0)));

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
  // One place signed with and without its way there is one place (Riverside 15: "Riverside Vine St Hub" and "... via La Sierra Metrol").
  const signs = [...new Set(lines.map(signOf))];
  const places = signs.filter(sign => !signs.some(other => sign.toLowerCase().startsWith(`${other.toLowerCase()} via `)));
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

/**
 * Whether a direction's own data counts a bus in the period; data with no counts can't say when it runs (Xpress 410, CDTA 840). CIV-6822: a bus that
 * set off earlier and still leaves stops then counts (OC Transpo 302 toward Cumberland, 3-7 PM).
 */
function countsABus(direction: readonly ShapeProperties[], period: TimePeriod): boolean {
  if (!direction.some(d => Object.values(d.departuresByHour ?? {}).some(n => Number(n) > 0) || d.stopOwnDepartures)) return false;
  if (period === 'all') return TIME_PERIODS.some(p => countsABus(direction, p.key));
  return directionRunsIn(direction, period) || partWeekRowsLeavingIn(direction, period as PeriodKey).length > 0 || direction.some(d => !rowHasNoOwnTrips(d, period) && ownTripsInPeriod(d, period) > 0);
}

/**
 * CIV-7056: the directions of a card with no destinations that say something of their own. The first, which such a card always
 * showed, stays as it was, unless it had no row and the card named the other's start or end instead (`edgeRead`: King County 43
 * Sunday AM, no bus southbound). Another is added only if its data counts a bus of its own in the period, and it gives a figure or a
 * destination the lines above don't already name ("Irregular" twice). A lone figure with no destination would read as both ways, so
 * a direction with buses and no figure shows beside it, whichever of the two comes first.
 */
export function directionsWithOwnLine(groups: readonly CardGroup[], directions: readonly ShapeProperties[], period: TimePeriod, edgeRead = false): CardGroup[] {
  const linesOf = (g: CardGroup) => [
    ...(g.shared ? [{ name: '', figure: true }] : []),
    ...g.rows.map(row => ({ name: row.label.toLowerCase(), figure: rowGivesFrequency(row) })),
    ...g.spanRows.map(span => ({ name: span.label.toLowerCase(), figure: false })),
  ];
  const kept: CardGroup[] = [];
  const named = new Set<string>(['']);
  let unnamedFigure = false;
  for (const g of groups) {
    const lines = linesOf(g);
    const own = directions.filter(d => (d.directionId ?? 0) === g.dirId);
    const runs = !isNamed(NO_BUS_CARDS, own, period) && ((g === groups[0] && !(edgeRead && !g.shared && g.rows.length === 0)) || countsABus(own, period));
    if (!g.hasVisibleRows || !runs || (kept.length > 0 && !lines.some(l => l.figure || !named.has(l.name) || (!l.name && unnamedFigure)))) continue;
    kept.push(g);
    lines.forEach(l => { named.add(l.name); if (l.figure && !l.name) unnamedFigure = true; });
  }
  return kept.length > 0 ? kept : [groups.find(g => !g.hasVisibleRows) ?? groups[0]];
}
