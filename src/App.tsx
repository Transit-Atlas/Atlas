import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { useModeEasing, useModeEntering, useModeLeaving } from './components/ModeTransition';
import { useUrlPathname } from './hooks/useUrlPathname';
import ModeUnavailableNote from './components/ModeUnavailableNote';
import { MAP_STATUS_SLOT, TRANSITION_BASE, TRANSITION_SLOW, Z_MAP_OVERLAY, Z_PANEL } from './styles';
import { R2_PUBLIC_URL, FEATURES, FEATURE_ROUTES, ATLAS_MODE } from '../shared/config';
import { loadAgencyCatalog, withArtifactUrls, type AgenciesLoadState } from './hooks/useAgencies.ts';
import { useGroupSqueezed } from './hooks/useGroupSqueezed';
import { isAgencyVisibleInBrowser } from '../shared/agencyVisibility';
import { withoutLongEnded } from '../shared/feedAvailability';
import { LIVE_AGENCY_COUNT, LIVE_AGENCY_SLUGS } from '../shared/livePollingConfig';
import { ELIGIBLE_SLUGS } from './apps/live/liveVehicles/constants';
import { findSeoRoute } from '../shared/seo';
import { PageTitle } from './components/ui/PageTitle';
const Interval = React.lazy(() => import('./apps/Interval'));
import { useTopBarPanels } from './hooks/useTopBarPanels';
import { useDebouncedValue } from './hooks/useDebouncedValue';
import { LARGE_TEXT_TABLET_QUERY, PHONE_MEDIA_QUERY, phoneModeFlags, useMediaQuery } from './hooks/useMediaQuery';
// CIV-5082: the Overnight and Bustang connections panels are drafts in Atlas-Editorial, drawn only on the dev server.
const NightService = draftMapPanel('night');
const BustangConnections = draftMapPanel('bustang');
// Lazy-loaded and rendered only when their flag is on (shared/config.ts) -- keeps this code out
// of what main's build actually fetches, not just hidden behind a runtime check.
const History = React.lazy(() => import('./apps/History'));
const LiveVehicles = React.lazy(() => import('./apps/live/LiveVehicles'));
// Atlas Studio is local only (FEATURES.studio is the dev server); the DEV check keeps it out of deployed bundles entirely.
const Studio = import.meta.env.DEV ? React.lazy(() => import('./apps/studio/Studio')) : () => null;
import { COMPARE_PATH, isAppGated, isCompareGated, type AppId } from '../shared/appGate';
import { DRAFT_MAP_VIEWS, draftMapPanel } from './apps/researchDrafts';
import { parseStudioPath, studioPageOwnsMap } from '../shared/studioAgencies';
import { getSavedStudioAgency } from './utils/studioAgency';
import { useSidebarAnchor } from './hooks/useSidebarAnchor';
const InfoPanel = React.lazy(() => import('./components/InfoPanel'));
import type { FeedRefreshMeta } from '../shared/feedRefresh';
import type { HistoryAgencyList } from '../shared/historyEligibility';
import { preloadHistory } from './utils/historyConfig';
import { historyAgencyToOpen, historyRouteSearchPlaceholder } from './utils/historyOpen';
import { useHistoryRouteLink } from './hooks/useHistoryRouteLink';
import { dropKeptMapLink, readKeptMapLink } from './utils/mapLinkAfterReload';
import { type HistoryView } from '../shared/historyYearMap';
import { encodeHistoryView, historyDayPickerShown, historyDefaultView, historyEffectiveView, historyPeriodSetting, parseHistoryView } from './utils/historyViewUrl';
import { NOW_PERIOD, nowPeriodOrAll, useNowDay, useNowPeriod } from './utils/nowPeriod';
import type { TimePeriod } from './hooks/useIntervalStats';
import { openingDay, openingDaySource, saveDayPref } from './utils/openingDay';
import historyAgencyList from '../shared/data/history-agencies.json';
import ErrorBoundary from './components/ErrorBoundary';
import LiveOffNotice from './components/LiveOffNotice';
import ResearchInfo, { ResearchZoomInCard } from './components/ResearchInfo';
import { FREQUENT_INFO_HEADING, frequentRuleText } from '../shared/researchRules';
import { type DayType } from '../shared/dayTypes';
import { syncUrlParams } from '../shared/syncUrlParams';
import { APP_URL, FREQUENT_URL, HISTORY_VIEW_URL, MAP_URL, NIGHT_URL, currentSearch, linkUpdate, readLink, readUrlParam, urlParamUpdate } from '../shared/urlSchema';
import { AGENCY_CARD_PARAM, parseAgencyCardParam } from '../shared/shareUrlState';
import AppUpdateBanner from './components/AppUpdateBanner';
import { readSlowPromptAnswered, rememberSlowPromptAnswered, type SlowPromptChoice } from './components/SlowConnectionPrompt';
import { useSlowConnection } from './utils/slowConnection';
import { withFeedQualityToday } from '../shared/feedQuality';
import { trackEvent } from './lib/analytics';
import { markAtlasOnce } from './lib/performance';
import { DEFAULT_FREQUENT_GRADE, type FrequentServiceFrequency, type FrequentServiceWindow } from '../shared/frequentService';
import { DEFAULT_NIGHT_GRADE, type NightServiceFrequency } from '../shared/nightService';
const ResearchPage = React.lazy(() => import('./apps/ResearchPage'));
import { applyOnDemand } from './lib/onDemandLoader';
import { useOnDemandData } from './hooks/useOnDemandData';
import { SEARCH_BUSTANG_PLACEHOLDER, SEARCH_NIGHT_PLACEHOLDER, SEARCH_VEHICLES_PLACEHOLDER, HISTORY_AGENCY_SEARCH_PLACEHOLDER, loadErrorText, loadingText, MAP_ERROR_TEXT, RETRY_LABEL, SEARCH_ROUTES_PLACEHOLDER, MAP_EXPORT_TITLES } from '../shared/noticeCopy';
import ViewLoadingPanel, { ViewLoadingPill } from './components/ViewLoadingPanel';
import { PAGE_NAMES } from '../shared/pageNames';
import { BUSTANG_MAP_BOUNDS } from './utils/bustangConnections';
import { HISTORY_PATH, HOME_PATH, dataPath } from '../shared/rules/paths';

import type { Agency } from './appView/agencyType';
import { APP_TO_PATH, appForPath } from './appView/appRoutes';
import { useInfoPanel } from './appView/useInfoPanel';
import { useAppSettings } from './appView/useAppSettings';
import { useBustangView } from './appView/useBustangView';
import { AppProviders } from './appView/AppProviders';
import { AppHeaderBar } from './appView/AppHeaderBar';
import type { SettingsSection } from './components/Interval/FilterPanel';
import { MapRoutesProvider, type MapRoutes } from './context/MapRoutes';

