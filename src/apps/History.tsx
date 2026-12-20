import { useState, useEffect, useRef } from 'react';
import { useMapDismiss } from '../hooks/useMapDismiss';
import { useHistoryMapOverlay } from '../context/HistoryMapOverlay';
import { useSidebarFrame } from '../context/SidebarFrame';
import { TRANSITION_BASE, SIDEBAR_CARD, SIDEBAR_CARD_MAX_H, SIDEBAR_PANEL_WIDTH } from '../styles';
import { SearchSuggestionsPanel, type RecentRoute, type SuggestedRoute } from '../components/Interval/SearchSuggestionsPanel';
import type { RouteListDisplay } from '../../shared/effectiveHeadway';
import { useRecentSearches } from '../hooks/useRecentSearches';
import { useFadePresence } from '../hooks/useFadePresence';
import { HISTORY_VIEW_ALL, type HistoryView } from '../../shared/historyYearMap';
import Panel from '../components/ui/Panel';
import PanelEmpty from '../components/ui/PanelEmpty';
import { AGENCY_NOT_FOUND, HISTORY_LOAD_FAILED, loadingText } from '../../shared/noticeCopy';
import type { HistoryAgencyCatalog } from './history/types';
import { HistoryChooserPanel } from './history/HistoryChooserPanel';
import { HistoryScrubber } from './history/HistoryScrubber';
import { RouteHistoryCard } from './history/RouteHistoryCard';
import { HistoryAgencyPanel } from './history/HistoryAgencyPanel';
import { useHistorySelection } from './history/useHistorySelection';
import { useHistoryAgencyNames } from './history/useHistoryAgencyNames';
import { useHistoryConfig } from './history/useHistoryConfig';
import { useOpenAgency } from './history/useOpenAgency';
import { useHistoryMapOverlaySync } from './history/useHistoryMapOverlaySync';
import { useHistoryTopBarSync } from './history/useHistoryTopBarSync';
import { useHistorySelectionReset } from './history/useHistorySelectionReset';
import { useHistoryChooserLists } from './history/useHistoryChooserLists';
import { useHistoryYearUrl } from './history/useHistoryYearUrl';
import { useHistoryCompare } from './history/useHistoryCompare';

export type { AgencyHistory, RouteHistoryEntry, RouteSnapshot, RouteTripDurationSummary } from './history/types';
export { MIN_CHART_VALUES, snapshotHeadwayLabel, changeHeadline, TRIP_TIME_MIN_CHANGE_SHARE, tripTimeChangedEnough, TRIP_DURATION_DAY, tripTimeChange } from './history/historySnapshots';

/** History's suggestions are recent searches only: its routes have no map keys to suggest. */
const NO_RECENT_ROUTES: RecentRoute[] = [];
const NO_SUGGESTED_ROUTES: SuggestedRoute[] = [];
const NO_ROUTE_PICK = () => {};
const NO_ROUTE_DISPLAY = () => ({}) as RouteListDisplay;

interface Props {
  active: boolean;
  /** CIV-6343: false on the dark map, whose lines take its own colours. */
  lightMode?: boolean;
  /** The agency to open on, when the user has shown which city they mean (historyAgencyToOpen). */
  initialAgencySlug?: string | null;
  /** Agencies in the map's view, listed first in the chooser. */
  inViewAgencySlugs?: readonly string[];
  onInfoOpen?: (tab?: 'about' | 'agencies' | 'live') => void;
  query: string;
  searchFocused: boolean;
  setQuery: (q: string) => void;
  pendingRouteClick?: { slug: string; routeShortName: string } | null;
  onPendingRouteHandled?: () => void;
  /** History's Frequency and Time (top-bar chips, held by App): the map, the year list and an opened route follow them. */
  view?: HistoryView;
  /** The app's agency catalog: History names agencies from it, as the agency card and About list do. */
  agencyCatalog?: HistoryAgencyCatalog;
  /** The open agency's short name, or null (the top search bar then searches its routes). */
  onOpenAgencyChange?: (name: string | null) => void;
  /** CIV-1646: whether the open agency's History data has weekend values (null: none open), which decides if the Day chip shows. */
  onOpenAgencyWeekendChange?: (hasWeekend: boolean | null) => void;
  /** Changes when the user dismisses the map's selection (empty-map click, Escape): the panel closes, as on the regular map (#1031). */
  dismissKey?: number;
  /** Whether History's panel is showing (so Escape has something to close). */
  onPanelOpenChange?: (open: boolean) => void;
}

