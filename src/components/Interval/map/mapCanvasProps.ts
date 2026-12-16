import type * as maplibregl from 'maplibre-gl';
import type { Agency } from '../../../App';
import type { ShapeProperties, ViewportBounds, TimePeriod, HoveredBranch } from '../../../hooks/useIntervalStats';
import type { DayType } from '../../../../shared/dayTypes';
import type { ContextMetric } from '../../../utils/contextLayer';
import type { FrequentServiceFrequency, FrequentServiceWindow } from '../../../../shared/frequentService';
import type { NightServiceFrequency } from '../../../../shared/nightService';
import type { RoutesForStop } from './useRouteStyling';

export interface MapCanvasProps {
  agencies: Agency[];
  layers?: Record<string, GeoJSON.FeatureCollection>;
  /** Same as `layers` but pre-filtered by day/agency/mode/hideSpan/live-polling (useIntervalStats'
   *  passesRouteFilter, with skipFrequency) -- used for the #317 qualifying-segment overlay so it
   *  never draws service from a day-type or agency that's currently filtered off the map.
   *  Deliberately NOT frequency-filtered: computeFrequencySegmentOverlay needs partial-match
   *  routes the frequency check would otherwise exclude, and does its own per-stop-range check. */
  filteredLayers?: Record<string, GeoJSON.FeatureCollection>;
  /** Fully filtered route layers for the tile-failure fallback, including frequency. */
  mapFilteredLayers?: Record<string, GeoJSON.FeatureCollection>;
  maxHeadway: number;
  period: TimePeriod;
  /** CIV-4798: Time is on Now, so the date is known; on a Friday, on-demand zones read their own Friday hours. */
  periodFollowsNow?: boolean;
  q: string;
  selectedRoute: string | null;
  /** The route Live's card has open, in the map's key form: the map's selection while Interval has none of its own. */
  liveSelectedRoute?: string | null;
  /** Debug-only: draw these routes on the map in distinct colors, independent of selectedRoute.
   * Not exposed in any UI -- set via ?highlight=agency::routeId,agency::routeId2 in Interval.tsx. */
  highlightRoutes?: string[];
  /** Route key hovered in search results — highlighted on the map, others faded. */
  hoveredSearchRoute?: string | null;
  /** Routes shown together as the selection (the connections bar, CIV-1353); see useRouteStyling. */
  focusRoutes?: string[] | null;
  hoveredBranch?: HoveredBranch | null;
  setSelectedRoute: React.Dispatch<React.SetStateAction<string | null>>;
  selectedStop: string | null;
  setSelectedStop: React.Dispatch<React.SetStateAction<string | null>>;
  /** CIV-6092: the stop picked on a Live vehicle card (its composite id), if that pick is the current selection. */
  vehicleCardStop?: string | null;
  setDisambiguationRoutes: (routes: string[] | null) => void;
  lightMode: boolean;
  matchesQuery: (p: ShapeProperties) => boolean;
  onBoundsChange: (b: ViewportBounds, zoom?: number) => void;
  resetViewKey?: number;
  onLocate?: (lat: number, lon: number) => void;
  /** The user panned or zoomed the map themselves (drag, wheel, keys, pinch or the zoom buttons); fits and restored views don't count. */
  onUserMove?: () => void;
  showMapContext?: boolean;
  mapContextOpen?: boolean;
  mapContextView?: 'agencies' | 'routes';
  onMapContextOpenChange?: (open: boolean) => void;
  /** Null until the map's drawn routes have been measured once (CIV-1967), so no pill shows a count that was never taken. */
  onMapContextAgencyCountChange?: (count: number | null) => void;
  onMapContextRouteCountChange?: (count: number | null) => void;
  /** Route keys drawn in view, counted the same way as the route-count badge (compare mode labels). */
  onRenderedRouteKeysChange?: (keys: Set<string>) => void;
  /** CIV-3120: the feeds with at least one route drawn, from the same drawn routes as the route count, as a sorted "a|b" key. */
  onDrawnAgencySlugsChange?: (key: string) => void;
  /** Phones (CIV-1057): the map's error notices, for the footer row's "Error" pill. */
  onPhoneErrorsChange?: (messages: string[]) => void;
  day?: DayType;
  routesForStop?: RoutesForStop | null;
  showRouteLayers?: boolean;
  liveRoutesOnly?: boolean;
  hideSpan?: boolean;
  filterToAgencies?: boolean;
  agencyFilterSlugs?: string[] | null;
  /** #1744: agencies kept at full strength, every other line dimmed (History's agency focus). */
  focusAgencySlugs?: string[] | null;
  onHistoryRouteClick?: (slug: string, routeShortName: string) => void;
  tileFilter?: any;
  selectedAgencySlug?: string | null;
  setSelectedAgencySlug?: (slug: string | null) => void;
  onOnDemandStopClick?: (slug: string) => void;
  onOnDemandZoneClick?: (selection: { slug: string; zoneId: string }) => void;
  /** Selected on-demand service: its zone(s) and stops stay full strength, everything else fades. */
  selectedOnDemandSlug?: string | null;
  /** Selected zone within selectedOnDemandSlug; null focuses the whole service. */
  selectedOnDemandZoneId?: string | null;
  nightServiceView?: boolean;
  nightServiceFrequency?: NightServiceFrequency;
  frequentServiceView?: boolean;
  frequentServiceDays?: DayType[];
  frequentServiceFrequency?: FrequentServiceFrequency;
  frequentServiceWindow?: FrequentServiceWindow;
  selectedModes?: Set<number>;
  selectedAgencies?: Set<string>;
  initialMapCenter?: { lat: number; lon: number; zoom: number };
  /** [south, west, north, east] to fit on first load (`?area=`); an explicit initialMapCenter wins. */
  initialMapBounds?: [number, number, number, number] | null;
  /** A metro area chosen in search; the map fits to its bounds (as ?area=<slug> does on load). */
  areaFocus?: { bbox: [number, number, number, number]; nonce: number } | null;
  /**
   * Second map in compare mode: follows the first map's camera, so it never writes the URL or
   * saved view, has no map controls or context menu, and does not expose itself for debugging.
   */
  secondary?: boolean;
  /**
   * Zoom, locate and export buttons. Defaults to on for the main map and off for the second map.
   * In compare mode the second (right / bottom) map shows them instead, so they sit at the
   * bottom right of the whole view; the cameras are synced, so one set drives both maps.
   */
  showMapControls?: boolean;
  /** Receives the MapLibre map once it has loaded (and null when it is removed), for camera sync. */
  onMapReady?: (map: maplibregl.Map | null) => void;
  /** A page draws on this map (Studio, CIV-1828): the page overlay's layers show here, and the map's own clicks are off. */
  pageView?: boolean;
  /** On-demand agency named in the opening URL (`?ondemand=`); frames its zones when the URL has no lat/lon. */
  initialOnDemandSlug?: string | null;
  onTileLoadingChange?: (loading: boolean) => void;
  onBasemapLoadingChange?: (loading: boolean) => void;
  setQuery?: (q: string) => void;
  onClearSelection?: () => void;
  /** An empty-map click dismissed the selection (also closes another view's panel, e.g. History's, #1031). */
  onMapDismiss?: () => void;
  sidebarLeft?: number;
  searchBarWidth?: number;
  exportEnabled?: boolean;
  exportTitle?: string;
  /** True while agency route data for the current view is still downloading. */
  agencyDataLoading?: boolean;
  /** Number of agencies whose route data failed to load. */
  agencyDataFailedCount?: number;
  /** CIV-1092 corridor mode (the dev server only): shared stretches coloured by their combined service, off until switched on. */
  corridorsOn?: boolean;
  /** Population / income shading under the routes; null is off (beta trial, CIV-482). */
  contextMetric?: ContextMetric | null;
  /** Tells the app which survey years the shading tiles carry (last year of the 5-year window), for the credit's hover text. */
  onContextYearChange?: (year: number | null) => void;
}
