import type * as maplibregl from 'maplibre-gl';
import { fitTargetForPoints } from '../../../utils/routeFitTarget';
import { splitRouteKey } from '../../../../shared/routeKey';
import type { LonLat } from '../../../../shared/routeGeometry';
import { moveMapView, type MapViewReason } from './mapView';

/** How long a map move that flies to a pick takes, in ms (a route, stop or agency pick, a point framing, an area focus). */
export const MAP_MOVE_MS = 900;

/** Which side of the map the card sits on, on wide screens. */
export type CardSide = 'left' | 'right';

/** The phone top bar's buttons sit 21px in from each side and end 51px from the top (measured at 360-402px wide). */
const PHONE_TOP_BAR_SIDE_INSET = 21;
const PHONE_TOP_BAR_BOTTOM = 51;
/** Below this map width the card is a phone card or bottom sheet, not a card beside the map. */
const PHONE_MAP_WIDTH = 640;
/** Clear space kept between a framed route and the top bar or screen edge. */
const PHONE_FRAME_MARGIN = 24;

/** A card's on-screen box, as getBoundingClientRect gives it. */
export interface CardRect { top: number; bottom: number; left: number; right: number }

/** Smallest map area kept for the framed route when a tall card fills most of a phone screen. */
const MIN_FRAME_SPAN = 120;

/**
 * Padding measured from the card itself: below (or above) a card that spans a phone screen's width, beside it on
 * wide screens, so a framed route, place or vehicle never sits under the card.
 */
function cardRectPadding(container: HTMLElement, card: CardRect, side: CardSide, phoneSheet: boolean): maplibregl.PaddingOptions {
  const { clientWidth, clientHeight } = container;
  const box = typeof container.getBoundingClientRect === 'function' ? container.getBoundingClientRect() : { top: 0, left: 0 };
  const top = card.top - box.top;
  const bottom = card.bottom - box.top;
  const left = card.left - box.left;
  const right = card.right - box.left;
  if (clientWidth < PHONE_MAP_WIDTH) {
    const inset = PHONE_TOP_BAR_SIDE_INSET + PHONE_FRAME_MARGIN;
    const topBar = PHONE_TOP_BAR_BOTTOM + PHONE_FRAME_MARGIN;
    // A bottom sheet keeps the space above it; a card at the top keeps the space below it.
    const sheet = top >= clientHeight / 2;
    const above = sheet ? topBar : Math.max(topBar, Math.round(bottom + PHONE_FRAME_MARGIN));
    const below = sheet ? Math.round(clientHeight - top + PHONE_FRAME_MARGIN) : PHONE_FRAME_MARGIN;
    const spare = clientHeight - above - below - MIN_FRAME_SPAN;
    // A card taller than the screen allows: give up space on the card's side, never the whole map.
    return sheet
      ? { top: above, bottom: spare < 0 ? Math.max(0, below + spare) : below, left: inset, right: inset }
      : { top: spare < 0 ? Math.max(0, above + spare) : above, bottom: below, left: inset, right: inset };
  }
  const base = routeFramePadding({ getContainer: () => container } as maplibregl.Map, side, { phoneSheet });
  return side === 'left'
    ? { ...base, left: Math.max(base.left ?? 0, Math.round(right + PHONE_FRAME_MARGIN)) }
    : { ...base, right: Math.max(base.right ?? 0, Math.round(clientWidth - left + PHONE_FRAME_MARGIN)) };
}

/**
 * Camera padding that keeps a route clear of the card: beside it on wide screens, above the
 * bottom sheet on phones. One place for every "zoom to this route or stretch" camera move.
 */
