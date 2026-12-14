import { periodKeyForHour } from '../../shared/config';
import type { PeriodKey } from '../../shared/rules/periods';
import type { DashboardBand } from '../../shared/liveDashboard';
import type { DayType } from '../../shared/rules/days';
import { routeFilterColourHeadway } from '../../shared/routeHeadwayFilter';
import { localRouteHeadwayColor } from '../components/Interval/map/routeStyle';
import type { ColorVisionMode } from '../../shared/colors';

/** The part of the day and day type a Live map colours its routes for (CIV-5470): the band shown, on the agency's day now. */
export interface LiveColourAt { band: DashboardBand; hour: number; day: DayType | null }

/** The map period for a band: the band itself, or with the whole day shown, the period the agency's clock is in now. */
export function liveColourPeriod(at: Pick<LiveColourAt, 'band' | 'hour'>): PeriodKey | null {
  return at.band !== 'all' ? at.band : periodKeyForHour(at.hour);
}

/**
 * CIV-2191 (Ryan: "Live shows routes as grey should we colour them based on live frequency or smth" → "Sure" to step 1):
 * each Live route's colour on the main map, from the main map's own reading of the route shapes (routeFilterColourHeadway,
 * the expression the map's lines are drawn with) and its tier colours. A route with several shapes (branches, directions)
 * takes its most frequent one, as its line reads where they overlap. A route with no service this period, or none in the
 * shapes, is left out (drawn grey). No rule of its own.
 *
 * CIV-5470 (Ryan on Studio Live YRT: "why are these grey lol omg"): Live's routes are GTFS route ids, so a shape matches on
 * its routeId first and its short name only for files keyed that way (YRT's "605" is the Orange line, short name "orange":
 * matched by name alone, every YRT route drew grey). It reads the band shown (liveColourPeriod) and only the agency's day.
 */
export function liveRouteColours(
  fc: GeoJSON.FeatureCollection | undefined,
  routes: readonly string[],
  at: LiveColourAt,
  mode: ColorVisionMode,
): Map<string, string> {
  const out = new Map<string, string>();
  const period = liveColourPeriod(at);
  if (!fc || !period) return out;
  const wanted = new Set(routes);
  // CIV-5490: a letter branch the map folded into its parent (YRT's 60102 "blue B" into 601 "blue") is drawn on the parent's
  // line, as the agency file records (letterBranches); Live keeps the branch's own id, so it reads the parent's shapes.
  const branchesOf = new Map<string, string[]>();
  for (const m of (fc as { letterBranches?: Array<{ branch: string; parent: string }> }).letterBranches ?? []) {
    if (wanted.has(m.branch)) branchesOf.set(m.parent, [...(branchesOf.get(m.parent) ?? []), m.branch]);
  }
  const best = new Map<string, number>();
  for (const f of fc.features) {
    const p = f.properties as Record<string, unknown> | null;
    if (!p) continue;
    if (at.day && p.day != null && p.day !== at.day) continue;
    const id = p.routeId == null ? null : String(p.routeId);
    const name = p.routeShortName == null ? null : String(p.routeShortName);
    const r = id && wanted.has(id) ? id : name && wanted.has(name) ? name : null;
    const keys = [...(r ? [r] : []), ...(id ? branchesOf.get(id) ?? [] : [])];
    if (!keys.length) continue;
    const h = routeFilterColourHeadway(p, period);
    if (h == null) continue;
    for (const k of keys) if (h < (best.get(k) ?? Infinity)) best.set(k, h);
  }
  for (const [r, h] of best) out.set(r, localRouteHeadwayColor(h, mode));
  return out;
}
