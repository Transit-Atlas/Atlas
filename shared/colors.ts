import { delayStatus } from './liveDelayStatus';
import { LINE_TRIAL_FULL_COLOUR_OPACITY, lineTrialFullColour } from './lineTrial';
import { publicTierIndex } from './publicTierIndex';
import { HEADWAY_TIERS, MAP_ZOOM_HEADWAY_STEPS, MAP_ZOOM_DEFAULT_MAX_HEADWAY, type HeadwayTier } from './config';
import { NIGHT_GRADE_STRICTEST, NIGHT_GRADE_WIDEST, OVERNIGHT_NIGHT_GRADE, type NightServiceFrequency } from './nightService';
import {
  BRANCH_STACK_COLORS, COLOR_VISION_NIGHT_SERVICE_COLOR, COLOR_VISION_STATUS_COLORS, COLOR_VISION_TIER_COLOURS, DARK_MAP_INFREQUENT, FALLBACK_GREY,
  NIGHT_SERVICE_COLOR, NIGHT_SERVICE_TIER_COLORS as NIGHT_SERVICE_TIER_COLORS_SOURCE, STATUS_COLORS, TEXT_ON_DARK, TEXT_ON_LIGHT,
  type StatusColor,
} from './rules/colours';
export { HEADWAY_TIERS };

export type { StatusColor };
export { BRANCH_STACK_COLORS, COLOR_VISION_NIGHT_SERVICE_COLOR, COLOR_VISION_STATUS_COLORS, NIGHT_SERVICE_COLOR, STATUS_COLORS };

export type ColorVisionMode = 'default' | 'friendly';

/** The tiers in colour-vision-friendly mode: the same maxes and labels as HEADWAY_TIERS, in COLOR_VISION_TIER_COLOURS. */
export const COLOR_VISION_HEADWAY_TIERS: HeadwayTier[] = HEADWAY_TIERS.map((t, i) => ({ ...t, color: COLOR_VISION_TIER_COLOURS[i] }));

/** CIV-6343: the dark map's palettes, each the same tiers with the dark map's lighter Infrequent (DARK_MAP_INFREQUENT). */
const DARK_MAP_TIERS: Record<ColorVisionMode, HeadwayTier[]> = {
  default: HEADWAY_TIERS.map((t, i, all) => (i === all.length - 1 ? { ...t, color: DARK_MAP_INFREQUENT.default } : t)),
  friendly: COLOR_VISION_HEADWAY_TIERS.map((t, i, all) => (i === all.length - 1 ? { ...t, color: DARK_MAP_INFREQUENT.friendly } : t)),
};

function palette(mode: ColorVisionMode, darkMap = false): HeadwayTier[] {
  return darkMap ? DARK_MAP_TIERS[mode] : mode === 'friendly' ? COLOR_VISION_HEADWAY_TIERS : HEADWAY_TIERS;
}

/** The tiers in the person's palette. `darkMap`: the dark map's lines and key, whose Infrequent is lighter (CIV-6343). */
export function getHeadwayTiers(mode: ColorVisionMode = 'default', darkMap = false): HeadwayTier[] {
  return palette(mode, darkMap);
}

function statusPalette(mode: ColorVisionMode) {
  return mode === 'friendly' ? COLOR_VISION_STATUS_COLORS : STATUS_COLORS;
}

export const getTierColor = (tier: string | null, mode: ColorVisionMode = 'default'): string => {
  const tiers = palette(mode);
  if (!tier || tier === 'span' || tier === 'infrequent') return tiers[tiers.length - 1].color;
  // CIV-3637: an unreadable tier keeps its grey; publicTierIndex alone would give it the infrequent step.
  return tierColorAt(parseInt(tier), mode) ?? FALLBACK_GREY;
};

/**
 * CIV-3637 (CIV-3534 1C): a headway's colour in the palette, read through publicTierIndex (the palette is
 * PUBLIC_TIER_MAXES plus the infrequent step, in that order); null for a headway that isn't a number.
 */
function tierColorAt(h: number, mode: ColorVisionMode): string | null {
  return Number.isNaN(h) ? null : palette(mode)[publicTierIndex(h)].color;
}

/** Map a numeric headway (minutes) to its tier color hex. */
export function headwayToTierColor(h: number | null | undefined, mode: ColorVisionMode = 'default'): string {
  if (h == null) return getTierColor(null, mode);
  return tierColorAt(h, mode) ?? getTierColor('infrequent', mode);
}

/** The tier a headway falls in (the palette's ceilings: 10, 15, 20, 30, 60, then infrequent). */
export function tierOfHeadway(h: number | null | undefined): string | null {
  if (h == null) return null;
  for (const { max } of getHeadwayTiers()) if (h <= max) return Number.isFinite(max) ? String(max) : 'infrequent';
  return 'infrequent';
}

