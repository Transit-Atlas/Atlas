import type { SlowPromptChoice } from '../../components/SlowConnectionPrompt';
import React from 'react';
import type { DayType } from '../../hooks/useIntervalStats';
import type { Agency } from '../../App';
import type { OpenInfoFn } from '../../components/InfoPanel';
import type { HistoryView } from '../../../shared/historyYearMap';
import type { NowPeriodChoice } from '../../utils/nowPeriod';
import type { TimePeriod } from '../../hooks/useIntervalStats';
import { type FrequentServiceFrequency, type FrequentServiceWindow } from '../../../shared/frequentService';
import { type NightServiceFrequency } from '../../../shared/nightService';
import type { StopCardExtraInput } from '../../components/Interval/SidebarControls';
import type { MapRoutes } from '../../context/MapRoutes';
import type { SettingsSection } from '../../components/Interval/FilterPanel';

/** The connections bar's choices, kept by the view so they survive a route change (CIV-1353). */
export interface ConnectionsBarState {
  wait: number;
  setWait: (minutes: number) => void;
  distance: number;
  setDistance: (meters: number) => void;
  side: 'after' | 'before';
  setSide: (side: 'after' | 'before') => void;
}

export interface IntervalProps {
  agencies: Agency[];
  allAgencies?: Agency[];
  lightMode: boolean;
  setLightMode: (v: boolean | ((prev: boolean) => boolean)) => void;
  query: string;
  setQuery: (q: string) => void;
  onStatsChange?: (stats: { total: number; matching: number; limitedService: number } | null) => void;
  resetViewKey?: number;
  showUi?: boolean;
  /** Keep the normal selection card available for another app (e.g. Live). */
  showSelectionUi?: boolean;
  showRouteLayers?: boolean;
  liveRoutesOnly?: boolean;
  onInfoOpen?: OpenInfoFn;
  selectedAgencySlug?: string | null;
  setSelectedAgencySlug?: (slug: string | null) => void;
  onAgencyCardClose?: () => void;
  /** History mode: the top bar shows History's own Frequency and Time chips, held by App, not the map's (CIV-389, CIV-392). */
  historyView?: { view: HistoryView; setView: (view: HistoryView) => void; dayShown?: boolean; setPeriod?: (period: TimePeriod) => void; periodNow?: NowPeriodChoice };
  /** The map's selection was cleared by the user (empty-map click or Escape); another view's panel (History) closes with it (#1031). */
  onMapDismiss?: () => void;
  /** Another view's panel is open over the map (History), so Escape has something to close. */
  externalPanelOpen?: boolean;
  pendingLiveRoute?: { slug: string; routeShortName: string } | null;
  onPendingLiveRouteHandled?: () => void;
  /** CIV-6092: a stop Live's vehicle card opened, applied as a map stop click applies its stop (usePendingRouteHandoffs). */
  pendingStop?: { compositeId: string } | null;
  onPendingStopHandled?: () => void;
  pendingNightRoute?: { slug: string; routeId: string; frequency: NightServiceFrequency } | null;
  onPendingNightRouteHandled?: () => void;
  /** The Bustang connections view (CIV-101): a route its list opened, handled like the Night list's (#1326). */
  bustangView?: boolean;
  pendingBustangRoute?: { slug: string; routeId: string } | null;
  /** The connections top bar's choices (CIV-1353, local only). The picked route's own agency's connection data, when
   * built, gives its trips; the picked trip's connecting routes show on the map. Null hides the bar. */
  connectionsBar?: ConnectionsBarState | null;
  onPendingBustangRouteHandled?: () => void;
  /** A research mode's own sections on the route and stop cards (Bustang connections); none on the regular map. */
  routeCardExtra?: (routeKey: string) => React.ReactNode;
  stopCardExtra?: (stop: StopCardExtraInput) => React.ReactNode;
  /** Where the map opens when its link names no place ([south, west, north, east]): Bustang connections opens on Colorado. */
  fallbackMapBounds?: [number, number, number, number] | null;
  searchFocused?: boolean;
  setSearchFocused?: (focused: boolean) => void;
  hideFilterPanel?: boolean;
  /** Studio with no page open (CIV-2940, #1814): the top bar shows the map's Frequency, Day, Time and Mode chips, no Agencies. */
  studioFilters?: boolean;
  /** A page draws on the map (Studio, CIV-1828, through PageMapOverlay): the map's own routes, clicks, key and route link are off. */
  pageView?: boolean;
  /** The map's own link, kept over a reload in History (CIV-7210): the map opens from it, not from History's address. */
  keptMapLink?: string | null;
  filterToAgencies?: boolean;
  /** With filterToAgencies: the agencies to draw (History), so the agencies prop can stay the same list. */
  agencyFilterSlugs?: string[] | null;
  /** #1744: agencies whose lines stay at full strength while every other line is dimmed (History's agency focus). */
  focusAgencySlugs?: string[] | null;
  onHistoryRouteClick?: (slug: string, routeShortName: string) => void;
  onOnDemandZoneClick?: (selection: { slug: string; zoneId: string }) => void;
  day: DayType;
  setDay: (d: DayType) => void;
  /** The day came from a link, the saved day, or a pick this visit: it wins over the shared Now clock's day (App holds this). */
  dayHeld?: boolean;
  /** Sets the day from the shared Now clock without claiming it; defaults to setDay where a caller passes none. */
  setDayFromClock?: (d: DayType) => void;
  onLayersChange?: (layers: Record<string, GeoJSON.FeatureCollection>) => void;
  /** Agencies in view, known before their data loads (drives the Live/History controls). */
  onViewportAgencySlugsChange?: (slugs: string[]) => void;
  /** Agencies whose area holds the map's centre (drives which of the Live/History tabs are lit). */
  onCentreAgencySlugsChange?: (slugs: string[]) => void;
  /** CIV-5794: the routes the map's filters keep, by agency (MapRoutes), for Studio's pages. */
  onMapRoutesChange?: (routes: MapRoutes) => void;
  /** The shared Now clock's zone (nowTimezone), reported up so History's Now reads the same clock as the map's; null with no agency open, at the centre or in view. */
  onNowTimezoneChange?: (timezone: string | null) => void;
  /** The user panned or zoomed the main map themselves (History opens on the city in view only after that, #1012). */
  onUserMoveMap?: () => void;
  onSelectedMapAgencyChange?: (slug: string | null) => void;
  onSelectionActiveChange?: (active: boolean) => void;
  /** Live mode: a live route picked here opens in Live's card instead of this one. */
  onLiveRouteSelected?: (slug: string, routeShortName: string) => void;
  /** Tells the top bar when compare is on, so the other mode tabs can shrink to icons. */
  onCompareActiveChange?: (active: boolean) => void;
  headerPortalContainer?: Element | null;
  /** The shared bar's Settings slot (after the chips): the one gear renders there in the map and in Studio alike. */
  settingsPortalContainer?: Element | null;
  /** Studio's own Settings sections (its agency, Live's cut-offs), published by Studio while it is open for the shared gear. */
  studioSettingsSections?: readonly SettingsSection[];
  /** Top-bar slot beside History and Live where the Compare app tab renders. */
  viewTabsPortalContainer?: Element | null;
  /**
   * CIV-1567 (beta): set while a mode with no compare view (Live, History) is on. The Compare tab stays mounted (folded
   * to its icon, as App's own tab was) and opens Compare's address through this.
   */
  compareTabElsewhere?: () => void;
  /** Phone version: the top bar's More menu, where Compare sits beside History and Live. */
  moreMenuPortalContainer?: Element | null;
  onMoreMenuDone?: () => void;
  nightServiceView?: boolean;
  nightServiceFrequency?: NightServiceFrequency;
  setNightServiceFrequency?: (frequency: NightServiceFrequency) => void;
  frequentServiceView?: boolean;
  frequentServiceDays?: DayType[];
  frequentServiceFrequency?: FrequentServiceFrequency;
  frequentServiceWindow?: FrequentServiceWindow;
  setFrequentServiceDays?: (days: DayType[]) => void;
  setFrequentServiceFrequency?: (frequency: FrequentServiceFrequency) => void;
  setFrequentServiceWindow?: (window: FrequentServiceWindow) => void;
  showMapContext?: boolean;
  showMatchPercentage?: boolean;
  sidebarLeft?: number;
  searchBarWidth?: number;
  searchEnterRef?: React.MutableRefObject<(() => void) | null>;
  analyticsApp?: string;
  hideLowQuality: boolean;
  setHideLowQuality: (v: boolean | ((prev: boolean) => boolean)) => void;
  exportEnabled?: boolean;
  exportTitle?: string;
  showMapLegend: boolean;
  setShowMapLegend: (v: boolean | ((prev: boolean) => boolean)) => void;
  dataSaver: boolean;
  /** CIV-98: a slow connection was detected and the visitor has not answered the prompt; loads like Data saver without changing the setting. */
  slowConnectionActive?: boolean;
  /** CIV-4467: the Data saver prompt, shown as a card in the panel under the search bar while open. */
  slowPrompt?: SlowPromptChoice | null;
  setDataSaver: (v: boolean | ((prev: boolean) => boolean)) => void;
}
