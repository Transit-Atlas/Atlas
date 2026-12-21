import { headwayToTierColor, type ColorVisionMode } from '../../shared/colors';
import { projectOntoSegment } from '../../shared/geoDistance';
import type { LiveRowGap } from '../../shared/liveWording';
import { LIVE_ROW_DOT_GAP } from '../../shared/rules/live';
import type { MapSegment } from '../apps/live/components/routeMapModel';
import { slowerDirectionGap, type NetworkGapsNow } from '../../shared/liveGapsNow';

/**
 * CIV-5476 (Ryan picked 1: "coloured based on real time similar to how the normal map is coloured based on frequency"):
 * one Live card row of a direction as the Frequency view reads it: its live gaps now (null when too few vehicles were
 * measured) and its own shape (null for the shared stretch, or a row whose shape isn't one line).
 */
export interface LiveRowLine { shared: boolean; gap: LiveRowGap | null; coordinates: [number, number][] | null }

/** How near a stretch's two ends must be to a row's shape to be on it: a stop sits beside the line, not on it. */
const ON_ROW_M = 40;

function onLine(p: [number, number], line: readonly [number, number][]): boolean {
  for (let i = 0; i + 1 < line.length; i++) if (projectOntoSegment({ lat: p[1], lon: p[0] }, line[i], line[i + 1]).offM <= ON_ROW_M) return true;
  return line.length === 1 && projectOntoSegment({ lat: p[1], lon: p[0] }, line[0], line[0]).offM <= ON_ROW_M;
}

/**
 * The live gap a stretch of the direction's line takes: the same figure as the card row that covers it, so the line and
 * the row's dot always agree. A direction with one destination row: that row, everywhere. With several: a stretch on one
 * destination's shape alone takes that row's gap; a stretch on two or more takes the shared stretch's. Anything else
 * (a stretch on no row's shape, a row with no live reading) has no figure, and draws as not measured.
 */
export function stretchLiveGap(seg: Pick<MapSegment, 'coordinates'>, rows: readonly LiveRowLine[]): LiveRowGap | null {
  const dest = rows.filter(r => !r.shared);
  const shared = rows.find(r => r.shared)?.gap ?? null;
  if (dest.length === 1) return dest[0].gap ?? shared;
  if (!seg.coordinates.length) return null;
  const a = seg.coordinates[0], b = seg.coordinates[seg.coordinates.length - 1];
  const on = dest.filter(r => r.coordinates?.length && onLine(a, r.coordinates) && onLine(b, r.coordinates));
  if (on.length === 1) return on[0].gap;
  return on.length > 1 ? shared : null;
}

/**
 * CIV-6107: the one colour a live gap takes, on the main map's tiers (headwayToTierColor, the colour of the row's
 * dot), from its typical gap (LIVE_ROW_DOT_GAP): Studio's Frequency view and main Live's map lines both colour
 * through here, so a route's dot and its line cannot differ. No reading: no colour (the caller draws it grey).
 */
export function liveGapColour(gap: LiveRowGap | null, mode: ColorVisionMode): string | undefined {
  return gap ? headwayToTierColor(gap[LIVE_ROW_DOT_GAP], mode) : undefined;
}

/**
 * Each stretch's colour on the main map's frequency tiers (headwayToTierColor, the colour of the row's dot), from the
 * typical live gap (LIVE_ROW_DOT_GAP). A stretch no card row covers takes `directionGap`, the direction's whole-line
 * reading main Live colours the open route's line by (CIV-6048: Studio drew Spokane's 28 grey while Live coloured it).
 * A stretch with neither gets no colour and no step: grey and dashed, as Live draws anything not measured (CIV-2912).
 */
export function liveFrequencySegments(segments: readonly MapSegment[], rows: readonly LiveRowLine[] | undefined, mode: ColorVisionMode, directionGap: LiveRowGap | null = null): MapSegment[] {
  return segments.map(s => {
    const gap = (rows ? stretchLiveGap(s, rows) : null) ?? directionGap;
    return { ...s, value: null, step: null, color: liveGapColour(gap, mode) };
  });
}

/**
 * CIV-5476 phase 2: the network at Now, each route's line in each direction coloured by that direction's live gaps
 * (the cloud reader's gaps-now answer: the card's whole-line reading, its shared row), on the same tiers. A route or
 * direction with no reading is not measured: grey and dashed.
 */
