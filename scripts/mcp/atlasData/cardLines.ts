import type { ShapeProperties, TimePeriod } from '../../../src/hooks/useIntervalStats';
import { buildDirectionGroups, type RouteCardDirectionGroup } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, cardGroupLines, type RouteCardModel } from '../../../shared/routeCardRows';
import { labelDirectionGroups } from '../../../shared/directionLabel';
import { nowDirections, type NowRouteRow } from '../../../shared/liveNow';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { readCardAtMapStop } from '../../../shared/routeCardMapStop';
import { keepRowsThatWouldGo } from '../../../shared/routeCardKeptRows';
import { dirIdNum } from '../../../shared/routeCardTrunk';
import { directionStretch } from '../../../shared/measuringStop';
import { PERIOD_KEYS } from '../../../shared/config';
import { serviceClock, serviceSpan, withTimetableFirst } from './figures';
import type { RouteRows } from './routes';

/**
 * CIV-4792: what the card names a direction by: the agency's own words (config directionLabels, the card's routeDirectionOverrides),
 * else its line from the map's route shapes. The MCP's data holds no shapes, so a direction's line is made from its patterns' stops
 * in order (the schedule's own stop lists, as route_now's stops, shared/liveNow.ts) at their real coordinates. Both feed the card's
 * one labelling (labelDirectionGroups): no direction word is typed here.
 */
export interface CardDirectionContext { directionLabels?: Record<string, string>; features?: GeoJSON.Feature[] }

/** One LineString per pattern of each direction (first stop to last, in order), with its directionId, from the rows' own stop lists. */
export function directionFeaturesFromStops(rows: readonly ShapeProperties[], stops: ReadonlyMap<string, { lat: number; lon: number }>): GeoJSON.Feature[] {
  const live = rows.filter(row => ((row as { departuresInDay?: number }).departuresInDay ?? 1) > 0);
  const placed = new Map([...stops].map(([id, s]) => [id, { name: id, lat: s.lat, lon: s.lon }]));
  return nowDirections(live as unknown as NowRouteRow[], placed, null).flatMap(d => d.patterns
    .filter(p => p.length >= 2)
    .map((p): GeoJSON.Feature => ({ type: 'Feature', properties: { directionId: d.directionId }, geometry: { type: 'LineString', coordinates: p.map(s => [s.lon, s.lat]) } })));
}

/** One direction's lines on the route card for a part of the day: the shared stretch, each branch and each short turn. */
export interface CardLinesDirection { direction: string | null; lines: Array<{ label: string; value: string }> }

/**
 * CIV-4734 (Atlas-Internal#1507): the route card's own lines for one part of the day, per direction, from the card's one
 * model (buildRouteCardModel) and its one line reading (cardGroupLines, the one Live's Scheduled rows and the issue report
 * read), so route_frequency can't give a branch or direction figure the card doesn't (TTC 304 Sunday: each branch's own
 * "every 10 until 8:23 AM"; OC Transpo 62: the shared stretch and Tunney's Pasture lines beside the grade "Irregular").
 * Empty where the card shows no service in the period.
 */
export function cardLinesFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): CardLinesDirection[] {
  const model = cardModelFor(r, period, context);
  if (!model) return [];
  return model.groups
    .map((g, gi) => ({ direction: g.boundLabel ?? null, lines: cardGroupLines(g, gi, model.limitedWord, false).map(({ label, value }) => ({ label, value })) }))
    .filter(d => d.lines.length > 0);
}

/**
 * The card's own labelling (labelDirectionGroups) of its direction groups: the agency's words first, then the stop-made lines, but
 * only where every direction in the period has a line. A direction with no stop list (Kingston 2's short span row) would leave the
 * card's label for the others to a guess it might not make, so then only the agency's words label. The card also reorders its
 * directions from the shapes, which route_frequency's lines keep out (their order stays as every earlier answer gave it).
 */
function labelled(groups: RouteCardDirectionGroup[], context?: CardDirectionContext): RouteCardDirectionGroup[] {
  if (!context || groups.length < 2) return groups;
  const lined = new Set((context.features ?? []).map(f => (f.properties as { directionId: number }).directionId));
  const features = groups.every(g => lined.has(g.dirId)) ? context.features ?? [] : [];
  const labels = labelDirectionGroups(features, groups.map(g => g.dirId), context.directionLabels);
  return groups.map(g => (labels.has(g.dirId) ? { ...g, boundLabel: labels.get(g.dirId) } : g));
}