export function routeFramePadding(
  map: maplibregl.Map,
  side: CardSide = 'left',
  { phoneSheet = false, card }: {
    phoneSheet?: boolean;
    /** The card's on-screen box (getBoundingClientRect), when the card's real size and place are known. */
    card?: CardRect | null;
  } = {},
): maplibregl.PaddingOptions {
  const container = map.getContainer();
  const { clientWidth, clientHeight } = container;
  if (card && card.bottom > card.top && card.right > card.left) return cardRectPadding(container, card, side, phoneSheet);
  // Live's card is a bottom sheet on phones; the main map and History keep their framing.
  if (phoneSheet && clientWidth < PHONE_MAP_WIDTH) {
    const inset = PHONE_TOP_BAR_SIDE_INSET + PHONE_FRAME_MARGIN;
    return { top: PHONE_TOP_BAR_BOTTOM + PHONE_FRAME_MARGIN, bottom: Math.round(clientHeight * 0.45), left: inset, right: inset };
  }
  return side === 'left'
    ? { top: 80, bottom: 80, left: 320, right: 80 }
    : { top: 80, bottom: 80, left: 80, right: 280 };
}

/**
 * Whether the card is in its framing place: always beside the map on wide screens; on phones, only once it is the bottom
 * sheet (its top in the lower half). Entering Live with a route open, the phone card is the list at the top for a moment
 * before the sheet opens, and a fit measured then lands under the sheet (CIV-1093).
 */
export function cardInFramingPlace(map: maplibregl.Map, card: Element | null | undefined): boolean {
  const container = map.getContainer();
  if (container.clientWidth >= PHONE_MAP_WIDTH) return true;
  if (!card) return false;
  const top = card.getBoundingClientRect().top - (typeof container.getBoundingClientRect === 'function' ? container.getBoundingClientRect().top : 0);
  return top >= container.clientHeight / 2;
}

/** True when the card sits beside the map (wide screens), so its width sets the framing's side padding. */
export function cardBesideMap(map: maplibregl.Map): boolean {
  return map.getContainer().clientWidth >= PHONE_MAP_WIDTH;
}

/**
 * What the route fit does for a selection: `skip` when this fit already ran, `hold` when a vehicle card is open
 * (the vehicle's own frame wins, so the route counts as framed without moving the camera), otherwise `fit`.
 * A route picked by the same click that opens a vehicle card, a route layer that loads late, or a padding change
 * would otherwise refit the whole route over the vehicle frame.
 */
export function routeFitStep(fitKey: string, fittedKey: string | null, vehicleCardOpen: boolean): 'skip' | 'hold' | 'fit' {
  if (fittedKey === fitKey) return 'skip';
  return vehicleCardOpen ? 'hold' : 'fit';
}

/**
 * CIV-6108: whether two route keys name the same route, ignoring branch: a positioned link's route can arrive in
 * the main map's key form first and in Live's map form after the hand-off, and both must count as the link's route.
 */
export function sameRouteKey(a: string, b: string): boolean {
  const x = splitRouteKey(a);
  const y = splitRouteKey(b);
  return x.agencySlug === y.agencySlug && x.routeId === y.routeId && x.routeId !== '';
}

/** Padding that keeps a framed route, place or vehicle clear of this card element, measured where it is now. */
export function cardFramePadding(map: maplibregl.Map, card: Element | null | undefined): maplibregl.PaddingOptions {
  return routeFramePadding(map, 'left', { phoneSheet: true, card: card?.getBoundingClientRect() ?? null });
}

/** Marks the main map's route card frame (SidebarControls), so the route fit can measure where the card really is. */
export const ROUTE_CARD_FRAME_ATTR = 'data-route-card-frame';

/**
 * Padding for the main map's route selection. Where the route card is a phone bottom sheet
 * (every phone), frame above the sheet: the side-card padding (400px of left+right)
 * leaves a phone map almost no width, so the fit zooms out to a continent. On wide screens, the card's measured
 * box sets the left padding: the fixed 320px sat inside a card that ends further right, and a long line's end
 * landed under it (#1516).
 */
export function selectionFramePadding(
  map: maplibregl.Map,
  phoneSheet: boolean = true,
  card?: Element | null,
): maplibregl.PaddingOptions {
  const cardRect = card && cardBesideMap(map) ? card.getBoundingClientRect() : null;
  return routeFramePadding(map, 'left', { phoneSheet, card: cardRect });
}

