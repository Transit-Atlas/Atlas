import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useMapDismiss } from '../../hooks/useMapDismiss';
import { LIVE_SHARED_GAP_KEY, type LiveRowGap } from '../../../shared/liveWording';
import { sameLiveRowGap } from '../../utils/liveRowValue';
import { useSidebarFrame } from '../../context/SidebarFrame';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { FilterPanel } from '../../components/Interval/FilterPanel';
import { useLiveFeedsDown, useLiveVehiclesMapOverlay } from '../../context/LiveVehiclesMapOverlay';
import { LiveStatusPanel } from './components/LiveStatusPill';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { agencyFrameBounds } from '../../hooks/useAgencyData';
import { LIVE_AGENCY_BBOXES } from '../../../shared/livePollingConfig';
import { useViewport } from '../../context/ViewportContext';
import { ICON_BTN, TRANSITION_SLOW, PANEL_SIDEBAR, Z_HEADER, PANEL_TITLE, PANEL_SECTION_HEAD, SIDEBAR_PANEL_WIDTH } from '../../styles';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { BOTTOM_SHEET_FIT_CONTENT, BOTTOM_SHEET_FRAME, BottomSheetHandle, bottomSheetBodyClass, useBottomSheet } from '../../components/ui/BottomSheet';
import { useRouteAnalysis } from '../../hooks/useRouteAnalysisPatterns';
import { useLiveTripDirections } from '../../hooks/useLiveTripDirections';
import { streetJoin } from '../../../shared/stopLabel';
import LiveCityList, { BrowseLiveAgenciesLink } from './components/LiveCityList';
import RouteCardTitle from '../../components/RouteCardTitle';
import { vehicleStatus } from '../../../shared/colors';
import { useColorVision } from '../../context/ColorVisionContext';
import { vehicleModeCount, formatBranchLabel } from '../../../shared/format';
import { agencyNameBySlug } from '../../../shared/agencyName';
import { liveAgencyDayHour, liveCardModelNow, liveCardRowKeys } from '../../../shared/liveScheduledHeadway';
import { countOf } from '../../../shared/overflowText';
import { liveAgencyStatus, newestReportSec, worstLiveStatus, type LiveAgencyFeed } from '../../../shared/liveStatus';
import { resolveLiveVehicles } from '../../utils/liveResolveVehicles';
import { DIRECTION_UNCLEAR, rowlessGroupShown, focusDirectionKey, groupVehiclesByDirection, mergeIntoCardRows, orderDirectionGroups, splitGroupsByDirection, routeDirectionLabels, rowDirectionKey, type CardRowKey } from '../../../shared/liveGrouping';
import { CardDirectionRow, SidebarCardSection, SIDEBAR_CARD_BODY } from '../../components/Interval/cardUi';
import { buildRouteKey, routeFeatureForShortName, routeKeyForShortName, splitRouteKey } from '../../../shared/routeKey';
import type { MapFocus } from '../../utils/routeFocus';
import Panel, { PanelBody, PanelTitleBar } from '../../components/ui/Panel';
import LiveRoutePerformance from './components/LiveRoutePerformance';
import LiveStaleClock from './components/LiveStaleClock';
import { vehicleCardBack, type VehicleCardFrom } from './liveVehicles/vehicleCardBack';
import { RouteCardHeadway } from '../../components/Interval/panels/RouteCardHeadway';
import { NO_HEADWAY_LIMIT } from '../../../shared/rules/limits';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';
import { useLiveRouteRequest, useLiveViewUrl } from '../../hooks/useLiveView';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { useLiveLateness } from '../../hooks/useLiveLateness';
import { loadingText, LIVE_NO_ROUTE_MATCHES, LIVE_NO_VEHICLES_ON_ROUTE, ABOUT_ATLAS, LIVE_TAB_LABEL, liveListTitle } from '../../../shared/noticeCopy';
import { directionBranchFallback } from '../../../shared/headsignDisplay';
import { ELIGIBLE_SLUGS } from './liveVehicles/constants';
import type { Props } from './liveVehicles/types';
import { useLiveRouteGroups } from './liveVehicles/useLiveRouteGroups';
import { useVehicleListFit } from './liveVehicles/useVehicleListFit';
import { useLiveStatusList } from './liveVehicles/useLiveStatusList';
import { useLiveRouteCard } from './liveVehicles/useLiveRouteCard';
import { useLiveMapOverlay } from './liveVehicles/useLiveMapOverlay';
import { useSelectedRouteInfo } from './liveVehicles/useSelectedRouteInfo';
import { useSelectedRouteHeadwayLine, useRequestedRouteNote } from './liveVehicles/useSelectedRouteNotes';
import { useLiveListModel } from './liveVehicles/useLiveListModel';
import { useAgencyGeoFetch, useCardNowSec } from './liveVehicles/useLiveCardEffects';
import { RouteGroupList } from './liveVehicles/RouteGroupList';
import { LiveVehicleList } from './liveVehicles/LiveVehicleList';
import { LiveVehicleCard } from './liveVehicles/LiveVehicleCard';
import { LiveRouteFallbackCard } from './liveVehicles/LiveRouteFallbackCard';
import { LiveHeaderDot } from './liveVehicles/LiveHeaderDot';
import { PickVehicleList } from './liveVehicles/PickVehicleList';
import { LiveNothingActive } from './liveVehicles/LiveNothingActive';

