import type { DayType, ShapeProperties, TimePeriod } from './cardTypes';
import { findVariantFamily } from './routeVariants';
import { branchDisplayPeriodHeadway, buildRouteFacts } from './routeFacts';
import { earliestFeedExpiry, isAgencyFeedExpired } from './feedAvailability';
import { shortDate } from './dateText';
import { readCardAtMapStop } from './routeCardMapStop';
import { tripStartsOf } from './routeCardSetOffRows';
import { markTripsLeftOut } from './tripsLeftOut';

/** The route card's route for one day and period: its features, lettered variants folded in (CIV-844: each Compare map's card). */
export function buildCurrentRoute(selectedRoute: string | null, nonCorridorLayers: Record<string, GeoJSON.FeatureCollection>, currentDay: DayType, period: TimePeriod) {
  if (!selectedRoute) return null;
  // CIV-6408: the agency's features are matched as they are and only the route's own are copied with their agency. Copying
  // every feature first (the whole TTC on each call, several calls a render) held Studio's route card back by seconds, and
  // a fresh copy also missed buildRouteFacts's cache every time. The same features come back, in the same order.
  const onDay = (p: ShapeProperties) => !!p.routeId && (p.day === undefined || p.day === currentDay);
  const withSlug = (slug: string, f: GeoJSON.Feature) => ({ ...f, properties: { ...f.properties, agencySlug: slug,
    tripStarts: tripStartsOf(nonCorridorLayers[slug], f.properties as unknown as ShapeProperties, currentDay) } });
  let features: GeoJSON.Feature[] = [];
  for (const [layerSlug, fc] of Object.entries(nonCorridorLayers)) {
    for (const f of fc.features) {
      const p = f.properties as unknown as ShapeProperties;
      if (onDay(p) && buildRouteFacts(p, layerSlug).key === selectedRoute) features.push(withSlug(layerSlug, f));
    }
  }
  if (features.length === 0) return null;
  const first = features[0].properties as unknown as ShapeProperties;
  const firstFacts = buildRouteFacts(first);

  // Lettered variants (1/1A/1B/1C) are the same route: fold siblings' features in
  // so the destinations list and combined headways cover the whole family.
  const slug = (first as any).agencySlug as string;
  const slugFeatures = (nonCorridorLayers[slug]?.features ?? []).filter(f => onDay(f.properties as unknown as ShapeProperties));
  const slugProps = slugFeatures.map(f => f.properties as unknown as ShapeProperties);
  const fam = findVariantFamily(slugProps, first.routeShortName ?? null, period, slug);
  if (fam) {
    const siblingIds = new Set(fam.members.map(m => m.routeId));
    siblingIds.delete(String(first.routeId));
    features = [
      ...features,
      ...slugFeatures.filter(f => siblingIds.has(String((f.properties as unknown as ShapeProperties).routeId))).map(f => withSlug(slug, f)),
    ];
  }

  // CIV-3676: the card's rows and hour bars read at the map's stop, not at each row's own end stop. Today's reading (each row
  // at its last stop) stays alongside, so a row the map-stop reading would drop is kept (routeCardKeptRows).
  const atLastStop = markTripsLeftOut(features.map(f => f.properties as unknown as ShapeProperties));
  const lastStopDirections = routeCardDirectionOrder(atLastStop, period);
  features = features.map((f, i) => ({ ...f, properties: readCardAtMapStop(atLastStop[i]) as unknown as typeof f.properties }));
  const atMapStop = features.map(f => f.properties as unknown as ShapeProperties);
  const directions = routeCardDirectionOrder(atMapStop, period);
  return {
    ...first,
    agencySlug: slug,
    routeShortName: firstFacts.shortName,
    label: firstFacts.label,
    routeLongName: firstFacts.longName,
    directions,
    lastStopDirections,
    // Both readings as the feed lists them: the order above keeps it between equals, so the card of another part of the day starts from here (CIV-6914).
    inFeedOrder: { directions: atMapStop, lastStopDirections: atLastStop },
    features,
  };
}

/** The order the route card takes its features in: fastest first, then by direction. The lists build the same card (routeCardRange). */
export function routeCardDirectionOrder(features: readonly ShapeProperties[], period: TimePeriod): ShapeProperties[] {
  return [...features].sort((a, b) => {
    const aH = branchDisplayPeriodHeadway(a, period) ?? Infinity;
    const bH = branchDisplayPeriodHeadway(b, period) ?? Infinity;
    if (aH !== bH) return aH - bH;
    return (a.directionId ?? 0) - (b.directionId ?? 0);
  });
}

/** The route's lettered variant family (GRTC 1/1A/1B/1C style) on that day and period. */
export function routeVariantFamily(currentRoute: ReturnType<typeof buildCurrentRoute>, nonCorridorLayers: Record<string, GeoJSON.FeatureCollection>, currentDay: DayType, period: TimePeriod) {
  if (!currentRoute) return null;
  const slug = (currentRoute as any).agencySlug as string | undefined;
  const fc = slug ? nonCorridorLayers[slug] : undefined;
  if (!fc) return null;
  const feats = fc.features
    .map(f => f.properties as unknown as ShapeProperties)
    .filter(p => p.routeId && (p.day === undefined || p.day === currentDay));
  return findVariantFamily(feats, currentRoute.routeShortName ?? null, period, slug);
}

/**
 * The route card's feed dates for its agency: whether the schedule has ended (routeIsStale) and the date it runs through
 * (expDateStr, "Dec 21"; empty when unknown). The map's card and Live's (CIV-2901) both read them here.
 */
export function routeCardFeedDates(agency: Parameters<typeof earliestFeedExpiry>[0] & { timezone?: string | null } | undefined): { routeIsStale: boolean; expDateStr: string } {
  if (!agency) return { routeIsStale: false, expDateStr: '' };
  const exp = earliestFeedExpiry(agency);
  return { routeIsStale: isAgencyFeedExpired(agency), expDateStr: exp && exp.length === 8 ? shortDate(exp) ?? '' : '' };
}
