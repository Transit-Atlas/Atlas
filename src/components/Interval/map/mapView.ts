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

let firstVisit: boolean | undefined;
/**
 * Whether this visit opened with no view of its own (no view in the link, none saved), answered true at most once: the first
 * mode to open on it may frame its own start ('first-visit'); every mode opened after that leaves the map where it is.
 */
export function takeFirstVisit(): boolean {
  if (firstVisit === undefined) {
    firstVisit = typeof window === 'undefined' ? false : !parseUrlView(new URLSearchParams(currentSearch())) && !getSavedView();
  }
  const was = firstVisit;
  firstVisit = false;
  return was;
}

/** Every map move in Atlas goes through here, with its reason. */
export function moveMapView(map: CameraMap, reason: MapViewReason, move: MapViewMove): void {
  void reason;
  if ('fit' in move) map.fitBounds(move.fit, move.options);
  else if ('fly' in move) map.flyTo(move.fly);
  else if ('jump' in move) map.jumpTo(move.jump);
  else map.easeTo(move.ease);
}