/** Fit the camera to a route's (or stretch's) coordinates, or fly to it when it's a single point. */
export function frameRoute(
  map: maplibregl.Map,
  /** Why the map moves (mapView.ts): a route frame is always something the user picked, or a first visit. */
  reason: MapViewReason,
  points: ReadonlyArray<LonLat>,
  { side = 'left', maxZoom = 14, minZoom, phoneSheet = false, padding: customPadding, duration }: {
    side?: CardSide; maxZoom?: number; phoneSheet?: boolean;
    /** Never lands below this zoom (a place must open close enough for its vehicles to show). */
    minZoom?: number;
    /** Replaces the card-based padding (for maps whose card is not beside them). */
    padding?: maplibregl.PaddingOptions;
    /** Animation length in ms; 0 jumps. Left out, bounds use the map's default and a single point flies for MAP_MOVE_MS. */
    duration?: number;
  } = {},
): boolean {
  const target = fitTargetForPoints(points);
  if (!target) return false;
  const padding = customPadding ?? routeFramePadding(map, side, { phoneSheet });
  if (target.kind === 'bounds' && minZoom !== undefined) {
    const camera = map.cameraForBounds(target.bounds, { padding, maxZoom });
    if (!camera) return false;
    const zoom = Math.max(camera.zoom ?? 0, minZoom);
    const [[w, s], [e, n]] = target.bounds as [[number, number], [number, number]];
    moveMapView(map, reason, { fly: { center: paddedCenter([(w + e) / 2, (s + n) / 2], zoom, padding), zoom, ...(duration !== undefined && { duration }) } });
  } else if (target.kind === 'bounds') moveMapView(map, reason, { fit: target.bounds, options: { padding, maxZoom, ...(duration !== undefined && { duration }) } });
  else {
    // The padding goes into the centre, not the camera: MapLibre keeps a flyTo's padding, and the next route fit
    // would add the card's width a second time (a route picked after a vehicle zoomed out to the region).
    const zoom = Math.max(map.getZoom(), maxZoom);
    moveMapView(map, reason, { fly: { center: paddedCenter(target.center, zoom, padding), zoom, duration: duration ?? MAP_MOVE_MS } });
  }
  return true;
}

/**
 * CIV-6108: the least of a route's line, in px, a person could notice. Less than this inside the uncovered part
 * of the map is a speck at the edge and does not count as seeing the route.
 */
export const ROUTE_ON_SCREEN_MIN_PX = 40;

/** The px length of segment a-b inside the rect (clipped per axis); 0 when it misses or only grazes it. */
function clippedSegmentPx(ax: number, ay: number, bx: number, by: number, left: number, top: number, right: number, bottom: number): number {
  let tMin = 0;
  let tMax = 1;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0) { if (ax < left || ax > right) return 0; }
  else {
    let ta = (left - ax) / dx;
    let tb = (right - ax) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    tMin = Math.max(tMin, ta);
    tMax = Math.min(tMax, tb);
    if (tMin > tMax) return 0;
  }
  if (dy === 0) { if (ay < top || ay > bottom) return 0; }
  else {
    let ta = (top - ay) / dy;
    let tb = (bottom - ay) / dy;
    if (ta > tb) [ta, tb] = [tb, ta];
    tMin = Math.max(tMin, ta);
    tMax = Math.min(tMax, tb);
    if (tMin > tMax) return 0;
  }
  return Math.hypot(dx, dy) * (tMax - tMin);
}

/**
 * CIV-6108, the one on-screen rule for opening a route in Live (normal Live and Studio's Live alike): the route
 * is on screen when at least ROUTE_ON_SCREEN_MIN_PX of its line, all pieces summed, lies on the map outside the card;
 * a part under the card or a speck at the very edge does not count. The clear space a framed route gets (the padding)
 * is for framing only: measured by it, the TTC's 7 in plain view beside the card counted as off screen and the map moved.
 * A route with no line (single points: its stops, or its own point) is on screen when any point shows; a route with a
 * line counts only its line's px, so a lone stop does not make it on screen. No lines at all is never on screen.
 */
