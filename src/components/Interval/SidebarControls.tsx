import { type AreaSearchResult } from '../../../shared/areaSearch';
import React, { useMemo, useRef, useEffect, useCallback, useState } from 'react';
import { useColorMode } from '../../hooks/useColorMode';
import type { ShapeProperties, TimePeriod, DayType, HoveredBranch, ViewportBounds } from '../../hooks/useIntervalStats';
import type { Agency } from '../../App';
import { routeCardFeedDates } from '../../../shared/routeCardRoute';
import { routeLabels, searchOverlayHidesPanel, comparePanelTop, COMPARE_PANEL_LEFT } from '../../../shared/format';
import { agencyNames } from '../../../shared/agencyName';
import {
  resolveSearchEnterAction,
  routesBeforeAgencies,
  type RouteSearchResult,
  type StopSearchResult,
} from '../../utils/searchResults';
import { TRANSITION_BASE, Z_PANEL, Z_DROPDOWN, compareCardPlace, sidebarFrameStyle, sidebarCardFrame } from '../../styles';
import { compareSearchMaxWidth } from '../../mapOverlayLayout';
import { DisambiguationPanel } from './panels/DisambiguationPanel';
import { StopCard } from './panels/StopCard';
import type { StopRoute, NearbyConnection, StopCardBack } from './panels/StopCard';
import { RouteCardHeadway } from './panels/RouteCardHeadway';
import type { OpenInfoFn } from '../InfoPanel';
import { SearchSuggestionsPanel } from './SearchSuggestionsPanel';
import { SearchResultsList } from './SearchResultsList';
import { buildRouteFacts, type RouteLabel } from '../../../shared/routeFacts';
import { splitRouteKey } from '../../../shared/routeKey';
import { trackEvent } from '../../lib/analytics';
import type { CompareSide } from '../../utils/compareSides';
import { FEATURES } from '../../../shared/config';
import { PHONE_MEDIA_QUERY, useMediaQuery } from '../../hooks/useMediaQuery';
import { compareAgencyName, compareRouteNumber } from '../../utils/sortCompare';
import { SIDEBAR_CARD_BODY } from './cardUi';
import SlowConnectionPanel, { SlowConnectionBody, type SlowPromptChoice } from '../SlowConnectionPrompt';
import { useRecentSearches } from '../../hooks/useRecentSearches';
import { useFadePresence } from '../../hooks/useFadePresence';
import { bottomSheetFrameClass, BottomSheetGrip, BottomSheetHandle, bottomSheetBodyClass, cardSheetSubject, useBottomSheet, BOTTOM_SHEET_FIT_CONTENT } from '../ui/BottomSheet';
import { chooserRouteRow } from '../../utils/chooserRoutes';
import { searchGroupHeadLabel } from '../../../shared/noticeCopy';
import { useSuggestedRoutes } from './sidebar/useSuggestedRoutes';
import { useRouteCardData } from './sidebar/useRouteCardData';
import { useStopCardData } from './sidebar/useStopCardData';
import { useSearchDisplay } from './sidebar/useSearchDisplay';