/** One-line summary of a destination's vehicles: "10 vehicles · 2 late" (a streetcar route), "3 buses". */
export function directionSummary(vehicles: LiveVehicle[], modeWord: string): string {
  const count = vehicleModeCount(vehicles.length, modeWord);
  const late = vehicles.filter(v => vehicleStatus(v) === 'late').length;
  return late > 0 ? `${count} · ${late} late` : count;
}

/** The phone sheet renders at the page root, so it sits above the map's controls as the map's own route sheet does. */
function SheetPortal({ on, children }: { on: boolean; children: React.ReactNode }) {
  return on ? createPortal(children, document.body) : <>{children}</>;
}

const MIN_LIVE_ZOOM = 9;

const NO_VEHICLES: LiveVehicle[] = [];

export default function LiveVehicles({ agencies, settings, active, onInfoOpen, query, layers = {}, selectionActive = false, routeRequest = null, onAgencyClick, dismissKey }: Props) {
  const { colorVisionFriendly } = useColorVision();
  const colorMode = colorVisionFriendly ? 'friendly' : 'default';
  const { setOverlay } = useLiveVehiclesMapOverlay();
  const { bounds, zoom } = useViewport();

  // Locally-fetched agency GeoJSON (fallback when Interval layers haven't loaded yet)
  const [localLayers, setLocalLayers] = useState<Record<string, GeoJSON.FeatureCollection>>({});
  // One route lookup for the whole card: the agency's shapes, and a route's first shape by short name.
  const routeLayer = useCallback(
    (slug: string): GeoJSON.FeatureCollection | undefined => layers[slug] ?? localLayers[slug],
    [layers, localLayers],
  );
  const routeFeature = useCallback((slug: string, routeShortName: string) => {
    const fc = routeLayer(slug);
    return fc ? routeFeatureForShortName(fc.features, routeShortName) : undefined;
  }, [routeLayer]);
  // The card over the map, so the map frames routes, places and vehicles clear of it.
  const cardRef = useRef<HTMLDivElement>(null);


  // selectedRoute is Live's route key, buildRouteKey(slug, routeShortName) ("ttc::504"): Live keys routes by short name,
  // and this is the value its links carry in ?route=.
  const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
  const selectedRouteRef = useRef(selectedRoute);
  selectedRouteRef.current = selectedRoute;
  const [vehicleFly, setVehicleFly] = useState<{ lat: number; lon: number; ts: number } | null>(null);
  // The vehicle whose card is open, tied to its route so a route change closes it.
  // CIV-5302 (#1660): `from` is the screen the card was opened from, so its back link returns there (vehicleCardBack).
  const [vehicleCard, setVehicleCard] = useState<{ routeKey: string; id: string; from: VehicleCardFrom } | null>(null);
  // Vehicles under a map click on overlapping dots, waiting for the user to pick one.
  const [vehiclePick, setVehiclePick] = useState<string[] | null>(null);
  const [focusedVehicle, setFocusedVehicle] = useState<{ id: string; lat: number; lon: number; ts: number } | null>(null);
  const [focusArea, setFocusArea] = useState<{ bounds: [number, number, number, number]; minZoom?: number; ts: number } | null>(null);
  // A route handed over from the main map (or a link), waiting for its agency to come into view.
  const pendingRouteRef = useRef<string | null>(null);

  const isZoomedIn = zoom !== null && zoom >= MIN_LIVE_ZOOM;

  // Which agency slugs are currently in the viewport
  const visibleSlugs = useMemo(() => {
    if (!bounds || !isZoomedIn) return [];
    return Object.entries(LIVE_AGENCY_BBOXES)
      .filter(([slug, [w, s, e, n]]) =>
        ELIGIBLE_SLUGS.has(slug) &&
        bounds.e > w && bounds.w < e &&
        bounds.n > s && bounds.s < n
      )
      .map(([slug]) => slug);
  }, [bounds, isZoomedIn]);

  const visibleSlugKey = useMemo(() => [...visibleSlugs].sort().join(','), [visibleSlugs]);

  const { vehiclesBySlug, headwaysBySlug, loadingBySlug, errorBySlug, degradedBySlug, nextPollAt } = useLiveFeeds(active, visibleSlugs, visibleSlugKey);
  // CIV-2084: each agency in view as last polled (its newest vehicle report, or a failed poll), for the map's status pill.
  // An agency whose first poll hasn't answered yet is left out until it does.
  const { setFeeds } = useLiveFeedsDown();
  const statusFeeds = useMemo<LiveAgencyFeed[] | null>(() => (!active ? null : visibleSlugs
    .filter(slug => vehiclesBySlug[slug] != null || errorBySlug[slug] != null)
    .map(slug => ({ slug, name: agencyNameBySlug(agencies, slug), newestSec: newestReportSec(vehiclesBySlug[slug] ?? []), failed: errorBySlug[slug] != null }))),
  [active, visibleSlugs, vehiclesBySlug, errorBySlug, agencies]);
  useEffect(() => { setFeeds(statusFeeds); }, [statusFeeds, setFeeds]);
  useEffect(() => () => setFeeds(null), [setFeeds]);

  // The picked route's vehicles' directions from their trips (the analysis's timetable, via useLiveTripDirections below).
  const [tripDirections, setTripDirections] = useState<ReadonlyMap<string, number> | null>(null);

  // Fill missing direction metadata from static directional route shapes. Some
  // GTFS-RT feeds provide vehicle positions without direction_id or headsign.
  // One reading for every Live view (resolveLiveVehicles, CIV-3159): Studio's panel resolves its vehicles the same way.
  const resolvedVehiclesBySlug = useMemo(() => {
    const resolved: Record<string, LiveVehicle[]> = {};
    for (const [slug, vehicles] of Object.entries(vehiclesBySlug)) {
      resolved[slug] = resolveLiveVehicles(vehicles, routeLayer(slug), tripDirections, v => buildRouteKey(slug, v.routeShortName) === selectedRoute);
    }
    return resolved;
  }, [vehiclesBySlug, routeLayer, selectedRoute, tripDirections]);

  useLiveRouteRequest({
    active, routeRequest, visibleSlugs, pendingRouteRef,
    open: key => { setFocusedVehicle(null); setSelectedRoute(key); },
    flyTo: slug => {
      const bbox = agencyFrameBounds(agencies, slug, LIVE_AGENCY_BBOXES[slug]);
      if (bbox) setFocusArea({ bounds: bbox, minZoom: MIN_LIVE_ZOOM + 0.2, ts: Date.now() });
    },
  });


  // Clear selected route when it's no longer in view
  useEffect(() => {
    if (!selectedRoute) return;
    if (!visibleSlugs.includes(splitRouteKey(selectedRoute).agencySlug)) {
      setSelectedRoute(null);
      setFocusedVehicle(null);
    }
  }, [visibleSlugs, selectedRoute]);

  const allVehicles = useMemo(() => Object.values(resolvedVehiclesBySlug).flat(), [resolvedVehiclesBySlug]);
  const isLoading = Object.values(loadingBySlug).some(Boolean);
  const errors = Object.values(errorBySlug).filter(Boolean) as string[];


  useAgencyGeoFetch(selectedRoute, vehiclesBySlug, routeLayer, agencies, setLocalLayers);

  // The picked route in the map's own key form, so the map's shared selected-route styling and framing draw it.
  const mapRouteKey = useMemo(() => {
    if (!selectedRoute) return null;
    const { agencySlug: slug, routeId: rsn } = splitRouteKey(selectedRoute);
    const fc = slug ? routeLayer(slug) : undefined;
    return fc && rsn ? routeKeyForShortName(slug, fc.features, rsn, liveAgencyDayHour(slug).day) : null;
  }, [routeLayer, selectedRoute]);

  // A vehicle's card, from a dot click, the overlapping-dots pick list, or a shared link.
  const openVehicleCard = useCallback((vehicle: LiveVehicle) => {
    const key = buildRouteKey(vehicle.agencySlug, vehicle.routeShortName);
    setVehiclePick(null);
    const from: VehicleCardFrom = key === selectedRouteRef.current ? 'route' : 'map';
    if (key !== selectedRouteRef.current) setSelectedRoute(key);
    setVehicleCard({ routeKey: key, id: vehicle.id, from });
    // Framed beside the card (or above the phone sheet) like a vehicle picked from the list.
    setVehicleFly({ lat: vehicle.lat, lon: vehicle.lon, ts: Date.now() });
    setFocusedVehicle({ id: vehicle.id, lat: vehicle.lat, lon: vehicle.lon, ts: Date.now() });
  }, []);

  // Clear overlay when deactivating or unmounting. The camera requests go too, or re-entering Live replays the
  // last vehicle or place flight.
  useEffect(() => {
    if (active) return;
    setOverlay(null);
    setVehicleFly(null);
    setFocusArea(null);
  }, [active, setOverlay]);
  useEffect(() => {
    return () => setOverlay(null);
  }, [setOverlay]);

  const routeGroups = useLiveRouteGroups(allVehicles, query, layers, localLayers);

  const { displayedRouteGroups, vehiclesInViewport, monitoredRoutes } = useLiveListModel(routeGroups, allVehicles, bounds, visibleSlugs, agencies);

  const handlePlaceClick = useCallback((slug: string) => {
    const bounds = agencyFrameBounds(agencies, slug, LIVE_AGENCY_BBOXES[slug]);
    if (!bounds) return;
    // CIV-3049: picking a place only flies the map there; the list then shows every route with a vehicle on screen.
    // Land safely above the tracking threshold so vehicles appear right away
    setFocusArea({ bounds, minZoom: MIN_LIVE_ZOOM + 0.2, ts: Date.now() });
  }, [agencies]);

  const offScreenOnly = displayedRouteGroups.length === 0 && routeGroups.length > 0;
  const sidebarRouteGroups = offScreenOnly ? routeGroups : displayedRouteGroups;

  const multipleAgencies = useMemo(() => {
    const slugs = new Set(sidebarRouteGroups.map(g => g.agencySlug));
    return slugs.size > 1;
  }, [sidebarRouteGroups]);
  // CIV-2902 (#1797): the header dot's state by the shared rule (CIV-2084).
  const headerStatus = useMemo(() => {
    const nowSec = Math.floor(Date.now() / 1000);
    // CIV-2902 (Ryan's pick): the header names no agency, so its dot is the worst in view, as the bottom-right pill's.
    return worstLiveStatus((statusFeeds ?? []).map(f => liveAgencyStatus(f, nowSec)));
  }, [statusFeeds]);

  const handleRouteClick = useCallback((key: string) => {
    setSelectedRoute(prev => {
      if (prev === key) {
        setFocusedVehicle(null);
        return null;
      }
      const vehicles = vehiclesBySlug[splitRouteKey(key).agencySlug] ?? [];
      const v = vehicles.find(v => buildRouteKey(v.agencySlug, v.routeShortName) === key);
      if (v) setFocusedVehicle({ id: v.id, lat: v.lat, lon: v.lon, ts: Date.now() });
      return key;
    });
  }, [vehiclesBySlug]);

  // Data for route card view
  const selectedGroup = selectedRoute
    ? routeGroups.find(g => buildRouteKey(g.agencySlug, g.routeShortName) === selectedRoute) ?? null
    : null;
  const cardVehicle = vehicleCard && vehicleCard.routeKey === selectedRoute
    ? selectedGroup?.vehicles.find(v => v.id === vehicleCard.id) ?? null
    : null;
  const cardNowSec = useCardNowSec(cardVehicle != null);
  // CIV-2033: the card's Status and Left rows, measured like History at the last stop the vehicle left.
  const measuredLateness = useLiveLateness(cardVehicle?.agencySlug, selectedGroup?.routeShortName, cardVehicle?.id, cardVehicle?.tsEpoch);
  // The picked route's trip directions, kept on the route card and the vehicle card alike (a card opened from a link
  // has never shown the route card) (CIV-1068).
  // CIV-3173 part 2 (one model): the pairing reads the route's vehicles placed by shape alone, as Studio's panel does. Fed
  // the vehicles already resolved by this same answer, a wrong pairing could hold itself in place, so a car counted the
  // other way made the direction's live reading incomplete on the map while Studio read it at the same moment.
  const pairingSlug = selectedGroup?.agencySlug ?? null;
  const guessedSelected = useMemo(
    () => (pairingSlug ? resolveLiveVehicles((vehiclesBySlug[pairingSlug] ?? []).filter(v => buildRouteKey(pairingSlug, v.routeShortName) === selectedRoute), routeLayer(pairingSlug)) : NO_VEHICLES),
    [pairingSlug, vehiclesBySlug, routeLayer, selectedRoute],
  );
  const routeTrips = useLiveTripDirections(pairingSlug, selectedGroup?.routeShortName ?? null, guessedSelected);
  useEffect(() => { setTripDirections(routeTrips.byVehicle); }, [routeTrips.byVehicle]);
  // The card's Direction and Ends at rows wait until the vehicles have been placed by their trips (and, below, until the
  // route's analysis has said short turn or branch), so it never shows the nearest-shape guess first.
  const cardDirectionsReady = routeTrips.settled && tripDirections === routeTrips.byVehicle;
  const selectedAgencyName = selectedGroup
    // The full feed name, not agencyDisplayName: RouteCardTitle's routeLabels keys agency-specific name rules on it.
    ? (agencies.find(a => a.slug === selectedGroup.agencySlug)?.name ?? selectedGroup.agencySlug)
    : null;

  const { selectedRouteLongName, selectedRouteType, selectedRouteModeLabel, modeWordFor, vehicleNounFor, selectedRouteModeWord } = useSelectedRouteInfo(selectedGroup, routeFeature);

  // Overlapping dots: the vehicles under the click that are still in the feed.
  const pickVehicles = useMemo(() => {
    if (!vehiclePick) return [];
    const byId = new Map(allVehicles.map(v => [v.id, v]));
    return vehiclePick.map(id => byId.get(id)).filter((v): v is LiveVehicle => !!v);
  }, [vehiclePick, allVehicles]);

  // Short turn or branch, from the route's Live analysis, read only while a vehicle card is open (CIV-1043).
  const { value: cardAnalysis, settled: cardAnalysisSettled } = useRouteAnalysis(selectedGroup?.agencySlug ?? null, selectedGroup?.routeShortName ?? null, !!cardVehicle);

  // Direction label lookup from GeoJSON features: the route's main destination per direction, i.e. the
  // headsign of its longest shape (a short turn like Roncesvalles must not rename the Humber direction).
  const directionLabels = useMemo(() => {
    if (!selectedGroup) return new Map<number, string>();
    const fc = routeLayer(selectedGroup.agencySlug);
    return fc ? new Map([...routeDirectionLabels(fc.features, selectedGroup.routeShortName)].map(([d, l]) => [d, streetJoin(l)])) : new Map<number, string>();
  }, [selectedGroup, routeLayer]);

  // Direction drill-down within a route
  const [selectedDirection, setSelectedDirection] = useState<string | null>(null);
  // CIV-3816 (#2115): an empty-map click or Escape closes the open card, as on the regular map (useMapDismiss).
  useMapDismiss(dismissKey, active, () => {
    setVehicleCard(null);
    setVehiclePick(null);
    setSelectedDirection(null);
    setSelectedRoute(null);
    setFocusedVehicle(null);
  });
  useEffect(() => { setSelectedDirection(null); }, [selectedRoute]);
  useLiveViewUrl({
    active, selectedRoute, cardVehicleId: cardVehicle?.id ?? null, selectedDirection, selectedGroup, pendingRouteRef,
    onRestore: (vehicle, group) => {
      if (vehicle) openVehicleCard(vehicle);
      if (group) setSelectedDirection(group);
    },
  });

  // The vehicles the list shows: every one on the route, as "Right now" shows every direction (CIV-2901 v3).
  const listVehicles = useMemo(() => selectedGroup?.vehicles ?? [], [selectedGroup]);

  // Group vehicles by destination; every listed vehicle lands in a group (see groupVehiclesByDirection).
  // The route card's own destination rows, by direction: every group of vehicles goes under one of them where it can
  // (mergeIntoCardRows), so no destination is listed twice (#1877).
  const cardRows = useMemo((): CardRowKey[] => {
    if (!selectedGroup) return [];
    const slug = selectedGroup.agencySlug;
    const fc = routeLayer(slug);
    const { day } = liveAgencyDayHour(slug);
    const key = fc ? routeKeyForShortName(slug, fc.features, selectedGroup.routeShortName, day) : null;
    // Only the rows the card draws now (the same model Studio draws). The whole day's shapes also name "Broadview Ave"
    // (505's short trips), a row the card doesn't draw, so a group by that name matched it and stayed a row of its own.
    return fc && key ? liveCardRowKeys(liveCardModelNow(fc, agencies, slug, selectedGroup.routeShortName), selectedGroup.routeShortName) : [];
  }, [selectedGroup, routeLayer, agencies]);
  const vehiclesByDirection = useMemo(
    () => (selectedGroup ? mergeIntoCardRows(groupVehiclesByDirection(listVehicles, directionLabels), cardRows) : null),
    [selectedGroup, listVehicles, directionLabels, cardRows],
  );

  // Worth showing groups when there is more than one, or the one group has a real destination name.
  const destination = selectedDirection;
  const canGroupByDirection = useMemo(() => {
    if (!vehiclesByDirection || vehiclesByDirection.size === 0) return false;
    if (vehiclesByDirection.size > 1) return true;
    // A sole group named only by the unnamed-direction fallback says nothing; a real name (even an agency's own
    // "Outbound") is worth showing.
    const [[soleKey, soleVehicles]] = [...vehiclesByDirection.entries()];
    return !soleVehicles.some(v => v.directionId != null && soleKey === directionBranchFallback(v.directionId));
  }, [vehiclesByDirection]);

  // Every vehicle stays on the map; a picked route keeps its own at full strength and fades the rest. A picked
  // direction, or the direction of the vehicle whose card is open, narrows that to the direction's vehicles.
  const focusDirection = focusDirectionKey(selectedDirection, cardVehicle, directionLabels);
  const focusIds = focusDirection ? (vehiclesByDirection?.get(focusDirection) ?? []).map(v => v.id).join(',') : null;
  const focus = useMemo<MapFocus | null>(() => {
    if (!selectedRoute) return null;
    const { agencySlug, routeId: routeShortName } = splitRouteKey(selectedRoute);
    return { agencySlug, routeShortName, ids: focusIds != null ? focusIds.split(',').filter(Boolean) : null };
  }, [selectedRoute, focusIds]);

  const cardVehicleId = cardVehicle?.id ?? null;
  useLiveMapOverlay({ active, allVehicles, focusedVehicle, vehicleFly, cardVehicleId, mapRouteKey, focus, focusArea, cardRef, setOverlay, openVehicleCard, setVehiclePick });


  const selectedRouteHeadwayLine = useSelectedRouteHeadwayLine(selectedGroup, headwaysBySlug, routeLayer, agencies);



  const requestedRouteNote = useRequestedRouteNote(selectedRoute, selectedGroup, isLoading, agencies, errorBySlug);

  // A route or vehicle card opens in the map card's body; on phones, in its bottom sheet (as SidebarControls).
  const cardOpen = !!selectedGroup && pickVehicles.length <= 1;
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const sheetMode = isPhone && cardOpen;
  const { style: frameStyle } = useSidebarFrame();
  const { expanded: sheetExpanded, handle: sheetHandle } = useBottomSheet(cardOpen ? `${selectedRoute}|${cardVehicle?.id ?? ''}|${selectedDirection ?? ''}` : null);

  const { allListed, vehiclesOpen, setVehiclesOpen, vehicleListRef, shownVehicles, hiddenVehicles } = useVehicleListFit({ destination, vehiclesByDirection, listVehicles, selectedGroup, routeLayer, selectedRoute, selectedDirection });

  const totalVehicles = allVehicles.length;
  const hasAnyError = errors.length > 0 && totalVehicles === 0;
  const { liveStatusFeeds, liveListOpen, liveListRef } = useLiveStatusList(active, hasAnyError, nextPollAt);

  const { cardPeriod, setCardPeriod, hoveredBranch, setHoveredBranch, routeCard, scheduledRowsFor } = useLiveRouteCard(selectedGroup, selectedRoute, routeLayer, agencies);

  // #1877 (Ryan: "I don't like how the Live vehicles is separate here from the regular destinations"; "Even inside Live mode
  // you are proposing we show every destination twice?"): each destination shows once, on the route card's own row. Under
  // its name: its vehicles (the same group the row opens, so the count is the one the list shows) and its longest gap.
  // "Right now" and the vehicle list then repeat no destination: "Right now" hands its gaps over (onDestinationGaps) and
  // the list keeps only vehicles no row names (Direction unclear, an unmatched headsign).
  const [destinationGaps, setDestinationGaps] = useState<ReadonlyMap<number, ReadonlyMap<string, LiveRowGap>>>(new Map());
  useEffect(() => setDestinationGaps(new Map()), [selectedRoute]);
  const onDestinationGaps = useCallback((directionId: number, gaps: ReadonlyMap<string, LiveRowGap>) => {
    setDestinationGaps(prev => {
      const old = prev.get(directionId);
      if (old && old.size === gaps.size && [...gaps].every(([k, m]) => sameLiveRowGap(old.get(k), m))) return prev;
      return new Map(prev).set(directionId, gaps);
    });
  }, []);
  // #1619 (Ryan, 2026-12-12: "There are still 2 lists for each direction here"): without route rows, "Right now" shows a
  // figures block per direction; each direction's vehicles row goes under its own block, never in a second list after.
  const [shownDirs, setShownDirs] = useState<readonly number[]>([]);
  const onShownDirections = useCallback((ids: readonly number[]) => setShownDirs(prev => (prev.join() === ids.join() ? prev : ids)), []);
  const liveRowFor = useCallback((feature: { headsign?: unknown }) => {
    if (!selectedGroup || !vehiclesByDirection || !canGroupByDirection) return null;
    const key = rowDirectionKey(feature.headsign, selectedGroup.routeShortName);
    const vehicles = key ? vehiclesByDirection.get(key) : undefined;
    if (!key || !vehicles?.length) return null;
    const gap = [...destinationGaps.values()].map(g => g.get(key)).find(m => m != null);
    const summary = directionSummary(vehicles, selectedRouteModeWord);
    return { key, subLabel: summary, gap, onClick: () => setSelectedDirection(prev => (prev === key ? null : key)) };
  }, [selectedGroup, vehiclesByDirection, canGroupByDirection, selectedRouteModeWord, destinationGaps]);
  // #1877: live vehicles whose trips end at a stop none of the card's rows goes to (destinationKeys names that group by
  // the stop) sit in their own direction's section, as a row of their own, never in a list after the card.
  const sectionGroups = useMemo(() => {
    const out = new Map<number, [string, LiveVehicle[]][]>();
    if (!routeCard || !selectedGroup || !vehiclesByDirection || !canGroupByDirection) return out;
    const rowKeys = new Set(routeCard.currentRoute.directions.map(d => rowDirectionKey(d.headsign, selectedGroup.routeShortName)).filter((k): k is string => !!k));
    for (const [key, vehicles] of orderDirectionGroups(vehiclesByDirection, directionLabels)) {
      const dir = vehicles[0]?.directionId;
      if (rowKeys.has(key) || key === DIRECTION_UNCLEAR || dir == null || !vehicles.every(v => v.directionId === dir && v.lastStop)) continue;
      (out.get(dir) ?? out.set(dir, []).get(dir)!).push([key, vehicles]);
    }
    return out;
  }, [routeCard, selectedGroup, vehiclesByDirection, canGroupByDirection, directionLabels]);
  // Hooks stay above this return (hooksBeforeEarlyReturn guard, #1812).
  if (!active) return null;

  const hasLiveElsewhere = offScreenOnly && !query;
  const fade = selectionActive ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto';

  const cardDirectionLabel = cardVehicle?.directionId != null ? directionLabels.get(cardVehicle.directionId) : undefined;
  // The vehicle card is a few lines: on phones its sheet is only as tall as they are, up to the route card's short height (CIV-1413 D).
  const vehicleCardOpen = !!(selectedGroup && cardVehicle);
  // The report flag's title names the agency as the card's back link does (CIV-1795), never the address.
  const reportAgency = selectedGroup ? agencies.find(a => a.slug === selectedGroup.agencySlug) : undefined;
  const reportAgencyName = reportAgency ? agencyNameBySlug(agencies, reportAgency.slug) : null;
  // The same title on the vehicle card and the direction list.
  const routeCardTitle = selectedGroup ? (
    <RouteCardTitle
      routeShortName={selectedGroup.routeShortName}
      routeLongName={selectedRouteLongName}
      routeType={selectedRouteType}
      agencySlug={selectedGroup.agencySlug}
      agencyName={selectedAgencyName}
      onAgencyClick={onAgencyClick ? () => onAgencyClick(selectedGroup.agencySlug) : undefined}
      showAgency={false}
    />
  ) : null;
  // Live's own sections of the route card, the same in the map's route card and in the fallback while its route layer
  // loads. `claimed`: the destinations the card's rows already carry (#1877); only the rest are listed here.
  // `onRows`: the route card's rows carry the destinations (#1877), so "Right now" draws nothing and passes its gaps up.
  // The open destination's vehicles, one row each; listed right under that destination's row (Ryan, 2026-11-27).
  const vehicleListEl = (
    <LiveVehicleList
      listRef={vehicleListRef}
      shownVehicles={shownVehicles}
      hiddenVehicles={hiddenVehicles}
      colorMode={colorMode}
      selectedRouteModeWord={selectedRouteModeWord}
      onVehicleClick={v => {
        setVehicleFly({ lat: v.lat, lon: v.lon, ts: Date.now() });
        setFocusedVehicle({ id: v.id, lat: v.lat, lon: v.lon, ts: Date.now() });
        setVehicleCard({ routeKey: buildRouteKey(v.agencySlug, v.routeShortName), id: v.id, from: 'route' });
      }}
    />
  );
  const directionExtra = (dirId: number) => (sectionGroups.get(dirId) ?? []).map(([key, vehicles]) => (
    <CardDirectionRow
      key={`live:${key}`}
      labelWeight="regular"
      label={formatBranchLabel(key, selectedGroup?.routeShortName ?? '', routeCard?.currentRoute.routeLongName ?? '')}
      labelEnd={directionSummary(vehicles, selectedRouteModeWord)}
      onClick={() => setSelectedDirection(destination === key ? null : key)}
      chevron
    />
  )).flatMap(row => [row, ...(destination != null && row.key === `live:${destination}` ? [<React.Fragment key="live:list">{vehicleListEl}</React.Fragment>] : [])]);
  const inSections = new Set([...sectionGroups.values()].flat().map(([key]) => key));
  const liveRouteSections = (claimed: ReadonlySet<string>, onRows = false) => {
    if (!selectedGroup) return null;
    // CIV-3158 follow-up: under the card's rows, vehicles whose direction can't be told get no row of their own, as in Studio
    // (rowlessGroupShown, the one rule both read).
    const open = orderDirectionGroups(vehiclesByDirection ?? new Map(), directionLabels).filter(([dirKey]) => !claimed.has(dirKey) && !(onRows && (inSections.has(dirKey) || !rowlessGroupShown(dirKey))));
    const grouped = selectedGroup.vehicles.length > 0 && canGroupByDirection && !destination;
    // #1619: groups under a direction's figures block are listed there only; the rest stay in the list after.
    const split = splitGroupsByDirection(open, new Set(grouped ? shownDirs : []));
    const unclaimed = split.rest;
    const directionRow = ([dirKey, vehicles]: readonly [string, LiveVehicle[]]) => (
      <CardDirectionRow
        key={dirKey}
        label={dirKey}
        labelEnd={directionSummary(vehicles, selectedRouteModeWord)}
        onClick={() => setSelectedDirection(dirKey)}
        chevron
      />
    );
    return (
    <>
      <LiveRoutePerformance
        key={selectedRoute ?? ''}
        slug={selectedGroup.agencySlug}
        routeShortName={selectedGroup.routeShortName}
        vehicles={selectedGroup.vehicles}
        feedDegraded={!!degradedBySlug[selectedGroup.agencySlug] || !!errorBySlug[selectedGroup.agencySlug]}
        scheduledRowsFor={scheduledRowsFor}
        onDestinationGaps={onRows && canGroupByDirection ? onDestinationGaps : undefined}
        rowVehicles={vehiclesByDirection ?? undefined}
        staleInHeading={false}
        onShownDirections={onShownDirections}
        directionFooter={grouped ? id => split.byDirection.get(id)?.map(directionRow) ?? null : undefined}
      />
      {/* An open destination that a row carries lists its vehicles under that row, never here. */}
      {!(grouped && unclaimed.length === 0) && !(onRows && destination != null && (claimed.has(destination) || inSections.has(destination))) && <SidebarCardSection label={destination ?? (vehiclesOpen ? selectedRouteHeadwayLine : null) ?? undefined}>
        {/* Match static route cards: destinations first, live vehicles second. */}
        {selectedGroup.vehicles.length === 0 ? (
          <PanelEmpty>{LIVE_NO_VEHICLES_ON_ROUTE}</PanelEmpty>
        ) : grouped ? (
          unclaimed.map(directionRow)
        ) : !vehiclesOpen && !destination ? (
          // CIV-2901 (mock v2): the vehicle list waits behind "N vehicles ›"; the counts per destination are in Right now above.
          <CardDirectionRow label={countOf(allListed.length, 'vehicle')} labelWeight="regular" chevron onClick={() => setVehiclesOpen(true)} />
        ) : (
          vehicleListEl
        )}
      </SidebarCardSection>}
    </>
    );
  };
  const cardBody = selectedGroup && cardVehicle ? (
    <LiveVehicleCard
      selectedGroup={selectedGroup}
      cardVehicle={cardVehicle}
      routeCardTitle={routeCardTitle}
      reportAgencyName={reportAgencyName}
      hasAgencies={agencies.length > 0}
      selectedAgencyName={selectedAgencyName}
      allListed={allListed}
      selectedRouteModeWord={selectedRouteModeWord}
      selectedRouteModeLabel={selectedRouteModeLabel}
      cardDirectionLabel={cardDirectionLabel}
      cardAnalysis={cardAnalysis}
      cardAnalysisSettled={cardAnalysisSettled}
      cardDirectionsReady={cardDirectionsReady}
      cardNowSec={cardNowSec}
      measuredLateness={measuredLateness}
      colorMode={colorMode}
      backTo={vehicleCardBack(vehicleCard?.from ?? 'map', selectedGroup.displayName).label}
      onBack={() => {
        // CIV-5302 (#1660, Ryan: "clicking back to live brings me to the wrong screen"): a card opened from the route card
        // goes back to that card as it was (its open direction and list kept); one opened from the map goes back to Live.
        const back = vehicleCardBack(vehicleCard?.from ?? 'map', selectedGroup.displayName);
        setVehicleCard(null);
        setFocusedVehicle(null);
        if (!back.keepRoute) { setSelectedDirection(null); setSelectedRoute(null); }
      }}
    />
  ) : selectedGroup && routeCard ? (
    <RouteCardHeadway
      currentRoute={routeCard.currentRoute}
      agencyFeatures={routeCard.fc.features}
      variantFamily={routeCard.variantFamily}
      routeSlug={routeCard.slug}
      routeAgency={routeCard.agency}
      setSelectedAgencySlug={undefined}
      // A variant link names a map route key, which Live can't open; going back closes the card.
      setSelectedRoute={r => { if (r == null) { setSelectedRoute(null); setFocusedVehicle(null); } }}
      // One back link, "Back to Live" (CIV-2041), however the card was opened: an open destination's vehicles sit under
      // its row now, so there is no destination view to step back from.
      back={{ to: LIVE_TAB_LABEL, onClick: () => { setSelectedDirection(null); setSelectedRoute(null); setFocusedVehicle(null); } }}
      // Live has no frequency filter, so every row shows as it is and no filter notice applies.
      maxHeadway={NO_HEADWAY_LIMIT}
      period={cardPeriod}
      setPeriod={setCardPeriod}
      directionGroups={routeCard.directionGroups}
      hideSpan={false}
      routeIsStale={routeCard.routeIsStale}
      selectedRouteOutOfFilter={false}
      hideFilterNotices
      expDateStr={routeCard.expDateStr}
      hoveredBranch={hoveredBranch}
      setHoveredBranch={setHoveredBranch}
      onInfoOpen={onInfoOpen}
      extra={claimed => liveRouteSections(claimed, true)}
      rowLive={f => { const r = liveRowFor(f); return r && destination === r.key ? { ...r, below: vehicleListEl } : r; }}
      headerIcon={<LiveStaleClock slug={selectedGroup.agencySlug} vehicles={selectedGroup.vehicles} />}
      sharedLive={dirId => destinationGaps.get(dirId)?.get(LIVE_SHARED_GAP_KEY)}
      directionExtra={directionExtra}
    />
  ) : selectedGroup ? (
    // The route layer hasn't loaded (or has no such route): Live's own header over the same sections.
    <LiveRouteFallbackCard
      selectedGroup={selectedGroup}
      routeCardTitle={routeCardTitle}
      reportAgencyName={reportAgencyName}
      hasAgencies={agencies.length > 0}
      selectedAgencyName={selectedAgencyName}
      selectedDirection={selectedDirection}
      allListed={allListed}
      onBack={() => { setSelectedDirection(null); setSelectedRoute(null); setFocusedVehicle(null); }}
      sections={liveRouteSections(new Set())}
    />
  ) : null;

  return (
    <div className="relative h-full w-full overflow-hidden pointer-events-none" inert={!active}>
      <SheetPortal on={sheetMode}>
      <div
        ref={cardRef}
        className={sheetMode
          ? `${BOTTOM_SHEET_FRAME} ${fade}`
          : `${PANEL_SIDEBAR} ${SIDEBAR_PANEL_WIDTH} max-h-[calc(100dvh-170px)] sm:max-h-[calc(100vh-132px)] flex flex-col gap-3 transition-opacity ${TRANSITION_SLOW} ${fade}`}
        style={sheetMode ? undefined : frameStyle}
      >
        {liveListOpen && liveStatusFeeds && <LiveStatusPanel ref={liveListRef} feeds={liveStatusFeeds} />}
        {cardOpen ? (
          // The report form takes the card's width (CIV-932), as History's card does (CIV-1117).
          <div data-report-anchor="true" className={sheetMode ? bottomSheetBodyClass(sheetExpanded, vehicleCardOpen ? BOTTOM_SHEET_FIT_CONTENT : undefined) : SIDEBAR_CARD_BODY}>
            {sheetMode && <BottomSheetHandle expanded={sheetExpanded} handle={sheetHandle} />}
            {cardBody}
          </div>
        ) : (
        <Panel enter>

          {/* Header */}
          {!selectedGroup && (
            <PanelTitleBar>
              <LiveHeaderDot isZoomedIn={isZoomedIn} headerStatus={headerStatus} vehiclesInViewport={vehiclesInViewport} isLoading={isLoading} hasAnyError={hasAnyError} hasLiveElsewhere={hasLiveElsewhere} />
              {/* CIV-2902 (Ryan, 2026-11-24, "1"): the header just says "Live"; problems stay in the bottom-right pill. */}
              <span className={PANEL_TITLE}>{liveListTitle(null)}</span>
            </PanelTitleBar>
          )}

          {/* Content */}
          <PanelBody>
            {requestedRouteNote && <PanelEmpty>{requestedRouteNote}</PanelEmpty>}
            {pickVehicles.length > 1 ? (
              <PickVehicleList pickVehicles={pickVehicles} colorMode={colorMode} modeWordFor={modeWordFor} vehicleNounFor={vehicleNounFor} onPick={openVehicleCard} />
            ) : !isZoomedIn || (visibleSlugs.length === 0 && !isLoading) ? (
              // The Live city list, shown when nothing is trackable here (shared with Studio, CIV-3188).
              <LiveCityList agencies={agencies} onPick={handlePlaceClick} onInfoOpen={onInfoOpen} />
            ) : isLoading && totalVehicles === 0 ? (
              <PanelEmpty kind="loading">{loadingText('live vehicles')}</PanelEmpty>
            ) : hasAnyError ? (
              // CIV-1768 (Ryan): every feed in view down reads only in the map's loading badge, "Unable to load ·
              // Retrying in 12s"; the panel adds no second line saying the same.
              null
            ) : displayedRouteGroups.length === 0 && routeGroups.length === 0 ? (
              query ? (
                <PanelEmpty>{LIVE_NO_ROUTE_MATCHES}</PanelEmpty>
              ) : (
                <LiveNothingActive monitoredRoutes={monitoredRoutes} onInfoOpen={onInfoOpen} />
              )
            ) : (
              <>
                {offScreenOnly && !query && (
                  <div className={`${PANEL_SECTION_HEAD} border-b border-[var(--border-primary)]`}>
                    Outside this view · {countOf(totalVehicles, 'vehicle')}
                  </div>
                )}
                <RouteGroupList groups={sidebarRouteGroups} selectedRoute={selectedRoute} colorMode={colorMode} multipleAgencies={multipleAgencies} agencies={agencies} onRouteClick={handleRouteClick} />
                {offScreenOnly && !query && (
                  <BrowseLiveAgenciesLink onInfoOpen={onInfoOpen} />
                )}
              </>
            )}
          </PanelBody>
        </Panel>
        )}
      </div>
      </SheetPortal>

      {/* Toolbar */}
      <div data-map-overlay="live-toolbar" className={`absolute top-6 right-6 ${Z_HEADER} flex items-center gap-1.5 pointer-events-auto`}>
        {/* CIV-3813: light/dark sits in the main map's Settings menu, the same component, never a button of Live's own. */}
        <FilterPanel {...settings} />
        {onInfoOpen && (
          <button onClick={() => onInfoOpen('about')} className={ICON_BTN} aria-label={ABOUT_ATLAS}>
            <Info className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