export function isRouteOnScreen(map: maplibregl.Map, lines: ReadonlyArray<ReadonlyArray<LonLat>>, card?: CardRect | null): boolean {
  return openAreas(map.getContainer(), card).some(area => routeShowsIn(map, lines, area));
}

/** The map's areas a card leaves open, in map px: beside it, above it and below it; the whole map with no card. */
function openAreas(container: HTMLElement, card: CardRect | null | undefined): CardRect[] {
  const { clientWidth: right, clientHeight: bottom } = container;
  if (!card || card.right <= card.left || card.bottom <= card.top) return [{ left: 0, top: 0, right, bottom }];
  const box = typeof container.getBoundingClientRect === 'function' ? container.getBoundingClientRect() : { top: 0, left: 0 };
  return [
    { left: 0, top: 0, right: card.left - box.left, bottom },
    { left: card.right - box.left, top: 0, right, bottom },
    { left: 0, top: 0, right, bottom: card.top - box.top },
    { left: 0, top: card.bottom - box.top, right, bottom },
  ].filter(a => a.right > a.left && a.bottom > a.top);
}

/** isRouteOnScreen's test for one open area. */
function routeShowsIn(map: maplibregl.Map, lines: ReadonlyArray<ReadonlyArray<LonLat>>, { left, top, right, bottom }: CardRect): boolean {
  const hasLine = lines.some(line => line.length > 1);
  let visiblePx = 0;
  for (const line of lines) {
    if (line.length === 1) {
      if (hasLine) continue;
      const p = map.project(line[0]);
      if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) return true;
      continue;
    }
    let prev = line.length ? map.project(line[0]) : null;
    for (let i = 1; i < line.length; i++) {
      const cur = map.project(line[i]);
      if (prev) visiblePx += clippedSegmentPx(prev.x, prev.y, cur.x, cur.y, left, top, right, bottom);
      prev = cur;
      if (visiblePx >= ROUTE_ON_SCREEN_MIN_PX) return true;
    }
  }
  return visiblePx >= ROUTE_ON_SCREEN_MIN_PX;
}

/**
 * CIV-6108: bring a just-opened route on screen, or leave the map where it is when the route already is (the
 * shared rule above). When it moves, it uses the shared framing and padding and never lands closer than the
 * reader's own zoom: the fit's max zoom is capped at the current zoom, so it pans (and zooms out only when the
 * route needs the room). Returns true when the map moved.
 */
export function ensureRouteOnScreen(
  map: maplibregl.Map,
  reason: MapViewReason,
  lines: ReadonlyArray<ReadonlyArray<LonLat>>,
  { side = 'left', maxZoom = 14, phoneSheet = false, padding: customPadding, card, duration }: {
    side?: CardSide; maxZoom?: number; phoneSheet?: boolean;
    padding?: maplibregl.PaddingOptions;
    /** The open card's on-screen box: the part of the map it covers doesn't count as on screen. */
    card?: CardRect | null;
    duration?: number;
  } = {},
): boolean {
  const points = lines.flatMap(line => line);
  if (!points.length) return false;
  const padding = customPadding ?? routeFramePadding(map, side, { phoneSheet });
  if (isRouteOnScreen(map, lines, card)) return false;
  return frameRoute(map, reason, points, { side, maxZoom: Math.min(maxZoom, map.getZoom()), phoneSheet, padding, duration });
}

/**
 * The map centre that puts `point` in the middle of the padded area at `zoom` (Web Mercator), without passing the
 * padding to the camera, which would keep it for every later camera move.
 */
export function paddedCenter(point: LonLat, zoom: number, padding: maplibregl.PaddingOptions): [number, number] {
  const world = 512 * 2 ** zoom;
  const x = ((point[0] + 180) / 360) * world;
  const sin = Math.sin((point[1] * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
  const cx = x - ((padding.left ?? 0) - (padding.right ?? 0)) / 2;
  const cy = y - ((padding.top ?? 0) - (padding.bottom ?? 0)) / 2;
  const lon = (cx / world) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * cy) / world))) * 180) / Math.PI;
  return [lon, lat];
}
