/**
 * CIV-7749 (Strategy, December 28, 2026): "Near you lists a route as "Irregular" only where the stop card gives no regular wait for it."
 * The card is opened by its own shared code (shared/stopCard.ts), for the one route.
 */
import type { DayType, TimePeriod } from '../../shared/cardTypes';
import { NEARBY_ROUTES_METERS } from '../../shared/connections';
import { openStop, stopCardLines, stopCardReader, stopWithRoute, type OpenedStop } from '../../shared/stopCard';
import type { NearStop } from './nearbyRoutesRule';

const opened = new WeakMap<readonly GeoJSON.Feature[], Map<string, OpenedStop | null>>();

/** A stop as a click on it opens it, among its own agency's stops; opened once for a loaded file. */
function openOnce(slug: string, features: readonly GeoJSON.Feature[], layers: Record<string, GeoJSON.FeatureCollection>, stopId: string): OpenedStop | null {
  const stops = opened.get(features) ?? opened.set(features, new Map()).get(features)!;
  let stop = stops.get(stopId);
  if (stop === undefined) stops.set(stopId, stop = openStop(layers, `${slug}::${stopId}`));
  return stop;
}

/** A row that says its hours can still give a wait ("every 25 min until 8:04 AM"). */
const namesAWait = (words: string | undefined) => /\bevery\s\d/i.test(words ?? '');

function cardGivesWait(slug: string, features: readonly GeoJSON.Feature[], stopId: string, routeId: string, day: DayType, period: TimePeriod): boolean {
  const layers = { [slug]: { type: 'FeatureCollection' as const, features: features as GeoJSON.Feature[] } };
  const stop = openOnce(slug, features, layers, stopId);
  if (!stop) return false;
  const card = stopCardReader(layers, stopWithRoute(layers, stop, routeId), {})(day, period);
  // Any line the card draws for the route: its words, a destination's row, or a direction's "Shared stretch".
  return stopCardLines(stop, card, period).some(({ noNumber, lines }) => namesAWait(noNumber)
    || lines.some(line => (line.limited ? namesAWait(line.limitedLabel) : line.headway != null)));
}

/** Whether the card of any of a route's stops near the person gives it a wait. */
export function nearbyCardGivesWait(slug: string, features: readonly GeoJSON.Feature[], stops: readonly NearStop[], day: DayType, period: TimePeriod): boolean {
  const seen = new Set<string>();
  return stops.some(({ stopId, routeId, distanceMeters }) => {
    const key = JSON.stringify([stopId, routeId]);
    if (distanceMeters > NEARBY_ROUTES_METERS || seen.has(key)) return false;
    seen.add(key);
    return cardGivesWait(slug, features, stopId, routeId, day, period);
  });
}
