import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MapMeasure, RouteMapModel } from '../apps/live/components/routeMapModel';
import type { HeatPoint } from '../apps/live/components/delayHeatModel';
import type { LonLat } from '../../shared/routeGeometry';
import type { LineColours } from '../components/Interval/mapKeyFor';

/**
 * A page drawn on the shared map (CIV-1828), as History draws through HistoryMapOverlay: Studio's pages hand the map
 * what to draw, and the main map (MapCanvas) draws it with PageMapLayer. While a page overlay is set, the main map's
 * own clicks are off. The same drawing serves the Live tool page's own map (MapAppMap) until it moves onto this one.
 */

export type MapPick =
  | { kind: 'segment'; fromStopId: string; toStopId: string; route?: string }
  | { kind: 'stop'; stopId: string }
  /** A static route line (a `lines` layer), by its id. */
  | { kind: 'line'; id: string; route?: string };

/** A route drawn as one plain line: Studio's before and after shapes, and changed, added and removed routes. */
export interface MapLine {
  id: string;
  coordinates: [number, number][];
  /** Any CSS colour; a `var(--…)` token is read from the page. */
  color: string;
  /** Drawn dashed (a removed route, a before shape). */
  dashed?: boolean;
  /** 0 to 1 (default 1). */
  opacity?: number;
  /** The hover text. */
  label?: string;
  route?: string;
}

/**
 * What the map draws. `segments`: Live's stop-to-stop segments and stop dots, coloured by a measure (with Delay starts'
 * heat). `lines`: plain route lines, each in its own colour and style.
 */
export type MapLayer =
  | { kind: 'segments'; model: RouteMapModel; measure: MapMeasure; heat?: HeatPoint[] | null }
  | { kind: 'lines'; lines: readonly MapLine[]; /** Points to frame when there are no lines (CIV-2054: a city's Live bounds under the no-data note). */ frameTo?: readonly [number, number][] };

export interface PageMapOverlay {
  layer: MapLayer;
  /** CIV-6300: what the map's route lines are coloured by on this page, for the map's one colour key (mapKeyFor). */
  lineColours: LineColours;
  /** The picked segment, stop or line: drawn marked. */
  selected: MapPick | null;
  /** A click on a segment, stop or line, with where it landed; a click on empty map gives null. */
  onPick: (pick: MapPick | null, at: [number, number] | null) => void;
  /** CIV-6392: the agency whose routes a click on the map's own lines picks, as on the main map (Live lists the routes where lines
   *  overlap; Studio did nothing). Gets those routes' keys and the page's own stretch under the click, if any; true when it took the click. */
  routeClicks?: { agencySlug: string; onRoutes: (keys: string[], pick: MapPick | null) => boolean };
  /** An empty click with nothing selected: closes what else the page has open (a list in its panel) and says whether it did; with
   *  nothing to close, the click hides the panel (CIV-5989). */
  closeOpen?: () => boolean;
  /** Where the card is anchored (longitude, latitude), and what it shows. The card follows the map as it moves. */
  anchor?: [number, number] | null;
  card?: ReactNode;
  /** Moves the map to this point (a row picked in a table); a new `k` moves it again. */
  centerOn?: { lonLat: [number, number]; k: number } | null;
  /** On a map of several routes: the route to show strongly while the others fade. */
  highlightRoute?: string | null;
  /** Changes when what is framed changes (agency, route, direction): the map then frames what it draws. */
  frameKey: string;
  /** Pixels at each edge the map keeps clear when framing; left out, the main map's own route framing. */
  padding?: { top: number; bottom: number; left: number; right: number };
  /** The page's sidebar card: the main map's route framing keeps clear of where it really is (routeFramePadding). */
  frameCard?: React.RefObject<HTMLElement | null>;
  /** The key last framed, kept by whoever owns the map's position (the Studio frame): a page swapped in with the same
   *  key keeps the map where it is, instead of framing again. Left out, the layer keeps its own, reset when it closes. */
  framedMemory?: React.MutableRefObject<string | null>;
  /** Don't frame yet: what's drawn is still loading, so framing it now would frame part of it. */
  holdFrame?: boolean;
  /** CIV-6108: the route just opened, with its lines: the map brings it on screen only when it is not already
   *  (the shared on-screen rule in routeFraming). Null with no route open: closing never moves the map. The key
   *  changes with the open route, so polls drawing the same route do not move the map again. */
  openRouteLines?: { key: string; lines: readonly (readonly LonLat[])[] } | null;
  /** CIV-6108: a vehicle card is open over the route being opened: the vehicle's own frame wins and the route
   *  counts as handled without moving the map, as on normal Live. Opening a vehicle keeps its own behaviour. */
  vehicleCardOpen?: boolean;
  /** A pill for the map's loading-pill spot (the counts row): it shows once the map has finished loading, never beside the
   *  loading pill (Studio's "Data up to" date). */
  statusPill?: ReactNode;
}

interface ContextValue {
  overlay: PageMapOverlay | null;
  setOverlay: (overlay: PageMapOverlay | null) => void;
  /** A page's loading words while its code is still arriving (CIV-3216: Studio's cold open): the map shows them in its
   *  own loading pill, in the loading pill's spot, before the page has set any overlay. */
  pageLoading: string | null;
  /** Adds loading words and returns the call that takes them back. Several can be waiting at once (CIV-4419: Studio's code
   *  and the agency list); the newest shows, and one finishing never clears another's. */
  showPageLoading: (label: string) => () => void;
  /** Goes up when an empty-map click or Escape has nothing of the page's left to close (CIV-5989), for useMapDismiss. */
  dismissKey: number;
  onDismiss: () => void;
}

const PageMapOverlayContext = createContext<ContextValue | null>(null);

export function PageMapOverlayProvider({ children }: { children: React.ReactNode }) {
  const [overlay, setOverlayState] = useState<PageMapOverlay | null>(null);
  const setOverlay = useCallback((o: PageMapOverlay | null) => setOverlayState(o), []);
  const [loads, setLoads] = useState<readonly { id: number; label: string }[]>([]);
  const nextLoadId = useRef(0);
  const showPageLoading = useCallback((label: string) => {
    const id = nextLoadId.current++;
    setLoads(prev => [...prev, { id, label }]);
    return () => setLoads(prev => prev.filter(l => l.id !== id));
  }, []);
  const [dismissKey, setDismissKey] = useState(0);
  const onDismiss = useCallback(() => setDismissKey(k => k + 1), []);
  const pageLoading = loads.length ? loads[loads.length - 1].label : null;
  const value = useMemo(() => ({ overlay, setOverlay, pageLoading, showPageLoading, dismissKey, onDismiss }), [overlay, setOverlay, pageLoading, showPageLoading, dismissKey, onDismiss]);
  return <PageMapOverlayContext.Provider value={value}>{children}</PageMapOverlayContext.Provider>;
}

export function usePageMapOverlay() {
  const ctx = useContext(PageMapOverlayContext);
  if (!ctx) throw new Error('usePageMapOverlay must be used within PageMapOverlayProvider');
  return ctx;
}
