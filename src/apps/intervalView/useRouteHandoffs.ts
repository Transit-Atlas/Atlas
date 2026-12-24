import React, { useState, useEffect, useMemo, useRef } from 'react';
import { routeKey, type ShapeProperties } from '../../hooks/useIntervalStats';
import type { DayType } from '../../hooks/useIntervalStats';
import type * as maplibregl from 'maplibre-gl';
import { splitRouteKey } from '../../../shared/routeKey';
import { liveHandoffSettled, mapFocusRoute } from '../../utils/routeFocus';
import { useLiveVehiclesMapOverlay } from '../../context/LiveVehiclesMapOverlay';
import { liveFollowsHere } from '../../lib/liveFollowsHere';
import { MAP_URL, urlParamUpdate } from '../../../shared/urlSchema';
import { syncUrlParams } from '../../../shared/syncUrlParams';
import { encodeRouteChooserParam, ROUTE_CHOOSER_PARAM } from '../../../shared/shareUrlState';
import { rowPassesNightGrade } from '../../../shared/nightService';
import { encodeStopBackTarget, STOP_BACK_PARAM, type StopBackTarget } from '../../utils/stopBack';
import { type ListOpenedRoute } from '../../utils/routeCardBack';
import { barDistancesFor, routeKeysForNames, tripConnectingRoutes, tripDirections, tripListTime, tripsForRoute, useConnectionData } from '../../utils/bustangConnections';
import { clockTime } from '../../../shared/timeText';
import type { IntervalProps, ConnectionsBarState } from './intervalProps';
import { PENDING_ROUTE_TIMEOUT_MS } from './intervalParts';

export function useConnectionsBar({ connectionsBar, selectedRoute, day, layers }: {
  connectionsBar: ConnectionsBarState | null;
  selectedRoute: string | null;
  day: DayType;
  layers: Record<string, GeoJSON.FeatureCollection>;
}) {
  // The connections bar (CIV-1353): the picked route's agency is the hub when its connection data is built, so any
  // agency works once built. The first trip is picked until another is chosen; the map shows the route and the routes
  // meeting that trip within the chosen wait and walk, on the chosen side.
  const connectionsHub = connectionsBar && selectedRoute ? splitRouteKey(selectedRoute).agencySlug : null;
  const connectionData = useConnectionData(connectionsHub);
  const connectionTrips = useMemo(() => (
    connectionData && selectedRoute && splitRouteKey(selectedRoute).agencySlug === connectionData.hub.slug
      ? tripsForRoute(connectionData, day, splitRouteKey(selectedRoute).routeId) : []
  ), [connectionData, selectedRoute, day]);
  const [connectionTripId, setConnectionTripId] = useState<string | null>(null);
  useEffect(() => { setConnectionTripId(null); }, [selectedRoute, day]);
  const connectionTrip = connectionTrips.find(t => t.id === connectionTripId) ?? connectionTrips[0] ?? null;
  const connectionDistances = useMemo(() => barDistancesFor(connectionData), [connectionData]);
  const focusRoutes = useMemo(() => {
    if (!connectionsBar || !connectionData || !connectionTrip || !selectedRoute) return null;
    const names = tripConnectingRoutes(connectionData, connectionTrip, connectionsBar.side, connectionsBar.distance, connectionsBar.wait);
    return [selectedRoute, ...routeKeysForNames(layers, names)];
  }, [connectionsBar, connectionData, connectionTrip, selectedRoute, layers]);
  const connectionsBarControls = useMemo(() => connectionsBar ? {
    ...connectionsBar,
    distances: connectionDistances,
    // Arriving lists each trip's arrival time at its last stop, leaving its departure from its first (CIV-1353, Ryan 2026-11-13, 11c).
    trips: connectionData ? tripDirections(connectionData, connectionTrips).map(([title, list]) => [title, list.map(t => ({ id: t.id, label: clockTime(tripListTime(t, connectionsBar.side)) }))] as [string, Array<{ id: string; label: string }>]) : [],
    tripId: connectionTrip?.id ?? null,
    setTripId: setConnectionTripId,
  } : null, [connectionsBar, connectionDistances, connectionData, connectionTrips, connectionTrip]);
  return { focusRoutes, connectionsBarControls };
}

