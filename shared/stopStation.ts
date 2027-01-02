/**
 * Which of a clicked stop's hub siblings are the same station (CIV-1305, Ryan 2026-11-03). The stop card lists only
 * the routes that stop at the clicked stop, plus those at the other platforms or bays of its station. A street stop
 * across the road is not the same station, even though the hub groups it for the map.
 *
 * Two signals, in order:
 * 1. GTFS parent_station, published as `parentStation` and `parentStationName` on stop points: the same parent counts
 *    when the parent's name says it is a station, or the stop's own name isn't a street corner ("MACKENZIE KING A",
 *    parent "MACKENZIE KING"). Some feeds use parents for street corners (MiWay `place_`: "Mavis Rd At Courtneypark Dr").
 *    CIV-7668 (Strategy): a name that looks like a corner is still a station where a train stops at any of the parent's stops
 *    ("Dublin / Pleasanton"), or where the name of the parent, or of every stop in it, says park-and-ride ("Cathcart Park & Ride"),
 *    unless a line leaves from two of its platforms to the same place.
 * 2. With no parent data, the name: both names begin with the same station name ("Kipling Terminal Platform 3",
 *    "Kipling Terminal Platform 12"). A street stop named after a nearby station ("Bay St at Bloor St West - Bay
 *    Station") doesn't count, since the station name isn't where its name starts. Two places with one name miles apart are two
 *    stations (CIV-7849: Pace's "Oakton Station" twice, 6.8 km apart): each stop has to be near the next (SAME_NAME_STATION_LINK_M).
 */
import { metresBetween } from './geoDistance';
import { effectiveMode, type EffectiveModeInput } from './modes';
import { SAME_NAME_STATION_LINK_M } from './rules/limits';
import { RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE } from './rules/modes';
import { isHourInPeriod, PERIOD_KEYS } from './rules/periods';
import type { PeriodKey } from './config';

export interface StationStop {
  stopId: string;
  stopName?: string | null;
  parentStation?: string | null;
  parentStationName?: string | null;
  /** This stop's parent is a station whatever its name looks like, and its platforms read together (isKnownStation, lineLeavesFromTwoPlatforms). */
  knownStation?: boolean;
  /** Where it is. */
  lat: number;
  lon: number;
}

// The words that make a name a station's: "Kennedy Station", "Kipling Terminal", "Bingham Loop", "Ajax GO",
// "Salesforce Transit Center", "Sunset TC".
const STATION_WORD = /\b(?:station|stn|terminal|loop|transit cent(?:er|re)|tc|go)\b/i;
// Anything before the station word that makes it a street stop near a station, not the station itself.
const STREET_BEFORE = /\s(?:at|@|&|and|of|near|opp)\s|\/|\s-\s/i;
// A road word right after the station word: the station names a street ("Erindale Station Rd", "Station Ave").
const ROAD_AFTER = /^\s+(?:rd|road|ave?|avenue|st|street|dr|drive|blvd|boulevard|ln|lane|way|pky|pkwy|parkway|cres|crescent|ct|court|pl|place|sq|square|cir|circle|hwy|highway|trl|trail)\b/i;

/** The station a stop name starts with ("kipling terminal"), or null for a street stop or a name with no station word. */
export function stationNameOf(name: string | null | undefined): string | null {
  const n = (name ?? '').trim().replace(/\s+/g, ' ');
  const m = STATION_WORD.exec(n);
  if (!m) return null;
  const head = n.slice(0, m.index + m[0].length);
  if (STREET_BEFORE.test(head) || !head.slice(0, m.index).trim() || ROAD_AFTER.test(n.slice(head.length))) return null;
  return head.toLowerCase();
}

// A street-corner name: "Mavis Rd At Courtneypark Dr", "Penn St. & 2nd St.", "HWY 7 / KIPLING".
const STREET_CORNER = /\s(?:at|@|&|and|of|near|opp)\s|\//i;

// "Cathcart Park & Ride", "Ash Way Park and Ride", "Eastgate Park-n-Ride", "Sterling P&R", "24th St/Baseline PNR".
const PARK_AND_RIDE = /\bpark(?:\s*(?:&|and|\+)\s*|[\s-]*'?n'?[\s-]*|[\s-]+)ride\b|\bp(?:\s*&\s*|n)r\b/i;

function stationParent(stop: Omit<StationStop, 'lat' | 'lon'>): string | null {
  if (!stop.parentStation) return null;
  return stop.knownStation || STATION_WORD.test(stop.parentStationName ?? '') || !STREET_CORNER.test(stop.stopName ?? '') ? stop.parentStation : null;
}

/** The modes whose stops make a parent station a train station: subway, train, monorail, light rail and streetcar. */
const TRAIN_MODES: ReadonlySet<number> = new Set([...RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE.TRAM]);

type MapProps = EffectiveModeInput & Omit<StationStop, 'lat' | 'lon'> & {
  routeId?: string; routeIds?: unknown; day?: string; directionId?: number | string | null; headsign?: string | null; arriveOnlyStops?: string[];
  stopHeadways?: Record<string, unknown>; stopOwnDepartures?: Record<string, Partial<Record<PeriodKey, number>>>; stopLoneDepartures?: Record<string, number[]>;
};

/** An agency's stops in one parent station, and its routes' rows, from its features on the map. */
function stationFeatures(features: readonly GeoJSON.Feature[], slug: string, parent: string): { stops: MapProps[]; rows: MapProps[] } {
  const own = features.map(f => (f.properties ?? {}) as MapProps).filter(p => p.agencySlug === slug);
  return { stops: own.filter(p => p.stopId != null && p.parentStation === parent), rows: own.filter(p => p.stopId == null && !!p.routeId) };
}

