/**
 * CIV-8259 (Strategy, 2027-01-02, on Ryan's CIV-2898: on-demand service has no frequency): the one rule for what Atlas may say of a
 * route that runs on demand. It is asked by the build's mark (`onDemand`, pipeline/onDemandRoutes.ts), and every reader gets it, as it
 * runs where route rows are loaded (normalizeRouteFilterFeatures) and wherever saved figures are put back on them.
 *
 * It names what such a row KEEPS, never what it loses. CIV-2960 listed the waits to delete, and when the card began reading its main
 * stretch's waits instead (CIV-3676), 89 booked routes said "every 30 min" again. A figure added later is left out until it's listed here.
 *
 * - A route riders book (`bookingRequired`; Drummondville A400, exo T-20) keeps its trips: the times someone can book.
 * - A route its agency's config lists as on demand (WVU PRT) has a made-up timetable, so it keeps no trips either.
 */
import type { PieceReadingEntry, PieceReadings } from './pieceReadings.js';
import { TIME_PERIODS } from './rules/periods.js';
import { directionHourly } from './measuringStop.js';
import { branchStretches, hourlyHeadways, mainStretch, setStretches, type WithStretches } from './routeReadingFields.js';

type Props = Record<string, unknown>;

/** What the route is, where it goes, and the marks that say it has no frequency. */
const KEPT = new Set([
  'agencySlug', 'routeId', 'routeShortName', 'routeLongName', 'routeType', 'routeColor', 'routeBranch', 'routeVariant', 'busSubType', 'baseFare',
  'day', 'directionId', 'headsign', 'endStopId', 'noRouteShape', 'isCorridor',
  'stopOrder', 'stopPositions', 'arriveOnlyStops', 'dropOffOnlyStops', 'sharedStretches', 'shortTurnVariants', 'trunkStopMask',
  'stretchRole', 'stretchIndex', 'stretchCovers',
  'onDemand', 'hadHourWaits', 'bookingRequired', 'routeNoFigureReason', 'headlineNoRegular', 'headway', 'tier', 'serviceClass',
  'temporaryService', 'temporaryUntil', 'weekdayDays', 'weekendDays', 'routeDataQualityWarning',
]);
/** How many trips there are and when the first and last leave. */
const KEPT_TRIPS = new Set([
  'departuresByHour', 'departuresInDay', 'departureSpan', 'fullTripFirst', 'fullTripLast', 'tripStartFirst', 'tripStartLast', 'mainStretchFirst', 'mainStretchLast',
  'rowOwnArrivalsByPeriod', 'noOwnServiceByPeriod', 'partialWeekdayServiceByPeriod', 'partialWeekdayLeavesInPeriods',
  'stopOwnDepartures', 'stopBranchDepartures', 'stopNightDepartures', 'nightsCounted', 'stopNightsElsewhere', 'stopLoneDepartures', 'stopLoneInOwn', 'stopPeriodDeparturesToward',
]);
const KEPT_STRETCH = new Set(['stops', 'first', 'last', 'refStop', 'km', 'byTrips']);
const KEPT_STRETCH_TRIPS = new Set(['departuresByHour', 'span', 'notThrough']);

type ByStop = Record<string, Props>;
/** A stop's first and last trip and how many, per part of the day, without the waits saved beside them (StopEdgesByPeriod). */
const tripsOfEdges = (edges: unknown): Props => Object.fromEntries(Object.entries((edges ?? {}) as Props).filter(([, trips]) => Array.isArray(trips) && trips.length === 3 && trips.every(n => typeof n === 'number')));
/** Saved per stop with both trips and waits in them: only the trips stay. */
const TRIPS_WITHIN: Readonly<Record<string, (stop: Props) => Props>> = {
  stopPeriodEdges: tripsOfEdges,
  stopLeavingValues: stop => ({ trips: stop.trips ?? {}, ...(stop.edges ? { edges: tripsOfEdges(stop.edges) } : {}) }),
};

/** A direction's line and branches, so each keeps its destination on the card, with every reading the one that gives no number ('limited'). */
const piecePlaces = ({ ownPath: _waits, ...piece }: PieceReadingEntry): PieceReadingEntry =>
  ({ ...piece, periods: Object.fromEntries(Object.keys(piece.periods).map(key => [key, { t: 'limited' as const }])) });

/** Whether the route runs only on demand, so no wait may be given for it. */
export const isOnDemandRoute = (p: { onDemand?: unknown } | null | undefined): boolean => p?.onDemand === true;

/**
 * Whether the trips counted in a period can't be boarded then. Where people get on only at the first stop, Atlas counts trips at a stop that
 * only lets them off, so the last one lands in the next part of the day (Drummondville A410, weekday: it leaves at 10:53 PM and arrives at
 * 11:06). CIV-5837 moves the count to a stop with boarding, and this can go then.
 */
export function onlyLetsOffInPeriod(p: { onDemand?: boolean | null; stopOrder?: readonly string[] | null; dropOffOnlyStops?: readonly string[] | null; tripStartFirst?: number | null; tripStartLast?: number | null }, period: string): boolean {
  const hours = TIME_PERIODS.find(t => t.key === period), after = p.stopOrder?.slice(1) ?? [];
  if (!hours || p.onDemand !== true || p.tripStartFirst == null || p.tripStartLast == null || !after.length || !after.every(stop => p.dropOffOnlyStops?.includes(stop))) return false;
  return p.tripStartLast < hours.startHour * 60 || p.tripStartFirst >= hours.endHour * 60;
}

/** Whether its timetable lists real trips, which someone can book. */
const hasRealTrips = (p: Props): boolean => p.bookingRequired === true;

/** Clears each on-demand row in place, leaving every other row and every stop point untouched. Running it twice changes nothing. */
export function clearOnDemandWaits(features: ReadonlyArray<{ properties?: Props | null }>): void {
  for (const { properties: p } of features) {
    if (!p || p.stopId != null || !isOnDemandRoute(p)) continue;
    const trips = hasRealTrips(p), pieces = (p.pieceReadings as PieceReadings | undefined)?.pieces, row = p as WithStretches<Props>, main = mainStretch(row), branches = branchStretches(row);
    // A card has a chart exactly where it had one with the waits (Strategy, 2027-01-02): Eastern Sierra's Benton-Bishop, one trip a day, has none.
    if (trips && [hourlyHeadways(row), directionHourly(row), ...branches.map(b => (b.rows as Props | undefined)?.hourly)].some(byHour => Object.values(byHour ?? {}).some(wait => wait != null))) p.hadHourWaits = true;
    for (const key of Object.keys(p)) {
      if (trips && TRIPS_WITHIN[key]) p[key] = Object.fromEntries(Object.entries((p[key] ?? {}) as ByStop).map(([stop, saved]) => [stop, TRIPS_WITHIN[key](saved)]));
      else if (!KEPT.has(key) && !(trips && KEPT_TRIPS.has(key))) delete p[key];
    }
    // `rows` stays, emptied of its waits: having it is what says the stretch's trips are its row's own (exo T-20's one late trip, 11 PM).
    const clear = (stretch: Props): Props => ({
      ...Object.fromEntries(Object.entries(stretch).filter(([key]) => KEPT_STRETCH.has(key) || (trips && KEPT_STRETCH_TRIPS.has(key)))), ...(trips && stretch.rows ? { rows: {} } : {}),
    });
    if (trips && pieces) p.pieceReadings = { pieces: pieces.map(piecePlaces) };
    if (main || branches.length) setStretches(p, { main: main ? clear(main) : null, tails: branches.map(clear) });
  }
}