export default function History({ active, view = HISTORY_VIEW_ALL, initialAgencySlug, inViewAgencySlugs, onInfoOpen, query, searchFocused, setQuery, pendingRouteClick, onPendingRouteHandled, agencyCatalog, onOpenAgencyChange, onOpenAgencyWeekendChange, dismissKey = 0, onPanelOpenChange, lightMode = true }: Props) {
  const { appliedInitialSlugRef, selectedSlug, setSelectedSlug, selectedRouteShortName, setSelectedRouteShortName, selectedYear, setSelectedYear, pendingUrlYearRef, regionFilter, setRegionFilter, routeQuery, setRouteQuery, activeFilter, setActiveFilter, openOnSlugRef, openInView } = useHistorySelection({ active, initialAgencySlug, inViewAgencySlugs });
  // Fades in and out with the map's sidebar card (200ms).
  const { mounted: shouldRender, visible } = useFadePresence(active);
  // CIV-1567 (beta): History opens in place of App's loading panel (its lazy-load fallback). That panel is redrawn here
  // and fades out as History's own panel fades in, so there is no frame with neither.
  const [loadingCover, setLoadingCover] = useState(() => active);
  useEffect(() => {
    if (!loadingCover || !visible) return;
    const timer = window.setTimeout(() => setLoadingCover(false), 400);
    return () => window.clearTimeout(timer);
  }, [loadingCover, visible]);
  const { catalogBySlug, agencyCardParts, agencyListNameParts } = useHistoryAgencyNames(agencyCatalog);
  const { setOverlay } = useHistoryMapOverlay();
  const { historyData, historyLoadFailed, loadHistoryConfig, historyEntries, historyAgencies, entryOf, membersOf } = useHistoryConfig({ active, catalogBySlug });

  useEffect(() => {
    if (!active) { appliedInitialSlugRef.current = false; return; }
  }, [active, appliedInitialSlugRef]);

  useEffect(() => {
    if (!active) setRegionFilter(new Set());
  }, [active, setRegionFilter]);

  useEffect(() => {
    const openOn = openOnSlugRef.current;
    // CIV-6393: an agency already open (a link's ?agency=) uses up the opening agency too, so "Back to agencies" stays on
    // the chooser instead of the agency in view opening again at once.
    if (active && selectedSlug) { appliedInitialSlugRef.current = true; return; }
    if (!active || !openOn || appliedInitialSlugRef.current) return;
    const entry = entryOf.get(openOn) ?? openOn;
    if (historyAgencies.some(a => a.slug === entry)) {
      setSelectedSlug(entry);
      appliedInitialSlugRef.current = true;
    }
  }, [active, historyAgencies, selectedSlug, entryOf, appliedInitialSlugRef, openOnSlugRef, setSelectedSlug]);

  const { openAgency, openAgencyHistory, openAgencyShapes, openAgencyFailed } = useOpenAgency({ selectedSlug, historyData, membersOf, catalogBySlug });


  // CIV-4911: whether the agency or route on screen is one the user picked in History since it opened (a list row, a route,
  // a map click), not the one it opened on (the link, the agency in view, the last one). Only a pick moves the map.
  const pickedRef = useRef(false);
  const wasOpenRef = useRef(false);
  // Reset as History opens, during render, so a pick that opens it (a route clicked on the map) still counts as a pick.
  if (active && !wasOpenRef.current) pickedRef.current = false;
  wasOpenRef.current = active;
  useHistoryMapOverlaySync({ pickedRef, active, openAgencyHistory, openAgencyShapes, selectedRouteShortName, setOverlay, selectedYear, view, membersOf, darkMap: !lightMode });

  useEffect(() => { if (!active) setOverlay(null); }, [active, setOverlay]);

  useEffect(() => {
    if (!pendingRouteClick || !historyData) return;
    const { slug, routeShortName } = pendingRouteClick;
    const agency = historyData.find(a => a.slug === slug);
    if (agency) {
      pickedRef.current = true;
      setSelectedSlug(entryOf.get(slug) ?? slug);
      setSelectedRouteShortName(routeShortName || null);
    }
    onPendingRouteHandled?.();
  }, [pendingRouteClick, historyData, onPendingRouteHandled, entryOf, setSelectedSlug, setSelectedRouteShortName]);
  useHistoryTopBarSync({ active, query, setQuery, selectedSlug, setSelectedSlug, setSelectedRouteShortName, routeQuery, setRouteQuery, historyData, historyEntries, onOpenAgencyChange, onOpenAgencyWeekendChange });
  // Dismissed from the map (empty-map click, Escape), the panel closes and stays closed until the
  // user searches, picks something or reopens History, as the regular map's card does (#1031).
  const [dismissed, setDismissed] = useState(false);
  useMapDismiss(dismissKey, active, () => {
    setSelectedRouteShortName(null);
    setSelectedSlug(null);
    setDismissed(true);
  });
  useEffect(() => { if (selectedSlug) setDismissed(false); }, [selectedSlug]);
  useEffect(() => { if (searchFocused) setDismissed(false); }, [searchFocused]);
  // New typing reopens it; the route search being cleared as the panel closes does not.
  useEffect(() => { if (query) setDismissed(false); }, [query]);
  useEffect(() => { if (!active) setDismissed(false); }, [active]);
  useEffect(() => { onPanelOpenChange?.(active && (!!selectedSlug || !dismissed)); }, [active, selectedSlug, dismissed, onPanelOpenChange]);

  useHistorySelectionReset({ selectedSlug, setSelectedSlug, selectedRouteShortName, setSelectedRouteShortName, setRouteQuery, setActiveFilter, setQuery, historyData, historyEntries, entryOf });

  const { recentSearches, saveRecentSearch, clearRecentSearches } = useRecentSearches(searchFocused);

  const { historyRegions, agenciesByRegion } = useHistoryChooserLists({ query, historyAgencies, catalogBySlug, regionFilter, setRegionFilter, historyData, openInView });

  const availableYears = useHistoryYearUrl({ active, historyData, openAgency, openAgencyHistory, selectedSlug, selectedRouteShortName, selectedYear, setSelectedYear, pendingUrlYearRef, regionFilter, routeQuery, activeFilter });
  const historyCompareOn = useHistoryCompare({ active, pickedRef, openAgencyHistory, openAgencyShapes, selectedRouteShortName, selectedYear, setSelectedYear, availableYears, view, membersOf, darkMap: !lightMode });


  // #1812: read before the early return, so every render calls the same hooks.
  const frameStyle = useSidebarFrame().style;
  if (!shouldRender) return null;

  // CIV-4921: in History Compare each half of the split map has its own scrubber (CompareMapPanes).
  const showScrubber = selectedSlug && availableYears.length > 1 && !historyCompareOn;
  const showAgencyChooser = active && !selectedSlug && !dismissed;
  const showRecentSearches = searchFocused && query === '' && recentSearches.length > 0;
  const panelInteractive = Boolean(selectedSlug || showAgencyChooser || searchFocused);
  // Placement shared by History's panels, by the regular cards' rule: anchored under the search bar
  // at its width on desktop (#1033 parity B). Each panel adds its own top, as its regular card does.
  const frameClassName = `transition-opacity ${TRANSITION_BASE} ${visible ? 'opacity-100' : 'opacity-0 pointer-events-none'} ${!panelInteractive ? 'pointer-events-none' : ''}`;
  // The agency chooser fades out with the same transition once dismissed (#1031). One opacity class only: with the
  // frame's opacity-100 beside an opacity-0, the stylesheet order kept it showing.
  const chooserFrameClassName = showAgencyChooser || searchFocused
    ? frameClassName
    : `transition-opacity ${TRANSITION_BASE} opacity-0 pointer-events-none`;

  return (
    <>
        {loadingCover && (
          <Panel sidebar style={frameStyle} className={`transition-opacity ${TRANSITION_BASE} pointer-events-none ${visible ? 'opacity-0' : 'opacity-100'}`}>
            <PanelEmpty kind="loading">{loadingText('history')}</PanelEmpty>
          </Panel>
        )}
        {selectedSlug ? (
        (() => {
          // A link to an agency History doesn't have isn't a load failure: it says so, as the map does (N30, CIV-959 gap 9).
          if (historyData !== null && !historyData.some(a => a.slug === selectedSlug)) {
            return (
              <Panel sidebar style={frameStyle} className={frameClassName}>
                <PanelEmpty>{AGENCY_NOT_FOUND}</PanelEmpty>
              </Panel>
            );
          }
          if (openAgencyFailed) {
            return (
              <Panel sidebar style={frameStyle} className={frameClassName}>
                <PanelEmpty kind="error">{HISTORY_LOAD_FAILED}</PanelEmpty>
              </Panel>
            );
          }
          const agencyHistory = openAgencyHistory;
          if (!agencyHistory) {
            return (
              <Panel sidebar style={frameStyle} className={frameClassName}>
                <PanelEmpty kind="loading">{loadingText('history')}</PanelEmpty>
              </Panel>
            );
          }
          if (selectedRouteShortName) {
            const selectedRoute = agencyHistory.routes.find(r => r.routeShortName === selectedRouteShortName) ?? null;
            if (selectedRoute && selectedRoute.snapshots.length > 0) {
              return (
                <RouteHistoryCard
                  route={selectedRoute}
                  agencyName={agencyHistory.name}
                  agencySlug={selectedRoute.memberSlug ?? agencyHistory.slug}
                  onBack={() => setSelectedRouteShortName(null)}
                  frameClassName={frameClassName}
                  frameStyle={frameStyle}
                  sheetVisible={visible}
                  period={view.period}
                  day={view.day}
                />
              );
            }
          }
          return (
            <HistoryAgencyPanel
              agencyHistory={agencyHistory}
              onRouteSelect={r => { pickedRef.current = true; setSelectedRouteShortName(r); }}
              missingRoute={!!selectedRouteShortName}
              onBack={() => { setSelectedSlug(null); setSelectedRouteShortName(null); }}
              routeQuery={routeQuery}
              activeFilter={activeFilter}
              setActiveFilter={setActiveFilter}
              frameClassName={frameClassName}
              frameStyle={frameStyle}
              nameParts={agencyCardParts(agencyHistory.slug, agencyHistory.name)}
              selectedYear={selectedYear}
              view={view}
            />
          );
        })()
        ) : showRecentSearches ? (
        // Recent searches: the map's shared suggestions panel, where the map shows it (#1028 item 22).
        <div className={`${SIDEBAR_CARD} ${SIDEBAR_PANEL_WIDTH} ${SIDEBAR_CARD_MAX_H} flex flex-col ${frameClassName}`} style={frameStyle} onMouseDown={e => e.preventDefault()}>
          <SearchSuggestionsPanel
            recentSearches={recentSearches}
            clearRecentSearches={clearRecentSearches}
            setQuery={setQuery}
            recentlyViewed={NO_RECENT_ROUTES}
            suggestedRoutes={NO_SUGGESTED_ROUTES}
            pickRoute={NO_ROUTE_PICK}
            displayForRouteKey={NO_ROUTE_DISPLAY}
          />
        </div>
        ) : (
        <HistoryChooserPanel
          chooserFrameClassName={chooserFrameClassName}
          frameStyle={frameStyle}
          historyData={historyData}
          historyLoadFailed={historyLoadFailed}
          historyRegions={historyRegions}
          regionFilter={regionFilter}
          setRegionFilter={setRegionFilter}
          loadHistoryConfig={loadHistoryConfig}
          agenciesByRegion={agenciesByRegion}
          agencyListNameParts={agencyListNameParts}
          onAgencyPick={slug => {
            saveRecentSearch(query);
            pickedRef.current = true;
            setSelectedSlug(slug);
          }}
        />
      )}

      {showScrubber && <HistoryScrubber availableYears={availableYears} selectedYear={selectedYear} setSelectedYear={setSelectedYear} />}
    </>
  );
}
