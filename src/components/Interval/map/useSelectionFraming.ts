import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Agency } from '../../../App';
import { routeKey } from '../../../hooks/useIntervalStats';
import { getAgencyBounds, type getRegionalView } from '../../../utils/regionView';
import { routeKeyForShortName, splitRouteKey } from '../../../../shared/routeKey';
import { fitTargetForPoints, routeFitTarget, routeLinesForFit } from '../../../utils/routeFitTarget';
import { lineCoordinates, type LonLat } from '../../../../shared/routeGeometry';
import { stopPlace } from '../../../../shared/stopPlace';
import { MAP_MOVE_MS, ROUTE_CARD_FRAME_ATTR, cardBesideMap, ensureRouteOnScreen, paddedCenter, routeFitStep, sameRouteKey, selectionFramePadding } from './routeFraming';
import { shouldApplyResetView } from './resetView';
import { moveMapView } from './mapView';

export interface SelectionFramingInput {
  agencies: Agency[];
  layers?: Record<string, GeoJSON.FeatureCollection>;
  selectedAgencySlug?: string | null;
  selectedRoute: string | null;
  selectedStop: string | null;
  initialOnDemandSlug: string | null;
  initialMapCenter?: { lat: number; lon: number; zoom: number };
  areaFocus?: { bbox: [number, number, number, number]; nonce: number } | null;
  resetViewKey?: number;
  regionalView: ReturnType<typeof getRegionalView>;
  /**
   * Padding for the route fit when the card over the map is not the regular route card (Live's card), or null while
   * that card is not in place yet: the fit then waits for it (CIV-1093).
   */
  framePadding?: ((map: maplibregl.Map) => maplibregl.PaddingOptions | null) | null;
  /** CIV-6108: Live's card over the map, for what it covers when a route opens. */
  frameCard?: { readonly current: Element | null } | null;
  /** A vehicle card is open over the selected route: the vehicle's frame wins, so the route fit stands down. */
  vehicleCardOpen?: boolean;
  /**
   * CIV-6092: the stop picked on a Live vehicle card (its composite id), when that pick is the current selection.
   * Only that pick leaves the map put when the stop is already in view; an ordinary pick flies as it always did.
   */
  stopFromVehicleCard?: string | null;
  /**
   * CIV-6108: the open route arrived from a link hand-off (Live's mapRouteKey form), or null. On a positioned
   * link it keeps the link's position even when it arrives after mount, once the main map's form has been cleared.
   */
  linkRouteKey?: string | null;
}

/** How often, and how many times, the route fit looks again for a card that is not in place yet. */
const CARD_WAIT_MS = 100;
const CARD_WAIT_TRIES = 20;

