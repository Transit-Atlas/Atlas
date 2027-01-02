import type { DayType, ShapeProperties, TimePeriod } from './cardTypes';
import { metresBetween } from './geoDistance';
import { busesComeAndNoneLeave, type LeavingByAgency } from './leavingHours';
import { AT_LINE_END_M, lineEndOf } from './rowEndStop';
import { attachStopEdges, stopTimesEstimated, type AgencyStopEdges } from './stopEdges';
import { stopRouteLines, type StopCardLine } from './stopCardLines';
import { stationsOfPoints, withPlatforms } from './stopFewBuses';
import { collectStopHubSiblings, stopHubCandidates } from './stopHub';
import { buildStopRoutes, stopRoutePeriodBits, type StopRoute } from './stopRoutes';
import { isKnownStation, lineLeavesFromTwoPlatforms, readsPartOfStation, sameStationStopIds, stopCardSiblings } from './stopStation';

/**
 * CIV-7684 (Strategy): the one place a stop card is opened: which stops it reads, its routes and its lines. The page, Near you and
 * the dry-run compare all call it, so a compare can't open a card nobody sees (it missed three kinds of change by choosing the
 * stops, routes and platforms itself). Rows are looked up by stop and by route, so a card costs the same in any size of file.
 */

type Layers = Record<string, GeoJSON.FeatureCollection>;
type Feature = GeoJSON.Feature;

interface PointProps {
  stopId: string; agencySlug: string; stopName?: string; parentStation?: string; parentStationName?: string; hubId?: string;
  routeIds?: string[] | string; routePeriodBits?: Record<string, number>; direction?: string;
}

/** One agency's features by what a card looks up. Every list holds places in `features`, in the file's order, which decides ties. */
interface AgencyIndex {
  count: number;
  features: Feature[];
  firstById: Map<string, number>;
  pointsById: Map<string, number[]>;
  pointsByName: Map<string, number[]>;
  pointsByParent: Map<string, number[]>;
  pointsByHub: Map<string, number[]>;
  pointsByCell: Map<string, number[]>;
  rowsByRoute: Map<string, number[]>;
  rows: number[];
  /** A station's platforms read together (isKnownStation, lineLeavesFromTwoPlatforms), worked out once. */
  together: Map<string, boolean>;
  /** The rows of a route and the stops that name where they end (routeParts). */
  routes: Map<string, readonly number[]>;
}

const indexes = new WeakMap<readonly Feature[], AgencyIndex>();

/** Cells of a hundredth of a degree: wider than a hub's 250 m everywhere south of 77° N, so a point's neighbours hold them all. */
const CELL_DEGREES = 0.01;
const cellOf = (lat: number, lon: number) => [Math.floor(lat / CELL_DEGREES), Math.floor(lon / CELL_DEGREES)] as const;

const pointProps = (f: Feature) => f.properties as unknown as PointProps;
/** A stop's point as the station rule reads it, with where it is. */
const placed = (f: Feature) => { const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates; return { ...pointProps(f), lat, lon }; };
type Placed = ReturnType<typeof placed>;
const add = <K>(to: Map<K, number[]>, key: K, at: number) => { const list = to.get(key); if (list) list.push(at); else to.set(key, [at]); };
const inOrder = (places: Iterable<number>) => [...new Set(places)].sort((a, b) => a - b);

function indexOf(slug: string, features: readonly Feature[]): AgencyIndex {
  const had = indexes.get(features);
  if (had && had.count === features.length) return had;
  const index: AgencyIndex = {
    count: features.length,
    // The loader has already stamped the slug (useAgencyData), so a loaded feature is used as it is, never copied.
    features: features.map(f => (f.properties?.agencySlug === slug ? f : { ...f, properties: { ...f.properties, agencySlug: slug } })),
    firstById: new Map(), pointsById: new Map(), pointsByName: new Map(), pointsByParent: new Map(), pointsByHub: new Map(), pointsByCell: new Map(),
    rowsByRoute: new Map(), rows: [], together: new Map(), routes: new Map(),
  };
  index.features.forEach((f, at) => {
    const p = f.properties as Partial<PointProps> & { routeId?: string };
    if (p.stopId == null) {
      if (p.routeId) { index.rows.push(at); add(index.rowsByRoute, p.routeId, at); }
      return;
    }
    const id = String(p.stopId);
    if (!index.firstById.has(id)) index.firstById.set(id, at);
    if (f.geometry?.type !== 'Point') return;
    add(index.pointsById, id, at);
    if (p.stopName) add(index.pointsByName, p.stopName, at);
    if (p.parentStation) add(index.pointsByParent, p.parentStation, at);
    if (p.hubId) add(index.pointsByHub, p.hubId, at);
    const [lon, lat] = f.geometry.coordinates;
    add(index.pointsByCell, cellOf(lat, lon).join(), at);
  });
  indexes.set(features, index);
  return index;
}

