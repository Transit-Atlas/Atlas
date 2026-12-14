import { headwayToTierColor, type ColorVisionMode } from '../../shared/colors';
import { projectOntoSegment } from '../../shared/geoDistance';
import type { LiveRowGap } from '../../shared/liveWording';
import { LIVE_ROW_DOT_GAP } from '../../shared/rules/live';
import type { MapSegment } from '../apps/live/components/routeMapModel';
import type { NetworkGapsNow } from '../../shared/liveGapsNow';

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
 * Each stretch's colour on the main map's frequency tiers (headwayToTierColor, the colour of the row's dot), from the
 * typical live gap (LIVE_ROW_DOT_GAP). A stretch with no live gap gets no colour and no step: grey and dashed, as Live
 * draws anything not measured (CIV-2912).
 */
export function liveFrequencySegments(segments: readonly MapSegment[], rows: readonly LiveRowLine[] | undefined, mode: ColorVisionMode): MapSegment[] {
  return segments.map(s => {
    const gap = rows ? stretchLiveGap(s, rows) : null;
    return { ...s, value: null, step: null, color: gap ? headwayToTierColor(gap[LIVE_ROW_DOT_GAP], mode) : undefined };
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
    return { ...s, value: null, step: null, color: gap ? headwayToTierColor(gap[LIVE_ROW_DOT_GAP], mode) : undefined, rank: gap ? gap[LIVE_ROW_DOT_GAP] : undefined };
  });
}
