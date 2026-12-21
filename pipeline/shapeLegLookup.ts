/**
 * The feature dedupe's stop-order lookups (CIV-4275, moved out of featureDedupe.ts with no change to any value): a
 * no-shape route's stop order, each shape's representative stop sequence, and the CIV-1723 leg tests that tell two
 * legs of one route apart. Built once per feed from its trips, stop times and stops.
 */
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';
import { representativeStopSequence } from './terminalReadings.js';
import type { AnalysisResult, GtfsData } from '../types/gtfs.js';

export function createShapeLegLookup(
  trips: GtfsData['trips'] | undefined,
  stopTimesByTripId: ReadonlyMap<string, GtfsData['stopTimes']>,
  stopsById: Map<string, { lat: number; lon: number }>,
  routeById: Map<string, NonNullable<GtfsData['routes']>[number]>,
) {
  const tripsByRouteDir = new Map<string, NonNullable<GtfsData['trips']>>();
  for (const trip of trips ?? []) {
    const key = `${trip.route_id}::${String(trip.direction_id ?? '0')}`;
    const list = tripsByRouteDir.get(key) ?? [];
    list.push(trip);
    tripsByRouteDir.set(key, list);
  }
  const tripsOf = (routeId: string, dir: string | number) => tripsByRouteDir.get(`${routeId}::${String(dir)}`) ?? [];

  // Routes whose feed has no usable shape are published as a Point with noRouteShape. Their stop
  // order comes from one representative trip's stop_sequence (the matching trip that serves the
  // most stops), not from the order stops happen to appear in stop_times.txt.
  const maplessStopSequenceForResult = (result: AnalysisResult): string[] => {
    const serviceIds = new Set(result.serviceIds ?? []);
    const route = routeById.get(result.route);
    const shortName = route?.route_short_name ?? result.route;
    const longName = route?.route_long_name?.trim() ?? null;
    const wantedHeadsign = result.headsign ? resolveDisplayHeadsign(result.headsign, shortName, longName) : null;
    const candidates = tripsOf(result.route, result.dir).filter(candidate => {
      if (serviceIds.size > 0 && !serviceIds.has(candidate.service_id)) return false;
      if (wantedHeadsign == null) return true;
      const rawHeadsign = candidate.trip_headsign?.trim() || null;
      return resolveDisplayHeadsign(rawHeadsign, shortName, longName) === wantedHeadsign;
    });
    return representativeStopSequence(candidates, stopTimesByTripId, stopId => stopsById.has(stopId));
  };

  const shapeStopSequence = new Map<string, string[]>();
  const stopSequenceOfShape = (routeId: string, dir: string | number, shapeId: string): string[] => {
    const cacheKey = `${routeId}::${dir}::${shapeId}`;
    let hit = shapeStopSequence.get(cacheKey);
    if (!hit) {
      const shapeTrips = tripsOf(routeId, dir).filter(trip => trip.shape_id === shapeId);
      hit = representativeStopSequence(shapeTrips, stopTimesByTripId, stopId => stopsById.has(stopId));
      shapeStopSequence.set(cacheKey, hit);
    }
    return hit;
  };
  /** The route's other shapes that way: every shape id of its trips, less the excluded ones. */
  const otherShapeIds = (routeId: string, dir: string | number, exclude: string[]): Set<string> =>
    new Set(tripsOf(routeId, dir).map(trip => trip.shape_id).filter((id): id is string => !!id && !exclude.includes(id)));

  /** CIV-1723: every stop of the leg is on another shape of the route in that direction. */
  const legRunsOnOtherPatterns = (routeId: string, dir: string | number, legShapeId: string, exclude: string[]): boolean => {
    const leg = stopSequenceOfShape(routeId, dir, legShapeId);
    if (leg.length === 0) return false;
    const others = new Set<string>();
    for (const id of otherShapeIds(routeId, dir, exclude)) for (const stopId of stopSequenceOfShape(routeId, dir, id)) others.add(stopId);
    return leg.every(stopId => others.has(stopId));
  };
  /**
   * CIV-1723: no other shape of the route that way ends at the leg's last stop, so a row read there
   * does not read another pattern's arrivals as its own (TTC 63B at St Clair). South Bend 7's legs
   * all end at MTC, and an evening-only row read there showed the other patterns' daytime "every 60".
   */
  const endsOnOwnStop = (routeId: string, dir: string | number, legShapeId: string, exclude: string[]): boolean => {
    const leg = stopSequenceOfShape(routeId, dir, legShapeId);
    const end = leg[leg.length - 1];
    if (end == null) return false;
    for (const id of otherShapeIds(routeId, dir, exclude)) if (stopSequenceOfShape(routeId, dir, id).at(-1) === end) return false;
    return true;
  };
  /**
   * CIV-1723: a shape whose trips end where they start is a loop, never where the route goes on to
   * (Cascades East 20: Indian Head back to Indian Head; its stop sequence drops the repeated stop).
   */
  const shapeIsLoop = (routeId: string, dir: string | number, legShapeId: string): boolean =>
    tripsOf(routeId, dir).some(trip => {
      if (trip.shape_id !== legShapeId) return false;
      const times = [...(stopTimesByTripId.get(trip.trip_id) ?? [])].sort((x, y) => Number(x.stop_sequence) - Number(y.stop_sequence));
      return times.length > 1 && times[0].stop_id === times[times.length - 1].stop_id;
    });

  return { maplessStopSequenceForResult, stopSequenceOfShape, legRunsOnOtherPatterns, endsOnOwnStop, shapeIsLoop };
}
