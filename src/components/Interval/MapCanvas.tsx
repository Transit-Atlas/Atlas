import React, { useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { useMapHold } from '../ModeTransition';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useFocusAgencyInView } from './map/useFocusAgencyInView';
import { cardFramePadding, cardInFramingPlace } from './map/routeFraming';
import type { MapboxOverlay } from '@deck.gl/mapbox';
import { getRegionalView } from '../../utils/regionView';
import { useViewport } from '../../context/ViewportContext';
import { useSideHistoryOverlay } from '../../context/HistoryMapOverlay';
import { useLiveVehiclesMapOverlay } from '../../context/LiveVehiclesMapOverlay';
import { useHistoryLayer } from './map/useHistoryLayer';
import { useCorridorsLayer } from './map/useCorridorsLayer';
import { useContextLayer } from './map/useContextLayer';
import { ContextPopup } from './ContextPopup';
import { resetRoutesLayerDefaultPaint as resetRouteLayersPaint } from './map/routeStyle';
import { useRouteStyling } from './map/useRouteStyling';
import { useSelectionFraming } from './map/useSelectionFraming';
import { useRouteLayerVisibility } from './map/useRouteLayerVisibility';
import { useOverviewHandoff } from './map/useOverviewHandoff';
import { useViewSync } from './map/useViewSync';
import { useColorVision } from '../../context/ColorVisionContext';
import { useColorMode } from '../../hooks/useColorMode';
import type { computeFrequencySegmentOverlay } from '../../../shared/frequencySegments';
import { buildPartialMatchFilterExpression, cardIrregularFeatures, cardIrregularRouteKeys } from '../../../shared/frequencySegmentFilters';
import { MapContextPanel } from './MapContextPanel';
import MapExportDialog from '../MapExportDialog';
import { mapDrawsOnDemand, mapViewKind } from '../../../shared/viewLayers';
import { useOnDemandStatus } from '../../hooks/useOnDemandData';
import { FEATURES } from '../../../shared/config';
import { DEFAULT_FREQUENT_GRADE } from '../../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE } from '../../../shared/nightService';
import { DEFAULT_EXPORT_TITLE, ON_DEMAND_AREAS_FAILED } from '../../../shared/noticeCopy';
import { FOOTER_NOTICE_MEDIA_QUERY, PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import type { MapCanvasProps } from './map/mapCanvasProps';
import { useMapExport } from './map/useMapExport';
import { useOnDemandMapData } from './map/useOnDemandMapData';
import { useMapContext, useMapContextPanel } from './map/useMapContext';
import { useBasemapLoading, useBasemapTheme, useRouteTileLoading } from './map/useMapLoadingEvents';
import { useRouteTileStatus } from './map/useRouteTileStatus';
import { useMapClickEvents, useMapClickHandler } from './map/useMapClick';
import { useRouteOverlays } from './map/useRouteOverlays';
import { useMapInit } from './map/useMapInit';
import { useMapContextMenu } from './map/useMapContextMenu';
import { CardReportButton } from './cardUi/reportButton';
import { locateUser } from './map/locateUser';
import { MapContextMenu, MapControls, MapNotices } from './map/MapCanvasOverlays';
import { pickLiveVehicles } from './map/liveVehiclePick';

// Keep the Live/Deck.gl graph out of public builds entirely when Live is disabled.
// Read directly, not through FEATURES.live: the bundler only drops the import when it sees the literal env read
// (with FEATURES.live the public build gains the deck and LiveVehiclesLayer chunks; checked in CIV-1402).
// A page's drawing (Studio, CIV-1828): local only, so the DEV check keeps it out of deployed bundles.
const PageMapOverlayLayer = import.meta.env.DEV
  ? React.lazy(() => import('./map/PageMapLayer').then(m => ({ default: m.PageMapOverlayLayer })))
  : null;
const LiveVehiclesLayer = import.meta.env.VITE_LIVE_ENABLED === 'true'
  ? React.lazy(() => import('./map/LiveVehiclesLayer'))
  : null;

const MapCanvasInner: React.FC<MapCanvasProps> = ({
  agencies,
  layers,
  filteredLayers,
  mapFilteredLayers,
  maxHeadway,
  period,
  periodFollowsNow = false,
  q,
  selectedRoute,
  liveSelectedRoute = null,
  highlightRoutes = [],
  hoveredSearchRoute = null,
  focusRoutes = null,
  hoveredBranch = null,
  setSelectedRoute,
  selectedStop,
  setSelectedStop,
  vehicleCardStop = null,
  lightMode,
  setDisambiguationRoutes,
  onBoundsChange,
  resetViewKey,
  setQuery,
  onLocate,
  onUserMove,
  showMapContext = false,
  mapContextOpen = false,
  mapContextView = 'routes',
  onMapContextOpenChange,
  onMapContextAgencyCountChange,
  onMapContextRouteCountChange,
  onRenderedRouteKeysChange,
  onDrawnAgencySlugsChange,
  onPhoneErrorsChange,
  day = 'Weekday',
  routesForStop,
  showRouteLayers = true,
  liveRoutesOnly = false,
  hideSpan = false,
  filterToAgencies = false,
  agencyFilterSlugs = null,
  focusAgencySlugs = null,
  onHistoryRouteClick,
  tileFilter,
  selectedAgencySlug,
  setSelectedAgencySlug,
  onOnDemandStopClick,
  onOnDemandZoneClick,
  selectedOnDemandSlug = null,
  selectedOnDemandZoneId = null,
  nightServiceView = false,
  nightServiceFrequency = DEFAULT_NIGHT_GRADE,
  frequentServiceView = false,
  frequentServiceDays = ['Weekday'],
  frequentServiceFrequency = DEFAULT_FREQUENT_GRADE,
  frequentServiceWindow = 'daytime',
  selectedModes = new Set(),
  selectedAgencies,
  initialMapCenter,
  initialMapBounds,
  areaFocus,
  secondary = false,
  showMapControls = !secondary,
  onMapReady,
  pageView = false,
  initialOnDemandSlug = null,
  onTileLoadingChange,
  onBasemapLoadingChange,
  onClearSelection,
  onMapDismiss,
  sidebarLeft,
  searchBarWidth,
  exportEnabled = false,
  exportTitle = DEFAULT_EXPORT_TITLE,
  agencyDataLoading = false,
  agencyDataFailedCount = 0,
  corridorsOn = false,
  contextMetric = null,
  onContextYearChange,
}) => {
  const { colorVisionFriendly } = useColorVision();
  const colorMode = useColorMode();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [zoom, setZoom] = useState(11);
  // Stop visibility only changes at zoom 12/14/17, so the style/filter effect depends on this tier
  // rather than raw zoom and doesn't rebuild on every zoom tick (CIV-104).
  const stopZoomTier = zoom >= 17 ? 3 : zoom >= 14 ? 2 : zoom >= 12 ? 1 : 0;
  // A map hint, and whether it reports an error: on phones errors collapse into the one "Error" pill (CIV-1057).
  const [mapHint, setMapHint] = useState<{ text: string; error: boolean } | null>(null);
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  // From 768 up the on-demand failed notice is in Interval's footer row instead (CIV-1057).
  const onDemandNoticeInFooter = useMediaQuery(FOOTER_NOTICE_MEDIA_QUERY);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const { prepareExportSource, releaseExportSource, describeExport } = useMapExport(mapRef, {
    exportState: {
      agencies, maxHeadway, period, day, q, selectedRoute, selectedModes, colorMode, exportTitle,
      nightServiceView, nightServiceFrequency, frequentServiceView, frequentServiceDays,
      frequentServiceFrequency, frequentServiceWindow, liveRoutesOnly, lightMode,
    },
    layers, agencyDataLoading, agencyDataFailedCount,
  });
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showMapHint = (text: string, kind: 'error' | 'info' = 'info') => {
    setMapHint({ text, error: kind === 'error' });
    if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setMapHint(null), 2500);
  };

  const { setBoundsAndZoom } = useViewport();
  const onDemandStatus = useOnDemandStatus();
  const historyOverlay = useSideHistoryOverlay(secondary);
  const { overlay: liveOverlay } = useLiveVehiclesMapOverlay();
  const [liveLayerRequested, setLiveLayerRequested] = useState(false);

  useEffect(() => {
    if (liveOverlay) setLiveLayerRequested(true);
  }, [liveOverlay]);

  // #1635: on-demand areas are part of the route map; a view without route layers (Studio) neither loads nor reports them.
  const onDemandShown = FEATURES.onDemand && mapDrawsOnDemand(mapViewKind({ nightServiceView, frequentServiceView, liveRoutesOnly }), selectedModes, showRouteLayers, maxHeadway);
  // Phones: the error notices go to Interval's footer row as one "Error" pill (CIV-1057).
  const phoneErrorsKey = isPhone ? JSON.stringify([
    ...(onDemandStatus === 'error' && onDemandShown ? [ON_DEMAND_AREAS_FAILED] : []),
    ...(mapHint?.error ? [mapHint.text] : []),
  ]) : '[]';
  const phoneErrorsRef = useRef(onPhoneErrorsChange);
  phoneErrorsRef.current = onPhoneErrorsChange;
  useEffect(() => { phoneErrorsRef.current?.(JSON.parse(phoneErrorsKey) as string[]); }, [phoneErrorsKey]);
  const { onDemandFocus, onDemandServiceAreaData, onDemandStopData } = useOnDemandMapData({
    agencies, selectedAgencies, onDemandShown, selectedOnDemandSlug, selectedOnDemandZoneId, day, period, periodFollowsNow,
  });

  const { mapContextAgencies, mapContextMeasured, mapContextRegionBySlug } = useMapContext(mapRef, mapLoaded, {
    agencies, showMapContext, onRenderedRouteKeysChange, onDrawnAgencySlugsChange,
  });

  // Deck.gl overlay for GPU-rendered vehicle markers
  const deckOverlayRef = useRef<MapboxOverlay | null>(null);

  // Refs keep event-handler closures (registered once on map load) from going stale.
  const setSelectedRouteRef = useRef(setSelectedRoute);
  const setSelectedStopRef = useRef(setSelectedStop);
  const setDisambiguationRoutesRef = useRef(setDisambiguationRoutes);
  const setQueryRef = useRef(setQuery);
  const onHistoryRouteClickRef = useRef(onHistoryRouteClick);
  const setSelectedAgencySlugRef = useRef(setSelectedAgencySlug);
  const selectedAgencySlugRef = useRef(selectedAgencySlug);
  const onOnDemandStopClickRef = useRef(onOnDemandStopClick);
  const onOnDemandZoneClickRef = useRef(onOnDemandZoneClick);
  const onBoundsChangeRef = useRef(onBoundsChange);
  const onUserMoveRef = useRef(onUserMove);
  onUserMoveRef.current = onUserMove;
  const onMapReadyRef = useRef(onMapReady);
  onMapReadyRef.current = onMapReady;
  const secondaryRef = useRef(secondary);
  secondaryRef.current = secondary;
  const onTileLoadingChangeRef = useRef(onTileLoadingChange);
  const onBasemapLoadingChangeRef = useRef(onBasemapLoadingChange);
  const onClearSelectionRef = useRef(onClearSelection);
  const onMapDismissRef = useRef(onMapDismiss);
  onMapDismissRef.current = onMapDismiss;
  const selectedRouteRef = useRef(selectedRoute);
  const highlightRoutesRef = useRef(highlightRoutes);
  const handleMapClickRef = useRef<(e: maplibregl.MapMouseEvent) => void>(() => {});
  // Read by resetRoutesLayerDefaultPaint (called from several places, not just the main filter
  // effect) so the #317 partial-match dim survives a paint reset instead of being wiped back to
  // an undimmed default -- see the frequencySegmentOverlay useMemo + its sync effect in useRouteOverlays.
  const frequencySegmentOverlayRef = useRef<{ partialMatches: ReturnType<typeof computeFrequencySegmentOverlay>['partialMatches'] }>({ partialMatches: [] });

  useBasemapLoading(mapRef, mapLoaded, lightMode, onBasemapLoadingChangeRef);
  const { pmtilesRoutesAvailable, localRouteData } = useRouteTileStatus(mapRef, mapLoaded, {
    agencies, layers, filteredLayers, mapFilteredLayers, period, colorMode, lightMode, onTileLoadingChangeRef,
  });
  const mapContextPanelRef = useMapContextPanel({
    mapContextAgencies, mapContextMeasured, onMapContextAgencyCountChange, onMapContextRouteCountChange,
    showMapContext, mapContextOpen, onMapContextOpenChange,
  });

  const resetRoutesLayerDefaultPaint = (map: maplibregl.Map) => resetRouteLayersPaint(map, period, frequencySegmentOverlayRef.current.partialMatches);

  const clearMapSelection = () => {
    const map = mapRef.current;
    if (map) resetRoutesLayerDefaultPaint(map);
    if (onClearSelectionRef.current) {
      onClearSelectionRef.current();
      return;
    }
    setSelectedRouteRef.current(null);
    setSelectedStopRef.current(null);
    setDisambiguationRoutesRef.current(null);
  };

  useLayoutEffect(() => {
    selectedRouteRef.current = selectedRoute;
  }, [selectedRoute]);

  useLayoutEffect(() => {
    highlightRoutesRef.current = highlightRoutes;
  }, [highlightRoutes]);

  const pageViewRef = useRef(pageView);
  pageViewRef.current = pageView;

  useMapClickHandler(handleMapClickRef, {
    mapRef, pageViewRef, deckOverlayRef, selectedRouteRef, selectedAgencySlugRef, setSelectedAgencySlugRef,
    setSelectedRouteRef, setSelectedStopRef, setDisambiguationRoutesRef, setQueryRef, onHistoryRouteClickRef,
    onOnDemandStopClickRef, onOnDemandZoneClickRef, onMapDismissRef, resetRoutesLayerDefaultPaint, clearMapSelection,
  });

  useLayoutEffect(() => {
    setSelectedRouteRef.current = setSelectedRoute;
    setSelectedStopRef.current = setSelectedStop;
    setDisambiguationRoutesRef.current = setDisambiguationRoutes;
    setQueryRef.current = setQuery;
    onHistoryRouteClickRef.current = onHistoryRouteClick;
    setSelectedAgencySlugRef.current = setSelectedAgencySlug;
    onOnDemandStopClickRef.current = onOnDemandStopClick;
    onOnDemandZoneClickRef.current = onOnDemandZoneClick;
    selectedAgencySlugRef.current = selectedAgencySlug;
    onBoundsChangeRef.current = onBoundsChange;
    onTileLoadingChangeRef.current = onTileLoadingChange;
    onBasemapLoadingChangeRef.current = onBasemapLoadingChange;
    onClearSelectionRef.current = onClearSelection;
  });

  const regionalView = useMemo(() => getRegionalView(agencies), [agencies]);

  const frequencySegmentOverlay = useRouteOverlays(mapRef, mapLoaded, {
    layers, filteredLayers, mapFilteredLayers, period, day, maxHeadway, colorMode, showRouteLayers, selectedRoute, hoveredBranch,
    nightServiceView, nightServiceFrequency, frequentServiceView, frequentServiceDays, frequentServiceFrequency,
    frequentServiceWindow, selectedModes, onDemandServiceAreaData, onDemandStopData, selectedAgencySlug,
    frequencySegmentOverlayRef,
  });

  useMapInit(mapRef, mapContainerRef, mapLoaded, {
    initialMapCenter, initialMapBounds, regionalView, lightMode, colorMode, highlightRoutesRef, secondary,
    onBoundsChangeRef, setBoundsAndZoom, setZoom, setMapLoaded, onMapReadyRef,
  });

  useRouteLayerVisibility(mapRef, mapLoaded, { localRouteData, showRouteLayers, nightServiceView, frequentServiceView, pmtilesRoutesAvailable });
  useOverviewHandoff(mapRef, mapLoaded);

  useMapClickEvents(mapRef, mapLoaded, handleMapClickRef, pageViewRef);

  useViewSync(mapRef, mapLoaded, { setZoom, secondaryRef, onBoundsChangeRef, setBoundsAndZoom });

  const { mapContextMenu, handleCopyLocationUrl, handleReportIssue, mapSpotReport, closeMapSpotReport } = useMapContextMenu(mapRef, mapLoaded, {
    zoom, secondaryRef, onUserMoveRef, showMapHint,
  });

  useRouteTileLoading(mapRef, mapLoaded, onTileLoadingChangeRef);
  useBasemapTheme(mapRef, mapLoaded, lightMode);

  // A route Live has open is the map's selection too: once the main map hands a route to Live's card (Interval
  // clears its own pick so its card stays closed), Live's pick drives the same selected-route styling and framing.
  const mapSelectedRoute = selectedRoute ?? liveSelectedRoute;
  // Live's card is not the regular route card: frame a Live route clear of where that card really is.
  const liveCardRef = liveOverlay?.cardRef;
  const liveFramePadding = useMemo(
    () => (liveCardRef && !selectedRoute
      ? (map: maplibregl.Map) => (cardInFramingPlace(map, liveCardRef.current) ? cardFramePadding(map, liveCardRef.current) : null)
      : null),
    [liveCardRef, selectedRoute],
  );

  useSelectionFraming(mapRef, mapLoaded, {
    // CIV-5990: a Studio page's open route styles the map but never frames it (CIV-5737).
    agencies, layers, selectedAgencySlug, selectedRoute: pageView ? selectedRoute : mapSelectedRoute, selectedStop, initialOnDemandSlug,
    initialMapCenter, areaFocus, resetViewKey, regionalView, framePadding: liveFramePadding, frameCard: liveCardRef,
    // A Live vehicle card frames its vehicle; the route it belongs to must not refit over that.
    vehicleCardOpen: !selectedRoute && !!liveOverlay?.vehicleCardId,
    stopFromVehicleCard: vehicleCardStop,
    // CIV-6108: a link hand-off arrival keeps a positioned link's view in normal Live (Studio's pageView route never frames here).
    linkRouteKey: liveOverlay?.linkRouteKey ?? null,
  });

  // CIV-2925: with "hide irregular routes" on, lines whose card reads "Irregular" in the period leave the map too.
  const cardIrregularKeys = useMemo(() => (hideSpan && layers ? cardIrregularRouteKeys(cardIrregularFeatures(layers, period)) : []), [hideSpan, layers, period]);
  const tileFilterWithCard = useMemo(() => (cardIrregularKeys.length === 0 ? tileFilter
    : ['all', tileFilter ?? true, ['!', buildPartialMatchFilterExpression(cardIrregularKeys)]]), [tileFilter, cardIrregularKeys]);

  // CIV-4919: Studio's remembered agency dims the rest only while that agency is in view.
  const focusAgencySlugsInView = useFocusAgencyInView(mapRef, mapLoaded, focusAgencySlugs, agencies);
  useRouteStyling(mapRef, mapLoaded, {
    agencies, layers, q, period, maxHeadway, tileFilter: tileFilterWithCard, selectedRoute: mapSelectedRoute, hoveredSearchRoute, hoveredBranch,
    selectedStop, routesForStop, lightMode, stopZoomTier, showRouteLayers, liveRoutesOnly, filterToAgencies,
    agencyFilterSlugs, nightServiceView, frequentServiceView, historyOverlay, frequencySegmentOverlay,
    frequencySegmentOverlayRef, colorMode, colorVisionFriendly, onDemandFocus, focusRoutes, focusAgencySlugs: focusAgencySlugsInView,
    // CIV-6107: Live's gaps-now answers (main Live's, Studio's), so its lines take the live gaps' colours; off outside Live,
    // where the schedule's colours return at once.
    liveGaps: liveRoutesOnly || pageView ? liveOverlay?.gapsByAgency : undefined,
    onlyRoutes: liveOverlay?.onlyRoutes ?? null,
  });
  // CIV-1567 (beta): entering History, the map keeps its old picture until it has redrawn for History's agencies.
  const mapHoldRef = useMapHold(mapRef, mapLoaded, `${filterToAgencies}|${(agencyFilterSlugs ?? []).join(',')}`, true);

  // Overlay layers (history, live vehicles) — extracted to hooks
  useHistoryLayer(mapRef, mapLoaded, secondary);
  useCorridorsLayer(mapRef, mapLoaded, { enabled: corridorsOn, agencies, day: day ?? 'Weekday', period, colorMode, maxHeadway });
  const contextLayer = useContextLayer(mapRef, mapLoaded, contextMetric);
  useEffect(() => { onContextYearChange?.(contextLayer.year); }, [contextLayer.year, onContextYearChange]);
  // Clean up deck overlay on unmount
  useEffect(() => {
    return () => {
      // CIV-5033: read at unmount on purpose: the overlay is made after mount (useLiveVehiclesLayer), so a copy taken here would be empty.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      deckOverlayRef.current?.finalize();
    };
  }, []);

  return (
    <div style={{ height: '100%', width: '100%', position: 'relative', background: 'var(--bg-app)' }}>
      {/* Map Element */}
      <div ref={mapContainerRef} style={{ height: '100%', width: '100%' }} />
      <canvas ref={mapHoldRef} aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none" style={{ visibility: 'hidden' }} />

      {PageMapOverlayLayer && pageView && (
        <React.Suspense fallback={null}>
          <PageMapOverlayLayer map={mapLoaded ? mapRef.current : null} light={lightMode} linkView={!!initialMapCenter} vehicleAt={point => pickLiveVehicles(deckOverlayRef.current, point).length > 0} />
        </React.Suspense>
      )}

      {LiveVehiclesLayer && liveLayerRequested && (
        <React.Suspense fallback={null}>
          <LiveVehiclesLayer mapRef={mapRef} deckOverlayRef={deckOverlayRef} mapLoaded={mapLoaded} />
        </React.Suspense>
      )}

      {contextMetric && contextLayer.popup && (
        <ContextPopup metric={contextMetric} {...contextLayer.popup} onClose={contextLayer.closePopup} />
      )}

      <MapNotices
        isPhone={isPhone}
        mapHint={mapHint}
        onDemandNoticeInFooter={onDemandNoticeInFooter}
        onDemandFailed={onDemandStatus === 'error' && onDemandShown}
      />

      {mapContextMenu && (
        <MapContextMenu x={mapContextMenu.x} y={mapContextMenu.y} onCopyLocationUrl={handleCopyLocationUrl} onReportIssue={handleReportIssue} />
      )}
      {mapSpotReport && (
        <CardReportButton spot={mapSpotReport.spot} title={mapSpotReport.title} details={mapSpotReport.details} onClose={closeMapSpotReport} />
      )}

      {showMapContext && mapContextOpen && (
        <div ref={mapContextPanelRef}>
          <MapContextPanel
            agencies={mapContextAgencies}
            regionBySlug={mapContextRegionBySlug}
            mode={mapContextView}
            sidebarLeft={sidebarLeft}
            searchBarWidth={searchBarWidth}
            onSelectAgency={setSelectedAgencySlug ? slug => {
              onClearSelection?.();
              setSelectedAgencySlug(slug);
              onMapContextOpenChange?.(false);
            } : undefined}
            onSelectRoute={key => {
              onClearSelection?.();
              setSelectedRoute(key);
              onMapContextOpenChange?.(false);
            }}
          />
        </div>
      )}

      {showMapControls && (
        <MapControls
          exportEnabled={exportEnabled}
          onExport={() => setExportDialogOpen(true)}
          onZoomIn={() => { onUserMove?.(); mapRef.current?.zoomIn({ duration: 200 }); }}
          onZoomOut={() => { onUserMove?.(); mapRef.current?.zoomOut({ duration: 200 }); }}
          onLocate={() => locateUser(mapRef.current, onLocate, showMapHint)}
        />
      )}
      <MapExportDialog
        open={exportDialogOpen}
        sourceSize={exportDialogOpen && mapRef.current ? { width: mapRef.current.getCanvas().width, height: mapRef.current.getCanvas().height } : null}
        prepareSource={prepareExportSource}
        releaseSource={releaseExportSource}
        describe={describeExport}
        lightMode={lightMode}
        onClose={() => setExportDialogOpen(false)}
      />

    </div>
  );
};

/** Skip re-renders when parent (sidebar search, stats) updates unrelated state. */
export const MapCanvas = React.memo(MapCanvasInner);
