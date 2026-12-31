import type { ShapeProperties, TimePeriod } from './cardTypes';
import { buildStopRoutes, stopRouteLineHeadway } from './stopRoutes';
import { frequencyShown } from './frequencyDisplay';

/**
 * CIV-3491 (Ryan, 2026-12-01, "1", DECISIONS 2026-12-01): on a shared stretch the stops' pooled evenness test (CIV-3057/
 * #1667) decides. The route card's Shared stretch row reads its stops through the stop card's own reader (buildStopRoutes,
 * stopRouteLineHeadway), never a copy: where every stop on the stretch reads slower than the row, the row reads as a range
 * from its number to the slowest stop's ("every 15–28 min", TTC 97 midday on Yonge). Returns that top, or null where the
 * row keeps one number (a stop reads as fast as the row, no stop has a combined line, or the range rule shows none).
 * The row's number itself (colour, filter, lists, Live, the hour chart) is unchanged.
 */
export function sharedStretchStopsTop(
  agencyFeatures: readonly GeoJSON.Feature[] | undefined,
  group: { dirId: number; realTier: ShapeProperties[] },
  period: TimePeriod,
  value: number,
): number | null {
  const first = group.realTier[0];
  if (!agencyFeatures?.length || !first?.routeId || period === 'all') return null;
  const stopIds = new Set<string>();
  for (const p of group.realTier) {
    const order = p.stopOrder ?? [];
    for (const s of p.sharedStretches ?? []) for (const id of order.slice(s.from, s.to + 1)) stopIds.add(id);
  }
  if (stopIds.size === 0) return null;
  // The route's own features for the day, as the stop card reads them for this route.
  const layer: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: agencyFeatures.filter(f => {
      const p = f.properties as ShapeProperties | null;
      return p?.routeId === first.routeId && p.day === first.day;
    }) as GeoJSON.Feature[],
  };
  const key = 'route';
  const values: number[] = [];
  for (const stopId of stopIds) {
    for (const route of buildStopRoutes({ siblingIdsByAgency: { [key]: new Set([stopId]) }, routesByAgency: { [key]: new Set([first.routeId]) }, layers: { [key]: layer }, day: first.day ?? 'Weekday', period })) {
      if (route.noNumber) continue;
      const branches = route.branches.filter(b => b.directionId == null || Number(b.directionId) === Number(group.dirId));
      // CIV-7605: a stop card line left out by name still counts here, so the route card stays as it is.
      const v = branches.length ? stopRouteLineHeadway(branches.map(b => ({ ...b, sharedNumberLeftOut: undefined })), period) : null;
      if (v != null) values.push(v);
    }
  }
  if (values.length === 0 || Math.min(...values) <= value) return null;
  const top = Math.max(...values);
  return frequencyShown(value, top)?.top ?? null;
}