const pick = (index: AgencyIndex, places: readonly number[]) => places.map(at => index.features[at]);

/** The stops in the nine cells around a place. */
function pointsNear(index: AgencyIndex, lat: number, lon: number): number[] {
  const [y, x] = cellOf(lat, lon);
  return [-1, 0, 1].flatMap(dy => [-1, 0, 1].flatMap(dx => index.pointsByCell.get(`${y + dy},${x + dx}`) ?? []));
}

/** The rows of every route these stops list: all a station's own checks read. */
const rowsOfStops = (index: AgencyIndex, stops: readonly number[]) => inOrder(pick(index, stops)
  .flatMap(f => { const ids = pointProps(f).routeIds; return Array.isArray(ids) ? ids : []; }).flatMap(id => index.rowsByRoute.get(id) ?? []));

function platformsTogether(slug: string, index: AgencyIndex, parent: string): boolean {
  let together = index.together.get(parent);
  if (together === undefined) {
    const stops = index.pointsByParent.get(parent) ?? [];
    together = isKnownStation(pick(index, [...stops, ...rowsOfStops(index, stops)]), slug, parent)
      && !lineLeavesFromTwoPlatforms(pick(index, [...stops, ...index.rows]), slug, parent);
    index.together.set(parent, together);
  }
  return together;
}

/** A clicked stop as its card reads it: the stop, its hub, the stops and routes of the card, and what each stop's point says. */
export interface OpenedStop extends PointProps {
  stopName: string;
  /** The hub, for the map. */
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  /** The card's own stops and routes (CIV-1305). */
  cardSiblingIdsByAgency: Record<string, Set<string>>;
  cardRoutesByAgency: Record<string, Set<string>>;
  routePeriodBitsByAgency: Record<string, Map<string, Array<number | undefined>>>;
  cardPoints: PointProps[];
  /** CIV-7668: the agencies whose station has a stop this card doesn't read. */
  partOfStation: ReadonlySet<string>;
  clicked: { slug: string; stopId: string; ownIds: ReadonlySet<string> };
  lat: number;
  lon: number;
}

