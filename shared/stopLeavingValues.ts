/**
 * CIV-7591 (Strategy, 2026-12-25: "a stop's wait and number of trips count only buses people can board there and ride on"): a bus that only
 * arrives at a stop, at the end of its trip, is no bus to take there. The published stop figures count it, and the map's highlighted
 * stretches and the route card read those, since the line does run to that stop. So the stop card's figures come beside them, only at the
 * stops and parts of the day where a row's buses end while others leave (Québec City 80 to the airport at Les Saules, Sunday 7-11 PM:
 * 8 buses, 3 of them ending there; "every 30 min" where 5 leave). Overnight isn't read here: its line is the direction's night verdict.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { HeadwayByPeriod, PeriodKey } from './config';
import { keepsWordsByName } from './cutTripStops';
import type { StopEdgesByPeriod } from './stopEdges';

type ByPeriod = Partial<Record<PeriodKey, number>>;
export interface StopLeavingValues {
  /** stopHeadways at the stop; absent where the buses that leave give none. */
  all?: number;
  /** The stop's figures without the buses that end there (stopPeriodHeadways, stopPeriodRangeLows, stopPeriodCoverageHeadways); an absent one has no value. */
  periods?: ByPeriod;
  lows?: ByPeriod;
  waits?: HeadwayByPeriod;
  /** The row's own buses that leave, per period, and their own wait (stopOwnDepartures, stopOwnPeriodHeadways). */
  trips: ByPeriod;
  own?: ByPeriod;
  /** Only the parts of the day when some of the row's own buses end here: the first and last that leave and how many ([0, 0, 0]: none), and their own late start or early end. */
  edges?: StopEdgesByPeriod;
}

const put = <V>(field: Record<string, V> | undefined, stopId: string, value: V | undefined): Record<string, V> => {
  const out = { ...field };
  if (value === undefined) delete out[stopId]; else out[stopId] = value;
  return out;
};
const keepNight = <V extends { overnight?: unknown }>(value: V | undefined, was: V | undefined): V | undefined => {
  const { overnight: _dropped, ...day } = value ?? ({} as V);
  const out = { ...day, ...(was?.overnight !== undefined ? { overnight: was.overnight } : {}) } as V;
  return Object.keys(out).length > 0 ? out : undefined;
};

/**
 * The row's figures at a stop without the buses that end there. None at a stop kept by name, whose own buses the build leaves out: it sees only the ones
 * that end (Niagara 209 at 3071, weekday 7-11 PM: 4 leave, every 60; CIV-7949).
 */
const leavingValuesAt = (p: ShapeProperties, stopId: string, period: TimePeriod): StopLeavingValues | undefined =>
  keepsWordsByName(p.agencySlug ?? '', [p.routeId ?? ''], [stopId], p.day ?? '', period) ? undefined : p.stopLeavingValues?.[stopId];

/** The stop's own first and last buses, with the parts of the day where some end here read from the ones that leave. */
function edgesLeaving(leaving: StopEdgesByPeriod, was: StopEdgesByPeriod | undefined): StopEdgesByPeriod {
  const out: StopEdgesByPeriod = { ...was, ...leaving, ownEdge: { ...was?.ownEdge }, est: { ...was?.est } };
  for (const [pk, span] of Object.entries(leaving)) {
    if (!Array.isArray(span)) continue;
    delete out.ownEdge![pk as PeriodKey];
    delete out.est![pk as PeriodKey];
  }
  // CIV-7590's mark weighed every bus that comes, the ones that end here too, so there the measuring stop's times aren't this stop's.
  if (was?.same) out.same = was.same.filter(pk => !Array.isArray(leaving[pk]));
  Object.assign(out.ownEdge!, leaving.ownEdge);
  Object.assign(out.est!, leaving.est);
  return out;
}

/**
 * A row as the stop card reads it at these stops in a part of the day: its figures there without the buses that end there. The row itself where none do.
 * A stop with no count of the row's own buses has one here only for the parts of the day when some end, so the others stay as they are: read as a
 * count, the missing ones said no bus comes (Dutchess 35 Westbound at 174, weekday midday and 3-7 PM).
 */
export function rowLeavingFrom(p: ShapeProperties, stopIds: Iterable<string>, period: TimePeriod): ShapeProperties {
  if (!p.stopLeavingValues) return p;
  let row = p;
  for (const id of stopIds) {
    const v = leavingValuesAt(p, id, period);
    if (!v || (p.stopOwnDepartures?.[id] == null && period !== 'all' && !v.edges?.[period])) continue;
    const edges = v.edges && edgesLeaving(v.edges, row.stopPeriodEdges?.[id]);
    row = {
      ...row,
      // Where buses leave but too few for an all-day figure, the stop keeps the one it had: without it the line would go.
      ...(v.all !== undefined ? { stopHeadways: put(row.stopHeadways, id, v.all) } : {}),
      stopPeriodHeadways: put(row.stopPeriodHeadways, id, keepNight(v.periods, row.stopPeriodHeadways?.[id])),
      stopPeriodRangeLows: put(row.stopPeriodRangeLows, id, keepNight(v.lows, row.stopPeriodRangeLows?.[id])),
      stopPeriodCoverageHeadways: put(row.stopPeriodCoverageHeadways, id, keepNight(v.waits, row.stopPeriodCoverageHeadways?.[id])),
      stopOwnDepartures: put(row.stopOwnDepartures, id, keepNight(v.trips, row.stopOwnDepartures?.[id]) ?? {}),
      stopOwnPeriodHeadways: put(row.stopOwnPeriodHeadways, id, keepNight(v.own, row.stopOwnPeriodHeadways?.[id])),
      ...(edges ? { stopPeriodEdges: put(row.stopPeriodEdges, id, edges) } : {}),
    } as ShapeProperties;
  }
  return row;
}

/** How many of the row's own buses leave a stop in a part of the day when others of them end there; undefined where none end. */
export const leavingWhereOthersEnd = (p: ShapeProperties, period: TimePeriod, stopId: string): number | undefined =>
  period === 'all' || period === 'overnight' ? undefined : leavingValuesAt(p, stopId, period)?.edges?.[period]?.[2];

/**
 * Whether the row's own buses leave a stop that has its own figures here. They keep a line the published figures gave, with their wait or how many there
 * are, where the buses its other figures read all end there (Saskatoon 5 to City Centre at the hub, Saturday 6-9 AM: 3 buses leave, on another path) or
 * give no all-day wait (Burlington 3750 at 996, late evening).
 */
export const ownBusesLeave = (p: ShapeProperties, period: TimePeriod, stopId: string): boolean =>
  period !== 'all' && period !== 'overnight' && leavingValuesAt(p, stopId, period) != null && (p.stopOwnDepartures?.[stopId]?.[period] ?? 0) > 0;