/** Re-exported: the many files that import Agency from App keep working. */
export type { Agency } from './appView/agencyType';

export default function App({ onGoHome }: { onGoHome?: () => void } = {}) {
  useEffect(() => {
    markAtlasOnce('app-ready');
  }, []);

  const navigate = useNavigate();
  const { pathname } = useLocation();
  // CIV-7210: the map's link, kept when the page loaded itself again for History's missing code file; null on any other load.
  const [keptMapLink] = useState(readKeptMapLink);
  useEffect(() => dropKeptMapLink(keptMapLink), [keptMapLink]);
  // The on-demand service a shared link opens (?ondemand=<slug>[::zone]), read once: its zones load
  // wherever the map starts, so the link opens the same card a click does and the map moves to it.
  const [linkedOnDemandSlug] = useState(() => readUrlParam(keptMapLink ?? currentSearch(), MAP_URL.onDemand)?.split('::', 1)[0] || null);
  // The map route is the map regardless of which map-state parameters are in the URL.
  // Requiring one of the filter parameters made links such as ?p=overnight render the
  // normal frequency controls and left the research controls out of the header.
  const isFrequentServiceMapRoute = pathname === FEATURE_ROUTES.frequentService.map;
  const frequentServiceMapView = FEATURES.frequentService && isFrequentServiceMapRoute;
  const inFrequentService = frequentServiceMapView;
  const inResearch = FEATURES.researchApps && pathname === FEATURE_ROUTES.research;
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  // History and Compare are not offered on phones (below sm): their tabs, menu entries and deep links all fall back to the map.
  const phoneModes = phoneModeFlags(isPhone);
  const historyOn = FEATURES.history && phoneModes.history;
  const compareOn = phoneModes.compareMode;
  const studioOn = FEATURES.studio && phoneModes.mapApps;
  const routedApp: AppId = appForPath(pathname);
  const pageHeading = findSeoRoute(pathname)?.title;
  // Direct URL access (e.g. /apps/live) would otherwise bypass the LIVE_ENABLED / HISTORY_ENABLED
  // gate below -- fall back to the frequency map, and correct the URL so it
  // doesn't lie about what's actually showing.
  const gated = isAppGated(routedApp, { ...FEATURES, history: historyOn, studio: studioOn, draftViews: DRAFT_MAP_VIEWS })
    || isCompareGated(pathname, compareOn)
    || (isFrequentServiceMapRoute && !FEATURES.frequentService);
  const activeApp: AppId = gated ? 'frequency' : routedApp;
  // The router's view of the address lags the address bar while the next mode renders (a
  // transition). Follow the bar urgently so a mode never stays on screen after its URL is gone.
  const urlApp: AppId = appForPath(useUrlPathname());
  const modeCatchingUp = urlApp !== routedApp;

  // In a local copy, a switched-off Live says so instead of silently redirecting. Deployments keep the redirect.
  const liveOffHere = gated && routedApp === 'live' && import.meta.env.DEV;
  useEffect(() => {
    if (gated && !liveOffHere) navigate(HOME_PATH, { replace: true });
  }, [gated, liveOffHere, navigate]);

  // Stable (CIV-4184): the memoised map gets it through compareTabElsewhere.
  const setActiveApp = useCallback((app: AppId, path: string = APP_TO_PATH[app]) => {
    trackEvent('app_opened', { app });
    // The map's open route carries into History (useHistoryRouteLink); the switch drops the URL's params.
    if (app === 'history') noteHistorySwitch();
    navigate(path);
    // CIV-5032/5033: noteHistorySwitch is stable (useCallback with no deps) but declared further down, where its hook's inputs are, so it can't be listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  const [catalogAgencies, setAgencies] = useState<Agency[]>([]);
  // On-demand zones load from R2 on their own schedule (CIV-50) and merge into the catalog here.
  const onDemandData = useOnDemandData();
  const agencies = useMemo(
    () => applyOnDemand(catalogAgencies, onDemandData.index, onDemandData.geometries)
      .filter((a: Agency) => isAgencyVisibleInBrowser(a, { mode: ATLAS_MODE }))
      .map(withArtifactUrls),
    [catalogAgencies, onDemandData.index, onDemandData.geometries],
  );
  const [agenciesLoadState, setAgenciesLoadState] = useState<AgenciesLoadState>('loading');
  // History-eligible agencies come from the small committed list build-history writes, so the History tab
  // doesn't wait on (or download) the multi-megabyte history-config.json.
  const historyAgencySlugs = useMemo<Set<string> | null>(
    () => (FEATURES.history ? new Set((historyAgencyList as HistoryAgencyList).slugs) : null),
    [],
  );
  const historyExploreAgencyCount = historyAgencySlugs ? historyAgencySlugs.size : null;
  const [query, setQuery] = useState('');
  // Search scans / map filters / prefetch run from this so keystrokes can
  // paint first. See useDebouncedValue for why this isn't useDeferredValue.
  const deferredQuery = useDebouncedValue(query);
  const [appLinksOpen, setAppLinksOpen] = useState(false);
  const {
    infoOpen, infoTab, infoFeatureFilter, infoHelpContext, feedRefreshMeta, setFeedRefreshMeta,
    openInfo, closeInfo, toggleInfo, aboutLiveAsk,
  } = useInfoPanel();
  // The agency card opens from a link's ?operator= (CIV-919); in History the same address opens History on that agency (CIV-2008).
  const [selectedAgencySlug, setSelectedAgencySlug] = useState<string | null>(() => parseAgencyCardParam(keptMapLink ?? window.location.search));
  const [selectedMapAgencySlug, setSelectedMapAgencySlug] = useState<string | null>(null);
  const [pendingLiveRoute, setPendingLiveRoute] = useState<{ slug: string; routeShortName: string } | null>(null);
  const [pendingNightRoute, setPendingNightRoute] = useState<{ slug: string; routeId: string; frequency: NightServiceFrequency } | null>(null);
  const [nightServiceFrequency, setNightServiceFrequency] = useState<NightServiceFrequency>(() => readUrlParam(currentSearch(), NIGHT_URL.frequency) ?? DEFAULT_NIGHT_GRADE);
  const [pendingHistoryRoute, setPendingHistoryRoute] = useState<{ slug: string; routeShortName: string } | null>(null);
  const [headerPortalEl, setHeaderPortalEl] = useState<Element | null>(null);
  const headerPortalRef = useCallback((el: HTMLDivElement | null) => { setHeaderPortalEl(el); }, []);
  // The shared bar's Settings slot and Studio's published Settings sections for the one gear (HeaderControls).
  const [settingsPortalEl, setSettingsPortalEl] = useState<Element | null>(null);
  const settingsPortalRef = useCallback((el: HTMLDivElement | null) => { setSettingsPortalEl(el); }, []);
  const [studioSettingsSections, setStudioSettingsSections] = useState<readonly SettingsSection[]>([]);
  // Interval renders its Compare app tab here, beside History and Live.
  const [viewTabsPortalEl, setViewTabsPortalEl] = useState<Element | null>(null);
  const viewTabsPortalRef = useCallback((el: HTMLDivElement | null) => { setViewTabsPortalEl(el); }, []);

  // Phones: Compare sits in the More menu beside History and Live (the menu mounts only while open).
  const [moreMenuPortalEl, setMoreMenuPortalEl] = useState<Element | null>(null);
  const moreMenuPortalRef = useCallback((el: HTMLDivElement | null) => { setMoreMenuPortalEl(el); }, []);

  const headerLeftRef = useRef<HTMLDivElement>(null);
  // CIV-3883 (#2136): on a phone too narrow for the whole left group, the wordmark steps aside (the logo disc stays) so More never runs under the search button.
  const phoneBarSqueezed = useGroupSqueezed(headerLeftRef, isPhone);
  const topBarSqueezed = useMediaQuery(LARGE_TEXT_TABLET_QUERY) || phoneBarSqueezed; // CIV-7578: so does a tablet's at very large text
  const appLinksRef = useRef<HTMLDivElement>(null);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const searchEnterRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!appLinksOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (appLinksRef.current && !appLinksRef.current.contains(event.target as Node)) setAppLinksOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [appLinksOpen]);
  // #1792: every card under the search bar takes its left edge from one measurement (useSidebarAnchor).
  const { sidebarLeft, searchBarWidth } = useSidebarAnchor(searchBarRef, headerLeftRef);
  const handleAgencySelect = useCallback((slug: string) => {
    trackEvent('agency_selected', { app: activeApp, agency_slug: slug });
    setSelectedAgencySlug(slug);
    closeInfo();
  }, [activeApp, closeInfo]);
  // The Live route card's agency name opens that agency's page, which lives in the main map.
  const handleLiveAgencyClick = useCallback((slug: string) => { setActiveApp('frequency'); handleAgencySelect(slug); }, [handleAgencySelect, setActiveApp]);
  // In Live mode a route picked on the map (or deep-linked) opens Live's own card.
  const [liveRouteRequest, setLiveRouteRequest] = useState<{ slug: string; routeShortName: string; ts: number } | null>(null);
  const handleLiveRouteSelected = useCallback((slug: string, routeShortName: string) => setLiveRouteRequest({ slug, routeShortName, ts: Date.now() }), []);
  const handleLiveRouteClick = useCallback((slug: string, routeShortName: string) => { setPendingLiveRoute({ slug, routeShortName }); closeInfo(); }, [closeInfo]);
  const handleNightRouteClick = useCallback((slug: string, routeId: string) => { setPendingNightRoute({ slug, routeId, frequency: nightServiceFrequency }); closeInfo(); }, [closeInfo, nightServiceFrequency]);
  const handleHistoryRouteClick = useCallback((slug: string, routeShortName: string) => { setPendingHistoryRoute({ slug, routeShortName }); }, []);
  const handleAgencyCardClose = useCallback(() => setSelectedAgencySlug(null), []);
  const handlePendingHandled = useCallback(() => setPendingLiveRoute(null), []);
  // CIV-6092: a stop picked on Live's vehicle card opens as a map stop click opens its stop (the main map's selection).
  const [liveStopRequest, setLiveStopRequest] = useState<{ compositeId: string } | null>(null);
  const handleLiveStopClick = useCallback((compositeId: string) => setLiveStopRequest({ compositeId }), []);
  const handleLiveStopHandled = useCallback(() => setLiveStopRequest(null), []);
  const handleNightPendingHandled = useCallback(() => setPendingNightRoute(null), []);
  const [pendingBustangRoute, setPendingBustangRoute] = useState<{ slug: string; routeId: string } | null>(null);
  const handleBustangRouteClick = useCallback((slug: string, routeId: string) => { setPendingBustangRoute({ slug, routeId }); closeInfo(); }, [closeInfo]);
  const handleBustangPendingHandled = useCallback(() => setPendingBustangRoute(null), []);
  const handleHistoryPendingHandled = useCallback(() => setPendingHistoryRoute(null), []);
  const openCompare = useCallback(() => setActiveApp('frequency', COMPARE_PATH), [setActiveApp]);
  const closeAppLinks = useCallback(() => setAppLinksOpen(false), []);
  const {
    lightMode, setLightMode, hideLowQuality, setHideLowQuality, showMapLegend, setShowMapLegend, dataSaver, setDataSaver, studioSettings,
  } = useAppSettings();

  // CIV-98: a slow connection loads like Data saver until the visitor answers; the answer is kept for the session.
  const slowConnection = useSlowConnection(FEATURES.slowConnectionPrompt);
  const [slowAnswered, setSlowAnswered] = useState(readSlowPromptAnswered);
  const showSlowPrompt = slowConnection && !dataSaver && !slowAnswered;
  // CIV-4467: the prompt is a card in the panel under the search bar (SidebarControls), not a pill over the map.
  const slowPrompt = useMemo<SlowPromptChoice | null>(() => (showSlowPrompt ? {
    onAccept: () => { setDataSaver(true); setSlowAnswered(true); rememberSlowPromptAnswered(); },
    onDecline: () => { setSlowAnswered(true); rememberSlowPromptAnswered(); },
  } : null), [showSlowPrompt, setDataSaver]);

  const visibleAgencies = useMemo(
    () => hideLowQuality
      ? agencies.filter(a => a.feedQuality?.status !== 'degraded' && a.feedQuality?.status !== 'unusable')
      : agencies,
    [agencies, hideLowQuality],
  );
  // CIV-4830 (accuracy first, 2026-12-12; Ryan: "Like history it makes sense but ormal map not"): an agency whose schedule
  // has been over 90 days ended (CIV-4443's cut-off) leaves the map, its search and the lists; History keeps it. The map
  // gets one list in every mode (a new list object reloads its data, #888), so an ended agency that History has stays in it.
  const listedAgencies = useMemo(() => {
    const listed = new Set(withoutLongEnded(visibleAgencies).map(a => a.slug));
    return visibleAgencies.filter(a => listed.has(a.slug) || historyAgencySlugs?.has(a.slug));
  }, [visibleAgencies, historyAgencySlugs]);

  // CIV-4186: the search results and the Live/History note are one open state, so they never show together.
  const { searchFocused, setSearchFocused, searchBlurTimer, modeNote, noteFor, closeModeNote } = useTopBarPanels();
  // CIV-2001: Studio reads the same search box (StudioSearch.tsx).
  const studioSearch = useMemo(() => ({ query, focused: searchFocused, setQuery, setFocused: setSearchFocused }), [query, searchFocused, setSearchFocused]);
  // On phones the search box is too narrow to read what you type (#698), so while it is
  // focused it takes the whole top bar and the other header buttons step aside.
  const phoneSearchExpanded = isPhone && searchFocused;
  // CIV-449 (mock): the phone search rests as a button until opened, unless it holds a query.
  const phoneSearchCollapsed = isPhone && !searchFocused && query === '';
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleMousedown(e: MouseEvent) {
      if (!searchFocused) return;
      if (searchBarRef.current?.contains(e.target as Node)) return;
      // A control that keeps the search box's focus on press (#2098: "Show more results") prevents the mousedown's
      // default; this listener runs after React's, so it must not blur the box anyway.
      if (e.defaultPrevented) return;
      searchInputRef.current?.blur();
    }
    document.addEventListener('mousedown', handleMousedown);
    return () => document.removeEventListener('mousedown', handleMousedown);
  }, [searchFocused]);

  const [liveMounted, setLiveMounted] = useState(false);
  const [intervalSelectionActive, setIntervalSelectionActive] = useState(false);
  const [compareActive, setCompareActive] = useState(false);
  const [dayLink] = useState<DayType | null | undefined>(() => {
    try { return readUrlParam(keptMapLink ?? currentSearch(), MAP_URL.day); } catch { return undefined; }
  });
  const [day, setDay] = useState<DayType>(() => openingDay(dayLink));
  // The day is claimed when it came from the link or the saved day (CIV-1433: both stay), or once picked this
  // visit; only the free clock fallback is unclaimed, so Interval can follow the shared Now clock's day with it.
  const [dayHeld, setDayHeld] = useState(() => openingDaySource(dayLink) !== 'clock');
  const setDayPicked = useCallback((d: DayType) => { setDayHeld(true); setDay(d); }, []);

  const [layers, setLayers] = useState<Record<string, GeoJSON.FeatureCollection>>({});
  const [viewportAgencySlugs, setViewportAgencySlugs] = useState<string[]>([]);
  const [centreAgencySlugs, setCentreAgencySlugs] = useState<string[]>([]);
  // The shared Now clock's zone, reported by the map (Interval): History's Now reads it, never the viewer's clock.
  const [historyNowTimezone, setHistoryNowTimezone] = useState<string | null>(null);
  // CIV-5794: the routes the map's filters keep, for Studio's pages (MapRoutes).
  const [mapRoutes, setMapRoutes] = useState<MapRoutes | null>(null);
  const [userMovedMap, setUserMovedMap] = useState(false);
  // History with an agency open: the top search bar searches that agency's routes (#1015).
  // The History agency open, by its short name: the top search bar then searches its routes (#1015, CIV-402).
  const [historyOpenAgencyName, setHistoryOpenAgencyName] = useState<string | null>(null);
  // Bumped when the user dismisses the map's selection (empty-map click, Escape): History closes its panel too (#1031),
  // and Live its route or vehicle card (CIV-3816).
  const [mapDismissKey, setMapDismissKey] = useState(0);
  const handleMapDismiss = useCallback(() => setMapDismissKey(k => k + 1), []);
  const [historyPanelOpen, setHistoryPanelOpen] = useState(false);
  // History's own Frequency and Time (CIV-389, CIV-392), separate from the map's: All, and the current period
  // (CIV-1097). Read from the link's h/p (the map's params) when the app opens on History.
  const [historyView, setHistoryView] = useState<HistoryView>(() => (
    window.location.pathname.startsWith(HISTORY_PATH) ? parseHistoryView(window.location.search) : historyDefaultView()
  ));
  // History's day is claimed on the same terms as the map's (CIV-1433, one openingDay logic): a link hday or the
  // saved day stays, a pick this visit claims it, and only the free fallback follows the shared Now clock below.
  const [historyDayHeld, setHistoryDayHeld] = useState(() => {
    if (!FEATURES.historyDayPicker) return true;
    const fromLink = window.location.pathname.startsWith(HISTORY_PATH) ? readLink(window.location.search, HISTORY_VIEW_URL).day : null;
    return openingDaySource(fromLink) !== 'clock';
  });

  // CIV-1433: with the day picker on, a day the viewer picks in History is saved as their day, as the map saves it.
  const setHistoryViewSavingDay = useCallback((next: HistoryView) => {
    if (FEATURES.historyDayPicker && next.day !== historyView.day) { saveDayPref(next.day); setHistoryDayHeld(true); }
    setHistoryView(next);
  }, [historyView.day]);
  // CIV-1646: an open agency whose History data has no weekend values hides the Day chip and keeps History on Weekday.
  const [historyOpenAgencyWeekend, setHistoryOpenAgencyWeekend] = useState<boolean | null>(null);
  const historyDayShown = historyDayPickerShown(historyOpenAgencyWeekend);
  // CIV-4422: History's Time opens on Now (p=now, or no p), which follows the clock, as the map's does; picking a period holds it.
  const [historyFollowsNow, setHistoryFollowsNow] = useState(() => (
    !window.location.pathname.startsWith(HISTORY_PATH) || historyPeriodSetting(window.location.search) === NOW_PERIOD
  ));
  const historySetting = historyFollowsNow ? NOW_PERIOD : historyView.period;
  const historyClockPeriod = useNowPeriod(historySetting, historyNowTimezone);
  const historyPeriod = nowPeriodOrAll(historySetting, historyNowTimezone, historyClockPeriod);
  // While History's Time is Now, its unclaimed day follows the same shared clock as its period (historyNowTimezone
  // is Interval's viewTimezone), rolled raw so a followed day is never saved as the viewer's picked day.
  const historyClockDay = useNowDay(historyFollowsNow && !historyDayHeld && FEATURES.historyDayPicker, historyNowTimezone);
  useEffect(() => {
    if (!historyFollowsNow || historyDayHeld || !historyNowTimezone) return;
    setHistoryView(prev => (prev.day === historyClockDay ? prev : { ...prev, day: historyClockDay }));
  }, [historyFollowsNow, historyDayHeld, historyNowTimezone, historyClockDay]);
  const historyViewShown = useMemo(() => historyEffectiveView({ ...historyView, period: historyPeriod }, historyDayShown), [historyView, historyPeriod, historyDayShown]);
  const setHistoryPeriod = useCallback((period: TimePeriod) => {
    setHistoryFollowsNow(false);
    setHistoryViewSavingDay({ ...historyView, period });
  }, [historyView, setHistoryViewSavingDay]);
  const historyPeriodNow = useMemo(() => ({ active: historyFollowsNow, pick: () => setHistoryFollowsNow(true), disabled: agencies.length > 0 && !historyNowTimezone, clock: { timezone: historyNowTimezone, needsZone: true } }), [historyFollowsNow, agencies.length, historyNowTimezone]);
  const historyViewControl = useMemo(() => ({ view: historyViewShown, setView: setHistoryViewSavingDay, dayShown: historyDayShown, setPeriod: setHistoryPeriod, periodNow: historyPeriodNow }), [historyViewShown, setHistoryViewSavingDay, historyDayShown, setHistoryPeriod, historyPeriodNow]);
  const handleUserMoveMap = useCallback(() => setUserMovedMap(true), []);
  const [frequentLink] = useState(() => readLink(currentSearch(), FREQUENT_URL));
  const [frequentServiceDays, setFrequentServiceDays] = useState<DayType[]>(() => frequentLink.days ?? ['Weekday']);
  const [frequentServiceFrequency, setFrequentServiceFrequency] = useState<FrequentServiceFrequency>(() => frequentLink.frequency ?? DEFAULT_FREQUENT_GRADE);
  const [frequentServiceWindow, setFrequentServiceWindow] = useState<FrequentServiceWindow>(() => frequentLink.window ?? 'daytime');

  useEffect(() => {
    syncUrlParams(linkUpdate(FREQUENT_URL, { days: frequentServiceDays, frequency: frequentServiceFrequency, window: frequentServiceWindow }));
  }, [frequentServiceDays, frequentServiceFrequency, frequentServiceWindow]);

  const inFrequency = activeApp === 'frequency';
  const inHistory = activeApp === 'history';
  // Atlas Studio (CIV-1828): its pages draw on the map through PageMapOverlay; the map's own routes, tabs and chips step aside.
  const inStudio = activeApp === 'studio';
  // Leaving Studio fades its page out the way it came in, as the main map's modes do (CIV-1921).
  const studioLeaving = useModeLeaving(inStudio, true);
  // #1744 (Ryan: "In Studio when I'm not inside any of the 'apps' the map is just... blank"): with no Studio page open
  // (CIV-1894), the map's own route lines show, the remembered agency's in focus and the rest dimmed, as History's open
  // agency is (CIV-1731's Studio map showed the agency's lines with nothing picked). A page draws its own lines instead.
  const studioNoPage = inStudio && !studioPageOwnsMap(pathname);
  const studioFocusAgency = studioNoPage ? getSavedStudioAgency() : null;
  const studioFocusSlugs = useMemo(() => (studioFocusAgency ? [studioFocusAgency] : null), [studioFocusAgency]);
  // CIV-1567 (beta): History's agency filter reaches the map once the top bar has finished folding (about 0.35 s):
  // the map re-lays out its route tiles for the filter in one long frame, which would otherwise freeze the fold midway.
  const historyEntering = useModeEntering(inHistory, true);
  const historyEasing = useModeEasing(inHistory, true, historyEntering);
  const historyMapFilterOn = inHistory && !historyEasing;
  // History's Frequency and Time live in the link as the map's h/p while History is open (historyViewUrl).
  useEffect(() => {
    if (inHistory) syncUrlParams(encodeHistoryView({ ...historyView, period: historyPeriod }, historyDayShown, historyFollowsNow));
  }, [inHistory, historyView, historyPeriod, historyDayShown, historyFollowsNow]);
  // The open agency card in the link (CIV-919); History never carries it.
  useEffect(() => {
    syncUrlParams({ [AGENCY_CARD_PARAM]: inHistory ? null : selectedAgencySlug });
  }, [inHistory, selectedAgencySlug]);

  // Interval reloads all its agency data whenever this list's identity changes, so it must stay the same
  // array until its contents change (a fresh filter() every render looped History at phone width).
  // The map's agency list stays the same object across modes, so switching to History doesn't
  // reload the map's data (#888). History narrows what's drawn with a filter instead.
  const intervalAgencies = listedAgencies;
  const historyFilterSlugs = useMemo(
    () => (historyAgencySlugs ? [...historyAgencySlugs] : null),
    [historyAgencySlugs],
  );
  const inLive = activeApp === 'live';
  // Live's own UI switches off the moment the address leaves /apps/live (CIV-214).
  const liveShown = inLive && urlApp === 'live';
  // The Live tab follows the address straight away, in both directions.
  const liveTabOn = urlApp === 'live';
  const inNight = activeApp === 'night';
  // History and Night Service stay mounted once opened (so switching back doesn't remount them) but are
  // not loaded, or their data fetched, until the first visit.
  const [historyOpened, setHistoryOpened] = useState(false);
  const [nightOpened, setNightOpened] = useState(false);
  useEffect(() => { if (activeApp === 'history') setHistoryOpened(true); }, [activeApp]);
  useEffect(() => { if (inNight) setNightOpened(true); }, [inNight]);
  // Bustang connections (CIV-101, beta): the map limited to Bustang and the local agencies at its stops, with its own
  // sections on the route and stop cards. Its data loads only once the view opens.
  const inBustang = activeApp === 'bustang';
  const {
    bustangData, bustangWithin, setBustangWithin, bustangSlugs, connectionsBar, bustangRouteExtra, bustangStopExtra,
  } = useBustangView({ inBustang, day, pathname });
  // One rule for the desktop mode tabs (beta): while any non-map view is on, the unselected tabs
  // shrink to icons. ModeTab applies it, so views and future views never decide this themselves.
  const nonMapViewActive = FEATURES.collapseModeTabs
    && (inLive || inHistory || inNight || inBustang || inFrequentService || compareActive);
  const showCompareControl = compareOn && inFrequency;
  // CIV-1861: the Live and History tabs always show when the view is on (never in Studio); over a city without data they
  // are dimmed and tapping one lists the cities that have it.
  const showLiveControl = FEATURES.live && !inStudio;
  // "Here" is the city at the map's centre right now: not every layer ever loaded, and not every agency whose wide area
  // touches the screen. Panning from a city with data to one without dims the tabs again, and back.
  const liveHere = inLive || centreAgencySlugs.some(slug => ELIGIBLE_SLUGS.has(slug));
  const liveAgencyCount = LIVE_AGENCY_COUNT;
  const showHistoryControl = historyOn && !inStudio;
  const historyHere = inHistory || (historyAgencySlugs != null && (
    (selectedMapAgencySlug != null && historyAgencySlugs.has(selectedMapAgencySlug)) ||
    centreAgencySlugs.some(slug => historyAgencySlugs.has(slug))
  ));
  // On the plain map (not in Live, where the extra download isn't worth it), warm History in idle time once its
  // tab is on offer, so the first open doesn't wait on the code or the multi-megabyte config.
  const warmHistory = showHistoryControl && historyHere && inFrequency && agenciesLoadState === 'ready';
  useEffect(() => {
    if (!warmHistory) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(preloadHistory, { timeout: 5000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(preloadHistory, 3000);
    return () => window.clearTimeout(id);
  }, [warmHistory]);
  // History opens on a city only when the user has shown which one they mean: an agency they
  // selected, or the single History agency left in view after they moved or zoomed the map (#1012).
  // A fresh load, the default Toronto view and restored or shared views never count, so History
  // doesn't jump to an agency nobody picked (the reason 9b0c3440 made it always open on the chooser).
  const historyAgencyForView = historyAgencyToOpen({
    selectedAgencySlug,
    viewportSlugs: viewportAgencySlugs,
    historySlugs: historyAgencySlugs,
    userMovedMap,
  });
  const searchPlaceholder = inFrequency
    ? SEARCH_ROUTES_PLACEHOLDER
    : inHistory ? (historyOpenAgencyName ? historyRouteSearchPlaceholder(historyOpenAgencyName) : HISTORY_AGENCY_SEARCH_PLACEHOLDER)
    : inNight ? SEARCH_NIGHT_PLACEHOLDER
    : inBustang ? SEARCH_BUSTANG_PLACEHOLDER
    // CIV-6048: Studio's Live finds a vehicle by its number too (CIV-6001), so its box says what main Live's says.
    : inStudio && parseStudioPath(pathname)?.page !== 'live' ? SEARCH_ROUTES_PLACEHOLDER
    : SEARCH_VEHICLES_PLACEHOLDER;

  function endSearch() {
    setQuery('');
    setSearchFocused(false);
  }

  function handleSearchClear() {
    setQuery('');
  }


  useEffect(() => {
    if (activeApp === 'live') setLiveMounted(true);
  }, [activeApp]);

  const { noteHistorySwitch } = useHistoryRouteLink({ inHistory, layers, openRoute: setPendingHistoryRoute, keptMapLink });

  // Clear history-specific pending state when leaving history mode
  // (prevents lingering state after idle + exit, e.g. back arrow or panels)
  useEffect(() => {
    if (!inHistory) {
      setPendingHistoryRoute(null);
    }
  }, [inHistory]);

  // Sync day filter to URL (for refresh/share of active view). URL wins on load if present
  // (see initializer); effects ensure current value (from LS/default/URL) is reflected.
  // Always written, never omitted as a "default": the default is today's day, so a link copied on a Wednesday
  // would open on Saturday for a friend (#909).
  useEffect(() => {
    syncUrlParams(urlParamUpdate(MAP_URL.day, day));
  }, [day]);
  // Night's frequency in its link, so a shared Night link keeps 30 (60, the default, is left out) (CIV-1139).
  useEffect(() => {
    if (inNight) syncUrlParams(urlParamUpdate(NIGHT_URL.frequency, nightServiceFrequency));
  }, [inNight, nightServiceFrequency, pathname]);
  // A tab switch drops the link (setActiveApp navigates to a bare path) and the effects above write only on a change:
  // when the map's own view opens again, the app's part of its link is written once more, as Interval does for the
  // map's filters (CIV-1139).
  const linkPathRef = useRef(pathname);
  useEffect(() => {
    if (linkPathRef.current === pathname) return;
    linkPathRef.current = pathname;
    if (!inFrequency && !inFrequentService) return;
    syncUrlParams({
      ...urlParamUpdate(MAP_URL.day, day),
      ...urlParamUpdate(APP_URL.hideLowQuality, hideLowQuality),
      [AGENCY_CARD_PARAM]: selectedAgencySlug,
      ...(inFrequentService ? linkUpdate(FREQUENT_URL, { days: frequentServiceDays, frequency: frequentServiceFrequency, window: frequentServiceWindow }) : {}),
    });
  // Only a path change rewrites the link; each value's own effect keeps it current.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, inFrequency, inFrequentService]);

  // The catalog load, and its retry from the error notice: useAgencies' loader, with today's feed quality.
  const loadCatalog = useCallback(() => {
    setAgenciesLoadState('loading');
    loadAgencyCatalog()
      .then(list => {
        setAgencies(list.map(a => withFeedQualityToday(a)));
        markAtlasOnce('agency-catalog-ready');
        setAgenciesLoadState('ready');
      })
      .catch(() => setAgenciesLoadState('error'));
  }, []);
  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  // Refresh details are shown only in the Info panel, so keep them out of the first load.
  useEffect(() => {
    if (!infoOpen || feedRefreshMeta) return;
    Promise.all([
      fetch(dataPath('feed-refresh.json')).then(r => (r.ok ? (r.json() as Promise<FeedRefreshMeta>) : null)),
      fetch(`${R2_PUBLIC_URL}/atlas/feed-refresh-meta.json`).then(r => (r.ok ? (r.json() as Promise<{ lastCompletedAt?: string; lastScopedAt?: string }>) : null)),
    ])
      .then(([schedule, run]: [FeedRefreshMeta | null, { lastCompletedAt?: string; lastScopedAt?: string } | null]) => {
        if (schedule?.scheduleCron) {
          setFeedRefreshMeta({
            scheduleCron: schedule.scheduleCron,
            lastCompletedAt: run?.lastCompletedAt ?? null,
            lastScopedAt: run?.lastScopedAt ?? null,
          });
        }
      })
      .catch(() => {});
  }, [feedRefreshMeta, infoOpen, setFeedRefreshMeta]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', lightMode ? 'light' : 'dark');
    localStorage.setItem('theme', lightMode ? 'light' : 'dark');
  }, [lightMode]);

  // The map page must never scroll as a document (see .map-page in index.css); doc pages are unaffected.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.add('map-page');
    return () => root.classList.remove('map-page');
  }, []);

  if (liveOffHere) return <LiveOffNotice />;

  return (
    <AppProviders
      nonMapViewActive={nonMapViewActive}
      onDemandData={onDemandData}
      linkedOnDemandSlug={linkedOnDemandSlug}
      modeNote={modeNote && (
          <ModeUnavailableNote
            mode={modeNote}
            slugs={modeNote === 'Live' ? LIVE_AGENCY_SLUGS : [...(historyAgencySlugs ?? [])]}
            agencies={agencies}
            onJump={slug => { closeModeNote(); handleLiveAgencyClick(slug); }}
            onClose={closeModeNote}
            sidebarLeft={sidebarLeft}
            searchBarWidth={isPhone ? undefined : searchBarWidth}
          />

      )}
      sidebarLeft={sidebarLeft}
      searchBarWidth={isPhone ? undefined : searchBarWidth}
    >
    <div className={`relative h-dvh w-screen bg-[var(--bg-app)] text-[var(--text-primary)] font-sans overflow-hidden transition-colors ${TRANSITION_BASE}`}>
      {/* The page's heading for screen readers, in the page's own title words (#1195). */}
      {!inResearch && pageHeading && <PageTitle level="hidden">{pageHeading}</PageTitle>}
      {/* Unified header row — left and right sections share one flex container so they can never overlap. Fixed row height so a taller control in one view (e.g. Night's 30/60 toggle) can't push the logo and search off the line they sit on in every other view (#908). */}
      <AppHeaderBar
        infoOpen={infoOpen} headerLeftRef={headerLeftRef} phoneSearchExpanded={phoneSearchExpanded} topBarSqueezed={topBarSqueezed}
        inLive={inLive} inHistory={inHistory} inNight={inNight} inStudio={inStudio} setActiveApp={setActiveApp} onGoHome={onGoHome}
        navigate={navigate} inResearch={inResearch} searchBarRef={searchBarRef} isPhone={isPhone} phoneSearchCollapsed={phoneSearchCollapsed}
        compareActive={compareActive} sidebarLeft={sidebarLeft} searchInputRef={searchInputRef} query={query} setQuery={setQuery}
        searchPlaceholder={searchPlaceholder} searchBlurTimer={searchBlurTimer} setSearchFocused={setSearchFocused} searchFocused={searchFocused}
        searchEnterRef={searchEnterRef} handleSearchClear={handleSearchClear} showLiveControl={showLiveControl}
        liveAgencyCount={liveAgencyCount} liveTabOn={liveTabOn} liveHere={liveHere} noteFor={noteFor}
        showHistoryControl={showHistoryControl} historyExploreAgencyCount={historyExploreAgencyCount} historyHere={historyHere}
        compareOn={compareOn} showCompareControl={showCompareControl} viewTabsPortalRef={viewTabsPortalRef} appLinksRef={appLinksRef}
        appLinksOpen={appLinksOpen} setAppLinksOpen={setAppLinksOpen} moreMenuPortalRef={moreMenuPortalRef}
        headerPortalRef={headerPortalRef} settingsPortalRef={settingsPortalRef} toggleInfo={toggleInfo}
      />
      {!showSlowPrompt && <AppUpdateBanner />}

      <main className="absolute inset-0 overflow-hidden">
        <ErrorBoundary label={MAP_ERROR_TEXT}>
          <React.Suspense fallback={<div className="flex items-center justify-center h-full text-[var(--text-dim)] text-sm">{loadingText('map')}</div>}>
          {inResearch ? (
            <ResearchPage />
          ) : <>
            <Interval
              agencies={intervalAgencies}
              allAgencies={agencies}
              lightMode={lightMode}
              setLightMode={setLightMode}
              query={inStudio ? '' : deferredQuery}
              setQuery={setQuery}
              showUi={inFrequency || inFrequentService}
              showSelectionUi={inLive || inNight || inBustang || studioNoPage}
              showRouteLayers={inFrequency || inLive || inHistory || inNight || inBustang || inFrequentService || studioNoPage}
              focusAgencySlugs={studioFocusSlugs}
              liveRoutesOnly={inLive}
              keptMapLink={inHistory ? keptMapLink : null}
              nightServiceView={inNight}
              nightServiceFrequency={nightServiceFrequency}
              setNightServiceFrequency={setNightServiceFrequency}
              exportEnabled
              exportTitle={inFrequentService ? MAP_EXPORT_TITLES.frequentService : inNight ? MAP_EXPORT_TITLES.night : inBustang ? MAP_EXPORT_TITLES.bustang : inHistory ? MAP_EXPORT_TITLES.history : inLive ? MAP_EXPORT_TITLES.live : MAP_EXPORT_TITLES.frequency}
              frequentServiceView={inFrequentService}
              frequentServiceDays={frequentServiceDays}
              frequentServiceFrequency={frequentServiceFrequency}
              frequentServiceWindow={frequentServiceWindow}
              setFrequentServiceDays={setFrequentServiceDays}
              setFrequentServiceFrequency={setFrequentServiceFrequency}
              setFrequentServiceWindow={setFrequentServiceWindow}
              showMapContext={FEATURES.mapContext}
              showMatchPercentage={FEATURES.matchPercentage}
              filterToAgencies={historyMapFilterOn || inBustang}
              agencyFilterSlugs={historyMapFilterOn ? historyFilterSlugs : inBustang ? bustangSlugs : null}
              onHistoryRouteClick={inHistory ? handleHistoryRouteClick : undefined}
              hideFilterPanel={inLive || inHistory || inNight || inBustang || inFrequentService || inStudio}
              // CIV-2940 (#1814): Studio's map colours its lines by frequency with no page open, so the map's own
              // Frequency, Day, Time and Mode chips show there (Ryan picked 5; no Agencies toggle).
              studioFilters={studioNoPage}
              // #1957: only an open Studio page handles the map's clicks; with none, a click opens the route as on the main map.
              pageView={inStudio && !studioNoPage}
              onInfoOpen={openInfo}
              selectedAgencySlug={selectedAgencySlug}
              setSelectedAgencySlug={setSelectedAgencySlug}
              onAgencyCardClose={handleAgencyCardClose}
              pendingLiveRoute={pendingLiveRoute}
              onPendingLiveRouteHandled={handlePendingHandled}
              pendingStop={liveStopRequest}
              onPendingStopHandled={handleLiveStopHandled}
              pendingNightRoute={pendingNightRoute}
              onPendingNightRouteHandled={handleNightPendingHandled}
              bustangView={inBustang}
              pendingBustangRoute={inBustang ? pendingBustangRoute : null}
              onPendingBustangRouteHandled={handleBustangPendingHandled}
              // With the connections bar the route card holds nothing of its own (CIV-1353).
              routeCardExtra={inBustang && !FEATURES.connectionsBar ? bustangRouteExtra : undefined}
              connectionsBar={connectionsBar}
              stopCardExtra={inBustang ? bustangStopExtra : undefined}
              fallbackMapBounds={inBustang ? BUSTANG_MAP_BOUNDS : null}
              searchFocused={searchFocused}
              setSearchFocused={setSearchFocused}
              day={day}
              setDay={setDayPicked}
              dayHeld={dayHeld}
              setDayFromClock={setDay}
              onLayersChange={setLayers}
              onViewportAgencySlugsChange={setViewportAgencySlugs}
              onCentreAgencySlugsChange={setCentreAgencySlugs}
              onNowTimezoneChange={setHistoryNowTimezone}
              onMapRoutesChange={setMapRoutes}
              onUserMoveMap={handleUserMoveMap}
              onMapDismiss={inHistory || inLive ? handleMapDismiss : undefined}
              historyView={inHistory ? historyViewControl : undefined}
              externalPanelOpen={inHistory && historyPanelOpen}
              onSelectedMapAgencyChange={setSelectedMapAgencySlug}
              onSelectionActiveChange={setIntervalSelectionActive}
              onLiveRouteSelected={inLive ? handleLiveRouteSelected : undefined}
              onCompareActiveChange={setCompareActive}
              compareTabElsewhere={compareOn && (inLive || inHistory) ? openCompare : undefined}
              // Studio puts its own chips and tabs in these slots (CIV-1828). CIV-5733: the map's chip row stays mounted under a
              // Studio page (folded away, `pageView`), so opening and closing a page folds the chips instead of popping them.
              headerPortalContainer={headerPortalEl}
              settingsPortalContainer={settingsPortalEl}
              studioSettingsSections={studioSettingsSections}
              viewTabsPortalContainer={inStudio ? null : viewTabsPortalEl}
              moreMenuPortalContainer={inStudio ? null : moreMenuPortalEl}
              onMoreMenuDone={closeAppLinks}
              sidebarLeft={sidebarLeft}
              searchBarWidth={isPhone ? undefined : searchBarWidth}
              searchEnterRef={searchEnterRef}
              analyticsApp={activeApp}
              hideLowQuality={hideLowQuality}
              setHideLowQuality={setHideLowQuality}
              showMapLegend={showMapLegend}
              setShowMapLegend={setShowMapLegend}
              dataSaver={dataSaver}
              slowConnectionActive={showSlowPrompt}
              slowPrompt={slowPrompt}
              setDataSaver={setDataSaver}
            />
            {historyOn && (historyOpened || inHistory) && (
              // The shared loading panel, where History's panels open (#1028 item 20, CIV-1925).
              <React.Suspense fallback={inHistory ? <ViewLoadingPanel what="history" /> : null}>
                <History active={inHistory} lightMode={lightMode} view={historyViewShown} agencyCatalog={agencies} initialAgencySlug={historyAgencyForView} inViewAgencySlugs={viewportAgencySlugs} onOpenAgencyChange={setHistoryOpenAgencyName} onOpenAgencyWeekendChange={setHistoryOpenAgencyWeekend} dismissKey={mapDismissKey} onPanelOpenChange={setHistoryPanelOpen} onInfoOpen={openInfo} query={deferredQuery} searchFocused={searchFocused} setQuery={setQuery} pendingRouteClick={pendingHistoryRoute} onPendingRouteHandled={handleHistoryPendingHandled} />
              </React.Suspense>
            )}
            {studioOn && (inStudio || studioLeaving) && (
              // CIV-3216: Studio's cold open shows the map's own loading pill, not a card.
              <React.Suspense fallback={inStudio ? <ViewLoadingPill what={PAGE_NAMES.studio} /> : null}>
                <MapRoutesProvider value={mapRoutes}>
                  <Studio active={inStudio} onInfoOpen={openInfo} agencyCatalog={agencies} headerPortal={headerPortalEl} tabsPortal={viewTabsPortalEl} onSettingsSections={setStudioSettingsSections} searchBox={studioSearch} />
                </MapRoutesProvider>
              </React.Suspense>
            )}
            {NightService && (nightOpened || inNight) && (
              <React.Suspense fallback={null}>
                <NightService active={inNight} layers={layers} query={deferredQuery} frequency={nightServiceFrequency} onRouteSelect={handleNightRouteClick} onBackToMap={() => setActiveApp('frequency')} selectionActive={intervalSelectionActive} agencyCatalog={agencies} />
              </React.Suspense>
            )}
            {BustangConnections && inBustang && (
              <React.Suspense fallback={null}>
                <BustangConnections active={inBustang} data={bustangData} day={day} setDay={setDayPicked} within={bustangWithin} setWithin={setBustangWithin} onRouteSelect={handleBustangRouteClick} onBackToMap={() => setActiveApp('frequency')} selectionActive={intervalSelectionActive} />
              </React.Suspense>
            )}
            {inFrequentService && (
              <ResearchInfo heading={FREQUENT_INFO_HEADING} onBack={() => setActiveApp('frequency')} hidden={intervalSelectionActive} below={<ResearchZoomInCard query={deferredQuery} />}>
                {frequentRuleText({ frequency: frequentServiceFrequency, window: frequentServiceWindow, days: frequentServiceDays })}
              </ResearchInfo>
            )}
            {FEATURES.live && liveMounted && (
              <div className={`absolute inset-0 ${Z_MAP_OVERLAY} pointer-events-none transition-opacity ${TRANSITION_SLOW} ${liveShown ? 'opacity-100' : 'opacity-0'}`}>
                <React.Suspense fallback={null}>
                  <LiveVehicles
                  agencies={visibleAgencies}
                    settings={studioSettings}
                    active={liveShown}
                    onInfoOpen={openInfo}
                    query={deferredQuery}
                    onSearchDone={endSearch}
                    layers={layers}
                    selectionActive={intervalSelectionActive}
                    routeRequest={liveRouteRequest}
                    dismissKey={mapDismissKey}
                    onAgencyClick={handleLiveAgencyClick}
                    onStopClick={handleLiveStopClick}
                  />
                </React.Suspense>
              </div>
            )}
          </>}
          </React.Suspense>
          </ErrorBoundary>
        {/* CIV-4419, CIV-4705 (Ryan: "IN STUDIO THE FUCKING LOADING PILL IS STILL NOT IN THE RIGHT PLACR"): every map's
            loading words show only in the map's own loading pill, bottom right. The mid-screen pill this replaced was kept out
            of Studio by the routed mode, which lags the address while the next mode renders, so switching into Studio still
            showed "Loading map…" mid-screen. */}
        {(agenciesLoadState === 'loading' || modeCatchingUp) && <ViewLoadingPill what="map" />}
        {agenciesLoadState === 'error' && (
          <div className={`${MAP_STATUS_SLOT} ${Z_PANEL} flex items-center gap-3 rounded-full bg-[var(--bg-panel)]/95 px-3 py-1.5 text-xs text-[var(--text-dim)]`} data-map-overlay="status">
            <span role="alert">{loadErrorText('the list of agencies')}</span>
            <button
              type="button"
              className="font-bold text-[var(--text-primary)] hover:text-[var(--accent)]"
              onClick={loadCatalog}
            >
              {RETRY_LABEL}
            </button>
          </div>
        )}
      </main>
      <InfoPanel open={infoOpen} onClose={closeInfo} agencies={listedAgencies} defaultTab={infoTab} featureFilter={infoFeatureFilter} helpContext={infoHelpContext} feedRefreshMeta={feedRefreshMeta} onAgencySelect={handleAgencySelect} onLiveRouteClick={handleLiveRouteClick} layers={layers} inStudio={inStudio} scrollToLive={aboutLiveAsk} />
    </div>
    </AppProviders>
  );
}