interface SidebarControlsProps {
  /** CIV-4467: the Data saver prompt, a card at the top of this panel while open. */
  slowPrompt?: SlowPromptChoice | null;
  query: string;
  setQuery: (q: string) => void;
  searchFocused: boolean;
  setSearchFocused?: (focused: boolean) => void;
  searchMatches: number | null;
  searchMatchResults: RouteSearchResult[] | null;
  searchStopMatchResults: StopSearchResult[] | null;
  /** The search index is still loading for this query (CIV-1048). */
  searchPending?: boolean;
  maxHeadway: number;
  agencies: Agency[];
  period: TimePeriod;
  setPeriod: (p: TimePeriod) => void;
  selectedStop: string | null;
  setSelectedStop: (s: string | null) => void;
  selectedRoute: string | null;
  setSelectedRoute: (r: string | null) => void;
  disambiguationRoutes: string[] | null;
  setDisambiguationRoutes: (routes: string[] | null) => void;
  layers: Record<string, GeoJSON.FeatureCollection>;
  currentDay: DayType;
  hideSpan: boolean;
  setSelectedAgencySlug?: (slug: string | null) => void;
  /** Zoom the map to a metro area chosen in search. */
  onSelectArea?: (area: AreaSearchResult) => void;
  nightServiceView?: boolean;
  sidebarLeft?: number;
  searchBarWidth?: number;
  bounds?: ViewportBounds | null;
  hoveredBranch: HoveredBranch | null;
  setHoveredBranch: (b: HoveredBranch | null) => void;
  selectedRouteOutOfFilter?: boolean;
  /**
   * Compare mode: each map's label and controls sit in a row at the top, so the panel starts
   * below that row instead of covering map A's settings.
   */
  compareActive?: boolean;
  /** Compare: map B's day, time and frequency, for the route card on map B (CIV-844); its period menu sets B's time. */
  compareSideB?: CompareSide | null;
  setCompareSideB?: (side: CompareSide) => void;
  onInfoOpen?: OpenInfoFn;
  searchEnterRef?: React.MutableRefObject<(() => void) | null>;
  /** The stop card's back link: where it goes and its words (CIV-832). */
  stopBack?: StopCardBack;
  /** The route card's back link when it isn't the agency card: "← Near You" for a route opened from Near You (CIV-930). */
  routeBack?: { to: string; onClick: () => void };
  analyticsApp?: string;
  onSearchRouteHover?: (key: string | null) => void;
  /** A research mode's own section on the route card (Bustang departures, CIV-101); none on the regular map. */
  routeCardExtra?: (routeKey: string) => React.ReactNode;
  /** A research mode's own section on the stop card (Bustang connections, CIV-101); none on the regular map. */
  stopCardExtra?: (stop: StopCardExtraInput) => React.ReactNode;
  /**
   * The agencies with a route drawn on the map now (the attribution pill's list). Suggested routes come only from these,
   * so a network loaded earlier but off screen (NYC subway while looking at Toronto) isn't suggested. Unset: every layer.
   */
  drawnAgencySlugs?: readonly string[];
}

/** What a research mode reads to find a picked stop: the stop, its agency and the stops grouped with it. */
export interface StopCardExtraInput {
  agencySlug?: string;
  stopId?: string;
  lat?: number;
  lon?: number;
  siblingIdsByAgency?: Record<string, Set<string>>;
}

/**
 * Phone bottom sheet while comparing: map B is the lower half, with its label and Frequency, Day and
 * Time chips about 108px into it. The short sheet starts below them, so they stay usable with a card
 * open; dragging the sheet up still covers them on purpose.
 */
const COMPARE_SHEET_HEIGHT = 'h-[calc(50dvh-108px)]';

