import { directionStretch } from './measuringStop.js';
import type { StopEdgesByPeriod } from './stopEdges.js';

/**
 * CIV-8236: a stop's rows without what the stop card alone reads, for the scheduled wait live gaps are judged against (stop_now, route_now).
 * The card gives a line's trips where its buses don't keep to its wait (a slow start they don't run, CIV-7605; 1 or 2 buses, CIV-7593; 3 buses, CIV-6924;
 * uneven buses, CIV-7566). A line with words takes no part in the direction's wait, so taking the words off let its own number in: TTC 72 at 4895,
 * Sunday AM peak, was judged against 9 where buses come every 30 until 7:40.
 */
export function liveWaitRows<F extends { properties: GeoJSON.GeoJsonProperties }>(features: readonly F[]): F[] {
  return features.map(f => {
    const { stopFewBuses: _few, stopUntimedBuses: _untimed, stopUneven: _uneven, stopThreeBusHours: _three, ...properties } = f.properties ?? {};
    const edges = properties.stopPeriodEdges as Record<string, StopEdgesByPeriod> | undefined;
    const shared = directionStretch<{ edge?: Record<string, { then?: number | null } | null> }>(properties)?.edge;
    return { ...f, properties: edges ? { ...properties, stopPeriodEdges: Object.fromEntries(Object.entries(edges).map(([id, entry]) => [id, withoutSlowStarts(entry, shared)])) } : properties };
  });
}

/**
 * One stop's entry with only the slowdowns its buses don't run (CIV-7588), not the slow starts: a row's own, and the Shared stretch line's. A Shared line
 * left out for a slow start takes the direction's rows with no bus here along, and the wait is then one row's own: Baltimore's Light RailLink at s7010,
 * Sunday midday, was judged against 30 where its trains come every 15.
 */
function withoutSlowStarts({ offPaceTrips: _own, sharedTrips: _shared, offPace, sharedOffPace, ...entry }: StopEdgesByPeriod, shared: Record<string, { then?: number | null } | null> | undefined): StopEdgesByPeriod {
  const slowdowns = Object.entries(offPace ?? {}).map(([period, marks]) => [period, marks.filter(m => m.then != null)] as const).filter(([, marks]) => marks.length > 0);
  const sharedSlowdowns = Object.entries(sharedOffPace ?? {}).filter(([period]) => shared?.[period]?.then != null);
  return {
    ...entry,
    ...(slowdowns.length > 0 ? { offPace: Object.fromEntries(slowdowns) } : {}),
    ...(sharedSlowdowns.length > 0 ? { sharedOffPace: Object.fromEntries(sharedSlowdowns) } : {}),
  };
}
