/**
 * CIV-5476 phase 2 (Ryan: "coloured based on real time similar to how the normal map is coloured based on frequency"):
 * every Live route's gaps between vehicles right now, in one answer, so Studio Live's network view can colour each route
 * the way an open route's Frequency view does. Each direction's figure is the route card's own whole-line reading
 * (routeDirectionsNow, the shared stretch's row), from the same recordings and window route_now reads.
 */
import type { LiveRowGap } from './liveWording.ts';
import { routeDirectionsNow } from './liveCore.ts';
import { recentFromSnapshots } from './liveSnapshots.ts';
import type { NowSnapshot } from './liveNow.ts';
import type { SegmentDelayData } from './liveSegmentData.ts';

/** One direction's gaps now: null when too few vehicles were measured. */
export interface DirectionGapNow { directionId: number; gap: LiveRowGap | null }

/**
 * CIV-6089: the slower direction's reading, for a route list that shows one figure per route: the direction whose
 * vehicles are typically furthest apart (the larger median, the figure the row dot and the map line are coloured by;
 * the longest gap breaks a tie). Null when no direction has a reading, so the list shows the vehicle count instead.
 */
export function slowerDirectionGap(directions: readonly DirectionGapNow[] | null | undefined): LiveRowGap | null {
  let slower: LiveRowGap | null = null;
  for (const d of directions ?? []) {
    const gap = d.gap;
    if (gap && (!slower || gap.median > slower.median || (gap.median === slower.median && gap.longest > slower.longest))) slower = gap;
  }
  return slower;
}
/**
 * CIV-6304 step 1: the route list's live spacing, one builder for Live and Studio's Live. Each listed route names its
 * agency, its short name (the list's key) and the keys its gaps may sit under in the agency's answer, tried in order;
 * the first with a reading gives the slower direction's gap. A route with no reading is absent and keeps its count.
 */
export function routeListGaps(
  rows: Iterable<{ agency: string; shortName: string; keys: readonly (string | null | undefined)[] }>,
  gapsOf: (agency: string) => NetworkGapsNow | null | undefined,
  keyOf: (agency: string, shortName: string) => string,
): Map<string, LiveRowGap> {
  const out = new Map<string, LiveRowGap>();
  for (const row of rows) {
    const gaps = gapsOf(row.agency);
    if (!gaps) continue;
    const dirs = row.keys.map(k => (k ? gaps.routes[k] : undefined)).find(d => d != null);
    const gap = slowerDirectionGap(dirs);
    if (gap) out.set(keyOf(row.agency, row.shortName), gap);
  }
  return out;
}
/** The answer: each route (as the agency summary keys it) with its directions; a route with no analysis or vehicles is absent. */
export interface NetworkGapsNow { agency: string; now: number; routes: Record<string, DirectionGapNow[]> }

type Analysis = SegmentDelayData & { tripDirections?: Record<string, string[]>; directionLabels?: Record<string, string> };

/** One route's directions now, from its analysis and the recorded snapshots of its own route ids. */
export function routeGapsNow(analysis: Analysis, snapshots: readonly NowSnapshot[], routeIds: ReadonlySet<string>, nowSec: number, period: string | null): DirectionGapNow[] {
  const recent = recentFromSnapshots(snapshots, id => !!id && routeIds.has(id));
  const newest = snapshots.at(-1);
  const vehicles = (newest?.vehicles ?? []).filter(v => routeIds.has(v.r)).map(v => ({ tripId: v.tripId ?? '', directionId: v.d ?? null }));
  return routeDirectionsNow(analysis, recent, nowSec, period, vehicles).map(d => ({
    directionId: d.directionId,
    gap: d.gaps && d.medianMin != null ? { from: d.gaps.rangeFrom, longest: d.gaps.longest.min, median: d.medianMin } : null,
  }));
}