export function usePendingRouteHandoffs({ layers, day, mapA, setSelectedRoute, setSelectedStop, setVehicleCardStop, setDisambiguationRoutes, setNightListRoute, pendingLiveRoute, onPendingLiveRouteHandled, pendingNightRoute, onPendingNightRouteHandled, pendingBustangRoute, onPendingBustangRouteHandled, pendingStop, onPendingStopHandled }: {
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: DayType;
  mapA: maplibregl.Map | null;
  setSelectedRoute: (route: string | null) => void;
  setSelectedStop: React.Dispatch<React.SetStateAction<string | null>>;
  /** CIV-6092: marks the pick as the vehicle card's, for the map's in-view framing (useSelectionFraming). */
  setVehicleCardStop: React.Dispatch<React.SetStateAction<string | null>>;
  setDisambiguationRoutes: React.Dispatch<React.SetStateAction<string[] | null>>;
  setNightListRoute: React.Dispatch<React.SetStateAction<ListOpenedRoute | null>>;
  pendingLiveRoute: IntervalProps['pendingLiveRoute'];
  onPendingLiveRouteHandled: IntervalProps['onPendingLiveRouteHandled'];
  pendingNightRoute: IntervalProps['pendingNightRoute'];
  onPendingNightRouteHandled: IntervalProps['onPendingNightRouteHandled'];
  pendingBustangRoute: IntervalProps['pendingBustangRoute'];
  onPendingBustangRouteHandled: IntervalProps['onPendingBustangRouteHandled'];
  pendingStop: IntervalProps['pendingStop'];
  onPendingStopHandled: IntervalProps['onPendingStopHandled'];
}) {
  // CIV-6092: Live's vehicle card stop, applied exactly as a map stop click applies its stop (useMapClick's stop branch:
  // route and chooser cleared, then the stop selected), so the card's stop opens through that one path.
  const prevPendingStop = useRef<typeof pendingStop>(null);
  useEffect(() => {
    if (!pendingStop) return;
    if (pendingStop === prevPendingStop.current) return;
    prevPendingStop.current = pendingStop;
    setSelectedRoute(null);
    setDisambiguationRoutes(null);
    setSelectedStop(pendingStop.compositeId);
    setVehicleCardStop(pendingStop.compositeId);
    onPendingStopHandled?.();
  }, [pendingStop, onPendingStopHandled, setSelectedRoute, setDisambiguationRoutes, setSelectedStop, setVehicleCardStop]);
  const prevPendingRoute = useRef<typeof pendingLiveRoute>(null);
  useEffect(() => {
    if (!pendingLiveRoute) return;
    const fc = layers[pendingLiveRoute.slug];
    if (!fc) return; // wait for agency layer to load (from bounds/viewport); do not consume pending yet
    if (pendingLiveRoute === prevPendingRoute.current) return;
    prevPendingRoute.current = pendingLiveRoute;
    let found = fc.features.find(f => {
      const p = f.properties as any;
      return p.routeShortName === pendingLiveRoute.routeShortName && p.day === day;
    }) ?? fc.features.find(f => (f.properties as any).routeShortName === pendingLiveRoute.routeShortName);
    if (found) {
      const p = found.properties as any;
      setSelectedRoute(routeKey({ ...p, agencySlug: p.agencySlug ?? p.agencyName ?? pendingLiveRoute.slug } as ShapeProperties));
    }
    onPendingLiveRouteHandled?.();
  }, [pendingLiveRoute, layers, day, onPendingLiveRouteHandled, setSelectedRoute]);

  // If the agency never loads, give up on the handoff instead of waiting forever.
  useEffect(() => {
    if (!pendingLiveRoute) return;
    const timer = setTimeout(() => onPendingLiveRouteHandled?.(), PENDING_ROUTE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingLiveRoute, onPendingLiveRouteHandled]);

  const prevPendingNightRoute = useRef<typeof pendingNightRoute>(null);
  useEffect(() => {
    if (!pendingNightRoute) return;
    const fc = layers[pendingNightRoute.slug];
    if (!fc) return;
    if (pendingNightRoute === prevPendingNightRoute.current) return;
    prevPendingNightRoute.current = pendingNightRoute;
    const found = fc.features.find(f => {
      const p = f.properties as any;
      return p.routeId === pendingNightRoute.routeId && rowPassesNightGrade(p, pendingNightRoute.frequency);
    });
    if (found) {
      const p = found.properties as any;
      const key = routeKey({ ...p, agencySlug: p.agencySlug ?? pendingNightRoute.slug } as ShapeProperties);
      setNightListRoute({ routeKey: key, camera: mapA ? { center: mapA.getCenter(), zoom: mapA.getZoom(), bearing: mapA.getBearing(), pitch: mapA.getPitch() } : null });
      setSelectedRoute(key);
    }
    onPendingNightRouteHandled?.();
  }, [pendingNightRoute, layers, onPendingNightRouteHandled, mapA, setNightListRoute, setSelectedRoute]);

  // A route opened from the Bustang list (CIV-101): the same handoff, and the same back link to the list.
  const prevPendingBustangRoute = useRef<typeof pendingBustangRoute>(null);
  useEffect(() => {
    if (!pendingBustangRoute) return;
    const fc = layers[pendingBustangRoute.slug];
    if (!fc) return;
    if (pendingBustangRoute === prevPendingBustangRoute.current) return;
    prevPendingBustangRoute.current = pendingBustangRoute;
    const found = fc.features.find(f => (f.properties as any).routeId === pendingBustangRoute.routeId && !(f.properties as any).stopId);
    if (found) {
      const p = found.properties as any;
      const key = routeKey({ ...p, agencySlug: p.agencySlug ?? pendingBustangRoute.slug } as ShapeProperties);
      setNightListRoute({ routeKey: key, camera: mapA ? { center: mapA.getCenter(), zoom: mapA.getZoom(), bearing: mapA.getBearing(), pitch: mapA.getPitch() } : null });
      setSelectedRoute(key);
    }
    onPendingBustangRouteHandled?.();
  }, [pendingBustangRoute, layers, onPendingBustangRouteHandled, mapA, setNightListRoute, setSelectedRoute]);
  useEffect(() => {
    if (!pendingBustangRoute) return;
    const timer = setTimeout(() => onPendingBustangRouteHandled?.(), PENDING_ROUTE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingBustangRoute, onPendingBustangRouteHandled]);

  useEffect(() => {
    if (!pendingNightRoute) return;
    const timer = setTimeout(() => onPendingNightRouteHandled?.(), PENDING_ROUTE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingNightRoute, onPendingNightRouteHandled]);
}

export function useLiveHandoff({ onLiveRouteSelected, selectedRoute, layers, setSelectedRoute }: {
  onLiveRouteSelected: IntervalProps['onLiveRouteSelected'];
  selectedRoute: string | null;
  layers: Record<string, GeoJSON.FeatureCollection>;
  setSelectedRoute: (route: string | null) => void;
}) {
  // Live mode: hand a live route to Live's card. Live then owns the route param, and its pick is the map's
  // selection (liveMapRoute below), so the map keeps the shared selected-route fade and framing.
  const { overlay: liveOverlay } = useLiveVehiclesMapOverlay();
  const liveOverlayRef = useRef(liveOverlay);
  liveOverlayRef.current = liveOverlay;
  // The handed route stays the map's selection until Live has taken it (liveHandoffSettled).
  const [liveHandoff, setLiveHandoff] = useState<{ route: string; liveRouteAtHandoff: string | null } | null>(null);
  const handedToLiveRef = useRef(false);
  useEffect(() => {
    if (!onLiveRouteSelected || !selectedRoute) return;
    const { agencySlug } = splitRouteKey(selectedRoute);
    const fc = layers[agencySlug];
    if (!fc) return;
    const feature = fc.features.find(f => routeKey(f.properties as ShapeProperties) === selectedRoute);
    const rsn = (feature?.properties as ShapeProperties | undefined)?.routeShortName;
    if (!rsn || !liveFollowsHere(agencySlug, rsn)) return;
    handedToLiveRef.current = true;
    setLiveHandoff({ route: selectedRoute, liveRouteAtHandoff: mapFocusRoute(liveOverlayRef.current?.focus) });
    onLiveRouteSelected(agencySlug, rsn);
    setSelectedRoute(null);
  }, [onLiveRouteSelected, selectedRoute, layers, setSelectedRoute]);
  const liveFocusRoute = mapFocusRoute(liveOverlay?.focus);
  const liveMapRouteKey = liveOverlay?.mapRouteKey ?? null;
  const liveOpen = !!liveOverlay;
  useEffect(() => {
    if (liveHandoff && liveHandoffSettled(liveHandoff, liveOpen ? { route: liveFocusRoute, mapRouteKey: liveMapRouteKey } : null)) setLiveHandoff(null);
  }, [liveHandoff, liveOpen, liveFocusRoute, liveMapRouteKey]);
  const liveMapRoute = liveHandoff?.route ?? liveMapRouteKey;
  return { liveOverlay, handedToLiveRef, liveMapRoute };
}

export function useSelectionLinkSync({ selectedRoute, selectedStop, pageView, handedToLiveRef, stopBackTargetState, disambiguationRoutes, setDisambiguationRoutes, pendingRouteChooser, setPendingRouteChooser, selectedAgencySlug, onDemandStopAgencySlug, showUi, showSelectionUi, layers, failedSlugs }: {
  selectedRoute: string | null;
  selectedStop: string | null;
  pageView: boolean;
  handedToLiveRef: React.MutableRefObject<boolean>;
  stopBackTargetState: StopBackTarget | null;
  disambiguationRoutes: string[] | null;
  setDisambiguationRoutes: (routes: string[] | null) => void;
  pendingRouteChooser: string[] | null;
  setPendingRouteChooser: (routes: string[] | null) => void;
  selectedAgencySlug: string | null | undefined;
  onDemandStopAgencySlug: string | null;
  showUi: boolean;
  showSelectionUi: boolean;
  layers: Record<string, GeoJSON.FeatureCollection>;
  failedSlugs: Set<string>;
}) {
  // Sync selected route and stop to URL — replaceState via shared merge so
  // concurrent writers (day, map center, filters) don't clobber each other.
  useEffect(() => {
    if (!selectedRoute && handedToLiveRef.current) { handedToLiveRef.current = false; return; }
    // A page on the map keeps ?route= for its own route (Studio's).
    if (pageView && !selectedRoute) return;
    syncUrlParams(urlParamUpdate(MAP_URL.route, selectedRoute));
    // CIV-5034: written only when the selection changes; a pageView flip alone must not rewrite the ?route= / ?stop= a page (Studio) owns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoute, handedToLiveRef]);

  useEffect(() => {
    if (pageView && !selectedStop) return;
    syncUrlParams(urlParamUpdate(MAP_URL.stop, selectedStop));
    // CIV-5034: written only when the selection changes; a pageView flip alone must not rewrite the ?route= / ?stop= a page (Studio) owns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStop]);

  // The stop card's back target and the route chooser in the link (CIV-919).
  useEffect(() => {
    syncUrlParams({ [STOP_BACK_PARAM]: selectedStop ? encodeStopBackTarget(stopBackTargetState) : null });
  }, [selectedStop, stopBackTargetState]);

  useEffect(() => {
    syncUrlParams({ [ROUTE_CHOOSER_PARAM]: encodeRouteChooserParam(disambiguationRoutes ?? pendingRouteChooser) });
  }, [disambiguationRoutes, pendingRouteChooser]);

  // Open the linked chooser once its agencies have loaded (or failed), with the routes still found.
  // Anything else opened first wins and the link's chooser is dropped.
  useEffect(() => {
    if (!pendingRouteChooser) return;
    if (selectedRoute || selectedStop || selectedAgencySlug || onDemandStopAgencySlug || disambiguationRoutes || !(showUi || showSelectionUi)) {
      setPendingRouteChooser(null);
      return;
    }
    const slugs = [...new Set(pendingRouteChooser.map(key => splitRouteKey(key).agencySlug))];
    if (!slugs.every(slug => layers[slug] || failedSlugs.has(slug))) return;
    const found = pendingRouteChooser.filter(key => layers[splitRouteKey(key).agencySlug]?.features.some(f => {
      const p = f.properties as ShapeProperties | null;
      return !!p && !p.stopId && routeKey({ ...p, agencySlug: splitRouteKey(key).agencySlug } as ShapeProperties) === key;
    }));
    setPendingRouteChooser(null);
    if (found.length > 1) setDisambiguationRoutes(found);
  }, [pendingRouteChooser, layers, failedSlugs, selectedRoute, selectedStop, selectedAgencySlug, onDemandStopAgencySlug, disambiguationRoutes, showUi, showSelectionUi, setDisambiguationRoutes, setPendingRouteChooser]);
}