/** The card's one model for a part of the day, or null where the card shows no service in it (CIV-4789 reads the same model for branch figures). */
export function cardModelFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): RouteCardModel | null {
  // CIV-4917: the card reads each row at the map's stop (CIV-3676, shared/routeCardRoute.ts); route_frequency's lines read the same.
  const raw = r.rows.filter(p => p && p.routeId != null && !p.isCorridor) as ShapeProperties[];
  const feats = raw.map(p => readCardAtMapStop(p));
  if (!feats.length) return null;
  const first = feats[0];
  const card = { routeShortName: first.routeShortName ?? null, routeLongName: first.routeLongName ?? null, directions: routeCardDirectionOrder(feats as ShapeProperties[], period) };
  const groups = labelled(buildDirectionGroups(card, period), context);
  const input = { ...card, directionGroups: groups, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false };
  // CIV-4964 (#1526): the card keeps a destination row the map-stop reading would drop, read at the row's last stop
  // (CIV-3676, keepRowsThatWouldGo), as useRouteCardModel does, so a branch row the card shows ("Irregular") is never missing here.
  const lastStop = routeCardDirectionOrder(raw, period);
  const todayGroups = buildDirectionGroups({ ...card, directions: lastStop }, period).map(g => {
    const named = groups.find(d => dirIdNum(d.dirId) === dirIdNum(g.dirId));
    return named?.boundLabel ? { ...g, boundLabel: named.boundLabel } : g;
  });
  const model = keepRowsThatWouldGo(buildRouteCardModel(input), buildRouteCardModel({ ...input, directions: lastStop, directionGroups: todayGroups }), period);
  // CIV-4964: a route that runs only part of the period still shows its rows on the card, under "This route runs only from
  // 11 PM–2 AM" (Metro Transit 10, Sunday Late: "to Downtown Minneapolis / via Central · Irregular"), so they're read here too.
  return model.doesNotRun || (model.hasPeriodService === false && !model.hasPartialPeriodService) ? null : model;
}

/** One direction's first and last trips of the day, the way the route's whole-line span reads them, with where the last trip leaves and where it is last seen along the line. */
export interface DirectionSpan {
  direction: string | null;
  first: string | null;
  last: string | null;
  breaks: string[];
  /** Where trips of this direction start: its first stop, the place first and last are read at. */
  from: string | null;
  /** The same last trip's departure at the stop the card's period figures are read at ("until 12:23 AM" on the card), with that stop's name. */
  lastAtLineStop?: { stop: string; time: string };
}

/**
 * Atlas-Internal#1513: each direction's first and last trip, from the same reading the whole-line span uses (serviceSpan, over the
 * direction's own rows: routeRuns' first and last boardings, times past midnight read as the service day) and named as the route card
 * names the direction (labelled, via the card's own model). A card period's "until 12:23 AM" is a departure at the stretch's reference
 * stop; the last trip leaves its first stop earlier, so lastAtLineStop gives that figure beside it. Empty for a one-direction route.
 */
/** #1576: one direction's first start from the timetable (tripData's routeFirstDeparture for that GTFS direction). */
export interface DirectionTimetableFirst { first: number | null; mayBeNightTail: boolean; dayFirst: number | null }

/**
 * Each direction's span. #1576 (Ottawa 7: "during the 5 AM hour" both ways beside the route's 4:30 AM first): the card's hours
 * start at 5 AM and are counted where its figures are read, so a direction's exact first trip comes from the timetable for
 * that direction (timetableFirsts, by GTFS direction id) where it has one, the same replacement the route's service.first takes.
 */
export function directionSpansFor(r: Pick<RouteRows, 'rows'> & Partial<RouteRows>, context: CardDirectionContext | undefined, nameOf: (stopId: string) => string | null, timetableFirsts?: ReadonlyMap<number, DirectionTimetableFirst>): DirectionSpan[] {
  const feats = r.rows.filter(p => p && p.routeId != null && !p.isCorridor);
  const dirs = [...new Set(feats.map(p => Number(p.directionId ?? 0)))].sort((a, b) => a - b);
  if (dirs.length < 2) return [];
  const labels = new Map<number, string>();
  for (const period of PERIOD_KEYS) for (const g of cardModelFor(r, period, context)?.groups ?? []) if (g.boundLabel && !labels.has(g.dirId)) labels.set(g.dirId, g.boundLabel);
  return dirs.map(d => {
    const rows = feats.filter(p => Number(p.directionId ?? 0) === d);
    const own = timetableFirsts?.get(d);
    const span = own ? withTimetableFirst(serviceSpan({ ...(r as RouteRows), rows }), own.first, own.mayBeNightTail, own.dayFirst) : serviceSpan({ ...(r as RouteRows), rows });
    const origin = rows.map(p => p.stopOrder?.[0]).find((s): s is string => !!s);
    const best = rows.map(p => ({ stop: directionStretch(p)?.refStop, last: directionStretch(p)?.span?.last })).filter((x): x is { stop: string; last: number } => !!x.stop && x.last != null)
      .sort((a, b) => b.last - a.last)[0];
    const atStop = best ? nameOf(best.stop) : null;
    return {
      direction: labels.get(d) ?? null, first: span?.first ?? null, last: span?.last ?? null, breaks: span?.breaks ?? [],
      from: origin ? nameOf(origin) : null,
      ...(best && atStop ? { lastAtLineStop: { stop: atStop, time: serviceClock(best.last) } } : {}),
    };
  });
}