/** The map's vehicle status: Live's one late/early rule (shared/liveDelayStatus.ts), or no data. */
export function getVehicleStatus(delayMin: number | null): 'no_data' | 'early' | 'late' | 'on_time' {
  if (delayMin === null) return 'no_data';
  return delayStatus(delayMin);
}

/** CIV-2222: a vehicle's status as the server set it, at its agency's own on-time window; older payloads read Atlas's. */
export function vehicleStatus(v: { delayMin: number | null; status?: string | null }): 'no_data' | 'early' | 'late' | 'on_time' {
  if (v.delayMin == null) return 'no_data';
  return v.status === 'early' || v.status === 'late' || v.status === 'on_time' ? v.status : getVehicleStatus(v.delayMin);
}

export function getVehicleColors(status: 'early' | 'late' | 'on_time' | 'no_data', mode: ColorVisionMode = 'default'): StatusColor {
  return statusPalette(mode)[status];
}

/** A vehicle dot's fill as [r, g, b] (for WebGL layers): the same status colour as the cards, in the given mode. */
export function getVehicleRgb(status: 'early' | 'late' | 'on_time' | 'no_data', mode: ColorVisionMode = 'default', /** 'border': the same colour's darker shade, a picked vehicle's dot (CIV-2043). */ shade: 'bg' | 'border' = 'bg'): [number, number, number] {
  const hex = getVehicleColors(status, mode)[shade].replace('#', '');
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Dark or white text, whichever reads better (WCAG contrast) on a hex background. */
export function readableTextOn(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return TEXT_ON_DARK;
  const lin = (i: number) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  // Contrast with white is 1.05 / (l + 0.05); with near-black (#111827, luminance ~0.009) it is (l + 0.05) / 0.059.
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.059 ? TEXT_ON_DARK : TEXT_ON_LIGHT;
}

/** How strong a faded key step's fill must be before its words take the fill's contrast colour instead of the panel's (CIV-4910). */
export const FADED_STEP_SOLID_FROM = 0.7;
/** The words on a key step filled with a colour at an opacity: by contrast on a strong fill, null (the panel's own text) on a faint one. */
export const readableTextOnFaded = (hex: string, opacity: number): string | null => (opacity >= FADED_STEP_SOLID_FROM ? readableTextOn(hex) : null);

/** Flat line color for Night Service view — every visible route already passed the
 * nightService filter, so (unlike headway) there's no tier to express, just one color. */
export function branchStackColor(index: number): string {
  return BRANCH_STACK_COLORS[index % BRANCH_STACK_COLORS.length];
}

export function getNightServiceColor(mode: ColorVisionMode = 'default'): string {
  return mode === 'friendly' ? COLOR_VISION_NIGHT_SERVICE_COLOR : NIGHT_SERVICE_COLOR;
}

/** CIV-1329: the night grades' three shades (shared/rules/colours.ts). */
export const NIGHT_SERVICE_TIER_COLORS: Record<'default' | 'friendly', Record<NightServiceFrequency, string>> = NIGHT_SERVICE_TIER_COLORS_SOURCE;

export function getNightServiceTierColor(grade: NightServiceFrequency, mode: ColorVisionMode = 'default'): string {
  return NIGHT_SERVICE_TIER_COLORS[mode === 'friendly' ? 'friendly' : 'default'][grade];
}

/** MapLibre colour for the Night Service overlay, by each feature's nightGrade (selectNightServiceFeatures). */
export function nightServiceTierColorExpression(mode: ColorVisionMode = 'default'): unknown[] {
  return ['match', ['get', 'nightGrade'],
    NIGHT_GRADE_STRICTEST, getNightServiceTierColor(NIGHT_GRADE_STRICTEST, mode),
    NIGHT_GRADE_WIDEST, getNightServiceTierColor(NIGHT_GRADE_WIDEST, mode),
    getNightServiceTierColor(OVERNIGHT_NIGHT_GRADE, mode)];
}

/** MapLibre step expression for runtime zoom headway gate. */
export function buildZoomHeadwayGateExpression(headwayExpr: unknown): unknown[] {
  const steps: unknown[] = ['step', ['zoom'], MAP_ZOOM_DEFAULT_MAX_HEADWAY];
  for (const [zoom, maxHeadway] of MAP_ZOOM_HEADWAY_STEPS) {
    steps.push(zoom, maxHeadway);
  }
  return ['<=', headwayExpr, steps];
}

/** Headway ceiling at a fixed zoom — mirrors buildZoomHeadwayGateExpression step stops. */
export function headwayThresholdForZoom(zoom: number): number {
  let threshold = MAP_ZOOM_DEFAULT_MAX_HEADWAY;
  for (const [z, maxHw] of MAP_ZOOM_HEADWAY_STEPS) {
    if (zoom >= z) threshold = maxHw;
  }
  return threshold;
}

/**
 * Default routes-layer line-opacity. MapLibre allows only one zoom-based subexpression
 * per paint property, so headway is gated inside each zoom's value.
 * When partialMatch is provided, dim those features inside each zoom's value rather than wrapping
 * the whole expression in a case (which MapLibre rejects because zoom is no longer
 * top-level).
 */
/** A detailed route line's opacity at each zoom (zoom, opacity): the frequency styling's and the layers' defaults (CIV-4757). */
const TODAY_ROUTE_LINE_OPACITY_STOPS = [[8, 0.7], [11, 0.8], [14, 0.9]] as const;
// CIV-4919: the dev-only line trial's full-colour options draw every stop at full colour (shared/lineTrial.ts).
export const ROUTE_LINE_OPACITY_STOPS: ReadonlyArray<readonly [number, number]> = lineTrialFullColour()
  ? TODAY_ROUTE_LINE_OPACITY_STOPS.map(([z]) => [z, LINE_TRIAL_FULL_COLOUR_OPACITY] as const)
  : TODAY_ROUTE_LINE_OPACITY_STOPS;

/** A piecewise-linear opacity ramp's value at a zoom, held at its ends outside its stops (MapLibre's own clamping). */
function opacityRampAt(stops: ReadonlyArray<readonly [number, number]>, zoom: number): number {
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (zoom <= stops[i][0]) {
      const [prevZoom, prevOpacity] = stops[i - 1];
      const [nextZoom, nextOpacity] = stops[i];
      return prevOpacity + ((zoom - prevZoom) / (nextZoom - prevZoom)) * (nextOpacity - prevOpacity);
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * One top-level `step` over zoom for a gated line opacity: a value per whole zoom, each carrying that zoom's ceiling
 * (MAP_ZOOM_HEADWAY_STEPS, the list the click gate uses) as a case over the ramp's opacity there. `stopValue` wraps that gated
 * opacity per zoom (a partial-match dim, the selected route's case).
 *
 * CIV-6206: a `step`, never an `interpolate`. For a value read per line, MapLibre draws with the whole zooms either side and blends
 * them, so a line gated to zoom 5 showed faintly from 4.1 while a click there found nothing. A `step` is never blended.
 */
function zoomGatedOpacityExpression(
  headwayExpr: unknown,
  rampStops: ReadonlyArray<readonly [number, number]>,
  stopValue: (gatedOpacity: unknown) => unknown,
): unknown[] {
  const at = (z: number) => stopValue(['case', ['>', headwayExpr, headwayThresholdForZoom(z)], 0, opacityRampAt(rampStops, z)]);
  const first = Math.min(MAP_ZOOM_HEADWAY_STEPS[0][0], rampStops[0][0]);
  const last = Math.max(MAP_ZOOM_HEADWAY_STEPS[MAP_ZOOM_HEADWAY_STEPS.length - 1][0], rampStops[rampStops.length - 1][0]);
  const expr: unknown[] = ['step', ['zoom'], at(first - 1)];
  for (let z = first; z <= last; z++) expr.push(z, at(z));
  return expr;
}

export function buildDefaultRouteLineOpacityExpression(headwayExpr: unknown, partialMatch?: unknown): unknown[] {
  return zoomGatedOpacityExpression(headwayExpr, ROUTE_LINE_OPACITY_STOPS, gatedOpacity =>
    partialMatch === undefined ? gatedOpacity : ['case', partialMatch, 0.35, gatedOpacity]);
}

/** Fade background routes while keeping the selected route fully visible. */
export function buildFocusedRouteLineOpacityExpression(routeMatch: unknown, headwayExpr: unknown, mode: ColorVisionMode = 'default'): unknown[] {
  // Keep the network visible as context, but make the selected route unmistakable.
  const backgroundOpacities = mode === 'friendly' ? [0.16, 0.18, 0.2] : [0.18, 0.18, 0.18];
  const rampStops: ReadonlyArray<readonly [number, number]> = ROUTE_LINE_OPACITY_STOPS.map(([z], i) => [z, backgroundOpacities[i]] as const);
  return zoomGatedOpacityExpression(headwayExpr, rampStops, gatedOpacity => ['case', routeMatch, 1.0, gatedOpacity]);
}

/** The tier colour for one headway, for code that colours a route outside the map style (CIV-5080: moved from routeStyle). */
export function localRouteHeadwayColor(headway: unknown, mode: ColorVisionMode, darkMap = false): string {
  const value = typeof headway === 'number' && Number.isFinite(headway) ? headway : Infinity;
  const tiers = getHeadwayTiers(mode, darkMap);
  return tiers.find(tier => value <= tier.max)?.color ?? tiers[tiers.length - 1].color;
}
