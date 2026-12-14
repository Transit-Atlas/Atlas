/**
 * Per-stop pools (#690).
 *
 * A route line's stop values used to read one pattern: the shape that won feature dedupe (a
 * headsign for rail). A direction whose trips are split over several shapes, or whose branches
 * share a trunk, showed each pattern's own frequency at every stop instead of what serves the
 * stop (YRT Viva Blue: every 8 on the shared stretch, each branch every 16; Intercity 20: one
 * 30-minute direction on three shape ids, the drawn shape alone read 60 after 17:45).
 *
 * This module decides, per pattern and stop, which other patterns of the same route direction
 * and day pool with it there, and merges their departures:
 *
 * - The shared-stretch rule (CIV-82, pipeline/sharedStretch.ts): two patterns share a stop only
 *   inside an aligned run of consecutive stops served in the same order, at least
 *   PIECE_PARAMS.minStops stops and PIECE_PARAMS.minKm long. A hub stop or a 2-3 stop
 *   overlap never pools, so Niagara 301/401 style corridors that meet at one stop stay apart.
 * - Same-destination variants (#690): a pattern under the same headsign whose stops cover at
 *   least SAME_HEADSIGN_COVERAGE of this pattern's stops is the same line on another shape id
 *   (a one-stop tail, a skipped stop, a feed that gives trips their own shape). It pools at
 *   every stop the two have in common, with no run minimum. A same-headsign short turn under
 *   the coverage share still needs an aligned run.
 *
 * Each pattern contributes its own departure list once per stop (one entry per trip, first
 * visit, no drop-off-only stop times: the same lists sharedStretch pools).
 */
import { pooledReading, type PooledReading, type WindowReaders } from '../shared/combinedService.js';
import { qualifyingSharedRuns } from './sharedRuns.js';
import type { SharedStretchPattern } from './sharedStretch.js';
import { departuresInWindow, medianHeadwayInWindow, sustainedMedianHeadwayInWindow } from './headway-utils.js';

/** A same-headsign pattern pools at every common stop when it serves this share of the other's stops. */
export const SAME_HEADSIGN_COVERAGE = 2 / 3;

export type StopSharers = ReadonlyMap<string, ReadonlySet<string>>;

/**
 * The pipeline's window readers for the pooled reading (shared/combinedService.ts pooledReading, CIV-1092): the
 * window's departures with the end counted, and the typical gap (#772) from the median reader, or the whole-day
 * sustained reader for an all-day window.
 */
const PIPELINE_READERS: WindowReaders = {
  inWindow: (times, start, end) => departuresInWindow(times, start, end, true),
  typical: (list, start, end, minDeps, allDay) => (allDay
    ? sustainedMedianHeadwayInWindow(list, start, end, minDeps, undefined, true)
    : medianHeadwayInWindow(list, start, end, minDeps, true)),
};

/** The pooled reading (shared/combinedService.ts pooledReading) of a merged list, on the pipeline's window readers. */
export function pooledReadingInWindow(times: readonly number[], start: number, end: number, minDeps = 3, allDay = false, own?: readonly number[]): PooledReading {
  return pooledReading(PIPELINE_READERS, times, start, end, minDeps, allDay, own);
}

export function pooledHeadwayInWindow(times: readonly number[], start: number, end: number, minDeps = 3, allDay = false, own?: readonly number[]): number | null {
  return pooledReadingInWindow(times, start, end, minDeps, allDay, own).value;
}

/**
 * For every pattern of one route direction and day: station key -> the other patterns that
 * pool with it at that station. Symmetric for the aligned-run rule; the same-headsign waiver
 * is directional (the variant must cover this pattern's stops), so a long pattern and its short
 * turn under one headsign pool on the short turn's stops for the short turn, and on the aligned
 * run only for the long one.
 */
export function computeStopSharers(
  patterns: readonly SharedStretchPattern[],
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>,
  parentOf: ReadonlyMap<string, string>,
): ReadonlyMap<string, StopSharers> {
  const station = (stopId: string) => parentOf.get(stopId) ?? stopId;
  const stationsOf = patterns.map(pattern => pattern.stopOrder.map(station));
  const stationSets = stationsOf.map(list => new Set(list));
  const out = new Map<string, Map<string, Set<string>>>();
  const add = (owner: string, stationKey: string, other: string) => {
    let byStation = out.get(owner);
    if (!byStation) { byStation = new Map(); out.set(owner, byStation); }
    let set = byStation.get(stationKey);
    if (!set) { set = new Set(); byStation.set(stationKey, set); }
    set.add(other);
  };
  patterns.forEach((pattern, a) => {
    patterns.forEach((other, b) => {
      if (a === b || pattern.memberKey === other.memberKey) return;
      const sameHeadsign = pattern.headsigns.some(h => other.headsigns.includes(h));
      const common = [...stationSets[a]].filter(key => stationSets[b].has(key));
      if (sameHeadsign && common.length >= stationSets[a].size * SAME_HEADSIGN_COVERAGE && common.length >= 2) {
        for (const key of common) add(pattern.memberKey, key, other.memberKey);
        return;
      }
      for (const [from, to] of qualifyingSharedRuns(stationsOf[a], stationsOf[b], stopsById, pattern.stopOrder)) {
        for (let i = from; i <= to; i++) add(pattern.memberKey, stationsOf[a][i], other.memberKey);
      }
    });
  });
  return out;
}

/**
 * The pattern's own departures at each of its stops, merged with the departures of every
 * pattern that pools with it there. Stops the own map lacks are left out: the pool never adds
 * a stop the drawn pattern does not serve. `pooledStops` lists the stops where another pattern
 * really contributed; the others keep the own list as it was.
 */
export function buildPooledStopMap(
  ownMap: ReadonlyMap<string, number[]>,
  sharersAt: StopSharers | undefined,
  departuresOf: (memberKey: string) => ReadonlyMap<string, number[]> | undefined,
  parentOf: ReadonlyMap<string, string>,
  /** The own pattern's pooled-eligible departures (no drop-off-only stop times); defaults to ownMap. */
  ownDepartures?: ReadonlyMap<string, number[]>,
): { map: Map<string, number[]>; pooledStops: Set<string> } {
  const map = new Map<string, number[]>();
  const pooledStops = new Set<string>();
  for (const [stopId, own] of ownMap) {
    const others = sharersAt?.get(parentOf.get(stopId) ?? stopId);
    if (!others || others.size === 0) { map.set(stopId, own); continue; }
    // At a pooled stop the own pattern counts only where a rider can board it: a drop-off-only
    // stop of this pattern reads the other patterns alone.
    const merged = [...(ownDepartures ? (ownDepartures.get(stopId) ?? []) : own)];
    let contributors = 0;
    for (const key of [...others].sort()) {
      const deps = departuresOf(key)?.get(stopId);
      if (deps && deps.length > 0) { merged.push(...deps); contributors++; }
    }
    // No other pattern boards here: the stop keeps its own list as it was, drop-off-only
    // stop times included, so a drop-off-only stop before the terminal keeps its value and its
    // place in the stop order (carta 10 and 11: the corridor link into Mary St).
    if (contributors === 0) { map.set(stopId, own); continue; }
    pooledStops.add(stopId);
    map.set(stopId, merged.sort((a, b) => a - b));
  }
  return { map, pooledStops };
}