/** Opens a stop by its map id (agency::stop); null where no loaded agency has it as a point. */
export function openStop(layers: Layers, selectedStop: string): OpenedStop | null {
  const split = selectedStop.indexOf('::');
  const slug = selectedStop.slice(0, Math.max(split, 0));
  if (!slug || !layers[slug]) return null;
  const own = indexOf(slug, layers[slug].features);
  const at = own.firstById.get(selectedStop.slice(split + 2));
  const stop = at === undefined ? undefined : own.features[at];
  if (stop?.geometry?.type !== 'Point') return null;
  const props = pointProps(stop);
  const [lon, lat] = stop.geometry.coordinates;

  const siblingIdsByAgency: Record<string, Set<string>> = {};
  const routesByAgency: Record<string, Set<string>> = {};
  for (const [agency, fc] of Object.entries(layers)) {
    const index = indexOf(agency, fc.features);
    if (props.hubId) {
      for (const f of pick(index, index.pointsByHub.get(props.hubId) ?? [])) {
        const { stopId, routeIds } = pointProps(f);
        if (!stopId) continue;
        (siblingIdsByAgency[agency] ??= new Set()).add(stopId);
        const routes = (routesByAgency[agency] ??= new Set());
        for (const id of Array.isArray(routeIds) ? routeIds : typeof routeIds === 'string' ? routeIds.split(',') : []) routes.add(id);
      }
      continue;
    }
    const sameName = agency === slug && props.stopName ? index.pointsByName.get(props.stopName) ?? [] : [];
    const hub = collectStopHubSiblings(lat, lon, slug, props.stopName, stopHubCandidates(pick(index, inOrder([...sameName, ...pointsNear(index, lat, lon)]))));
    Object.assign(siblingIdsByAgency, hub.siblingIdsByAgency);
    Object.assign(routesByAgency, hub.routesByAgency);
  }

  // CIV-1305: the card lists only what stops at the clicked stop or elsewhere in its station; the hub's other stops of
  // the same agency (the stop across the road) stay in the hub for the map and Nearby. Other agencies keep the hub's
  // grouping (GO and UP at TTC Union), since station ids don't cross feeds.
  const placesOf = (index: AgencyIndex, ids: Iterable<string>) => inOrder([...ids].flatMap(id => index.pointsById.get(String(id)) ?? []));
  const ownSiblings = pick(own, placesOf(own, siblingIdsByAgency[slug] ?? [])).map(placed);
  const parent = props.parentStation;
  const together = !!parent && platformsTogether(slug, own, parent);
  const toStation = (p: Placed) => ({ lat: p.lat, lon: p.lon, stopId: p.stopId, stopName: p.stopName, parentStation: p.parentStation, parentStationName: p.parentStationName, knownStation: together && p.parentStation === parent, routeIds: Array.isArray(p.routeIds) ? p.routeIds : [] });
  const card = stopCardSiblings(slug, toStation(placed(stop)), ownSiblings.map(toStation), siblingIdsByAgency, routesByAgency);
  // CIV-7668: the stops the card reads without the station's other platforms joined to it (buildStopRoutes' guardBroughtRows).
  const alone = (p: Placed) => ({ ...toStation(p), knownStation: false });

  // CIV-1052: each route's periods at the stop and its station, so the card can tell a route with no trips here in the period (left off, CIV-1310) from one with trips but no number (#1278).
  const routePeriodBitsByAgency: OpenedStop['routePeriodBitsByAgency'] = {};
  const cardPoints: PointProps[] = [];
  const partOfStation = new Set<string>();
  for (const [agency, fc] of Object.entries(layers)) {
    const index = indexOf(agency, fc.features);
    const points = pick(index, placesOf(index, card.siblingIdsByAgency[agency] ?? [])).map(pointProps);
    if (points.length === 0) continue;
    routePeriodBitsByAgency[agency] = stopRoutePeriodBits(points as unknown as Parameters<typeof stopRoutePeriodBits>[0]);
    cardPoints.push(...points);
    // CIV-7668: an agency whose station has a stop this card doesn't read (platforms too far apart, as at Rideau) can't say what leaves there.
    const stations = inOrder(points.flatMap(p => (p.parentStation ? index.pointsByParent.get(p.parentStation) ?? [] : [])));
    if (stations.length > 0 && readsPartOfStation(pick(index, [...stations, ...rowsOfStops(index, stations)]), agency, points)) partOfStation.add(agency);
  }

  return {
    ...props, stopName: props.stopName ?? '', partOfStation, cardPoints, siblingIdsByAgency, routesByAgency,
    cardSiblingIdsByAgency: card.siblingIdsByAgency, cardRoutesByAgency: card.routesByAgency, routePeriodBitsByAgency,
    clicked: { slug, stopId: props.stopId, ownIds: sameStationStopIds(alone(placed(stop)), ownSiblings.map(alone)) },
    lat, lon,
  };
}

/** A route's rows on every day, and the stops that can name where one ends: those it lists first and last, and those by its line's end (rowEndStopId). */
function routeParts(index: AgencyIndex, routeId: string): readonly number[] {
  let parts = index.routes.get(routeId);
  if (!parts) {
    const rows = index.rowsByRoute.get(routeId) ?? [];
    parts = [...rows, ...rows.flatMap(at => {
      const { properties, geometry } = index.features[at];
      const { endStopId, lineEndStopId, stopOrder } = properties as unknown as ShapeProperties;
      const end = lineEndOf(geometry);
      return [
        ...[endStopId, lineEndStopId, stopOrder?.[0], stopOrder?.[stopOrder.length - 1]].flatMap(id => (id != null && index.pointsById.get(String(id))) || []),
        ...(end ? pointsNear(index, end.lat, end.lon).filter(near => {
          const [lon, lat] = (index.features[near].geometry as GeoJSON.Point).coordinates;
          return metresBetween({ lat, lon }, end) <= AT_LINE_END_M;
        }) : []),
      ];
    })];
    index.routes.set(routeId, parts);
  }
  return parts;
}

/** An opened stop narrowed to one route of its own agency, with the routes there that share its number, as the card joins them. */
export function stopWithRoute(layers: Layers, stop: OpenedStop, routeId: string): OpenedStop {
  const { slug } = stop.clicked, index = indexOf(slug, layers[slug].features);
  const numbers = (id: string) => pick(index, index.rowsByRoute.get(id) ?? []).map(f => (f.properties as unknown as ShapeProperties).routeShortName);
  const number = numbers(routeId)[0];
  const ids = [...stop.cardRoutesByAgency[slug] ?? []].filter(id => id === routeId || (number && numbers(id).includes(number)));
  return { ...stop, cardRoutesByAgency: { [slug]: new Set(ids) } };
}

