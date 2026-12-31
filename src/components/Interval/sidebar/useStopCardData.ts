import { useEffect, useMemo, useState } from 'react';
import type { ShapeProperties, TimePeriod, DayType } from '../../../hooks/useIntervalStats';
import type { Agency } from '../../../App';
import { agencyNames } from '../../../../shared/agencyName';
import { routeReading } from '../../../../shared/routeReading';
import { nearbyRouteClosestStops } from '../../../utils/nearbyRouteClosestStops';
import { applyNearbyRoutesRule, nearbyReading, type NearStop } from '../../../utils/nearbyRoutesRule';
import { nearbyCardGivesWait } from '../../../utils/nearbyStopCardWait';
import { NEARBY_ROUTES_METERS } from '../../../../shared/connections';
import { routeStopsHereThen } from '../../../../shared/stopRoutePeriods';
import { FEATURES } from '../../../../shared/config';
import { openStop, stopCardReader, type StopCard } from '../../../../shared/stopCard';
import { stopCardAgencies } from '../../../../shared/stopCardAgencies';
import { buildRouteFacts, type RouteLabel } from '../../../../shared/routeFacts';
import type { AgencyStopEdges } from '../../../../shared/stopEdges';
import { fetchAgencyStopEdges } from '../../../lib/agencyGeo';
import type { NearbyConnection, StopRoute } from '../panels/StopCard';
import { stopAgencyInForce } from '../panels/stopAgencyInForce';

const NO_CARD: StopCard = { routes: [], noPickups: false, estimatedAgencies: new Set() };

/** The picked stop's card data: the stop with its hub siblings, its route rows, agency filter list and nearby connections. */
export function useStopCardData({ layers, selectedStop, currentDay, period, agencies, stopAgencyFilter }: {
  layers: Record<string, GeoJSON.FeatureCollection>;
  selectedStop: string | null;
  currentDay: DayType;
  period: TimePeriod;
  agencies: Agency[];
  stopAgencyFilter: string | null;
}) {
  const currentStop = useMemo(() => (selectedStop ? openStop(layers, selectedStop) : null), [selectedStop, layers]);

  // CIV-4437: each row's own first / last / count at the card's stops, from the agency's stop-edges file, fetched only when a
  // card opens (once per agency). The card shows at once with the rows' own times and words them from the file as it arrives;
  // a missing file or a failed fetch leaves those times. Asked for once per card, so a failed one is tried again when another card opens.
  const [stopEdges, setStopEdges] = useState<Record<string, AgencyStopEdges | null>>({});
  const edgeAgencies = currentStop ? Object.keys(currentStop.cardSiblingIdsByAgency).map(slug => ((agencies.find(a => a.slug === slug) as { previewOnly?: boolean } | undefined)?.previewOnly ? `${slug}:preview` : slug)).join('|') : '';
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
  // The card's routes and rows come from the one place that opens a stop card (shared/stopCard.ts, CIV-7684), which the dry-run compare calls too.
  const readCard = useMemo(() => (currentStop ? stopCardReader(layers, currentStop, stopEdges) : null), [currentStop, layers, stopEdges]);
  const { routes: stopRoutes, noPickups, estimatedAgencies } = useMemo(() => readCard?.(currentDay, period) ?? NO_CARD, [readCard, currentDay, period]);

  const stopAgencies = useMemo(() => stopCardAgencies(stopRoutes, selectedStop, agencies), [stopRoutes, selectedStop, agencies]);

  // CIV-7377: the pills and the rows both read this, not the pick itself.
  const agencyInForce = useMemo(() => stopAgencyInForce(stopAgencyFilter, stopRoutes, currentStop?.stopName), [stopAgencyFilter, stopRoutes, currentStop]);
  const filteredStopRoutes = useMemo(() =>
    agencyInForce ? stopRoutes.filter(r => r.agencyName === agencyInForce) : stopRoutes,
  [stopRoutes, agencyInForce]);

  const nearbyConnections = useMemo(() => {
    // CIV-3338: local only for now (FEATURES.nearbyRoutes); the stop card hides the section when this is empty.
    if (!FEATURES.nearbyRoutes || !currentStop) return [];
    const { lat, lon } = currentStop;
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
