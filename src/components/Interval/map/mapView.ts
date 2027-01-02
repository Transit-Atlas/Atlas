import type * as maplibregl from 'maplibre-gl';
import { getSavedView, parseUrlView } from '../../../utils/regionView';
import { currentSearch } from '../../../../shared/urlSchema';

/**
 * CIV-4911 (Ryan, 2026-12-09: "in studio opening live mode still lfuckng moves the viewpoint of the map omfg"; "it sounds like
 * we need to refactor then lol"; "ngl i think it should be across all of atlas as whole"): the one owner of every Atlas map's
 * view. Nothing else calls flyTo, jumpTo, easeTo, fitBounds, setCenter, setZoom, panTo or zoomTo (mapViewOwner guard).
 *
 * A map moves only for a reason below: something the user did, a first visit with no view of its own, or a map that only
 * follows another. Opening a mode or page (Live, Fleet, Schedules, History, Night…) is deliberately not a reason: it never
 * moves the map.
 */
export type MapViewReason =
  /** No view yet (no link view, no saved view): the page's own starting frame. */
  | 'first-visit'
  /** The user picked a route, stop, agency, area or place (a list row, a card link, a menu, a map click). */
  | 'user-pick'
  /** The user clicked the map to zoom into a crowded spot. */
  | 'user-zoom'
  /** The user asked for their own location. */
  | 'user-locate'
  /** The user asked to reset the view (the map's reset control). */
  | 'user-reset'
  /** A map that only mirrors another one (Compare's second map). */
  | 'follow-map'
  /** A story's own small map, moved by the reader's scroll through its steps. */
  | 'story-step'
  /** A small chart-like map that frames only its own data (Live's late-stops map), never the main map. */
  | 'own-map'
  /** The user turned on Follow on a Live vehicle card (CIV-5301): the map keeps that vehicle centred until dragged. */
  | 'user-follow';

type CameraMap = Pick<maplibregl.Map, 'flyTo' | 'jumpTo' | 'easeTo' | 'fitBounds'>;

export type MapViewMove =
  | { fit: maplibregl.LngLatBoundsLike; options?: maplibregl.FitBoundsOptions }
  | { fly: maplibregl.FlyToOptions }
  | { jump: maplibregl.JumpToOptions }
  | { ease: maplibregl.EaseToOptions };

/**
 * CIV-5748, CIV-5715, CIV-5716: read once when this module loads, before the map exists. Read later (when the first mode
 * asked), the map's first move had sometimes already saved its default view and written lat/lon to the link (useViewSync),
 * so a lazily loaded mode (Studio) found a view "of its own", left the map on the Toronto default and drew its agency off
 * screen: about 8 in 20 cold loads of /studio/live/halifax.
 */
let firstVisit: boolean = typeof window === 'undefined' ? false : !parseUrlView(currentSearch()) && !getSavedView();
/**
 * Whether this visit opened with no view of its own (no view in the link, none saved), answered true at most once: the first
 * mode to open on it may frame its own start ('first-visit'); every mode opened after that leaves the map where it is.
 */
/**
 * CIV-5748: the same answer without using it up, for a render. React can throw a render away before it commits (Studio's
 * first render while its lazy pages load, or dev's double render): a render that took the first visit lost it, and the
 * render that stuck found it already taken (5 in 5 cold loads of /studio/live/halifax). Read it here while rendering, and
 * take it in an effect once the render has stuck.
 */
export function peekFirstVisit(): boolean {
  return firstVisit;
}
export function takeFirstVisit(): boolean {
  const was = firstVisit;
  firstVisit = false;
  return was;
}

/**
 * CIV-6324: the page address this visit opened on and where the map was last left, when the link carries no map position of its
 * own; null when it carries one (that position is used) or nothing is saved (a first visit, above). Read once, as above: the
 * map writes its own position into the link moments later.
 */
const openedLink: { pathname: string; search: string; lastView: { lat: number; lon: number } } | null = (() => {
  if (typeof window === 'undefined' || parseUrlView(currentSearch())) return null;
  const lastView = getSavedView();
  return lastView ? { pathname: window.location.pathname, search: currentSearch(), lastView } : null;
})();
export function linkWithoutView(): typeof openedLink {
  return openedLink;
}

/** Whether this visit's link carried a map position of its own, which a stop or route it also names must keep. */
const openedAtView = typeof window !== 'undefined' && parseUrlView(currentSearch()) != null;
export function linkHadView(): boolean {
  return openedAtView;
}

/** Every map move in Atlas goes through here, with its reason. */
export function moveMapView(map: CameraMap, reason: MapViewReason, move: MapViewMove): void {
  void reason;
  if ('fit' in move) map.fitBounds(move.fit, move.options);
  else if ('fly' in move) map.flyTo(move.fly);
  else if ('jump' in move) map.jumpTo(move.jump);
  else map.easeTo(move.ease);
}