/** The part of the loaded files a card's rows come from, in the files' order: its routes' rows, its stations' stops and the stops its rows end at. */
function cardLayers(layers: Layers, stop: OpenedStop, stopEdges: StopEdgeFiles): Layers {
  const out: Layers = {};
  for (const [slug, fc] of Object.entries(layers)) {
    const ids = stop.cardSiblingIdsByAgency[slug];
    if (!ids) continue;
    const index = indexOf(slug, fc.features);
    const points = [...ids].flatMap(id => index.pointsById.get(String(id)) ?? []);
    const stations = [...ids, ...pick(index, points).flatMap(f => pointProps(f).parentStation ?? [])];
    const places = inOrder([
      ...points, ...stations.flatMap(id => [...index.pointsByParent.get(id) ?? [], ...index.pointsById.get(String(id)) ?? []]),
      ...[...stop.cardRoutesByAgency[slug] ?? []].flatMap(id => routeParts(index, id)),
    ]);
    out[slug] = { type: 'FeatureCollection', features: attachStopEdges(pick(index, places), stopEdges[slug], ids, withPlatforms(ids, stationsOfPoints(pick(index, places)))) };
  }
  return out;
}

/** Each agency's stop-edges file, once it has arrived. */
export type StopEdgeFiles = Readonly<Record<string, AgencyStopEdges | null | undefined>>;

/** CIV-6221: the agencies whose times at this card's stops are all ones Atlas worked out (stopTimesEstimated, every stop the card reads). */
function estimatedAgencies(stop: OpenedStop, stopEdges: StopEdgeFiles): Set<string> {
  return new Set(Object.entries(stop.cardSiblingIdsByAgency)
    .filter(([slug, ids]) => ids.size > 0 && [...ids].every(id => stopTimesEstimated(stopEdges[slug], id))).map(([slug]) => slug));
}

/**
 * CIV-7449: the buses leaving the card's stops by hour, for a route with no figure here. Until an agency's file arrives, where it
 * can't be read or was built before them, and at a station read in part, the line keeps the route card's words.
 */
function leavingAtCard(stop: OpenedStop, stopEdges: StopEdgeFiles): LeavingByAgency {
  const stations = new Map(stop.cardPoints.map(p => [`${p.agencySlug}::${p.stopId}`, p.parentStation]));
  return Object.fromEntries(Object.keys(stop.cardSiblingIdsByAgency).map(slug => [slug, {
    hours: stop.partOfStation.has(slug) ? undefined : stopEdges[slug]?.leaving,
    stationOf: (stopId: string) => stations.get(`${slug}::${stopId}`),
  }]));
}

export interface StopCard {
  routes: StopRoute[];
  /** N150 (CIV-6785): a card left empty because buses come in the period and none leave says no route picks up here, never that none stop. */
  noPickups: boolean;
  estimatedAgencies: Set<string>;
}

/** Opens an opened stop's card for any day and part of the day, from its agencies' stop-edges files as far as they have arrived. */
export function stopCardReader(layers: Layers, stop: OpenedStop, stopEdges: StopEdgeFiles): (day: DayType, period: TimePeriod) => StopCard {
  const card = cardLayers(layers, stop, stopEdges), leavingByAgency = leavingAtCard(stop, stopEdges), estimated = estimatedAgencies(stop, stopEdges);
  const { cardSiblingIdsByAgency: siblingIdsByAgency, cardRoutesByAgency: routesByAgency, routePeriodBitsByAgency, clicked } = stop;
  return (day, period) => {
    const routes = buildStopRoutes({ siblingIdsByAgency, routesByAgency, routePeriodBitsByAgency, leavingByAgency, layers: card, day, period, clicked });
    return {
      routes, estimatedAgencies: estimated,
      noPickups: routes.length === 0 && period !== 'all' && busesComeAndNoneLeave(routePeriodBitsByAgency, leavingByAgency, siblingIdsByAgency, day, period),
    };
  };
}

/** One route of a card with its finished lines; a route with no figure has the route card's words on its own line instead. */
export interface StopCardRouteLines { route: StopRoute; noNumber?: string; lines: StopCardLine[] }

/** The finished lines of a card, route by route, as StopCard and StopRouteGroup print them (stopCardLineText). A route with neither isn't listed. */
export function stopCardLines(stop: Pick<OpenedStop, 'stopName'>, card: StopCard, period: TimePeriod): StopCardRouteLines[] {
  return card.routes.map(route => (route.noNumber ? { route, noNumber: route.noNumber.text, lines: [] } : {
    route, lines: stopRouteLines({ ...route, stopName: stop.stopName, period, estimatedTimes: !!route.agencySlug && card.estimatedAgencies.has(route.agencySlug) }),
  })).filter(r => r.noNumber != null || r.lines.length > 0);
}
