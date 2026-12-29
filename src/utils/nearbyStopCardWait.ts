/**
 * CIV-7749 (Strategy, December 28, 2026): "Near you lists a route as "Irregular" only where the stop card gives no regular wait for it."
 * The card is drawn by its own shared code, for the one route.
 */
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { NEARBY_ROUTES_METERS } from '../../shared/connections';
import { buildStopRoutes, stopRoutePeriodBits } from '../../shared/stopRoutes';
import { stopRowHeadway } from '../../shared/stopRowFigures';
import { stopRowWords } from '../../shared/stopRowText';
import type { NearStop } from './nearbyRoutesRule';

interface Index { rows: Map<string, GeoJSON.Feature[]>; points: Map<string, GeoJSON.Feature> }
const indexes = new WeakMap<readonly GeoJSON.Feature[], Index>();

function indexOf(features: readonly GeoJSON.Feature[]): Index {
  const had = indexes.get(features);
  if (had) return had;
  const index: Index = { rows: new Map(), points: new Map() };
  for (const f of features) {
    const p = f.properties as { stopId?: string; routeId?: string } | null;
    if (p?.stopId != null) { if (f.geometry?.type === 'Point') index.points.set(p.stopId, f); } else if (p?.routeId) (index.rows.get(p.routeId) ?? index.rows.set(p.routeId, []).get(p.routeId)!).push(f);
  }
  indexes.set(features, index);
  return index;
}

const props = (f: GeoJSON.Feature) => f.properties as unknown as ShapeProperties;
/** A row that says its hours can still give a wait ("every 25 min until 8:04 AM"). */
const namesAWait = (words: string | undefined) => /\bevery\s\d/i.test(words ?? '');

function cardGivesWait(slug: string, features: readonly GeoJSON.Feature[], stopId: string, routeId: string, day: string, period: TimePeriod): boolean {
  const { rows, points } = indexOf(features), point = points.get(stopId), own = rows.get(routeId)?.[0];
  if (!point || !own) return false;
  // The card joins the stop's routes that share a number.
  const number = props(own).routeShortName;
  const ids = (point.properties as { routeIds?: string[] }).routeIds?.filter(id => id === routeId || (number && rows.get(id)?.some(f => props(f).routeShortName === number))) ?? [];
  const lines = ids.flatMap(id => rows.get(id) ?? []);
  // The end stops name a row whose sign names no place.
  const ends = [...new Set(lines.map(f => props(f).stopOrder?.at(-1)))].flatMap(id => (id != null && points.get(id)) || []);
  return buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set([stopId]) }, routesByAgency: { [slug]: new Set(ids) }, routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits([point.properties as never]) },
    layers: { [slug]: { type: 'FeatureCollection', features: [...lines, ...ends] } }, day, period,
  }).some(route => route.branches.some(branch => {
    const hw = stopRowHeadway(branch, period) ?? null, words = stopRowWords({ hw, periodText: branch.periodText, tripsText: branch.tripsText, overnightCard: branch.overnightCard }, period);
    return words.limited ? namesAWait(words.label) : hw != null;
  }));
}

/** Whether the card of any of a route's stops near the person gives it a wait. */
export function nearbyCardGivesWait(slug: string, features: readonly GeoJSON.Feature[], stops: readonly NearStop[], day: string, period: TimePeriod): boolean {
  const seen = new Set<string>();
  return stops.some(({ stopId, routeId, distanceMeters }) => {
    const key = JSON.stringify([stopId, routeId]);
    if (distanceMeters > NEARBY_ROUTES_METERS || seen.has(key)) return false;
    seen.add(key);
    return cardGivesWait(slug, features, stopId, routeId, day, period);
  });
}
