import { stopRoutePeriodBitsForSpan } from '../shared/stopRoutePeriods.js';
import type { DayType } from '../shared/dayTypes.js';
import type { TripVisit } from './tripSets.js';

type Visit = TripVisit & { seq: number };

/**
 * CIV-5670 (Ryan picked 1: "1 and next"): for each stop, the destinations each route's trips leave it for, with the
 * periods they leave in, so a stop card row with no number ("Irregular") can say where its trips go from this stop.
 * Keyed by the route's stop-group name (the row's short name), then the row's headsign (the same one the route rows and
 * stopDeparturesToward read). Bits are shared/stopRoutePeriods.ts's (day * 6 + period), from the same visits as the
 * stop's departures: boarding visits only (a chained trip's end and a trip's last stop are not departures), each trip's
 * first visit of the stop. A visit also counts at its parent station, as stopRoutePeriodBits does.
 */
export function buildStopHeadsignBits(
  stretchVisitsByGroup: ReadonlyMap<string, ReadonlyMap<string, readonly Visit[]>>,
  stretchTripHeadsign: ReadonlyMap<string, ReadonlyMap<string, string | null>>,
  childToParent: ReadonlyMap<string, string>,
): Map<string, Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, Map<string, number>>>();
  const mark = (stopId: string, route: string, headsign: string, bits: number) => {
    let byRoute = out.get(stopId);
    if (!byRoute) { byRoute = new Map(); out.set(stopId, byRoute); }
    let byHeadsign = byRoute.get(route);
    if (!byHeadsign) { byHeadsign = new Map(); byRoute.set(route, byHeadsign); }
    byHeadsign.set(headsign, (byHeadsign.get(headsign) ?? 0) | bits);
  };
  for (const [gKey, trips] of stretchVisitsByGroup) {
    // gKey is `${shortName}::${dirId}::${dayType}`; a short name may itself hold "::", so read the last two from the end.
    const parts = gKey.split('::');
    if (parts.length < 3) continue;
    const day = parts[parts.length - 1] as DayType;
    const route = parts.slice(0, -2).join('::');
    const heads = stretchTripHeadsign.get(gKey);
    for (const [tripKey, visits] of trips) {
      const headsign = heads?.get(tripKey);
      if (!headsign) continue;
      const seen = new Set<string>();
      for (const v of [...visits].sort((a, b) => a.seq - b.seq)) {
        if (seen.has(v.stopId)) continue;
        seen.add(v.stopId);
        if (v.counted === false || v.final === true) continue;
        const bits = stopRoutePeriodBitsForSpan(day, v.minutes, v.minutes);
        if (bits === 0) continue;
        mark(v.stopId, route, headsign, bits);
        const parentId = childToParent.get(v.stopId);
        if (parentId) mark(parentId, route, headsign, bits);
      }
    }
  }
  return out;
}

/** A stop's entry for its stop point: route, then headsign, then bits (plain objects, for JSON). */
export function stopHeadsignBitsOf(
  bits: ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<string, number>>>,
  stopId: string,
): Record<string, Record<string, number>> | undefined {
  const byRoute = bits.get(stopId);
  if (!byRoute?.size) return undefined;
  return Object.fromEntries([...byRoute].map(([route, hs]) => [route, Object.fromEntries(hs)]));
}
