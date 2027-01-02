import { metresBetween } from '../../shared/geoDistance';
import { periodBitsFor, type NearStop } from './nearbyRoutesRule';

/**
 * The stop card's "Nearby routes" candidates (CIV-1345): for each route at a stop within `maxMeters` of the clicked
 * point, its closest such stop. The card's own stops and routes are skipped (CIV-1305's card siblings, not the whole
 * hub), so a route that only uses the stop across the road is listed, and a route that serves this stop is never
 * "nearby", even in a period it has no service here (#1117). `stopsThen` reads a stop's mark for the route: a stop the route doesn't use in the
 * part of the day picked isn't one of its stops here (CIV-7880).
 */
export function nearbyRouteClosestStops(
  features: readonly GeoJSON.Feature[],
  lat: number,
  lon: number,
  ownStopIds: ReadonlySet<string> | undefined,
  ownRouteIds: ReadonlySet<string> | undefined,
  maxMeters: number,
  stopsThen: (mark: number | undefined) => boolean,
): Map<string, { stopName: string; dist: number; stops: NearStop[] }> {
  const closest: ReturnType<typeof nearbyRouteClosestStops> = new Map();
  for (const f of features) {
    if (f.geometry?.type !== 'Point') continue;
    const p = f.properties as { stopId?: string; stopName?: string; routeIds?: string[]; routePeriodBits?: unknown } | null;
    if (!p?.stopId || !p.routeIds?.length || ownStopIds?.has(p.stopId)) continue;
    const [flon, flat] = (f.geometry as GeoJSON.Point).coordinates;
    const d = metresBetween({ lat, lon }, { lat: flat, lon: flon });
    if (d > maxMeters) continue;
    for (const rid of p.routeIds) {
      const periodBits = periodBitsFor(p, rid);
      if (ownRouteIds?.has(rid) || !stopsThen(periodBits)) continue;
      const existing = closest.get(rid);
      const stops = [...(existing?.stops ?? []), { stopId: p.stopId, routeId: rid, distanceMeters: d, periodBits }];
      closest.set(rid, !existing || d < existing.dist ? { stopName: p.stopName ?? '', dist: d, stops } : { ...existing, stops });
    }
  }
  return closest;
}
