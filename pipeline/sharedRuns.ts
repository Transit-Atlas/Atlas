/**
 * Shared runs (CIV-5598): where two stop sequences run together in the same order, with the
 * 5 stops / 1 km minimum. stopPools.ts decides pooling from these and sharedStretch.ts records
 * the result; they live here so neither imports the other (the old pieces -> stopPools ->
 * sharedStretch -> pieces import loop).
 */
import { LEGACY_PIECE_MINIMUM, type PieceMinimum } from './pieceParams.js';

function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const p = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * p) / 2) ** 2
    + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(((b.lon - a.lon) * p) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/**
 * Index ranges of `a` (inclusive) where consecutive stops of `a` are all served by `b`
 * in the same order. Order is required so two patterns that cross or run the opposite
 * way over a few stops are not treated as one stretch.
 */
export function alignedSharedRuns(a: readonly string[], b: readonly string[]): Array<[number, number]> {
  return sharedRuns(a, b, (bi, prevB) => bi > prevB);
}

/**
 * Runs of `a` whose stops are in `b`, where each next stop's place in `b` passes `next` (later, or the very next one).
 * A feature's stopOrder can list a platform and its parent station next to each other; as station keys they repeat,
 * which continues the run rather than breaking it.
 */
function sharedRuns(a: readonly string[], b: readonly string[], next: (bi: number, prevB: number) => boolean): Array<[number, number]> {
  const bIndex = new Map<string, number>();
  b.forEach((stopId, index) => { if (!bIndex.has(stopId)) bIndex.set(stopId, index); });
  const runs: Array<[number, number]> = [];
  let start = -1;
  let prevB = -1;
  for (let i = 0; i <= a.length; i++) {
    const bi = i < a.length ? bIndex.get(a[i]) : undefined;
    const continues = bi !== undefined && start >= 0 && (next(bi, prevB) || (bi === prevB && a[i] === a[i - 1]));
    if (continues) { prevB = bi!; continue; }
    if (start >= 0 && i - 1 > start) runs.push([start, i - 1]);
    start = bi !== undefined ? i : -1;
    prevB = bi ?? -1;
  }
  return runs;
}

function runLengthKm(stopOrder: readonly string[], from: number, to: number, stopsById: ReadonlyMap<string, { lat: number; lon: number }>): number {
  let km = 0;
  for (let i = from; i < to; i++) {
    const a = stopsById.get(stopOrder[i]);
    const b = stopsById.get(stopOrder[i + 1]);
    if (a && b) km += haversineKm(a, b);
  }
  return km;
}

/** The runs with at least `minimum`'s stops and length. */
function withMinimum(
  runs: Array<[number, number]>,
  a: readonly string[],
  aStops: readonly string[],
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>,
  minimum: PieceMinimum,
): Array<[number, number]> {
  return runs.filter(([from, to]) =>
    new Set(a.slice(from, to + 1)).size >= minimum.minStops
    && runLengthKm(aStops, from, to, stopsById) >= minimum.minKm);
}

/** Qualifying shared runs of `a` against `b`, after the minimum-length guard. `aStops` are the real stop ids of `a` (for distance) when `a` holds station keys. */
export function qualifyingSharedRuns(
  a: readonly string[],
  b: readonly string[],
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>,
  aStops: readonly string[] = a,
  /** The size minimum for pooling: 5 stops / 1 km. ATLAS_PIECES_BY_TRIPS does not move it (it decides piece boundaries, not whose departures a stop merges). */
  minimum: PieceMinimum = LEGACY_PIECE_MINIMUM,
): Array<[number, number]> {
  return withMinimum(alignedSharedRuns(a, b), a, aStops, stopsById, minimum);
}

/**
 * CIV-850: qualifying runs of `a` that serve every stop of `b` between their ends, in order: each
 * next stop of `a` is the next stop of `b` (a station listed twice continues the run). A skip-stop
 * express aligns with its local over its whole length under alignedSharedRuns, since that only
 * needs the order; here it breaks at every skipped stop, so a rush-hour express never reads the
 * local's frequency (only runs of PIECE_PARAMS.minStops consecutive common stops remain).
 */
export function contiguousSharedRuns(
  a: readonly string[],
  b: readonly string[],
  stopsById: ReadonlyMap<string, { lat: number; lon: number }>,
  aStops: readonly string[] = a,
  /** CIV-850's express guard keeps 5 stops / 1 km under B4: it is a guard, not a piece boundary. */
  minimum: PieceMinimum = LEGACY_PIECE_MINIMUM,
): Array<[number, number]> {
  return withMinimum(sharedRuns(a, b, (bi, prevB) => bi === prevB + 1), a, aStops, stopsById, minimum);
}
