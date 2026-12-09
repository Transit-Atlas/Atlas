import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';

/**
 * CIV-4727 (switch ATLAS_KEEP_UNIQUE_STOP_SHAPES=1, off by default; needs Ryan's word-for-word OK before it is turned on):
 * the short-turn length filter (shape-selection.ts busAnalysisShapeIds, 75% of the longest shape) drops a shorter shape
 * whatever it serves. Calgary MAX Purple's 4 weekday trips from Chestermere (shape 3070074, 0.61 of the main shape) serve
 * two Invermere Dr stops no kept shape serves, so they had no row at all. With the switch on, a dropped shape stays when
 * it has at least MIN_SCHEDULE_DEPARTURES trips and serves a stop none of the kept shapes serves.
 */
export function keepUniqueStopShapesEnabled(value: string | undefined = process.env.ATLAS_KEEP_UNIQUE_STOP_SHAPES): boolean {
  return value === '1' || value === 'true';
}

export function withUniqueStopShapes(
  kept: Set<string>,
  counts: ReadonlyMap<string, number>,
  stopsOfShape: (sid: string) => readonly string[],
  hasShape: (sid: string) => boolean,
  enabled: boolean = keepUniqueStopShapesEnabled(),
): Set<string> {
  if (!enabled || kept.size === 0) return kept;
  const served = new Set<string>();
  for (const sid of kept) for (const stop of stopsOfShape(sid)) served.add(stop);
  let out = kept;
  for (const [sid, trips] of counts) {
    if (kept.has(sid) || trips < MIN_SCHEDULE_DEPARTURES || !hasShape(sid)) continue;
    if (!stopsOfShape(sid).some(stop => !served.has(stop))) continue;
    if (out === kept) out = new Set(kept);
    out.add(sid);
  }
  return out;
}