export function networkFrequencySegments(segments: readonly MapSegment[], gaps: NetworkGapsNow | null, mode: ColorVisionMode): MapSegment[] {
  return segments.map(s => {
    const gap = s.route != null && s.directionId != null ? gaps?.routes[s.route]?.find(d => d.directionId === s.directionId)?.gap ?? null : null;
    // CIV-5735: the less frequent direction (the longer gap) draws on top where the two share one line.
    return { ...s, value: null, step: null, color: liveGapColour(gap, mode), rank: gap ? gap[LIVE_ROW_DOT_GAP] : undefined };
  });
}

/** One measured direction (or, with no directionId, one route's slower direction) and the colour its live gap takes. */
export interface LiveGapColourEntry { agency: string; route: string; directionId?: number; color: string; rank: number }

/**
 * CIV-6107: the colours main Live's map lines take from its gaps-now answers, through liveGapColour (the same
 * function Studio's Frequency view colours by), per agency so several agencies in view colour each from its own
 * answer. `directions`: each measured direction (the network, as Studio's network view draws it: the slower
 * direction's rank on top where the two share one line). `routes`: each route's slower direction (the picked
 * route's line, and the route list dot's figure). A direction or route with no reading has no entry: the caller
 * draws it grey, never its scheduled colour.
 */
export function liveNetworkColours(gapsByAgency: Readonly<Record<string, NetworkGapsNow | null | undefined>>, mode: ColorVisionMode): { directions: LiveGapColourEntry[]; routes: LiveGapColourEntry[] } {
  const directions: LiveGapColourEntry[] = [];
  const routes: LiveGapColourEntry[] = [];
  for (const [agency, gaps] of Object.entries(gapsByAgency)) {
    if (!gaps) continue;
    for (const [route, dirs] of Object.entries(gaps.routes)) {
      for (const d of dirs) {
        const color = liveGapColour(d.gap, mode);
        if (d.gap && color) directions.push({ agency, route, directionId: d.directionId, color, rank: d.gap[LIVE_ROW_DOT_GAP] });
      }
      const slower = slowerDirectionGap(dirs);
      const color = liveGapColour(slower, mode);
      if (slower && color) routes.push({ agency, route, color, rank: slower[LIVE_ROW_DOT_GAP] });
    }
  }
  return { directions, routes };
}

/**
 * Main Live's map with a route open: the open route's line takes its own card's readings, each direction's slowest destination
 * row, as Studio's open route does (its card rows), so the line and the card's dots always agree. The cloud reader's gaps-now
 * answer can hold no figure for a route whose card reads "23 min apart now" (Spokane's City Line drew grey on Live, green
 * on Studio). `keys`: the open route's keys in that answer (its analysis key and its short name); other routes keep the reader's.
 */
export function withOpenRouteGaps(
  gapsByAgency: Readonly<Record<string, NetworkGapsNow>>,
  slug: string,
  keys: readonly string[],
  cardGaps: ReadonlyMap<number, ReadonlyMap<string, LiveRowGap>>,
): Record<string, NetworkGapsNow> {
  const dirs = [...cardGaps].map(([directionId, rows]) => ({ directionId, gap: slowerDirectionGap([...rows.values()].map(gap => ({ directionId, gap }))) }));
  if (!dirs.some(d => d.gap)) return gapsByAgency as Record<string, NetworkGapsNow>;
  const agency = gapsByAgency[slug] ?? { agency: slug, now: 0, routes: {} };
  const routes = { ...agency.routes };
  for (const k of keys) routes[k] = dirs;
  return { ...gapsByAgency, [slug]: { ...agency, routes } };
}

/**
 * The open route's whole-line gap, for the stretches no card row covers: the shown direction's own gap, else the slower
 * direction's, the one main Live colours the open route's line by (CIV-6048: Spokane's 4 was grey on Studio, yellow on Live).
 */
export function openRouteDirectionGap(shownDirection: NetworkGapsNow['routes'][string] | undefined, all: NetworkGapsNow['routes'][string] | undefined): LiveRowGap | null {
  return shownDirection?.[0]?.gap ?? slowerDirectionGap(all);
}
