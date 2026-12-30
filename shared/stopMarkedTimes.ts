import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './config';
import { ownDeparturesInPeriod } from './ownDepartures';
import type { PeriodEdge } from './periodEdge';
import { noRowBusesLeave, ownTripsAtStop } from './stopOwnTripsRows';

/** What this reads of the card's routes (stopRoutes' RouteMap). */
type MarkedRoutes = ReadonlyMap<string, { branches: ReadonlyMap<string, { markedRow?: ShapeProperties; ownEdge?: PeriodEdge; stopId?: string; dirKey: string }> }>;

/** CIV-7590: whether any of a row's own buses leave one of these stops before the edge's first time or after its last; true where they can't be told. */
function leavesOutside(p: ShapeProperties, stopIds: Iterable<string>, period: PeriodKey, edge: PeriodEdge): boolean {
  // A row with no stops of its own in the data (NORTA 3's Saturday night trips, VIA 82's last bus) may call here: any trip of its in the period counts.
  if (p.stopOwnDepartures == null && !p.stopOrder?.length) return ownDeparturesInPeriod(p.departuresByHour ?? {}, period) > 0;
  return [...stopIds].some(id => {
    const span = p.stopPeriodEdges?.[id]?.[period];
    if (noRowBusesLeave(p, id) || (!span && !((ownTripsAtStop(p, id, period) ?? 0) > 0))) return false;
    if (!span) return true;
    // CIV-7591: [0, 0, 0] says none leave, not that one leaves at midnight.
    if (span[2] === 0) return false;
    return (edge.from != null && span[0] < edge.from) || (edge.until != null && span[1] > edge.until);
  });
}

/**
 * CIV-7590: a time taken from the measuring stop by the build's mark is left out where the card would then hide a bus: one of the row's own at another
 * stop of the card (CTtransit 255 to Seymour, weekday PM peak: "until 5:51 PM" with a 6:59 bus across the street), or one of the direction's that
 * no line on the card shows (NORTA 3 at 1817, Saturday evening: "until 8:57 PM" with buses at 9:31, 10:11 and 10:51 PM).
 */
export function dropMarkedTimes(routeMap: MarkedRoutes, directionFeaturesByKey: Map<string, ShapeProperties[]>, read: ReadonlySet<ShapeProperties>, siblingIdsByAgency: Record<string, Set<string>>, period: PeriodKey): void {
  for (const entry of routeMap.values()) {
    for (const b of entry.branches.values()) {
      const p = b.markedRow, edge = b.ownEdge;
      if (!p || !edge) continue;
      const stops = siblingIdsByAgency[b.dirKey.split('::')[0]] ?? new Set<string>();
      const others = [...stops].filter(id => id !== b.stopId && !p.stopPeriodEdges?.[id]?.same?.includes(period));
      const unlisted = (directionFeaturesByKey.get(b.dirKey) ?? []).filter(x => !read.has(x));
      if (leavesOutside(p, others, period, edge) || unlisted.some(x => leavesOutside(x, stops, period, edge))) delete b.ownEdge;
    }
  }
}
