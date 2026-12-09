import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';

/** A dropped shape stays only when at least this many of its stops (over all its active trips) are on no kept shape. */
export const MIN_UNIQUE_STOPS = 2;

/**
 * CIV-4727 (Ryan, 2026-12-09, picked "1": list the route at stops only its shorter patterns serve): the short-turn length
 * filter (shape-selection.ts busAnalysisShapeIds, 75% of the longest shape) drops a shorter shape whatever it serves, so
 * Calgary MAX Purple's 4 weekday trips from Chestermere (shape 3070074, 0.61 of the main shape) left two Invermere Dr stops
 * with no MP at all. A dropped shape with at least MIN_SCHEDULE_DEPARTURES trips and MIN_UNIQUE_STOPS stops (over all its
 * active trips) no kept shape serves is noted here; it stays out of the analysis (no row or row figure changes), and its
 * route direction's row gets stop values at its stops (featureDedupe, CIV-3943). On by default; ATLAS_KEEP_UNIQUE_STOP_SHAPES=0
 * turns it off.
 */
export function keepUniqueStopShapesEnabled(value: string | undefined = process.env.ATLAS_KEEP_UNIQUE_STOP_SHAPES): boolean {
  return value !== '0' && value !== 'false';
}

export function withUniqueStopShapes(
  kept: Set<string>,
  counts: ReadonlyMap<string, number>,
  stopsOfShape: (sid: string) => readonly string[],
  hasShape: (sid: string) => boolean,
  enabled: boolean = keepUniqueStopShapesEnabled(),
  added?: Set<string>,
): Set<string> {
  if (!enabled || kept.size === 0) return kept;
  const served = new Set<string>();
  for (const sid of kept) for (const stop of stopsOfShape(sid)) served.add(stop);
  let out = kept;
  for (const [sid, trips] of counts) {
    if (kept.has(sid) || trips < MIN_SCHEDULE_DEPARTURES || !hasShape(sid)) continue;
    if (new Set(stopsOfShape(sid).filter(stop => !served.has(stop))).size < MIN_UNIQUE_STOPS) continue;
    if (out === kept) out = new Set(kept);
    out.add(sid);
    added?.add(sid);
  }
  return out;
}