/** Camera moves for a selection: agency, `?ondemand=` link, area, Reset View, route and stop. */
export function useSelectionFraming(
  mapRef: React.RefObject<maplibregl.Map | null>,
  mapLoaded: boolean,
  {
    agencies, layers, selectedAgencySlug, selectedRoute, selectedStop, initialOnDemandSlug,
    initialMapCenter, areaFocus, resetViewKey, regionalView, framePadding, frameCard, vehicleCardOpen = false, linkRouteKey = null, stopFromVehicleCard = null,
  }: SelectionFramingInput,
) {
  const fittedRouteRef = useRef<string | null>(null);
  // CIV-6108: the route open on load when the opening link carries its own position (initialMapCenter, fixed at
  // load): that route keeps the link's position. Captured on the first run; undefined until then. The mount copy
  // survives the hand-off form change; both end only on a close (null route below).
  const linkRouteRef = useRef<string | null | undefined>(undefined);
  const mountLinkRouteRef = useRef<string | null>(null);
  // Re-runs the route fit while the card it frames against is not in place yet (framePadding gives null).
  const [cardWait, setCardWait] = useState(0);
  const cardWaitsRef = useRef(0);
  const cardWaitKeyRef = useRef<string | null>(null);

  // Fly to selected agency when chosen from lists/panels (e.g. Data list in InfoPanel). CIV-4911: once per pick; a later
  // change of the agency list or the map (a mode opening, a pan loading more agencies) never flies there again.
  // CIV-7554: the agency a link opened keeps the link's own position, as its route does (CIV-6108). With no position the
  // map starts at the agency, once loaded and without a flight: the map's first resize cut a flight short, and the page
  // stayed wherever it had started. Closing the agency ends both.
  const linkAgencyRef = useRef<string | null | undefined>(undefined);
  const flownAgencyRef = useRef<string | null>(null);
  useEffect(() => {
    if (linkAgencyRef.current === undefined) linkAgencyRef.current = selectedAgencySlug ?? null;
    const fromLink = !!selectedAgencySlug && linkAgencyRef.current === selectedAgencySlug;
    if (!fromLink) linkAgencyRef.current = null;
    const map = mapRef.current;
    if (!selectedAgencySlug) { flownAgencyRef.current = null; return; }
    if (!map || !mapLoaded || flownAgencyRef.current === selectedAgencySlug || (fromLink && initialMapCenter)) return;
    const agency = agencies.find(a => a.slug === selectedAgencySlug);
    if (agency?.center) {
      flownAgencyRef.current = selectedAgencySlug;
      const [lat, lon] = agency.center;
      const view = { center: [lon, lat] as [number, number], zoom: 12 };
      moveMapView(map, 'user-pick', fromLink ? { jump: view } : { fly: { ...view, duration: MAP_MOVE_MS } });
    }
  }, [selectedAgencySlug, agencies, mapLoaded, mapRef, initialMapCenter]);

  // A shared `?ondemand=<slug>` link without lat/lon opens on that service's zones and stops,
  // not wherever the viewer's saved view last was.
  const framedInitialOnDemand = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || framedInitialOnDemand.current || !initialOnDemandSlug || initialMapCenter) return;
    const service = agencies.find(a => a.slug === initialOnDemandSlug)?.onDemandServiceArea;
    if (!service) return;
    framedInitialOnDemand.current = true;
    const points: number[][] = [
      ...service.features.flatMap(feature => feature.geometry.type === 'Polygon'
        ? feature.geometry.coordinates.flat()
        : feature.geometry.coordinates.flat(2)),
      ...(service.stopFeatures ?? []).map(stop => stop.geometry.coordinates),
    ];
    if (points.length === 0) return;
    const lons = points.map(point => point[0]);
    const lats = points.map(point => point[1]);
    moveMapView(map, 'user-pick', { fit: [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], options: { padding: 64, maxZoom: 13, duration: 0 } });
  }, [initialOnDemandSlug, initialMapCenter, agencies, mapLoaded, mapRef]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !areaFocus) return;
    const [s, w, n, e] = areaFocus.bbox;
    moveMapView(map, 'user-pick', { fit: [[w, s], [e, n]], options: { padding: 48, maxZoom: 12, duration: MAP_MOVE_MS } });
  }, [areaFocus, mapLoaded, mapRef]);

  // Handle Reset View: only a press of the reset control refits (CIV-213), never the initial load.
  const appliedResetViewKey = useRef<number | undefined>(undefined);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !shouldApplyResetView(resetViewKey, appliedResetViewKey.current)) return;
    appliedResetViewKey.current = resetViewKey;
    const bounds = getAgencyBounds(agencies);
    if (bounds) {
      moveMapView(map, 'user-reset', { fit: [[bounds[0][1], bounds[0][0]], [bounds[1][1], bounds[1][0]]], options: { padding: 64, maxZoom: 10 } });
    } else {
      moveMapView(map, 'user-reset', { fly: { center: [regionalView.center[1], regionalView.center[0]], zoom: regionalView.zoom } });
    }
  }, [resetViewKey, mapLoaded, agencies, regionalView, mapRef]);

  // Handle route zooming
  useEffect(() => {
    if (linkRouteRef.current === undefined) {
      linkRouteRef.current = initialMapCenter ? selectedRoute : null;
      mountLinkRouteRef.current = linkRouteRef.current;
    }
    const map = mapRef.current;
    if (!map || !mapLoaded) return;
    if (!selectedRoute) {
      fittedRouteRef.current = null;
      // CIV-6108: closing a route never moves the map, and ends the link-position keeping for good. (The Live
      // hand-off keeps a route present throughout, so a null here is a close, not the hand-off gap.)
      linkRouteRef.current = null;
      mountLinkRouteRef.current = null;
      cardWaitsRef.current = 0;
      return;
    }
    // Direction hover changes filtered layer data, but it is not a new route
    // selection. Do not refit the map on every hover-driven layer update.
    // A route the main map hands to Live keeps its key but gains Live's card padding: on wide screens, refit it
    // once for that card, or the fit made for the regular card leaves the route under Live's wider card. Phones
    // keep the first fit: it already clears the bottom sheet, and Live's sheet isn't open yet at the hand-off.
    const fitKey = `${selectedRoute}|${framePadding && cardBesideMap(map) ? 'card' : 'map'}`;
    // A new route gets the whole wait for the card, whatever an earlier one used.
    if (cardWaitKeyRef.current !== fitKey) {
      cardWaitKeyRef.current = fitKey;
      cardWaitsRef.current = 0;
    }
    const step = routeFitStep(fitKey, fittedRouteRef.current, vehicleCardOpen);
    if (step === 'skip') return;
    if (step === 'hold') {
      fittedRouteRef.current = fitKey;
      return;
    }
    // agencySlug is added to features only in build-pmtiles, not the raw R2 GeoJSON,
    // so match by slug (from selectedRoute key) + routeId separately.
    const { agencySlug: routeSlug, routeId, routeBranch } = splitRouteKey(selectedRoute);
    const fc = layers?.[routeSlug];
    // CIV-6108: a positioned link's opened route keeps the link's position: counted as fitted, never moved. The
    // hand-off form counts too: Live's arrival (linkRouteKey) naming the route the link opened with (mount copy).
    // A Live link's mount key names the route by short name while the selection uses route_id (Burlington 1 is
    // route 391): the mount key normalized through the agency's features meets the selection where the raw keys
    // cannot. Every form that names the same route counts; none replaces another.
    const mountRoute = mountLinkRouteRef.current;
    let normalizedMount: string | null = null;
    if (mountRoute && fc) {
      const mountParts = splitRouteKey(mountRoute);
      if (mountParts.agencySlug === routeSlug) normalizedMount = routeKeyForShortName(routeSlug, fc.features, mountParts.routeId);
    }
    const fromLinkHandoff = !!((linkRouteKey && mountRoute && sameRouteKey(linkRouteKey, mountRoute) && sameRouteKey(linkRouteKey, selectedRoute))
      || (mountRoute && sameRouteKey(mountRoute, selectedRoute))
      || (normalizedMount && sameRouteKey(normalizedMount, selectedRoute)));
    if (initialMapCenter && (linkRouteRef.current === selectedRoute || fromLinkHandoff)) {
      fittedRouteRef.current = fitKey;
      return;
    }

    // Compute full-route bounds from GeoJSON layer data.
    const matchesRoute = (properties: Record<string, unknown>) =>
      properties.routeId === routeId && (!routeBranch || properties.routeBranch === routeBranch);
    // routeLinesForFit handles routes with no drawn line (noRouteShape Point features):
    // they zoom to their stops, or to the route's point, instead of throwing.
    let lines: LonLat[][] = fc ? routeLinesForFit(fc.features, matchesRoute) : [];
    let target = fc ? routeFitTarget(fc.features, matchesRoute) : null;

    if (!target && map.getLayer('routes-layer')) {
      const rendered = map.queryRenderedFeatures(undefined, { layers: ['routes-layer'] })
        .filter((f: maplibregl.MapGeoJSONFeature) => routeKey(f.properties as any) === selectedRoute);
      lines = rendered.map(f => lineCoordinates(f.geometry)).filter(l => l.length);
      target = fitTargetForPoints(lines.flat());
    }

    // Keeps the line clear of the route card: beside it, or above the phone bottom sheet (routeFraming). A card not in
    // place yet is waited for, up to about two seconds; after that the phone sheet's usual padding stands in. On wide
    // screens the main map's own card is measured too: a link that opens on a route fits before its card shows (#1516).
    let padding: maplibregl.PaddingOptions | null;
    if (framePadding) padding = framePadding(map);
    else {
      const card = document.querySelector(`[${ROUTE_CARD_FRAME_ATTR}]`);
      padding = !card && cardBesideMap(map) ? null : selectionFramePadding(map, undefined, card);
    }
    if (!padding && cardWaitsRef.current < CARD_WAIT_TRIES) {
      cardWaitsRef.current += 1;
      const timer = setTimeout(() => setCardWait(n => n + 1), CARD_WAIT_MS);
      return () => clearTimeout(timer);
    }
    cardWaitsRef.current = 0;
    padding ??= selectionFramePadding(map, true);
    // CIV-6108: on Live (Live's card framing, framePadding set), opening a route moves the map only when the
    // route is not already on screen, by the shared rule Studio's Live uses too; the main map keeps its fit.
    // A vehicle card open already held above, so opening a vehicle keeps its own frame.
    if (framePadding && lines.length) {
      ensureRouteOnScreen(map, 'user-pick', lines, { maxZoom: 14, padding, card: frameCard?.current?.getBoundingClientRect() });
      fittedRouteRef.current = fitKey;
    } else if (target?.kind === 'bounds') {
      moveMapView(map, 'user-pick', { fit: target.bounds, options: { padding, maxZoom: 14 } });
      fittedRouteRef.current = fitKey;
    } else if (target?.kind === 'point') {
      const zoom = Math.max(map.getZoom(), 14);
      // Live's card (framePadding): the padding goes into the centre so the camera doesn't keep it for later fits
      // (routeFraming). The main map keeps its own fly until that change is reviewed for it.
      moveMapView(map, 'user-pick', { fly: framePadding
        ? { center: paddedCenter(target.center, zoom, padding), zoom, duration: MAP_MOVE_MS }
        : { center: target.center, zoom, padding, duration: MAP_MOVE_MS } });
      fittedRouteRef.current = fitKey;
    }
  }, [selectedRoute, mapLoaded, layers, framePadding, frameCard, vehicleCardOpen, cardWait, mapRef, initialMapCenter, linkRouteKey]);

  // Fly to selected stop when chosen. A stop a vehicle card picked needs no move when it is already in view; every
  // other pick flies as it always did. CIV-4911: once per pick; new layers (a pan, a mode opening) never fly back to it.
  const flownStopRef = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!selectedStop) { flownStopRef.current = null; return; }
    if (!map || !mapLoaded || flownStopRef.current === selectedStop) return;

    const [stopSlug, stopId] = selectedStop.split('::');
    const fc = layers?.[stopSlug];
    if (fc) {
      const stopFeature = fc.features.find(
        f => f.geometry.type === 'Point' && (f.properties as any)?.stopId === stopId
      );
      if (stopFeature && stopFeature.geometry.type === 'Point') {
        const [lon, lat] = stopFeature.geometry.coordinates;
        if (!stopPlace({ lat, lon })) return; // CIV-7785: a stop with no location has nowhere to fly to
        flownStopRef.current = selectedStop;
        if (stopFromVehicleCard === selectedStop && map.getBounds().contains([lon, lat])) return;
        moveMapView(map, 'user-pick', { fly: {
          center: [lon, lat],
          zoom: 16,
          duration: MAP_MOVE_MS,
        } });
      }
    }
  }, [selectedStop, mapLoaded, layers, mapRef, stopFromVehicleCard]);
}
