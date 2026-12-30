import { useEffect, useMemo, useState } from 'react';
import { isKnownStation, lineLeavesFromTwoPlatforms, readsPartOfStation, sameStationStopIds, stopCardSiblings } from '../../../utils/stopStation';
import type { ShapeProperties, TimePeriod, DayType } from '../../../hooks/useIntervalStats';
import type { Agency } from '../../../App';
import { agencyNames } from '../../../../shared/agencyName';
import { routeReading } from '../../../../shared/routeReading';
import { collectStopHubSiblings, nearbyRouteClosestStops, stopHubCandidates } from '../../../utils/stopHub';
import { applyNearbyRoutesRule, nearbyReading, type NearStop } from '../../../utils/nearbyRoutesRule';
import { nearbyCardGivesWait } from '../../../utils/nearbyStopCardWait';
import { NEARBY_ROUTES_METERS } from '../../../../shared/connections';
import { routeStopsHereThen } from '../../../../shared/stopRoutePeriods';
import { FEATURES } from '../../../../shared/config';
import { stopCardAgencies } from '../../../../shared/stopCardAgencies';
import { buildStopRoutes, stopRoutePeriodBits } from '../../../../shared/stopRoutes';
import { busesComeAndNoneLeave } from '../../../../shared/leavingHours';
import { buildRouteFacts, type RouteLabel } from '../../../../shared/routeFacts';
import { attachStopEdges, stopTimesEstimated, type AgencyStopEdges } from '../../../../shared/stopEdges';
import { fetchAgencyStopEdges } from '../../../lib/agencyGeo';
import type { NearbyConnection, StopRoute } from '../panels/StopCard';
import { stopAgencyInForce } from '../panels/stopRouteListed';

