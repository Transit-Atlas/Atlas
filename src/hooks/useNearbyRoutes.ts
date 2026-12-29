import { useMemo } from 'react';
import { routeKey } from './useIntervalStats';
import type { ShapeProperties, DayType, TimePeriod } from './useIntervalStats';
import { routeReading } from '../../shared/routeReading';
import { routeLabels } from '../../shared/format';
import { metresBetween, withinMetres } from '../../shared/geoDistance';
import { NEARBY_SEARCH_METERS } from '../../shared/rules/limits';
import { routeStopsHereThen } from '../../shared/stopRoutePeriods';
import { nearbyRouteGroupId } from '../utils/nearbyRouteGroups';
import { mergeNearbyRouteReading, sortNearbyRoutes, type NearbyRouteReading } from '../utils/nearbyRouteMerge';
import { applyNearbyRoutesRule, nearbyReading, periodBitsFor } from '../utils/nearbyRoutesRule';
import type { NearStop } from '../utils/nearbyRoutesRule';
import { nearbyCardGivesWait } from '../utils/nearbyStopCardWait';


export interface NearbyRoute extends NearbyRouteReading {
  rKey: string;
  routeShortName: string;
  /** Public short name; null when the feed only provides an internal route ID. */
  displayShortName: string | null;
  routeLongName: string | null;
  agencyName: string;
  agencySlug: string;
  tier: string | null;
  nearestStopName: string;
  distanceMeters: number;
}