export const SidebarControls: React.FC<SidebarControlsProps> = ({
  slowPrompt = null,
  query,
  setQuery,
  searchFocused,
  setSearchFocused,
  searchMatches,
  searchMatchResults,
  searchStopMatchResults,
  searchPending = false,
  maxHeadway,
  agencies,
  period,
  setPeriod,
  selectedStop,
  setSelectedStop,
  selectedRoute,
  setSelectedRoute,
  disambiguationRoutes,
  setDisambiguationRoutes,
  layers,
  currentDay,
  hideSpan,
  setSelectedAgencySlug,
  onSelectArea,
  nightServiceView = false,
  sidebarLeft,
  searchBarWidth,
  bounds = null,
  hoveredBranch,
  setHoveredBranch,
  selectedRouteOutOfFilter = false,
  compareActive = false,
  compareSideB = null,
  setCompareSideB,
  onInfoOpen,
  searchEnterRef,
  stopBack,
  routeBack,
  onSearchRouteHover,
  analyticsApp = 'frequency',
  routeCardExtra,
  stopCardExtra,
  drawnAgencySlugs,
}) => {
  const colorMode = useColorMode();
  const nonCorridorLayers = useMemo(() => {
    const result: Record<string, GeoJSON.FeatureCollection> = {};
    for (const [slug, fc] of Object.entries(layers)) {
      if (!slug.endsWith('-corridors')) {
        result[slug] = fc;
      }
    }
    return result;
  }, [layers]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The card body as state too, so the fade's observers follow it when it remounts (#1187).
  const [scrollBody, setScrollBody] = useState<HTMLDivElement | null>(null);
  const setScrollRef = useCallback((el: HTMLDivElement | null) => { scrollRef.current = el; setScrollBody(el); }, []);
  const [canScrollMore, setCanScrollMore] = useState(false);
  const [stopAgencyFilter, setStopAgencyFilter] = useState<string | null>(null);
  const { recentSearches, saveRecentSearch, clearRecentSearches } = useRecentSearches(!!searchFocused);
  const [recentlyViewed, setRecentlyViewed] = useState<Array<{ key: string; shortName: string; longName: string; agencyName: string; routeType?: number }>>([]);
  const [showAllSearchResults, setShowAllSearchResults] = useState(false);

  const selectRoute = useCallback((key: string | null) => {
    if (key === null) {
      setSelectedRoute(null);
      return;
    }
    const allFeatures = Object.entries(nonCorridorLayers).flatMap(([slug, fc]) =>
      fc.features.map(f => ({ slug, properties: f.properties as unknown as ShapeProperties })),
    );
    const exact = allFeatures.find(({ slug, properties }) => buildRouteFacts(properties, slug).key === key);
    if (exact) {
      setSelectedRoute(key);
      return;
    }

    // Older/search-derived keys can use an agency display name before the
    // route ID. Resolve those to the canonical loaded agency key when unique.
    const { routeId } = splitRouteKey(key);
    const matches = new Map<string, string>();
    for (const { slug, properties } of allFeatures) {
      if (String(properties.routeId) !== routeId) continue;
      const facts = buildRouteFacts(properties, slug);
      matches.set(facts.key, facts.key);
    }
    setSelectedRoute(matches.size === 1 ? [...matches.values()][0] : key);
  }, [nonCorridorLayers, setSelectedRoute]);

  const pickRoute = useCallback((key: string) => {
    setSearchFocused?.(false);
    selectRoute(key);
  }, [selectRoute, setSearchFocused]);

  const loadRecents = useCallback(() => {
    try {
      const rRecents = localStorage.getItem('atlas_recently_viewed_routes');
      if (rRecents) {
        const parsed: Array<{ key: string; shortName: string; longName: string; agencyName: string; routeType?: number }> = JSON.parse(rRecents);
        // Defends against a stale localStorage entry saved by an older, buggy build (e.g. the
        // raw "agencySlug::routeId" key leaking into shortName instead of a real display name)
        // -- a code fix can't retroactively clean up what's already sitting in a browser's own
        // localStorage, so this has to be re-checked every load, not just fixed at the save site.
        const cleaned = parsed.filter(r => r.shortName && !r.shortName.includes('::'));
        if (cleaned.length !== parsed.length) {
          localStorage.setItem('atlas_recently_viewed_routes', JSON.stringify(cleaned));
        }
        setRecentlyViewed(cleaned);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    if (searchFocused) {
      loadRecents();
    }
  }, [searchFocused, loadRecents]);

  useEffect(() => {
    setShowAllSearchResults(false);
  }, [query]);


  // Save recently viewed route
  useEffect(() => {
    if (!selectedRoute) return;
    const [slug, routeId] = selectedRoute.split('::');
    const fc = nonCorridorLayers[slug];
    if (!fc) return;
    const feat = fc.features.find(f => {
      const p = f.properties as any;
      return p.routeId === routeId && (p.day === undefined || p.day === currentDay);
    });
    if (feat) {
      const facts = buildRouteFacts(feat.properties as ShapeProperties, slug);
      const shortName = facts.shortName;
      const label = facts.label;
      const longName = facts.longName || '';
      const agencyName = agencyNames(facts.agencyName).name;

      try {
        const recentsRaw = localStorage.getItem('atlas_recently_viewed_routes');
        const recents: Array<{ key: string; shortName: string; label?: RouteLabel; longName: string; agencyName: string; routeType?: number }> = recentsRaw ? JSON.parse(recentsRaw) : [];
        const filtered = recents.filter(r => r.key !== selectedRoute);
        filtered.unshift({
          key: selectedRoute,
          shortName,
          label,
          longName,
          agencyName,
          routeType: facts.routeType,
        });
        const limited = filtered.slice(0, 5);
        localStorage.setItem('atlas_recently_viewed_routes', JSON.stringify(limited));
        setRecentlyViewed(limited);
      } catch (e) {
        console.error(e);
      }
    }
  }, [selectedRoute, nonCorridorLayers, currentDay]);

  const { notableRoutes, suggestedRoutes, displayForRouteKey } = useSuggestedRoutes({
    nonCorridorLayers, searchFocused, drawnAgencySlugs, currentDay, period, recentlyViewed, compareActive, compareSideB,
  });

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollMore(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
  }, []);

  useEffect(() => {
    checkScroll();
  }, [checkScroll, agencies, selectedRoute, selectedStop]);

  // Reset agency filter when stop changes
  useEffect(() => {
    setStopAgencyFilter(null);
  }, [selectedStop]);

  const { currentRoute, variantFamily, sideB, currentRouteB, variantFamilyB, cardPeriod, directionGroups, directionGroupsB } = useRouteCardData({
    selectedRoute, nonCorridorLayers, currentDay, period, agencies, compareActive, compareSideB, nightServiceView,
  });

  const { currentStop, stopRoutes, stopAgencies, filteredStopRoutes, nearbyConnections, estimatedAgencies } = useStopCardData({
    nonCorridorLayers, selectedStop, currentDay, period, agencies, stopAgencyFilter,
  });

  const disambigDetails = useMemo(() => {
    if (!disambiguationRoutes) return null;
    const details = disambiguationRoutes
      .map(key => chooserRouteRow(key, nonCorridorLayers, agencies, colorMode, currentDay, period))
      .filter((route, index, routes) => {
        const displayKey = `${route.agencyName.trim().toLowerCase()}::${routeLabels({ shortName: route.shortName, longName: route.longName, routeType: route.routeType, agencySlug: route.agencySlug, agencyName: route.agencyName }).text.trim().toLowerCase().replace(/\s+/g, ' ')}`;
        return routes.findIndex(candidate => {
          const candidateKey = `${candidate.agencyName.trim().toLowerCase()}::${routeLabels({ shortName: candidate.shortName, longName: candidate.longName, routeType: candidate.routeType, agencySlug: candidate.agencySlug, agencyName: candidate.agencyName }).text.trim().toLowerCase().replace(/\s+/g, ' ')}`;
          return candidateKey === displayKey;
        }) === index;
      })
      .sort((a, b) => compareAgencyName(a.agencyName, b.agencyName)
        || compareRouteNumber(a.shortName, b.shortName, a.longName, b.longName));
    return details;
  }, [disambiguationRoutes, nonCorridorLayers, colorMode, agencies, currentDay, period]);

  // A recent route saved by an older build has no route type; read it from the loaded route so the row names the route like every other list.
  const recentlyViewedWithType = useMemo(() => recentlyViewed.map(r => {
    if (r.routeType != null) return r;
    const { agencySlug, routeId } = splitRouteKey(r.key);
    const f = nonCorridorLayers[agencySlug]?.features.find(feat => (feat.properties as ShapeProperties | null)?.routeId === routeId);
    const routeType = (f?.properties as ShapeProperties | undefined)?.routeType;
    return routeType == null ? r : { ...r, routeType };
  }), [recentlyViewed, nonCorridorLayers]);

  const hasSuggestions = recentSearches.length > 0 || recentlyViewed.length > 0 || notableRoutes.length > 0;

  const {
    matchedAgencyGroups, agencySearchDisplay, areaSearchResults, displayAgencyGroups, agencySections,
    routeSearchDisplay, displayRouteResults, routeSections, stopSearchDisplay, stopResultsHeadLabel, stopSections,
  } = useSearchDisplay({
    agencies, query, bounds, layers, searchFocused, showAllSearchResults, searchMatchResults, searchStopMatchResults, onSelectArea,
  });

  // Populate the Enter-to-select ref so App can trigger it from the search input's onKeyDown.
  useEffect(() => {
    if (!searchEnterRef) return;
    searchEnterRef.current = () => {
      // Areas are listed first, so Enter picks the first one when there is any.
      const area = areaSearchResults[0];
      if (area && onSelectArea) {
        trackEvent('search_submitted', { app: analyticsApp, surface: 'global_search', result_type: 'area', result_count: areaSearchResults.length });
        saveRecentSearch(query);
        setQuery('');
        setSearchFocused?.(false);
        onSelectArea(area);
        return;
      }
      const action = resolveSearchEnterAction(displayAgencyGroups, displayRouteResults, stopSearchDisplay.stops);
      if (!action) return;
      trackEvent('search_submitted', {
        app: analyticsApp,
        surface: 'global_search',
        result_type: action.type,
        result_count: displayAgencyGroups.length + displayRouteResults.length + stopSearchDisplay.totalMatches,
      });
      if (action.type === 'agency' && setSelectedAgencySlug) {
        trackEvent('agency_selected', { app: analyticsApp, agency_slug: action.slug, surface: 'global_search' });
        setSelectedAgencySlug(action.slug);
        setQuery('');
        setSearchFocused?.(false);
      } else if (action.type === 'route') {
        setQuery('');
        setSearchFocused?.(false);
        setSelectedRoute(selectedRoute === action.key ? null : action.key);
      } else if (action.type === 'stop') {
        saveRecentSearch(query);
        setQuery('');
        setSearchFocused?.(false);
        setSelectedStop(action.key);
      }
    };
    return () => { searchEnterRef.current = null; };
  }, [searchEnterRef, areaSearchResults, onSelectArea, analyticsApp, displayAgencyGroups, displayRouteResults, stopSearchDisplay.stops, stopSearchDisplay.totalMatches, setSelectedAgencySlug, setQuery, setSearchFocused, query, saveRecentSearch, setSelectedRoute, selectedRoute, setSelectedStop]);

  const routesFirst = useMemo(
    () => routesBeforeAgencies(query, displayRouteResults, matchedAgencyGroups),
    [query, displayRouteResults, matchedAgencyGroups],
  );
  const routeResultsHeadLabel = searchGroupHeadLabel('routes', routeSearchDisplay.totalMatches, routeSearchDisplay.routes.length);
  const agencyResultsHeadLabel = searchGroupHeadLabel('agencies', agencySearchDisplay.totalMatches);
  const hasMoreSearchResults = agencySearchDisplay.truncated
    || routeSearchDisplay.truncated
    || stopSearchDisplay.truncated;

  const searchPanelActive = searchFocused && query !== '';
  const hasSearchResults = searchPanelActive && (
    searchMatchResults !== null || searchStopMatchResults !== null
  );

  const panelStop = currentStop && !searchOverlayHidesPanel(searchFocused, query);
  const panelRoute = currentRoute && !searchOverlayHidesPanel(searchFocused, query);

  // The card's content arrives after it opens and its tallest size follows the footer row, so the fade is rechecked
  // whenever either changes size (#1187: at 200% zoom the frequency rows sat below the fold with no fade).
  useEffect(() => {
    const el = scrollBody;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const resize = new ResizeObserver(checkScroll);
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(el);
      for (const child of Array.from(el.children)) resize.observe(child);
      checkScroll();
    };
    observeChildren();
    const mutation = new MutationObserver(observeChildren);
    mutation.observe(el, { childList: true });
    return () => { resize.disconnect(); mutation.disconnect(); };
  }, [checkScroll, scrollBody]);

  // CIV-4467: the Data saver prompt sits in this panel, above a card; it steps aside while search is open.
  const showSlowPrompt = !!slowPrompt && !searchFocused;
  const hasContent = !!(
    showSlowPrompt
    || panelStop
    || panelRoute
    || hasSearchResults
    || disambiguationRoutes
    || (searchFocused && query === '' && hasSuggestions)
  );

  // On phones, a route or stop card opens as a bottom sheet: short at first so the map stays
  // visible, and dragged (or tapped) up to read the whole card.
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const sheetMode = isPhone && !!(panelRoute || panelStop) && !hasSearchResults;
  // CIV-4467: on phones the Data saver prompt opens in the same bottom sheet as the cards, as short as its few lines.
  const promptSheet = isPhone && showSlowPrompt && !sheetMode && !hasSearchResults;
  // On phones the search box is too narrow to size panels from (#695, #698): search results
  // take the full screen width, and route and stop cards keep a fixed width.
  const matchSearchBarWidth = !!searchBarWidth && !isPhone;
  // CIV-4467: the Data saver card on its own takes the panel's full phone width, as search results do (a 44 is cramped for it).
  const phonePanelWidth = isPhone && !searchFocused ? 'max-sm:w-44' : '';
  // CIV-6212: the open stop's key (its agency and stop, as selectedStop holds it), not its bare stopId.
  const sheetSubject = cardSheetSubject(selectedRoute, currentStop ? selectedStop : null);
  const { expanded: sheetExpanded, handle: sheetHandle } = useBottomSheet(sheetSubject);

  const { mounted: panelShouldRender, visible: panelVisible } = useFadePresence(hasContent);

  const routeSlug = selectedRoute
    ? splitRouteKey(selectedRoute).agencySlug
    : currentRoute
      ? (currentRoute as any).agencySlug as string | undefined
      : undefined;
  const routeAgency = routeSlug ? agencies.find(a => a.slug === routeSlug) : undefined;
  const { routeIsStale, expDateStr } = routeCardFeedDates(routeAgency);

  if (!panelShouldRender) return null;

  const compareTop = comparePanelTop(compareActive, searchFocused, query);

  // Map B's card sits in map B's own left corner, as A's does in A's (CIV-844). Desktop and tablet only (Compare is off on phones).
  const showCardB = !sheetMode && compareTop != null && !!panelRoute && !!sideB && !!currentRouteB;

  return (
    <>
    <div
      data-route-card-frame="true"
      inert={!hasContent}
      className={sheetMode || promptSheet
        ? bottomSheetFrameClass(panelVisible)
        : sidebarCardFrame(panelVisible, { z: searchOverlayHidesPanel(searchFocused, query) ? Z_DROPDOWN : Z_PANEL, extra: phonePanelWidth })}
      style={sheetMode || promptSheet ? undefined : {
        ...sidebarFrameStyle(sidebarLeft, matchSearchBarWidth ? searchBarWidth : undefined, compareTop != null ? { top: compareTop } : null),
        // Compare: search results open under the search box, which stops short of the divider; so do they (CIV-844).
        ...(compareActive && compareTop == null && matchSearchBarWidth ? { maxWidth: compareSearchMaxWidth(sidebarLeft ?? 0) } : {}),
      }}
    >
      {showSlowPrompt && !isPhone && <SlowConnectionPanel onAccept={slowPrompt!.onAccept} onDecline={slowPrompt!.onDecline} />}
      {promptSheet && (
        <div className={bottomSheetBodyClass(false, BOTTOM_SHEET_FIT_CONTENT)}>
          {/* CIV-4467: the same bar as route and stop sheets, so it reads as the phone's sheet, not a floating card. */}
          <div className="flex justify-center pt-2.5 pb-2"><BottomSheetGrip /></div>
          <SlowConnectionBody onAccept={slowPrompt!.onAccept} onDecline={slowPrompt!.onDecline} className="pb-2" />
        </div>
      )}
      {searchFocused && query === '' && (
        <SearchSuggestionsPanel
          recentSearches={recentSearches}
          clearRecentSearches={clearRecentSearches}
          setQuery={setQuery}
          recentlyViewed={recentlyViewedWithType}
          suggestedRoutes={suggestedRoutes}
          pickRoute={pickRoute}
          displayForRouteKey={displayForRouteKey}
        />
      )}
      {disambigDetails && disambigDetails.length > 1 && !selectedRoute && (
        <DisambiguationPanel
          disambigDetails={disambigDetails}
          setSelectedRoute={setSelectedRoute}
          setDisambiguationRoutes={setDisambiguationRoutes}
        />
      )}
      {(panelStop || panelRoute || hasSearchResults) && <div
        ref={setScrollRef}
        onScroll={checkScroll}
        data-report-anchor="true"
        className={sheetMode
          ? bottomSheetBodyClass(sheetExpanded, compareActive ? COMPARE_SHEET_HEIGHT : undefined)
          : `${SIDEBAR_CARD_BODY} transition-colors ${TRANSITION_BASE}`}
      >
        {sheetMode && <BottomSheetHandle expanded={sheetExpanded} handle={sheetHandle} />}
        {panelStop && (
          <StopCard
            currentStop={currentStop}
            back={stopBack}
            hoveredBranch={hoveredBranch}
            setHoveredBranch={setHoveredBranch}
            setSelectedStop={setSelectedStop}
            setSelectedRoute={setSelectedRoute}
            stopAgencies={stopAgencies}
            stopAgencyFilter={stopAgencyFilter}
            setStopAgencyFilter={setStopAgencyFilter}
            filteredStopRoutes={filteredStopRoutes as StopRoute[]}
            stopRoutes={stopRoutes as StopRoute[]}
            period={period}
            day={currentDay}
            nearbyConnections={nearbyConnections as NearbyConnection[]}
            estimatedAgencies={estimatedAgencies}
            liveStop={FEATURES.live && currentStop.agencySlug && currentStop.stopId
              ? { slug: currentStop.agencySlug as string, stopId: currentStop.stopId as string, lat: currentStop.lat as number, lon: currentStop.lon as number }
              : null}
            extra={stopCardExtra?.(currentStop as StopCardExtraInput)}
          />
        )}

        {panelRoute && (
              <>
                <RouteCardHeadway
                  currentRoute={currentRoute}
                  agencyFeatures={routeSlug ? nonCorridorLayers[routeSlug]?.features : undefined}
                  stableBranchColors={compareActive}
                  variantFamily={variantFamily}
                  routeSlug={routeSlug}
                  routeAgency={routeAgency}
                  setSelectedAgencySlug={setSelectedAgencySlug}
                  setSelectedRoute={setSelectedRoute}
                  back={routeBack}
                  maxHeadway={maxHeadway}
                  period={cardPeriod}
                  setPeriod={setPeriod}
                  directionGroups={directionGroups}
                  hideSpan={hideSpan}
                  routeIsStale={routeIsStale}
                  selectedRouteOutOfFilter={selectedRouteOutOfFilter}
                  hideFilterNotices={nightServiceView}
                  nightView={nightServiceView}
                  expDateStr={expDateStr}
                  hoveredBranch={hoveredBranch}
                  setHoveredBranch={setHoveredBranch}
                  onInfoOpen={onInfoOpen}
                  extra={selectedRoute ? routeCardExtra?.(selectedRoute) : undefined}
                />
              </>
        )}

        {searchPanelActive && (searchMatchResults !== null || searchStopMatchResults !== null) && (
          <SearchResultsList
            query={query}
            areaResults={areaSearchResults}
            onSelectArea={onSelectArea}
            displayAgencyGroups={displayAgencyGroups}
            displayRouteResults={displayRouteResults}
            displayStopResults={stopSearchDisplay.stops}
            agencySections={agencySections}
            routeSections={routeSections}
            stopSections={stopSections}
            routesFirst={routesFirst}
            agencyResultsHeadLabel={agencyResultsHeadLabel}
            routeResultsHeadLabel={routeResultsHeadLabel}
            stopResultsHeadLabel={stopResultsHeadLabel}
            matchedAgencyGroups={matchedAgencyGroups}
            selectedRoute={selectedRoute}
            setSelectedRoute={selectRoute}
            setSelectedStop={setSelectedStop}
            setSelectedAgencySlug={setSelectedAgencySlug}
            setQuery={setQuery}
            setSearchFocused={setSearchFocused}
            saveRecentSearch={saveRecentSearch}
            displayForRouteKey={displayForRouteKey}
            onRouteHover={onSearchRouteHover}
            hasMoreResults={hasMoreSearchResults}
            onShowMoreResults={() => setShowAllSearchResults(true)}
            searchPending={searchPending}
          />
        )}


        {/* CIV-3651 (#2053): sticky, not absolute: the card body is the scroll container, so an absolute fade scrolled up
            with the rows and greyed one partway down the list. The negative top margin keeps it from adding height. */}
        {canScrollMore && (
          <div data-scroll-fade className="pointer-events-none sticky bottom-0 -mx-4 -mt-10 h-10 rounded-b-2xl bg-gradient-to-t from-[var(--bg-panel)] to-transparent" />
        )}
      </div>}

    </div>
    {showCardB && (
      <div
        inert={!hasContent}
        className={sidebarCardFrame(panelVisible)}
        style={{
          ...sidebarFrameStyle(sidebarLeft, matchSearchBarWidth ? searchBarWidth : undefined),
          ...compareCardPlace(compareTop!),
          // Map B starts half a gap past the middle (the maps sit 4px apart).
          '--sidebar-left': `calc(50% + 2px + ${COMPARE_PANEL_LEFT}px)`,
        } as React.CSSProperties}
        data-compare-card="B"
      >
        <div data-report-anchor="true" className={`${SIDEBAR_CARD_BODY} transition-colors ${TRANSITION_BASE}`}>
          <RouteCardHeadway
            currentRoute={currentRouteB!}
            agencyFeatures={routeSlug ? nonCorridorLayers[routeSlug]?.features : undefined}
            stableBranchColors
            variantFamily={variantFamilyB}
            routeSlug={routeSlug}
            routeAgency={routeAgency}
            setSelectedAgencySlug={setSelectedAgencySlug}
            setSelectedRoute={setSelectedRoute}
            back={routeBack}
            maxHeadway={sideB!.maxHeadway}
            period={sideB!.period}
            setPeriod={next => setCompareSideB?.({ ...sideB!, period: next, followsNow: false })}
            directionGroups={directionGroupsB}
            hideSpan={hideSpan}
            routeIsStale={routeIsStale}
            selectedRouteOutOfFilter={false}
            hideFilterNotices={false}
            nightView={false}
            expDateStr={expDateStr}
            hoveredBranch={hoveredBranch}
            setHoveredBranch={setHoveredBranch}
            onInfoOpen={onInfoOpen}
          />
        </div>
      </div>
    )}
    </>
  );
};