/**
 * CIV-7668: whether a parent station is a station whatever its name looks like: a train stops at one of its stops, or it is a
 * park-and-ride by its own name or by every stop's. An ordinary street stop in the parent keeps a park-and-ride known only by its
 * stops' names apart (RTD Denver "Alameda / Havana").
 */
export function isKnownStation(features: readonly GeoJSON.Feature[], slug: string, parent: string): boolean {
  const { stops, rows } = stationFeatures(features, slug, parent);
  if (stops.length === 0) return false;
  const routes = new Set(stops.flatMap(s => (Array.isArray(s.routeIds) ? s.routeIds as string[] : [])));
  const says = (name: string | null | undefined) => PARK_AND_RIDE.test(name ?? '');
  return rows.some(p => routes.has(p.routeId!) && TRAIN_MODES.has(effectiveMode(p)))
    || stops.some(s => says(s.parentStationName)) || stops.every(s => says(s.stopName));
}

/**
 * CIV-7668 (Strategy, 2026-12-26): whether a line leaves from two of a station's platforms to the same place in the same part of the
 * day, on any day. A card reads one platform for each line, so joined it would miss the other's trips (Valley Metro A at Gilbert
 * Rd/Main St: 6 of 12); such a station stays apart until CIV-7277. A row with no counts leaves from every platform it stops at.
 */
export function lineLeavesFromTwoPlatforms(features: readonly GeoJSON.Feature[], slug: string, parent: string): boolean {
  const { stops, rows } = stationFeatures(features, slug, parent);
  const ids = [...new Set(stops.map(s => s.stopId))];
  const platformOf = new Map<string, string>();
  for (const p of rows) {
    for (const id of ids) {
      if (p.arriveOnlyStops?.includes(id)) continue;
      const own = p.stopOwnDepartures?.[id], lone = p.stopLoneDepartures?.[id] ?? [];
      for (const period of PERIOD_KEYS) {
        const leaves = p.stopOwnDepartures == null ? p.stopHeadways?.[id] != null
          : (own?.[period] ?? 0) > 0 || lone.some(m => isHourInPeriod(Math.floor(m / 60), period));
        if (!leaves) continue;
        const line = [p.routeId, p.day, p.directionId ?? 0, p.headsign ?? '', period].join('|');
        const seen = platformOf.get(line);
        if (seen != null && seen !== id) return true;
        platformOf.set(line, id);
      }
    }
  }
  return false;
}

/** The ids of `siblings` (the clicked stop's own agency) that are the clicked stop's station, the clicked stop included. */
export function sameStationStopIds(clicked: StationStop, siblings: readonly StationStop[]): Set<string> {
  const ids = new Set([clicked.stopId]);
  const parent = stationParent(clicked);
  const name = stationNameOf(clicked.stopName);
  const named: StationStop[] = [], reached = [clicked];
  for (const s of siblings) {
    if (s.stopId === clicked.stopId) continue;
    const sParent = stationParent(s), sameName = name != null && stationNameOf(s.stopName) === name;
    // Both have parent data: the parent decides, at any distance. Otherwise the station name does, for stops near enough.
    if (parent && sParent) {
      if (parent !== sParent) continue;
      ids.add(s.stopId);
      if (sameName) reached.push(s);
    } else if (sameName && (s.parentStation === clicked.stopId || clicked.parentStation === s.stopId)) {
      // The agency's own station and one of its platforms.
      ids.add(s.stopId);
      reached.push(s);
    } else if (sameName) named.push(s);
  }
  // CIV-7849: outward from the clicked stop, each stop of the name near one already in the station.
  for (let i = 0; i < reached.length; i++) {
    for (const s of named) {
      if (ids.has(s.stopId) || metresBetween(reached[i], s) > SAME_NAME_STATION_LINK_M) continue;
      ids.add(s.stopId);
      reached.push(s);
    }
  }
  return ids;
}

/**
 * CIV-7449: whether an agency's file puts another stop in a station of one of these stops (`read`, those of a card), from its features on the map.
 * A parent that is only a street corner is no station: the stop across the road is another stop.
 */
export function readsPartOfStation(features: readonly GeoJSON.Feature[], slug: string, read: ReadonlyArray<Omit<StationStop, 'lat' | 'lon'>>): boolean {
  const ids = new Set(read.map(s => s.stopId));
  return [...new Set(read.map(s => s.parentStation))].some(parent => {
    if (!parent || stationFeatures(features, slug, parent).stops.every(s => ids.has(s.stopId))) return false;
    return read.some(s => s.parentStation === parent && stationParent(s) !== null) || isKnownStation(features, slug, parent);
  });
}

type StationStopWithRoutes = StationStop & { routeIds?: readonly string[] | null };

/**
 * The stop card's sibling stops and routes (CIV-1305): the hub's, with the clicked agency's narrowed to the clicked
 * stop's station. Other agencies keep the hub's grouping (GO and UP at TTC Union), since station ids don't cross feeds.
 */
export function stopCardSiblings(
  slug: string,
  clicked: StationStopWithRoutes,
  ownSiblings: readonly StationStopWithRoutes[],
  siblingIdsByAgency: Record<string, Set<string>>,
  routesByAgency: Record<string, Set<string>>,
): { siblingIdsByAgency: Record<string, Set<string>>; routesByAgency: Record<string, Set<string>> } {
  const station = sameStationStopIds(clicked, ownSiblings);
  const stops = [clicked, ...ownSiblings.filter(s => s.stopId !== clicked.stopId && station.has(s.stopId))];
  return {
    siblingIdsByAgency: { ...siblingIdsByAgency, [slug]: station },
    routesByAgency: { ...routesByAgency, [slug]: new Set(stops.flatMap(s => [...(s.routeIds ?? [])])) },
  };
}