export function useNearbyRoutes(
  userLocation: { lat: number; lon: number } | null,
  layers: Record<string, GeoJSON.FeatureCollection>,
  currentDay: DayType,
  period: TimePeriod,
): NearbyRoute[] {
  return useMemo(() => {
    if (!userLocation) return [];
    const { lat, lon } = userLocation;

    // Collect stops within radius across all agencies
    type NearbyStop = {
      slug: string;
      stopId: string;
      stopName: string;
      routeIds: string[];
      routePeriodBits?: unknown;
      distanceMeters: number;
    };
    const nearbyStops: NearbyStop[] = [];

    for (const [slug, fc] of Object.entries(layers)) {
      for (const f of fc.features) {
        if (f.geometry.type !== 'Point') continue;
        const [flon, flat] = (f.geometry as GeoJSON.Point).coordinates;
        if (!withinMetres({ lat: flat, lon: flon }, { lat, lon }, NEARBY_SEARCH_METERS)) continue;
        const d = metresBetween({ lat, lon }, { lat: flat, lon: flon });
        const p = f.properties as unknown as ShapeProperties;
        if (!p.stopId || !(p as any).routeIds?.length) continue;
        nearbyStops.push({
          slug,
          stopId: p.stopId,
          stopName: p.stopName ?? '',
          routeIds: (p as any).routeIds as string[],
          routePeriodBits: (p as any).routePeriodBits,
          distanceMeters: d,
        });
      }
    }

    if (nearbyStops.length === 0) return [];

    nearbyStops.sort((a, b) => a.distanceMeters - b.distanceMeters);

    // One row per route as the map keys it (agency + route_id), every active direction/branch included so the summary
    // matches the route card's best display metric. Routes sharing a number stay apart (#2075); a route split into one
    // route_id per direction stays one row (nearbyRouteGroupId).
    const routeMap = new Map<string, NearbyRoute>();
    const stopsByRoute = new Map<string, NearStop[]>();
    const idsByNumber = new Map<string, Map<string, Set<string>>>();
    const sameNumberIds = (slug: string, shortName: string): Set<string> => {
      let bySlug = idsByNumber.get(slug);
      if (!bySlug) {
        bySlug = new Map();
        for (const f of layers[slug]?.features ?? []) {
          const p = f.properties as unknown as ShapeProperties;
          if ((p as any).stopId != null || !p.routeId) continue;
          const n = p.routeShortName || p.routeId;
          (bySlug.get(n) ?? bySlug.set(n, new Set()).get(n)!).add(p.routeId);
        }
        idsByNumber.set(slug, bySlug);
      }
      return bySlug.get(shortName) ?? new Set();
    };

    for (const stop of nearbyStops) {
      // CIV-7880: only the routes that stop here in the part of the day picked, so each one names the nearest stop it uses then.
      const routeIds = new Set(stop.routeIds.filter(id => routeStopsHereThen(periodBitsFor(stop, id), currentDay, period)));
      const { slug } = stop;

      for (const f of layers[slug]?.features ?? []) {
        // Route vs stop by properties, not geometry: routes with no map shape are Points too.
        const p = f.properties as unknown as ShapeProperties;
        if ((p as any).stopId != null) continue;
        if (!p.routeId || !routeIds.has(p.routeId)) continue;
        if (p.day !== undefined && p.day !== currentDay) continue;

        const shortName = p.routeShortName || p.routeId;
        const mapKey = `${slug}::${shortName}::${nearbyRouteGroupId(p.routeId, sameNumberIds(slug, shortName))}`;
        const rk = routeKey({ ...p, agencySlug: slug } as any);
        const routeFeatures = (layers[slug]?.features ?? [])
          .filter(candidate => {
            const candidateProps = candidate.properties as unknown as ShapeProperties;
            return (candidateProps as any).stopId == null &&
              candidateProps.routeId === p.routeId &&
              (candidateProps.day === undefined || candidateProps.day === currentDay);
          })
          .map(candidate => candidate.properties as unknown as ShapeProperties);
        const near: NearStop = { stopId: stop.stopId, routeId: p.routeId, distanceMeters: stop.distanceMeters, periodBits: periodBitsFor(stop, p.routeId) };
        (stopsByRoute.get(mapKey) ?? stopsByRoute.set(mapKey, []).get(mapKey)!).push(near);
        const reading = nearbyReading(routeReading(routeFeatures, period).list, routeFeatures, [near], currentDay, period);
        const { headway, limited, sharedHeadway, wideRange, noRegular, edgeText, estimated, colorHeadway, tripsOnly } = reading;

        if (!routeMap.has(mapKey)) {
          const label = routeLabels({ shortName: p.routeShortName, longName: p.routeLongName as string | null, routeType: p.routeType, agencySlug: slug, agencyName: p.agencyName });
          routeMap.set(mapKey, {
            rKey: rk,
            routeShortName: shortName,
            // The same cleaned names as every other list: bold part, then the lighter name; a lone name is shown as the bold part.
            displayShortName: label.secondary ? label.primary : null,
            routeLongName: label.secondary ?? (label.primary || null),
            agencyName: p.agencyName || slug,
            agencySlug: slug,
            headway,
            limited,
            noRegular,
            tripsOnly,
            sharedHeadway,
            ...(wideRange ? { wideRange } : {}),
            edgeText,
            ...(estimated ? { estimated } : {}),
            colorHeadway,
            tier: (p.tier as string | null) ?? null,
            nearestStopName: stop.stopName,
            distanceMeters: stop.distanceMeters,
          });
        } else {
          routeMap.set(mapKey, mergeNearbyRouteReading(routeMap.get(mapKey)!, reading, stop));
        }
      }
    }

    // CIV-3356 (Ryan picked 1, 2026-12-03): Near you follows the stop card's Nearby routes rule, from its one source
    // (applyNearbyRoutesRule: within NEARBY_ROUTES_METERS, running in the period picked, at most NEARBY_ROUTES_MAX).
    // Its order too (most frequent first), as the stop card lists them.
    const sorted = sortNearbyRoutes(Array.from(routeMap.values())), keyOf = new Map(Array.from(routeMap, ([key, route]) => [route, key]));
    return applyNearbyRoutesRule(sorted.map(r => ({ ...r, routeLongName: r.routeLongName ?? '', ref: r })),
      ({ ref }) => nearbyCardGivesWait(ref.agencySlug, layers[ref.agencySlug]?.features ?? [], stopsByRoute.get(keyOf.get(ref)!) ?? [], currentDay, period)).map(e => e.ref);
  }, [userLocation, layers, currentDay, period]);
}