/** The picked stop's card data: the stop with its hub siblings, its route rows, agency filter list and nearby connections. */
export function useStopCardData({ layers, selectedStop, currentDay, period, agencies, stopAgencyFilter }: {
  layers: Record<string, GeoJSON.FeatureCollection>;
  selectedStop: string | null;
  currentDay: DayType;
  period: TimePeriod;
  agencies: Agency[];
  stopAgencyFilter: string | null;
}) {
  const currentStop = useMemo(() => {
    if (!selectedStop) return null;
    const allFeatures = Object.entries(layers).flatMap(([slug, fc]) =>
      // The loader has already stamped the slug (useAgencyData), so a loaded feature is used as it is, never copied.
      fc.features.map(f => (f.properties?.agencySlug === slug ? f : { ...f, properties: { ...f.properties, agencySlug: slug } }))
    );
    const stop = allFeatures.find(f => {
      const p = f.properties as any;
      const compositeId = p.agencySlug && p.stopId ? `${p.agencySlug}::${p.stopId}` : p.stopId;
      return compositeId === selectedStop;
    });
    if (!stop || stop.geometry.type !== 'Point') return null;
    const props = stop.properties as any;

    const stopName = props.stopName;
    const slug = props.agencySlug;
    const [clickLon, clickLat] = stop.geometry.coordinates;

    let siblingIdsByAgency: Record<string, Set<string>> = {};
    let routesByAgency: Record<string, Set<string>> = {};

    if (props.hubId) {
      const siblingFeatures = allFeatures.filter(f => f.geometry.type === 'Point' && (f.properties as any).hubId === props.hubId);
      for (const f of siblingFeatures) {
        const p = f.properties as any;
        const sSlug = p.agencySlug;
        if (!sSlug || !p.stopId) continue;

        if (!siblingIdsByAgency[sSlug]) siblingIdsByAgency[sSlug] = new Set();
        siblingIdsByAgency[sSlug].add(p.stopId);

        if (!routesByAgency[sSlug]) routesByAgency[sSlug] = new Set();
        if (p.routeIds) {
          const rids = Array.isArray(p.routeIds)
            ? p.routeIds
            : (typeof p.routeIds === 'string' ? p.routeIds.split(',') : []);
          for (const rid of rids) {
            routesByAgency[sSlug].add(rid);
          }
        }
      }
    } else {
      const candidates = stopHubCandidates(allFeatures);

      const hub = collectStopHubSiblings(clickLat, clickLon, slug, stopName, candidates);
      siblingIdsByAgency = hub.siblingIdsByAgency;
      routesByAgency = hub.routesByAgency;
    }

    // CIV-1305: the card lists only what stops at the clicked stop or elsewhere in its station; the hub's other stops of
    // the same agency (the stop across the road) stay in the hub for the map and Nearby. Other agencies keep the hub's
    // grouping (GO and UP at TTC Union), since station ids don't cross feeds.
    const ownSiblings = allFeatures
      .filter(f => f.geometry.type === 'Point' && (f.properties as any).agencySlug === slug && siblingIdsByAgency[slug]?.has((f.properties as any).stopId))
      .map(f => f.properties as any);
    const parent = props.parentStation, together = !!parent && isKnownStation(allFeatures, slug, parent) && !lineLeavesFromTwoPlatforms(allFeatures, slug, parent);
    const toStation = (p: any) => ({ stopId: p.stopId, stopName: p.stopName, parentStation: p.parentStation, parentStationName: p.parentStationName, knownStation: together && p.parentStation === parent, routeIds: Array.isArray(p.routeIds) ? p.routeIds : [] });
    const { siblingIdsByAgency: cardSiblingIdsByAgency, routesByAgency: cardRoutesByAgency } = stopCardSiblings(
      slug, toStation(props), ownSiblings.map(toStation), siblingIdsByAgency, routesByAgency,
    );
    // CIV-7668: the stops the card reads without the station's other platforms joined to it (buildStopRoutes' guardBroughtRows).
    const alone = (p: any) => ({ ...toStation(p), knownStation: false });
    const clicked = { slug, stopId: props.stopId, ownIds: sameStationStopIds(alone(props), ownSiblings.map(alone)) };

    // CIV-1052: each route's periods at the stop and its station, so the card can tell a route with no trips here in the period (left off, CIV-1310) from one with trips but no number (#1278).
    const routePeriodBitsByAgency: Record<string, Map<string, Array<number | undefined>>> = {};
    const pointsByAgency = new Map<string, any[]>();
    for (const f of allFeatures) {
      const p = f.properties as any;
      if (f.geometry.type !== 'Point' || !p?.stopId || !p.agencySlug || !cardSiblingIdsByAgency[p.agencySlug]?.has(p.stopId)) continue;
      pointsByAgency.set(p.agencySlug, [...(pointsByAgency.get(p.agencySlug) ?? []), p]);
    }
    for (const [agencySlug, points] of pointsByAgency) routePeriodBitsByAgency[agencySlug] = stopRoutePeriodBits(points);

    // CIV-7668: an agency whose station has a stop this card doesn't read (platforms too far apart, as at Rideau) can't say what leaves there.
    const partOfStation = new Set([...pointsByAgency].filter(([agencySlug, points]) => readsPartOfStation(allFeatures, agencySlug, points)).map(([agencySlug]) => agencySlug));

    return {
      ...props,
      partOfStation,
      cardPoints: [...pointsByAgency.values()].flat(),
      siblingIdsByAgency,
      routesByAgency,
      cardSiblingIdsByAgency,
      cardRoutesByAgency,
      routePeriodBitsByAgency,
      clicked,
      lat: clickLat,
      lon: clickLon,
    };
  }, [selectedStop, layers]);

  // CIV-4437: each row's own first / last / count at the card's stops, from the agency's stop-edges file, fetched only when a
  // card opens (once per agency). The card shows at once with the rows' own times and words them from the file as it arrives;
  // a missing file or a failed fetch leaves those times. Asked for once per card, so a failed one is tried again when another card opens.
  const [stopEdges, setStopEdges] = useState<Record<string, AgencyStopEdges | null>>({});
  const edgeAgencies = currentStop ? Object.keys(currentStop.cardSiblingIdsByAgency || {}).map(slug => ((agencies.find(a => a.slug === slug) as { previewOnly?: boolean } | undefined)?.previewOnly ? `${slug}:preview` : slug)).join('|') : '';
  useEffect(() => {
    let live = true;
    for (const agency of edgeAgencies ? edgeAgencies.split('|') : []) {
      const [slug, preview] = agency.split(':');
      void fetchAgencyStopEdges({ slug, previewOnly: !!preview }).then(file => {
        if (live && file) setStopEdges(prev => (prev[slug] === file ? prev : { ...prev, [slug]: file }));
      });
    }
    return () => { live = false; };
  }, [edgeAgencies, selectedStop]);
  const cardLayers = useMemo(() => {
    if (!currentStop) return layers;
    const out = { ...layers };
    for (const [slug, ids] of Object.entries(currentStop.cardSiblingIdsByAgency as Record<string, Set<string>> || {})) {
      const fc = layers[slug];
      if (fc && stopEdges[slug]) out[slug] = { ...fc, features: attachStopEdges(fc.features, stopEdges[slug], ids) };
    }
    return out;
  }, [currentStop, layers, stopEdges]);

  // CIV-6221: the agencies whose times at this card's stops are all ones Atlas worked out (stopTimesEstimated, every stop the card reads).
  const estimatedAgencies = useMemo(() => {
    const out = new Set<string>();
    if (!currentStop) return out;
    for (const [slug, ids] of Object.entries(currentStop.cardSiblingIdsByAgency as Record<string, Set<string>> || {})) {
      if (ids.size > 0 && [...ids].every(id => stopTimesEstimated(stopEdges[slug], id))) out.add(slug);
    }
    return out;
  }, [currentStop, stopEdges]);

  // CIV-7449: the buses leaving the card's stops by hour, for a route with no figure here. Until an agency's file arrives, where it
  // can't be read or was built before them, and at a station read in part, the line keeps the route card's words.
  const leavingByAgency = useMemo(() => {
    const stations = new Map<string, string | undefined>((currentStop?.cardPoints ?? []).map((p: any) => [`${p.agencySlug}::${p.stopId}`, p.parentStation]));
    return Object.fromEntries(Object.keys(currentStop?.cardSiblingIdsByAgency || {}).map(slug => {
      const file = stopEdges[slug];
      const hours = currentStop?.partOfStation?.has(slug) ? undefined : file?.leaving;
      return [slug, { hours, stationOf: (stopId: string) => stations.get(`${slug}::${stopId}`) }];
    }));
  }, [currentStop, stopEdges]);

  // The stop card's routes and destination rows, built in one tested place (utils/stopRoutes.ts, CIV-997).
  const stopRoutes = useMemo(() => (currentStop
    ? buildStopRoutes({
      siblingIdsByAgency: currentStop.cardSiblingIdsByAgency || {},
      routesByAgency: currentStop.cardRoutesByAgency || {},
      routePeriodBitsByAgency: currentStop.routePeriodBitsByAgency,
      leavingByAgency,
      layers: cardLayers,
      day: currentDay,
      period,
      clicked: currentStop.clicked,
    })
    : []), [currentStop, cardLayers, leavingByAgency, currentDay, period]);

  // N150 (CIV-6785): a card left empty because buses come in the period and none leave says no route picks up here, never that none stop.
  const noPickups = useMemo(() => !!currentStop && stopRoutes.length === 0 && period !== 'all'
    && busesComeAndNoneLeave(currentStop.routePeriodBitsByAgency, leavingByAgency, currentStop.cardSiblingIdsByAgency || {}, currentDay as DayType, period),
  [currentStop, stopRoutes, leavingByAgency, currentDay, period]);

  const stopAgencies = useMemo(() => stopCardAgencies(stopRoutes, selectedStop, agencies), [stopRoutes, selectedStop, agencies]);

  // CIV-7377: the pills and the rows both read this, not the pick itself.
  const agencyInForce = useMemo(() => stopAgencyInForce(stopAgencyFilter, stopRoutes, currentStop?.stopName), [stopAgencyFilter, stopRoutes, currentStop]);
  const filteredStopRoutes = useMemo(() =>
    agencyInForce ? stopRoutes.filter(r => r.agencyName === agencyInForce) : stopRoutes,
  [stopRoutes, agencyInForce]);

  const nearbyConnections = useMemo(() => {
    // CIV-3338: local only for now (FEATURES.nearbyRoutes); the stop card hides the section when this is empty.
    if (!FEATURES.nearbyRoutes || !currentStop) return [];
    const { lat, lon } = currentStop as any;
    if (lat == null || lon == null) return [];

    type TransferEntry = {
      rKey: string;
      routeShortName: string;
      label: RouteLabel;
      routeLongName: string;
      agencyName: string;
      agencySlug: string;
      routeType?: number;
      headway: number | null;
      limited?: boolean;
      noRegular?: boolean;
      tripsOnly?: true;
      tripsText?: string;
      nearestStopName: string;
      distanceMeters: number;
    };

    const seen = new Map<string, TransferEntry>();
    const connectionRows = new Map<string, ShapeProperties[]>();
    const connectionStops = new Map<string, NearStop[]>();

    for (const [slug, fc] of Object.entries(layers)) {
      // Routes at stops within walking distance, other than the card's own stops and routes (CIV-1305, CIV-1345, #1117).
      const routeIdToClosest = nearbyRouteClosestStops(
        fc.features, lat, lon, currentStop.cardSiblingIdsByAgency?.[slug], currentStop.cardRoutesByAgency?.[slug], NEARBY_ROUTES_METERS,
        mark => routeStopsHereThen(mark, currentDay, period),
      );
      if (routeIdToClosest.size === 0) continue;

      for (const f of fc.features) {
        // Route vs stop by properties, not geometry: routes with no map shape are Points too.
        const p = f.properties as unknown as ShapeProperties;
        if ((p as any).stopId != null) continue;
        if (!p.routeId || !routeIdToClosest.has(p.routeId)) continue;
        if (p.day !== undefined && p.day !== currentDay) continue;

        const facts = buildRouteFacts(p, slug);
        const mapKey = facts.key;
        const closest = routeIdToClosest.get(p.routeId)!;
        connectionStops.set(mapKey, [...(connectionStops.get(mapKey) ?? []), ...closest.stops]);
        const existing = seen.get(mapKey);
        if (!existing) {
          seen.set(mapKey, {
            rKey: facts.key,
            routeShortName: facts.shortName,
            label: facts.label,
            routeLongName: facts.longName || '',
            agencyName: agencyNames(facts.agencyName).name,
            agencySlug: slug,
            routeType: facts.routeType,
            headway: null,
            nearestStopName: closest.stopName,
            distanceMeters: closest.dist,
          });
          connectionRows.set(mapKey, [p]);
        } else {
          connectionRows.get(mapKey)!.push(p);
          if (closest.dist < existing.distanceMeters) {
            existing.distanceMeters = closest.dist;
            existing.nearestStopName = closest.stopName;
          }
        }
      }
    }

    const departingKeys = new Set<string>();
    for (const route of stopRoutes) {
      for (const branch of route.branches) {
        departingKeys.add(branch.rKey);
      }
    }

    // The same reading the other route lists use (CIV-1447: the route card's own range), not the best branch.
    for (const [mapKey, rows] of connectionRows) {
      const display = nearbyReading(routeReading(rows, period).list, rows, connectionStops.get(mapKey)!, currentDay, period);
      Object.assign(seen.get(mapKey)!, { headway: display.headway, sharedHeadway: display.sharedHeadway, wideRange: display.wideRange, colorHeadway: display.colorHeadway, edgeText: display.edgeText, estimated: display.estimated, limited: display.limited, noRegular: display.noRegular, tripsOnly: display.tripsOnly, tripsText: display.tripsText });
    }

    // CIV-3338 (Ryan's pick "1"): within the shared nearby distance, running in the picked period, most frequent first.
    return applyNearbyRoutesRule(Array.from(seen.values()).filter(conn => !departingKeys.has(conn.rKey)),
      conn => nearbyCardGivesWait(conn.agencySlug, layers[conn.agencySlug]?.features ?? [], connectionStops.get(conn.rKey) ?? [], currentDay, period));
  }, [currentStop, layers, currentDay, period, stopRoutes]);

  return { currentStop, stopRoutes, noPickups, stopAgencies, stopAgencyFilter: agencyInForce, filteredStopRoutes, nearbyConnections, estimatedAgencies };
}

/**
 * The stop card's props drawn from this hook's data, one build for every page that shows the card (the main map and
 * Studio's Live, CIV-6285): its route rows, agencies, nearby routes, whose times Atlas worked out, and Live's link for the stop.
 */
export function stopCardDataProps(d: ReturnType<typeof useStopCardData>) {
  const s = d.currentStop;
  return {
    stopAgencies: d.stopAgencies,
    stopAgencyFilter: d.stopAgencyFilter,
    filteredStopRoutes: d.filteredStopRoutes as StopRoute[],
    stopRoutes: d.stopRoutes as StopRoute[],
    noPickups: d.noPickups,
    nearbyConnections: d.nearbyConnections as NearbyConnection[],
    estimatedAgencies: d.estimatedAgencies,
    liveStop: FEATURES.live && s?.agencySlug && s.stopId
      ? { slug: s.agencySlug as string, stopId: s.stopId as string, lat: s.lat as number, lon: s.lon as number }
      : null,
  };
}
