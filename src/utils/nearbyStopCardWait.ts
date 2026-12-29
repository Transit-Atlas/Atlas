/**
 * CIV-7749 (Strategy, December 28, 2026): "Near you lists a route as "Irregular" only where the stop card gives no regular wait for it."
 * The card is drawn by its own shared code, for the one route.
 */
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { NEARBY_ROUTES_METERS } from '../../shared/connections';
import { buildStopRoutes, stopRoutePeriodBits, stopRouteLineHeadway, type StopRoute } from '../../shared/stopRoutes';
import { stopBranchLabel } from '../components/Interval/panels/stopRouteListed';
import { stopRowHeadway } from '../../shared/stopRowFigures';
import { stopRowWords } from '../../shared/stopRowText';
import type { NearStop } from './nearbyRoutesRule';
import { collectStopHubSiblings, stopHubCandidates, type StopHubCandidate } from './stopHub';
import { isKnownStation, lineLeavesFromTwoPlatforms, sameStationStopIds } from './stopStation';

/** The stops the card reads, and those it reads without a known station's other platforms (buildStopRoutes' `clicked`). */
interface CardStops { ids: readonly string[]; ownIds: ReadonlySet<string> }
interface Index { rows: Map<string, GeoJSON.Feature[]>; points: Map<string, GeoJSON.Feature>; features: readonly GeoJSON.Feature[]; candidates?: StopHubCandidate[]; station: Map<string, CardStops> }
const indexes = new WeakMap<readonly GeoJSON.Feature[], Index>();

function indexOf(slug: string, features: readonly GeoJSON.Feature[]): Index {
  const had = indexes.get(features);
  if (had) return had;
  const index: Index = { rows: new Map(), points: new Map(), station: new Map(), features: features.map(f => (f.properties?.agencySlug === slug ? f : { ...f, properties: { ...f.properties, agencySlug: slug } })) };
  for (const f of index.features) {
    const p = f.properties as { stopId?: string; routeId?: string } | null;
    if (p?.stopId != null) { if (f.geometry?.type === 'Point') index.points.set(p.stopId, f); } else if (p?.routeId) (index.rows.get(p.routeId) ?? index.rows.set(p.routeId, []).get(p.routeId)!).push(f);
  }
  indexes.set(features, index);
  return index;
}

const props = (f: GeoJSON.Feature) => f.properties as unknown as ShapeProperties;
interface PointProps { stopId: string; stopName?: string; parentStation?: string; parentStationName?: string; hubId?: string; routeIds?: string[]; routePeriodBits?: unknown }
const pointProps = (f: GeoJSON.Feature) => f.properties as unknown as PointProps;

/** The stops a click on this one reads: it and the rest of its station, as useStopCardData joins them. */
function cardStops(slug: string, index: Index, stopId: string): CardStops {
  const had = index.station.get(stopId);
  if (had) return had;
  const point = index.points.get(stopId)!, own = pointProps(point), [lon, lat] = (point.geometry as GeoJSON.Point).coordinates;
  index.candidates ??= stopHubCandidates([...index.points.values()]);
  const near = own.hubId ? [...index.points.keys()].filter(id => pointProps(index.points.get(id)!).hubId === own.hubId)
    : [...collectStopHubSiblings(lat, lon, slug, own.stopName, index.candidates).siblingIdsByAgency[slug] ?? []];
  const parent = own.parentStation, together = !!parent && isKnownStation(index.features, slug, parent) && !lineLeavesFromTwoPlatforms(index.features, slug, parent);
  const stop = (id: string) => { const p = pointProps(index.points.get(id)!); return { stopId: id, stopName: p.stopName, parentStation: p.parentStation, parentStationName: p.parentStationName, knownStation: false }; };
  const known = (id: string) => ({ ...stop(id), knownStation: together && pointProps(index.points.get(id)!).parentStation === parent });
  const card = { ids: [...sameStationStopIds(known(stopId), near.map(known))], ownIds: sameStationStopIds(stop(stopId), near.map(stop)) };
  index.station.set(stopId, card);
  return card;
}

/** A row that says its hours can still give a wait ("every 25 min until 8:04 AM"). */
const namesAWait = (words: string | undefined) => /\bevery\s\d/i.test(words ?? '');

/** Whether any line the card draws for the route is a wait: its words, a destination's row, or a direction's "Shared stretch" (StopRouteGroup). */
function routeShowsWait({ shortName, longName, branches, noNumber }: StopRoute, stopName: string | undefined, period: TimePeriod): boolean {
  const twoWay = new Set(branches.map(b => b.directionId)).size > 1;
  const rows = branches.filter(b => stopBranchLabel(b, { shortName, longName, stopName }, twoWay));
  return namesAWait(noNumber?.text) || rows.some(row => {
    const hw = stopRowHeadway(row, period) ?? null, words = stopRowWords({ hw, periodText: row.periodText, tripsText: row.tripsText, overnightCard: row.overnightCard }, period);
    if (words.limited ? namesAWait(words.label) : hw != null) return true;
    const direction = rows.filter(b => b.directionId === row.directionId);
    return direction[0].sharedEdge != null || (direction.length > 1 && stopRouteLineHeadway(direction, period) != null);
  });
}

function cardGivesWait(slug: string, features: readonly GeoJSON.Feature[], stopId: string, routeId: string, day: string, period: TimePeriod): boolean {
  const index = indexOf(slug, features), { rows, points } = index, own = rows.get(routeId)?.[0];
  if (!points.has(stopId) || !own) return false;
  const { ids: stops, ownIds } = cardStops(slug, index, stopId), at = stops.map(id => pointProps(points.get(id)!));
  // The card joins the stop's routes that share a number.
  const number = props(own).routeShortName;
  const ids = [...new Set(at.flatMap(p => p.routeIds ?? []))].filter(id => id === routeId || (number && rows.get(id)?.some(f => props(f).routeShortName === number)));
  const lines = ids.flatMap(id => rows.get(id) ?? []);
  // The card's own stops, and the rows' own, which name a row whose sign names no place.
  const named = [...new Set([...stops, ...lines.flatMap(f => [props(f).endStopId, ...props(f).stopOrder ?? []])])].flatMap(id => (id != null && points.get(id)) || []);
  return buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(stops) }, routesByAgency: { [slug]: new Set(ids) }, routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(at as never) },
    layers: { [slug]: { type: 'FeatureCollection', features: [...lines, ...named] } }, day, period, clicked: { slug, stopId, ownIds },
  }).some(route => routeShowsWait(route, pointProps(points.get(stopId)!).stopName, period));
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
