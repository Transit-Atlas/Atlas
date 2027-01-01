import { mapCountsReady } from '../utils/mapContext';
import { FOOTER_NOTICE_MEDIA_QUERY, PHONE_MEDIA_QUERY, phoneModeFlags, useMediaQuery } from '../hooks/useMediaQuery';
import { useOnDemandStatus } from '../hooks/useOnDemandData';
import { memo, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useStretchesAvailable } from '../hooks/useStretchesAvailable';
import { useViewportLoadGate } from '../hooks/useViewportLoadGate';
import { centreAgencySlugs, useAgencyData, viewportAgencySlugs } from '../hooks/useAgencyData';
import { useIntervalStats } from '../hooks/useIntervalStats';
import { longEndedSlugs, slugsWithFigures } from '../../shared/feedAvailability';
import { useNearbyRoutes } from '../hooks/useNearbyRoutes';
import { PageMapKey } from '../components/Interval/PageMapKey';
import { contextLayerAvailable } from '../components/Interval/map/useContextLayer';
import type { ContextMetric } from '../utils/contextLayer';
import { SidebarControls } from '../components/Interval/SidebarControls';
import { mapFooterStyle, TRANSITION_BASE } from '../styles';
import { mapDrawsOnDemand, mapViewKind, viewAllowsOnDemand } from '../../shared/viewLayers';
import { FEATURES } from '../../shared/config';
import { DEFAULT_FREQUENT_GRADE } from '../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE } from '../../shared/nightService';
import type * as maplibregl from 'maplibre-gl';
import { CompareTab, CompareMenuItem } from '../components/Interval/CompareControl';
import { compareSideBView } from '../utils/compareMapSync';
import { MAP_URL, LINK_SWITCHES, readUrlParam, urlParamUpdate } from '../../shared/urlSchema';
import { syncUrlParams } from '../../shared/syncUrlParams';
import { parseAreaBounds, parseRouteChooserParam, ROUTE_CHOOSER_PARAM } from '../../shared/shareUrlState';
import { comparePanelTop, searchOverlayHidesPanel } from '../../shared/format';
import { CompareCardTopProvider } from '../context/SidebarFrame';
import { parseUrlView } from '../utils/regionView';
import type { AreaSearchResult } from '../../shared/areaSearch';
import { onDemandSelectionZoneId, resolveSelectedOnDemandSlug } from '../utils/onDemandSelection';
import { NEAR_YOU_TITLE, LOCATE_ME_LABEL, DEFAULT_EXPORT_TITLE, SHOW_ALL_ROUTES } from '../../shared/noticeCopy';
import { resolveRouteCardBack, type ListOpenedRoute } from '../utils/routeCardBack';
import { NIGHT_LIST_TITLE } from '../../shared/researchRules';
import { BUSTANG_LIST_TITLE } from '../utils/bustangConnections';
import { isInCardLayer } from '../utils/cardLayer';
import type { IntervalProps } from './intervalView/intervalProps';
import { bboxInViewport, viewportCenter } from '../utils/agencySearch';
import { useDrawnFilters } from './intervalView/useDrawnFilters';
import { filtersEmptyView } from './intervalView/filtersEmptyView';
import { MapNote } from '../components/ui/MapNote';
import { EMPTY_LAYERS } from './intervalView/intervalParts';
import { useSelectionAnalytics, useFilterAnalytics } from './intervalView/useIntervalAnalytics';
import { useMapFilters, useMapFilterPersistence, useFilterUrlSync, useLinkPathRewrite } from './intervalView/useMapFilters';
import { useHoveredBranch, useStopBackTarget, useStopCardBack, useMissingSelection, useSelectionClearing, useSelectionDismissEffects } from './intervalView/useSelectionState';
import { useConnectionsBar, usePendingRouteHandoffs, useLiveHandoff, useSelectionLinkSync } from './intervalView/useRouteHandoffs';
import { useCompareState, useCompareSides, useCompareView } from './intervalView/useCompareMode';
import { useViewportBounds, useMapErrorsCard, useMergedSearch, useResearchCounts, useSelectedRouteOutOfFilter, useFooterHeight } from './intervalView/useMapViewState';
import { useSearchedRouteCount } from './intervalView/useSearchedRouteCount';
import { MapFooterRow } from './intervalView/MapFooterRow';
import { SelectionCards } from './intervalView/SelectionCards';
import { HeaderControls } from './intervalView/HeaderControls';
import { NOW_PERIOD, nowTimezone, useNowDay } from '../utils/nowPeriod';
import { CompareMapPanes } from './intervalView/CompareMapPanes';
import { useHistoryAgencyOpen, useHistoryCompareSides, useHistoryOverlaySlug } from '../context/HistoryMapOverlay';
import { linkCompareMaps } from '../utils/compareMapSync';
import { moveMapView } from '../components/Interval/map/mapView';
import { mapRoutesKey, mapRoutesOf } from '../context/MapRoutes';

