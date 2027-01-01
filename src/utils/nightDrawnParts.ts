import { clipToStopIds } from '../../shared/lineClip';
import { NIGHT_GRADES, NIGHT_GRADE_STRICTEST, rowNightGrade, type NightServiceFrequency } from '../../shared/nightService';
import type { RouteProperties } from '../../shared/routeProperties';

export interface NightDrawnPart { grade: NightServiceFrequency | null; coordinates: number[][] }

/**
 * The parts of a night route's line the Night Service view draws at a grade: the whole line, or where only part of the route
 * passes its grade, just the stops the night buses serve, each stretch in the best grade that holds there (CIV-7356: CTA 79's
 * far end has no night buses, and a stretch every 60 is never drawn as every 30).
 */
export function nightDrawnParts(feature: GeoJSON.Feature<GeoJSON.LineString>, frequency: NightServiceFrequency): NightDrawnPart[] {
  const p = (feature.properties ?? {}) as RouteProperties;
  const own = rowNightGrade(p), coords = feature.geometry.coordinates;
  const whole: NightDrawnPart[] = [{ grade: own, coordinates: coords }];
  const served = p.nightServiceStops;
  if (served == null) return whole;
  // One list for every grade (older releases): it was set at the loosest grade, so every 30 drew the whole line.
  const oneList = Array.isArray(served);
  if (oneList && frequency === NIGHT_GRADE_STRICTEST) return whole;
  const order = p.stopOrder ?? p.nightServiceLine?.stops, positions = p.stopPositions ?? p.nightServiceLine?.positions;
  const drawn = new Set<string>(), parts: NightDrawnPart[] = [];
  for (const grade of oneList ? [own] : NIGHT_GRADES.filter(g => g <= frequency)) {
    const stops = ((oneList ? served : served[grade!]) ?? []).filter(stop => !drawn.has(stop));
    const lines = clipToStopIds(coords, order, positions, stops);
    if (!lines) return whole;
    for (const stop of stops) drawn.add(stop);
    parts.push(...lines.map(coordinates => ({ grade, coordinates })));
  }
  return parts;
}