function Interval({ agencies, allAgencies, lightMode, setLightMode, query, setQuery, onStatsChange, resetViewKey, showUi = true, showSelectionUi = false, showRouteLayers = true, liveRoutesOnly = false, filterToAgencies = false, agencyFilterSlugs = null, focusAgencySlugs = null, onHistoryRouteClick, onInfoOpen, selectedAgencySlug, setSelectedAgencySlug, onAgencyCardClose, historyView, onMapDismiss, externalPanelOpen = false, pendingLiveRoute, onPendingLiveRouteHandled, pendingStop, onPendingStopHandled, pendingNightRoute, onPendingNightRouteHandled, bustangView = false, pendingBustangRoute, connectionsBar = null, onPendingBustangRouteHandled, routeCardExtra, stopCardExtra, fallbackMapBounds = null, searchFocused = false, setSearchFocused, hideFilterPanel = false, studioFilters = false, pageView = false, keptMapLink, day, setDay, onLayersChange, onViewportAgencySlugsChange, onCentreAgencySlugsChange, onMapRoutesChange, onNowTimezoneChange, onUserMoveMap, onSelectedMapAgencyChange, onSelectionActiveChange, onLiveRouteSelected, onCompareActiveChange, headerPortalContainer, settingsPortalContainer, studioSettingsSections, viewTabsPortalContainer, compareTabElsewhere, moreMenuPortalContainer, onMoreMenuDone, nightServiceView = false, nightServiceFrequency = DEFAULT_NIGHT_GRADE, setNightServiceFrequency, frequentServiceView = false, frequentServiceDays = ['Weekday'], frequentServiceFrequency = DEFAULT_FREQUENT_GRADE, frequentServiceWindow = 'daytime', setFrequentServiceDays, setFrequentServiceFrequency, setFrequentServiceWindow, showMapContext = false, showMatchPercentage = false, sidebarLeft, searchBarWidth, searchEnterRef, analyticsApp = 'frequency', hideLowQuality, setHideLowQuality, showMapLegend, setShowMapLegend, dataSaver, slowConnectionActive = false, slowPrompt = null, setDataSaver, exportEnabled = false, exportTitle = DEFAULT_EXPORT_TITLE, dayHeld = false, setDayFromClock }: IntervalProps) {
  const [addressParams] = useSearchParams();
  const searchParams = useMemo(() => (keptMapLink === null ? addressParams : new URLSearchParams(keptMapLink)), [keptMapLink, addressParams]);
  // Router path: Compare has its own address (/apps/compare); the link sync below also follows it.
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Population / income shading (beta trial, CIV-482). Off until chosen, never saved.
  const [contextMetric, setContextMetric] = useState<ContextMetric | null>(null);
  const [contextYear, setContextYear] = useState<number | null>(null);
  const [mapContextOpen, setMapContextOpen] = useState(false);
  // CIV-1092 corridor mode: a Settings switch, off until switched on (or opened with ?corridors=1
  // for review), never remembered.
  const [corridorsOn, setCorridorsOn] = useState(() => FEATURES.corridors && !!readUrlParam(searchParams, LINK_SWITCHES.corridors));
  const [mapContextView, setMapContextView] = useState<'agencies' | 'routes'>('routes');
  const [mapContextAgencyCount, setMapContextAgencyCount] = useState<number | null>(null);
  const [mapContextRouteCount, setMapContextRouteCount] = useState<number | null>(null);

  const initialMapCenter = useMemo(() => {
    return parseUrlView(searchParams);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ?area=<slug>: fit the map to that area. Explicit lat/lon/z win.
  const initialMapBounds = useMemo(
    () => (initialMapCenter ? null : parseAreaBounds(searchParams) ?? fallbackMapBounds),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // An area chosen in search: the map zooms to it like opening ?area=<slug>. The nonce re-fits a repeat pick.
  const [areaFocus, setAreaFocus] = useState<{ bbox: [number, number, number, number]; nonce: number } | null>(null);
  const handleSelectArea = useCallback((area: AreaSearchResult) => {
    setAreaFocus(prev => ({ bbox: area.bbox, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);
  const [selectedRoute, setSelectedRoute] = useState<string | null>(() => (pageView ? null : readUrlParam(searchParams, MAP_URL.route) ?? null));
  const [selectedStop, setSelectedStop] = useState<string | null>(() => (pageView ? null : readUrlParam(searchParams, MAP_URL.stop) ?? null));
  // CIV-6092: the stop picked on Live's vehicle card, while it is the selection: only that pick may leave an
  // already-visible stop put (useSelectionFraming). Cleared below once the selection moves on.
  const [vehicleCardStop, setVehicleCardStop] = useState<string | null>(null);
  // Research modes never show on-demand, so a shared link's on-demand mode (or ?ondemand=) is dropped there.
  const onDemandAllowed = viewAllowsOnDemand(mapViewKind({ nightServiceView, frequentServiceView, liveRoutesOnly }));
  const [onDemandStopAgencySlug, setOnDemandStopAgencySlug] = useState<string | null>(() => onDemandAllowed ? readUrlParam(searchParams, MAP_URL.onDemand) ?? null : null);
  useSelectionAnalytics({ analyticsApp, selectedRoute, selectedStop });
  // Debug-only: draw extra routes on the map in distinct colors, independent of the normal
  // single-route selection/sidebar/fit-bounds flow. ?highlight=agency::routeId,agency::routeId2 --
  // same key format as ?route=. Not surfaced in any UI; for investigating cases like #294 where
  // seeing whether two routes' shapes actually overlap settles the question faster than reasoning
  // about it in the abstract. Read-only from the URL on load, never written back.
  const [highlightRoutes] = useState<string[]>(() => readUrlParam(searchParams, MAP_URL.highlight) ?? []);
  const [disambiguationRoutes, setDisambiguationRoutes] = useState<string[] | null>(null);
  // #1957: a route or stop picked on Studio's own map lets go once a Studio page opens and takes the map's clicks.
  useEffect(() => {
    if (!pageView) return;
    setSelectedRoute(null);
    setSelectedStop(null);
    setDisambiguationRoutes(null);
    // The URL sync below keeps ?route= for a page, so the map's own picks are taken out of the address here.
    syncUrlParams({ ...urlParamUpdate(MAP_URL.route, null), ...urlParamUpdate(MAP_URL.stop, null), [ROUTE_CHOOSER_PARAM]: null });
  }, [pageView]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link's ?routes= chooser (CIV-919) waits here until those routes' agencies load, so it never
  // shows raw route keys. A link that also opens a route or stop shows that card instead.
  const [pendingRouteChooser, setPendingRouteChooser] = useState<string[] | null>(() => (
    readUrlParam(searchParams, MAP_URL.route) || readUrlParam(searchParams, MAP_URL.stop) ? null : parseRouteChooserParam(searchParams)
  ));
  const { hoveredBranch, setHoveredBranch } = useHoveredBranch();

  const handleOnDemandStopClick = useCallback((slug: string) => {
    setOnDemandStopAgencySlug(slug);
    setSelectedAgencySlug?.(null);
  }, [setSelectedAgencySlug]);

  const handleOnDemandZoneClick = useCallback(({ slug, zoneId }: { slug: string; zoneId: string }) => {
    setOnDemandStopAgencySlug(`${slug}::${zoneId}`);
    setSelectedAgencySlug?.(null);
  }, [setSelectedAgencySlug]);

  const selectedOnDemandSelection = onDemandStopAgencySlug;
  const selectedOnDemandSlug = resolveSelectedOnDemandSlug(onDemandStopAgencySlug, selectedAgencySlug, agencies);
  const selectedOnDemandZoneId = onDemandSelectionZoneId(selectedOnDemandSelection);

  useEffect(() => {
    syncUrlParams(urlParamUpdate(MAP_URL.onDemand, selectedOnDemandSelection));
  }, [selectedOnDemandSelection]);

  // An agency selection replaces route disambiguation. Keeping both active
  // leaves two sidebar cards competing for the same space.
  useEffect(() => {
    if (selectedAgencySlug && disambiguationRoutes?.length) setDisambiguationRoutes(null);
  }, [selectedAgencySlug, disambiguationRoutes]);


  const prevSearchFocused = useRef(searchFocused);
  const agencyCardRef = useRef<HTMLDivElement>(null);

  const stopBackTargetState = useStopBackTarget({ searchParams, selectedRoute, selectedStop, selectedAgencySlug, onDemandStopAgencySlug, searchFocused, onAgencyCardClose, setOnDemandStopAgencySlug, agencyCardRef });

  useEffect(() => {
    if (searchFocused && !prevSearchFocused.current) {
      setSelectedRoute(null);
      setSelectedStop(null);
      setDisambiguationRoutes(null);
      setHoveredBranch(null);
    }
    prevSearchFocused.current = searchFocused;
  }, [searchFocused, setHoveredBranch]);

  // The shared Now clock's zone (nowTimezone below): the open agency's, else the centre's, else the nearest in view;
  // null until the map has one, and whenever no agency is open, at the centre or in view.
  const [viewTimezone, setViewTimezone] = useState<string | null>(null);
  const {
    maxHeadway, setMaxHeadway,
    selectedAgencies, setSelectedAgenciesByUser, addAgencyToLink,
    agencyUrlRuleRef, agencySelectionUserChangedRef,
    selectedModes, setSelectedModes,
    period, setPeriod, periodSetting, setPeriodNow,
    hideSpan, setHideSpan,
    hideLimitedService, setHideLimitedService,
    livePollingOnly, setLivePollingOnly,
  } = useMapFilters({ searchParams, keptMapLink, agencies, onDemandAllowed, nowTimezone: viewTimezone });
  // CIV-6062: the settings the map draws by. In History they are History's own Frequency, Day and Time, the ones its chips
  // show, with every mode and every agency History covers: it has no chip for either, so one carried over would hide routes unseen.
  // They reach the map with History's agency filter, once the top bar has folded (CIV-1567).
  const historyOnMap = historyView && filterToAgencies ? historyView : null;
  const drawn = useDrawnFilters(historyOnMap?.view ?? null, { maxHeadway, day, period, modes: selectedModes, agencies: selectedAgencies }, agencies, agencyFilterSlugs);
  const historyAgencyOpen = useHistoryAgencyOpen();

  // Compare mode (beta): side A is the normal day, time and frequency; side B has its own day, time
  // and frequency. Modes, agencies and the irregular-route settings are shared by both maps.
  const isPhoneScreen = useMediaQuery(PHONE_MEDIA_QUERY);
  // From 768 up the on-demand failed notice sits in the footer row beside the agencies loading pill (CIV-1057, Ryan:
  // "Just move the on demand notice to beside the 6/11 networks then"). Narrower, the row has no room once the counts
  // load, so 640-767 keeps the centred spot above the row and phones show it in the map's "Error" pill.
  const footerHasNoticeRoom = useMediaQuery(FOOTER_NOTICE_MEDIA_QUERY);
  const onDemandStatus = useOnDemandStatus();
  // #1635: only where the map draws on-demand areas (the same test as MapCanvas's); Studio draws none, so no notice.
  const onDemandFailedInFooter = footerHasNoticeRoom && onDemandStatus === 'error' && FEATURES.onDemand
    && mapDrawsOnDemand(mapViewKind({ nightServiceView, frequentServiceView, liveRoutesOnly }), drawn.modes, showRouteLayers, drawn.maxHeadway);
  const compareAvailable = phoneModeFlags(isPhoneScreen).compareMode && showRouteLayers && !nightServiceView
    && !frequentServiceView && !liveRoutesOnly && !filterToAgencies;
  const { compareSide, setCompareSide, compareActive, compareLinked, setCompareLinked } = useCompareState({ searchParams, pathname, compareAvailable, day, period, maxHeadway });

  useFilterAnalytics({ agencies, analyticsApp, day, hideSpan, livePollingOnly, maxHeadway, period, selectedAgencies, selectedModes });

  // Frequent Service draws its route card over the research info card, so a selection there counts too.
  const selectionUiVisible = (showSelectionUi || frequentServiceView) && (!!selectedRoute || !!selectedStop || !!disambiguationRoutes?.length || !!selectedAgencySlug);
  const showSidebar = showUi || selectionUiVisible;

  useEffect(() => {
    const selectedAgency = selectedRoute?.split('::')[0] ?? selectedStop?.split('::')[0] ?? selectedAgencySlug ?? null;
    onSelectedMapAgencyChange?.(selectedAgency);
  }, [onSelectedMapAgencyChange, selectedRoute, selectedStop, selectedAgencySlug]);

  useEffect(() => {
    onSelectionActiveChange?.(selectionUiVisible);
  }, [onSelectionActiveChange, selectionUiVisible]);

  const { bounds, mapZoom, onBoundsChange, boundsB, zoomB, onBoundsChangeB } = useViewportBounds({ initialMapCenter, initialMapBounds, agencies });
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const nearbyPanelRef = useRef<HTMLDivElement>(null);
  const onLocate = useCallback((lat: number, lon: number) => setUserLocation({ lat, lon }), []);
  const clearUserLocation = useCallback(() => setUserLocation(null), []);
  const [isTilesLoading, setIsTilesLoading] = useState(false);
  const [isBasemapLoading, setIsBasemapLoading] = useState(false);

  // The map draws its routes from the tiles. Agency JSON is fetched first for what is selected or
  // pending, and for the rest of the viewport only after the tiles settle (or at once for modes that
  // draw from it, and when the search box is open for its suggestions).
  const viewportLoadOpen = useViewportLoadGate(isTilesLoading);
  const compareViewB = compareSideBView(compareLinked, { bounds, zoom: mapZoom }, { bounds: boundsB, zoom: zoomB });
  // Unlinked, map B may sit over agencies map A is not near: they load first, like a selected route's.
  const compareBSlugKey = useMemo(
    () => (compareActive && !compareLinked ? viewportAgencySlugs(agencies, compareViewB.bounds, compareViewB.zoom).sort().join('|') : ''),
    [compareActive, compareLinked, agencies, compareViewB.bounds, compareViewB.zoom],
  );
  const priorityAgencySlugs = useMemo(() => {
    const slugOf = (key: string | null | undefined) => (key ? key.split('::')[0] : null);
    const stopBackRouteSlug = selectedStop && stopBackTargetState?.kind === 'route' ? slugOf(stopBackTargetState.route) : null;
    return [slugOf(selectedRoute), slugOf(selectedStop), stopBackRouteSlug, pendingLiveRoute?.slug, pendingNightRoute?.slug, pendingBustangRoute?.slug, ...(pendingRouteChooser ?? []).map(slugOf)]
      .filter((slug): slug is string => !!slug)
      .filter((slug, index, slugs) => slugs.indexOf(slug) === index)
      .concat(compareBSlugKey ? compareBSlugKey.split('|') : []);
  }, [selectedRoute, selectedStop, stopBackTargetState, pendingLiveRoute?.slug, pendingNightRoute?.slug, pendingBustangRoute?.slug, pendingRouteChooser, compareBSlugKey]);
  const { layers, loadedCount, requestedCount, isLoading, failedSlugs, unpublishedSlugs } = useAgencyData(agencies, bounds, {
    searchQuery: searchFocused ? query : '',
    zoom: mapZoom,
    dataSaver: dataSaver || slowConnectionActive,
    selectedAgencySlug,
    priorityAgencySlugs,
    urgentViewport: searchFocused || nightServiceView || frequentServiceView || userLocation !== null || compareActive,
    viewportLoadOpen,
    // CIV-5061: the one day the regular map reads; the views that read several days (compare, night, frequent service) read whole agencies.
    days: compareActive || nightServiceView || frequentServiceView ? undefined : [drawn.day],
  });
  const countsReady = mapCountsReady({ showMapContext, isLoading, inViewRouteCount: mapContextRouteCount });


  useEffect(() => {
    onLayersChange?.(layers);
  }, [layers, onLayersChange]);

  const viewportSlugKey = useMemo(() => viewportAgencySlugs(agencies, bounds, mapZoom).sort().join('|'), [agencies, bounds, mapZoom]);
  // CIV-1092: the "Combine shared stretches" switch shows only where an agency in view has a published stretches file.
  const stretchesAvailable = useStretchesAvailable(agencies, viewportSlugKey, FEATURES.corridors);
  // #1692: an agency credited only for its feed's publisher (511) shows that publisher's line, not its own name.
  // CIV-3120 (Ryan, 2026-11-27: "Credit an agency in the pill only while at least one of its routes is drawn on the map"):
  // the agencies with a route drawn, from the same drawn routes the route count reads (MapCanvas → drawnAgencySlugs).
  const [drawnSlugKey, setDrawnSlugKey] = useState('');
  const drawnAgencySlugs = useMemo(() => (drawnSlugKey ? drawnSlugKey.split('|') : []), [drawnSlugKey]);
  useEffect(() => {
    onViewportAgencySlugsChange?.(viewportSlugKey ? viewportSlugKey.split('|') : []);
  }, [viewportSlugKey, onViewportAgencySlugsChange]);
  const centreSlugKey = useMemo(() => centreAgencySlugs(agencies, bounds).sort().join('|'), [agencies, bounds]);
  // Agencies in view by their area touching the screen (the Agencies chip's test), for Now's nearest-in-view step.
  const inViewSlugKey = useMemo(() => agencies.filter(a => bboxInViewport(a, bounds)).map(a => a.slug).sort().join('|'), [agencies, bounds]);
  const [centreLat, centreLon] = bounds ? viewportCenter(bounds) : [null, null] as const;
  const historyOverlaySlug = useHistoryOverlaySlug();
  // The agency open now (History's own first in History): its route, stop, card or on-demand selection, read live on
  // every change, so Now never keeps the zone of an agency opened earlier.
  const nowOpenSlug = (historyView ? historyOverlaySlug : null) ?? selectedRoute?.split('::')[0] ?? selectedStop?.split('::')[0] ?? selectedAgencySlug ?? onDemandStopAgencySlug?.split('::')[0] ?? null;
  // The one shared Now clock (nowTimezone): open agency, else nearest at the centre, else nearest in view; never the viewer's.
  useEffect(() => {
    setViewTimezone(nowTimezone(agencies, {
      openSlug: nowOpenSlug,
      centreSlugs: centreSlugKey ? centreSlugKey.split('|') : [],
      inViewSlugs: inViewSlugKey ? inViewSlugKey.split('|') : [],
      centre: centreLat != null && centreLon != null ? { lat: centreLat, lon: centreLon } : null,
    }));
  }, [agencies, nowOpenSlug, centreSlugKey, inViewSlugKey, centreLat, centreLon]);
  // History's Now (held by App) reads this same clock.
  useEffect(() => { onNowTimezoneChange?.(viewTimezone); }, [viewTimezone, onNowTimezoneChange]);
  // While Time is Now, the day comes from this same clock as the hour, so the pair always occurs at the agency:
  // an unclaimed day (no link day, no saved day, no pick this visit; dayHeld, held by App) follows viewTimezone's
  // service day, corrected when a zone arrives and rolled at the 6 AM change while the page stays open.
  const clockDay = useNowDay(periodSetting === NOW_PERIOD && !dayHeld, viewTimezone);
  useEffect(() => {
    if (periodSetting !== NOW_PERIOD || dayHeld || !viewTimezone || clockDay === day) return;
    (setDayFromClock ?? setDay)(clockDay);
  }, [periodSetting, dayHeld, viewTimezone, clockDay, day, setDay, setDayFromClock]);
  useEffect(() => {
    onCentreAgencySlugsChange?.(centreSlugKey ? centreSlugKey.split('|') : []);
  }, [centreSlugKey, onCentreAgencySlugsChange]);

  // Near You sits in the left card slot (CIV-930), so it shows only while no other card is there. A route
  // opened from it gets "← Near You", which closes the route and shows Near You again.
  const [nearYouRoute, setNearYouRoute] = useState<string | null>(null);
  useEffect(() => { if (!userLocation) setNearYouRoute(null); }, [userLocation]);
  const nearYouCovered = !!(selectedRoute || selectedStop || selectedAgencySlug || onDemandStopAgencySlug
    || disambiguationRoutes?.length || mapContextOpen || searchOverlayHidesPanel(searchFocused, query));
  const { phoneMapErrors, setPhoneMapErrors, listedMapErrors, setListedMapErrors, phoneErrorsInRow, countsRowShown, mapErrorsPanelRef } = useMapErrorsCard({ isPhoneScreen, showUi, nightServiceView });
  const mapErrorsShown = (showUi || countsRowShown) && !!listedMapErrors && !nearYouCovered;
  const nearYouShown = showUi && !!userLocation && !nearYouCovered && !mapErrorsShown;
  const openNearYouRoute = useCallback((key: string | null) => {
    setNearYouRoute(key);
    setSelectedRoute(key);
  }, []);
  // A route opened from the Night Service list gets "← Overnight service", which closes the route and puts the
  // map back where the list was (#1326). Other routes keep their agency card as the back target.
  const [nightListRoute, setNightListRoute] = useState<ListOpenedRoute | null>(null);
  useEffect(() => { if (!nightServiceView && !bustangView) setNightListRoute(null); }, [nightServiceView, bustangView]);

  const { focusRoutes, connectionsBarControls } = useConnectionsBar({ connectionsBar, selectedRoute, day, layers });
  // Once another route (or none) is open, the list no longer opened what is shown.
  useEffect(() => {
    setNightListRoute(current => (current && current.routeKey !== selectedRoute ? null : current));
  }, [selectedRoute]);

  useEffect(() => {
    if (!nearYouShown) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (nearbyPanelRef.current?.contains(target) || isInCardLayer(target)) return;
      if ((target as Element).closest?.(`[aria-label="${LOCATE_ME_LABEL}"]`)) return;
      clearUserLocation();
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [nearYouShown, clearUserLocation]);

  const nearbyRoutes = useNearbyRoutes(userLocation, layers, day, period);
  // Bustang connections draws its agencies' routes at any frequency, whatever the map's own (hidden) filters say: Bustang
  // runs a few trips a day, so a saved frequency, span or limited-service filter would hide the very routes the view is
  // about. The saved filters themselves stay as they are.
  const mapMaxHeadway = bustangView ? Infinity : drawn.maxHeadway;
  // CIV-4443 (Ryan picked 1): an agency whose schedule has been over 90 days ended stays listed but its lines aren't drawn or counted.
  const drawnAgencies = useMemo(() => slugsWithFigures(drawn.agencies, allAgencies ?? agencies), [drawn.agencies, allAgencies, agencies]);
  // The night and frequent-service overlays draw from the loaded layers, and a focus view names its agencies: both leave long-ended agencies out too.
  const longEnded = useMemo(() => longEndedSlugs(allAgencies ?? agencies), [allAgencies, agencies]);
  const overlayLayers = useMemo(() => (nightServiceView || frequentServiceView) && longEnded.size > 0
    ? Object.fromEntries(Object.entries(layers).filter(([slug]) => !longEnded.has(slug))) as typeof layers
    : layers, [layers, longEnded, nightServiceView, frequentServiceView]);
  const drawnFocusSlugs = useMemo(() => focusAgencySlugs && longEnded.size > 0 ? focusAgencySlugs.filter(slug => !longEnded.has(slug)) : focusAgencySlugs, [focusAgencySlugs, longEnded]);
  const { stats, matchingRoutes, searchMatches, searchMatchResults: loadedRouteMatches, searchStopMatchResults: loadedStopMatches, matchesQuery, q, filteredLayers, mapFilteredLayers, routesForStop, tileFilter } = useIntervalStats(layers, {
    query,
    maxHeadway: mapMaxHeadway,
    agencies: drawnAgencies,
    modes: drawn.modes,
    day: drawn.day,
    period: drawn.period,
    selectedStop,
    selectedRoute,
    bounds,
    hideSpan: hideSpan && !bustangView,
    hideLimitedService: hideLimitedService && !bustangView,
    livePollingOnly,
    hoveredBranch,
  });
  const searchedRouteCount = useSearchedRouteCount({ off: showMapContext, routes: matchingRoutes, typed: q, agencies, layers, selected: drawn.agencies, bounds });
  // CIV-5794: the routes the map's filters keep, reported for Studio's pages (MapRoutes), only when they change.
  const mapRoutesNow = useMemo(() => mapRoutesOf(mapFilteredLayers), [mapFilteredLayers]);
  const mapRoutesId = mapRoutesKey(mapRoutesNow);
  useEffect(() => { onMapRoutesChange?.(mapRoutesNow); }, [mapRoutesId, onMapRoutesChange]); // eslint-disable-line react-hooks/exhaustive-deps

  const { indexSearch, searchMatchResults, searchStopMatchResults } = useMergedSearch({ agencies, searchFocused, query, bounds, layers, loadedRouteMatches, loadedStopMatches });

  // Side B runs the shared filter with its own day, time and frequency. With compare off it gets
  // no layers, so the extra pass costs nothing.
  const { compareA, compareB } = useCompareSides({ day, period, periodFollowsNow: periodSetting === NOW_PERIOD, maxHeadway, compareSide, nowTimezone: viewTimezone });
  const compareStats = useIntervalStats(compareActive ? layers : EMPTY_LAYERS, {
    query,
    maxHeadway: compareB.maxHeadway,
    agencies: drawnAgencies,
    modes: selectedModes,
    day: compareB.day,
    period: compareB.period,
    selectedStop,
    selectedRoute,
    bounds: compareViewB.bounds,
    hideSpan,
    hideLimitedService,
    livePollingOnly,
    hoveredBranch,
  });

  // Linked (the default), the two maps share one view: whichever one the user moves leads. Unlinked,
  // each map moves on its own. Linking again snaps B to A's view. Resets to linked whenever compare opens.
  const [mapA, setMapA] = useState<maplibregl.Map | null>(null);
  const [mapB, setMapB] = useState<maplibregl.Map | null>(null);
  const compareView = useCompareView({ compareActive, compareLinked, setCompareLinked, compareSide, setCompareSide, compareA, compareB, mapA, mapB, onCompareActiveChange, navigate });
  // CIV-4921 (dev-only History Compare): History sets each half's year; the two maps move together as Compare's do.
  const historyCompareSides = useHistoryCompareSides();
  const historyCompare = historyView ? historyCompareSides : null;
  useEffect(() => {
    if (!historyCompare || !compareLinked || !mapA || !mapB) return;
    return linkCompareMaps(mapA, mapB);
  }, [historyCompare, compareLinked, mapA, mapB]);
  const { startCompare, exitCompare } = compareView;
  const routeCardBack = useMemo(() => {
    const target = resolveRouteCardBack({ selectedRoute, nightServiceView, bustangView, nightListRoute, nearYouRoute, hasUserLocation: !!userLocation });
    if (target?.kind === 'nearYou') return { to: NEAR_YOU_TITLE, onClick: () => setSelectedRoute(null) };
    if (target?.kind === 'nightList' || target?.kind === 'bustangList') {
      return {
        to: target.kind === 'nightList' ? NIGHT_LIST_TITLE : BUSTANG_LIST_TITLE,
        onClick: () => {
          setSelectedRoute(null);
          setNightListRoute(null);
          if (target.camera && mapA) moveMapView(mapA, 'user-pick', { jump: target.camera });
        },
      };
    }
    return undefined;
  }, [selectedRoute, nightServiceView, bustangView, nightListRoute, nearYouRoute, userLocation, mapA]);

  const { researchCounts, researchEmptyNotice } = useResearchCounts({ nightServiceView, nightServiceFrequency, frequentServiceView, frequentServiceDays, frequentServiceFrequency, frequentServiceWindow, selectedModes, layers: overlayLayers, agencies, isLoading });
  // The agencies here that are switched off in the Agencies menu, by the menu's own in-view test (CIV-5801).
  const offAgenciesInView = useMemo(() => agencies.filter(a => !drawn.agencies.has(a.slug) && !longEnded.has(a.slug) && bboxInViewport(a, bounds)).map(a => a.slug), [agencies, drawn.agencies, longEnded, bounds]);
  const filtersEmptyNotice = filtersEmptyView({ filtersShown: showUi || studioFilters || (!!historyOnMap && !historyAgencyOpen), modes: drawn.modes, offAgencyInView: !historyOnMap && offAgenciesInView.length > 0, compareActive, researchView: nightServiceView || frequentServiceView, countsReady, stats, inViewRouteCount: showMapContext ? mapContextRouteCount : null, maxHeadway: mapMaxHeadway, period: drawn.period, day: drawn.day });

  const selectedRouteOutOfFilter = useSelectedRouteOutOfFilter({ selectedRoute, frequentServiceView, nightServiceView, bustangView, maxHeadway, period, day, layers, selectedAgencies, selectedModes, hideSpan, hideLimitedService, livePollingOnly, routesForStop });

  useMapFilterPersistence({ maxHeadway, day, dayHeld, hideSpan, hideLimitedService, selectedAgencies, agencies, selectedModes, agencyUrlRuleRef, agencySelectionUserChangedRef, keptMapLink });

  useEffect(() => {
    onStatsChange?.(stats);
  }, [stats, onStatsChange]);
  usePendingRouteHandoffs({ layers, day, mapA, setSelectedRoute, setSelectedStop, setVehicleCardStop, setDisambiguationRoutes, setNightListRoute, pendingLiveRoute, onPendingLiveRouteHandled, pendingNightRoute, onPendingNightRouteHandled, pendingBustangRoute, onPendingBustangRouteHandled, pendingStop, onPendingStopHandled });
  // The vehicle card's mark stands only while its pick is the selection: a later ordinary pick of the same stop flies again.
  useEffect(() => { if (vehicleCardStop && vehicleCardStop !== selectedStop) setVehicleCardStop(null); }, [vehicleCardStop, selectedStop]);

  // Clear map selection states when switching away from the Frequency app
  useEffect(() => {
    if (!showUi && !showSelectionUi) {
      setSelectedRoute(null);
      setSelectedStop(null);
      setDisambiguationRoutes(null);
      setOnDemandStopAgencySlug(null);
      setSelectedAgencySlug?.(null);
    }
  }, [showUi, showSelectionUi, setSelectedAgencySlug]);

  useEffect(() => { if (selectedRoute) { setOnDemandStopAgencySlug(null); onAgencyCardClose?.(); } }, [selectedRoute, onAgencyCardClose]);
  useEffect(() => { if (selectedStop) { setOnDemandStopAgencySlug(null); onAgencyCardClose?.(); } }, [selectedStop, onAgencyCardClose]);

  const stopCardBack = useStopCardBack({ stopBackTargetState, agencies, layers, setSelectedStop, setSelectedRoute, setOnDemandStopAgencySlug, setSelectedAgencySlug });
  useEffect(() => { setHoveredBranch(null); }, [selectedRoute, selectedStop, setHoveredBranch]);

  const { clearMapSelection, closeAgencyCard, dismissMapSelection } = useSelectionClearing({ setSelectedRoute, setSelectedStop, setDisambiguationRoutes, setHoveredBranch, setOnDemandStopAgencySlug, onAgencyCardClose, clearUserLocation, onMapDismiss });

  const { missingRoute, setMissingRoute, missingLinkCard, dismissMissingLinkCard } = useMissingSelection({ agencies, allAgencies, selectedRoute, selectedStop, selectedAgencySlug, searchFocused, onDemandStopAgencySlug, layers, day, clearMapSelection, onLiveRouteSelected, setSelectedRoute, setSelectedStop, setOnDemandStopAgencySlug, onMovedRoute: addAgencyToLink });

  useSelectionDismissEffects({ selectedRoute, selectedStop, disambiguationRoutes, selectedAgencySlug, onDemandStopAgencySlug, externalPanelOpen, setSearchFocused, dismissMapSelection });

  const { liveOverlay, handedToLiveRef, liveMapRoute } = useLiveHandoff({ onLiveRouteSelected, selectedRoute, layers, setSelectedRoute });

  useSelectionLinkSync({ selectedRoute, selectedStop, pageView, handedToLiveRef, stopBackTargetState, disambiguationRoutes, setDisambiguationRoutes, pendingRouteChooser, setPendingRouteChooser, selectedAgencySlug, onDemandStopAgencySlug, showUi, showSelectionUi, layers, failedSlugs });

  // Sync filter state (maxHeadway, period) to URL for active view persistence (refresh/share).
  useFilterUrlSync({ maxHeadway, periodSetting, keptMapLink });
  // CIV-4422: the map's Time pickers offer Now (History and Compare keep their own periods).
  const periodNow = useMemo(() => ({ active: periodSetting === NOW_PERIOD, pick: setPeriodNow, disabled: agencies.length > 0 && !viewTimezone, clock: { timezone: viewTimezone, needsZone: true } }), [periodSetting, setPeriodNow, agencies.length, viewTimezone]);
  useLinkPathRewrite({ pathname, showUi, showSelectionUi, maxHeadway, periodSetting, hideSpan, hideLimitedService, selectedRoute, selectedStop, selectedOnDemandSelection, agencies, selectedAgencies, selectedModes, compareActive, compareSide });

  // Search-result hover → highlight that route on the map, fading the rest
  const [hoveredSearchRoute, setHoveredSearchRoute] = useState<string | null>(null);
  useEffect(() => {
    if (!searchFocused) setHoveredSearchRoute(null);
  }, [searchFocused]);

  const { footerRowRef, footerHeight } = useFooterHeight();

  // The settings panel's, in its two places.
  const filterPanelProps = {
    lightMode, setLightMode, hideSpan, hideLimitedService, setHideSpan, setHideLimitedService, livePollingOnly,
    setLivePollingOnly, onInfoOpen, maxHeadway, setMaxHeadway, selectedModes, setSelectedModes, day, setDay, period,
    setPeriod, periodNow, agencies, allAgencies, selectedAgencies, bounds, hideLowQuality, setHideLowQuality,
    showMapLegend, setShowMapLegend, dataSaver, setDataSaver,
    corridorsOn, setCorridorsOn: FEATURES.corridors && stretchesAvailable && !nightServiceView && !frequentServiceView && !compareActive ? setCorridorsOn : undefined,
    limitedServiceRouteCount: isLoading ? null : stats?.limitedService ?? null,
    inFrequency: showUi,
    setSelectedAgencies: setSelectedAgenciesByUser,
    compare: compareAvailable ? { side: compareActive ? compareSide : null, onStart: startCompare, onExit: exitCompare, onChange: setCompareSide } : undefined,
  };
  // The map's and the comparison map's; each still passes its own layers, day, filters and callbacks.
  const sharedMapProps = {
    periodFollowsNow: historyOnMap ? !!historyOnMap.periodNow?.active : periodSetting === NOW_PERIOD,
    corridorsOn: FEATURES.corridors && stretchesAvailable && corridorsOn && !compareActive,
    contextMetric, agencies, layers: overlayLayers, selectedRoute, highlightRoutes, hoveredSearchRoute, hoveredBranch,
    setSelectedRoute, selectedStop, setSelectedStop, vehicleCardStop, setDisambiguationRoutes, lightMode, resetViewKey, areaFocus,
    onLocate, mapContextOpen, mapContextView, showRouteLayers, liveRoutesOnly, filterToAgencies, agencyFilterSlugs, focusAgencySlugs: drawnFocusSlugs,
    onHistoryRouteClick, selectedAgencySlug, setSelectedAgencySlug, selectedOnDemandZoneId, nightServiceView,
    nightServiceFrequency, exportTitle, frequentServiceView, frequentServiceDays, frequentServiceFrequency,
    frequentServiceWindow, selectedModes: drawn.modes, selectedAgencies: drawn.agencies, initialMapCenter, initialMapBounds, setQuery,
    onMapDismiss, sidebarLeft, searchBarWidth,
    onOnDemandStopClick: handleOnDemandStopClick,
    onOnDemandZoneClick: handleOnDemandZoneClick,
    selectedOnDemandSlug: selectedRoute || selectedStop ? null : selectedOnDemandSlug,
    agencyDataLoading: isLoading,
    agencyDataFailedCount: failedSlugs.size,
    onClearSelection: clearMapSelection,
  };
  return (
    // #1792: in Compare every sidebar card opens below map A's filter pill (Panel reads this).
    <CompareCardTopProvider top={comparePanelTop(compareActive, searchFocused, query)}>
    <div className={`relative w-full h-full transition-colors ${TRANSITION_BASE}`} style={mapFooterStyle(footerHeight)}>

      <CompareMapPanes
        compareView={compareView} compareActive={compareActive} compareA={compareA} compareB={compareB} compareSide={compareSide} compareLinked={compareLinked} setCompareLinked={setCompareLinked} setCompareSide={setCompareSide}
        sharedMapProps={sharedMapProps} compareStats={compareStats} setDay={setDay} setPeriod={setPeriod} setPeriodNow={setPeriodNow} setMaxHeadway={setMaxHeadway}
        filteredLayers={filteredLayers} mapFilteredLayers={mapFilteredLayers} mapMaxHeadway={mapMaxHeadway} period={drawn.period} q={q} day={drawn.day} hideSpan={hideSpan} bustangView={bustangView}
        matchesQuery={matchesQuery} routesForStop={routesForStop} tileFilter={tileFilter} liveMapRoute={liveMapRoute} focusRoutes={focusRoutes}
        onBoundsChange={onBoundsChange} onBoundsChangeB={onBoundsChangeB} onUserMoveMap={onUserMoveMap} showMapContext={showMapContext} exportEnabled={exportEnabled} pageView={pageView}
        initialMapCenter={initialMapCenter} onDemandAllowed={onDemandAllowed} searchParams={searchParams}
        setContextYear={setContextYear} setMapContextOpen={setMapContextOpen} setMapContextAgencyCount={setMapContextAgencyCount} setMapContextRouteCount={setMapContextRouteCount}
        setDrawnSlugKey={setDrawnSlugKey} setIsTilesLoading={setIsTilesLoading} setIsBasemapLoading={setIsBasemapLoading} historyCompare={historyCompare} setPhoneMapErrors={setPhoneMapErrors} now={periodNow}
        setMapA={setMapA} setMapB={setMapB}
      />

      {/* CIV-5801: the filters leave no route in view: say so, with one click to show all routes (N147). */}
      {filtersEmptyNotice && <MapNote action={{ label: SHOW_ALL_ROUTES, onClick: () => {
        if (historyOnMap) { historyOnMap.setView({ ...historyOnMap.view, maxHeadway: Infinity }); return; }
        setMaxHeadway(Infinity);
        if (filtersEmptyNotice.clears !== 'frequency') setSelectedModes(new Set());
        if (filtersEmptyNotice.clears === 'agencies') setSelectedAgenciesByUser(new Set([...selectedAgencies, ...offAgenciesInView]));
      } }}>{filtersEmptyNotice.text}</MapNote>}
      <PageMapKey shown={showMapLegend} lightMode={lightMode} ownKey={!!nightServiceView || !!frequentServiceView} live={liveRoutesOnly} pageView={!!pageView} contextMetric={contextLayerAvailable() ? contextMetric : null} />

      <MapFooterRow
        footerRowRef={footerRowRef} compareActive={compareActive} contextMetric={contextMetric} contextYear={contextYear} liveOverlay={liveOverlay} agencies={agencies}
        drawnAgencySlugs={drawnAgencySlugs} onInfoOpen={onInfoOpen} countsRowShown={countsRowShown} isLoading={isLoading} isTilesLoading={isTilesLoading}
        isBasemapLoading={isBasemapLoading} onDemandFailedInFooter={!!onDemandFailedInFooter} stats={stats} searchedRouteCount={searchedRouteCount} researchCounts={researchCounts}
        researchEmptyNotice={researchEmptyNotice} filtersEmptyShown={!!filtersEmptyNotice} failedSlugs={failedSlugs} phoneErrorsInRow={phoneErrorsInRow} loadedCount={loadedCount} requestedCount={requestedCount}
        listedMapErrors={listedMapErrors} setListedMapErrors={setListedMapErrors} phoneMapErrors={phoneMapErrors} frequentServiceView={frequentServiceView}
        frequentServiceFrequency={frequentServiceFrequency} nightServiceView={nightServiceView} nightServiceFrequency={nightServiceFrequency} countsReady={countsReady}
        showMapContext={showMapContext} mapContextRouteCount={mapContextRouteCount} mapContextAgencyCount={mapContextAgencyCount} mapContextOpen={mapContextOpen}
        mapContextView={mapContextView} setMapContextView={setMapContextView} setMapContextOpen={setMapContextOpen} showMatchPercentage={showMatchPercentage}
      />

      <SelectionCards
        showUi={showUi} showSelectionUi={showSelectionUi} agencies={agencies} layers={layers} day={day} period={period} maxHeadway={maxHeadway} selectedModes={selectedModes}
        hideSpan={hideSpan} hideLimitedService={hideLimitedService} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth} onInfoOpen={onInfoOpen}
        onAgencyCardClose={onAgencyCardClose} searchFocused={searchFocused} query={query} selectedRoute={selectedRoute} setSelectedRoute={setSelectedRoute}
        selectedStop={selectedStop} selectedAgencySlug={selectedAgencySlug} setSelectedAgencySlug={setSelectedAgencySlug} disambiguationRoutes={disambiguationRoutes}
        selectedOnDemandSlug={selectedOnDemandSlug} selectedOnDemandZoneId={selectedOnDemandZoneId} setOnDemandStopAgencySlug={setOnDemandStopAgencySlug}
        handleOnDemandZoneClick={handleOnDemandZoneClick} agencyCardRef={agencyCardRef} closeAgencyCard={closeAgencyCard} clearMapSelection={clearMapSelection}
        missingRoute={missingRoute} setMissingRoute={setMissingRoute} missingLinkCard={missingLinkCard} dismissMissingLinkCard={dismissMissingLinkCard} failedSlugs={failedSlugs}
        unpublishedSlugs={unpublishedSlugs} mapErrorsShown={mapErrorsShown} mapErrorsPanelRef={mapErrorsPanelRef} listedMapErrors={listedMapErrors} nearYouShown={nearYouShown}
        nearbyPanelRef={nearbyPanelRef} nearbyRoutes={nearbyRoutes} isLoading={isLoading} openNearYouRoute={openNearYouRoute} userLocation={userLocation}
      />

      {viewTabsPortalContainer && (compareAvailable || compareTabElsewhere) && createPortal(
        <CompareTab active={compareActive} onStart={compareAvailable ? startCompare : compareTabElsewhere!} onExit={exitCompare} />,
        viewTabsPortalContainer,
      )}

      {moreMenuPortalContainer && compareAvailable && createPortal(
        <CompareMenuItem active={compareActive} onStart={startCompare} onExit={exitCompare} onDone={() => onMoreMenuDone?.()} />,
        moreMenuPortalContainer,
      )}
      <HeaderControls
        headerPortalContainer={headerPortalContainer} settingsPortalContainer={settingsPortalContainer} studioSettingsSections={studioSettingsSections} showUi={showUi} hideFilterPanel={hideFilterPanel} nightServiceView={nightServiceView} historyView={historyView}
        connectionsBar={connectionsBar} studioFilters={studioFilters} studioPage={pageView} selectedModes={selectedModes} setSelectedModes={setSelectedModes} allAgencies={allAgencies}
        agencies={agencies} selectedAgencies={selectedAgencies} setSelectedAgenciesByUser={setSelectedAgenciesByUser} bounds={bounds} maxHeadway={maxHeadway}
        setMaxHeadway={setMaxHeadway} day={day} setDay={setDay} period={period} setPeriod={setPeriod} periodNow={periodNow} frequentServiceView={frequentServiceView}
        frequentServiceDays={frequentServiceDays} setFrequentServiceDays={setFrequentServiceDays} frequentServiceFrequency={frequentServiceFrequency}
        setFrequentServiceFrequency={setFrequentServiceFrequency} frequentServiceWindow={frequentServiceWindow} setFrequentServiceWindow={setFrequentServiceWindow}
        nightServiceFrequency={nightServiceFrequency} setNightServiceFrequency={setNightServiceFrequency} compareActive={compareActive}
        connectionsBarControls={connectionsBarControls} filterPanelProps={filterPanelProps} contextMetric={contextMetric} setContextMetric={setContextMetric}
        isLoading={isLoading} stats={stats}
      />

      <div className={`transition-opacity ${TRANSITION_BASE} ${showSidebar ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
      <SidebarControls
        slowPrompt={slowPrompt}
        query={query}
        setQuery={setQuery}
        searchFocused={searchFocused}
        setSearchFocused={setSearchFocused}
        onSearchRouteHover={setHoveredSearchRoute}
        searchMatches={searchMatches}
        searchMatchResults={searchMatchResults}
        searchStopMatchResults={searchStopMatchResults}
        searchPending={indexSearch.pending}
        maxHeadway={maxHeadway}
        agencies={agencies}
        period={period}
        setPeriod={setPeriod}
        selectedStop={selectedStop}
        setSelectedStop={setSelectedStop}
        selectedRoute={selectedRoute}
        setSelectedRoute={setSelectedRoute}
        disambiguationRoutes={disambiguationRoutes}
        setDisambiguationRoutes={setDisambiguationRoutes}
        layers={layers}
        currentDay={day}
        hideSpan={hideSpan}
        setSelectedAgencySlug={setSelectedAgencySlug}
        onSelectArea={handleSelectArea}
        nightServiceView={nightServiceView}
        sidebarLeft={sidebarLeft}
        searchBarWidth={searchBarWidth}
        analyticsApp={analyticsApp}
        bounds={bounds}
        hoveredBranch={hoveredBranch}
        setHoveredBranch={setHoveredBranch}
        selectedRouteOutOfFilter={selectedRouteOutOfFilter && !compareActive}
        compareActive={compareActive}
        compareSideB={compareActive ? compareSide : null}
        setCompareSideB={setCompareSide}
        onInfoOpen={onInfoOpen}
        searchEnterRef={searchEnterRef}
        stopBack={stopCardBack}
        routeBack={routeCardBack}
        routeCardExtra={routeCardExtra}
        stopCardExtra={stopCardExtra}
        drawnAgencySlugs={drawnAgencySlugs}
      />
      </div>
    </div>
    </CompareCardTopProvider>
  );
}

/** CIV-4184: the search box state lives in App, so every keystroke and focus re-rendered the whole map; memo lets the map skip
 * renders whose props did not change (the query reaches it debounced). App passes only stable props (useCallback/useMemo). */
export default memo(Interval);
