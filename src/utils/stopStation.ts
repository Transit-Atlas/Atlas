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
 *    ("Dublin / Pleasanton"), or where the name of the parent, or of every stop in it, says park-and-ride ("Cathcart Park & Ride").
 * 2. With no parent data, the name: both names begin with the same station name ("Kipling Terminal Platform 3",
 *    "Kipling Terminal Platform 12"). A street stop named after a nearby station ("Bay St at Bloor St West - Bay
 *    Station") doesn't count, since the station name isn't where its name starts.
 */
import { effectiveMode, type EffectiveModeInput } from '../../shared/modes';
import { RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE } from '../../shared/rules/modes';

export interface StationStop {
  stopId: string;
  stopName?: string | null;
  parentStation?: string | null;
  parentStationName?: string | null;
  /** This stop's parent is a station whatever its name looks like (knownStations). */
  knownStation?: boolean;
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

function stationParent(stop: StationStop): string | null {
  if (!stop.parentStation) return null;
  return stop.knownStation || STATION_WORD.test(stop.parentStationName ?? '') || !STREET_CORNER.test(stop.stopName ?? '') ? stop.parentStation : null;
}

/** The modes whose stops make a parent station a train station: subway, train, monorail, light rail and streetcar. */
const TRAIN_MODES: ReadonlySet<number> = new Set([...RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE.TRAM]);

/**
 * CIV-7668: an agency's parent stations that are stations whatever their names look like, from its features on the map: a train
 * stops at one stop or more, or it is a park-and-ride by the parent's name or by every stop's. An ordinary street stop in the
 * parent keeps a park-and-ride known only by its stops' names apart (RTD Denver "Alameda / Havana").
 */
export function knownStations(features: readonly GeoJSON.Feature[], slug: string): Set<string> {
  const trains = new Set<string>();
  const stopsByParent = new Map<string, (StationStop & { routeIds?: unknown })[]>();
  for (const f of features) {
    const p = (f.properties ?? {}) as EffectiveModeInput & StationStop & { routeId?: string; routeIds?: unknown };
    if (p.agencySlug !== slug) continue;
    if (p.stopId == null) {
      if (p.routeId && TRAIN_MODES.has(effectiveMode(p))) trains.add(p.routeId);
    } else if (p.parentStation) {
      const stops = stopsByParent.get(p.parentStation);
      if (stops) stops.push(p); else stopsByParent.set(p.parentStation, [p]);
    }
  }
  const says = (name: string | null | undefined) => PARK_AND_RIDE.test(name ?? '');
  return new Set([...stopsByParent].filter(([, stops]) => stops.some(s => Array.isArray(s.routeIds) && s.routeIds.some(id => trains.has(id)))
    || stops.some(s => says(s.parentStationName)) || stops.every(s => says(s.stopName))).map(([parent]) => parent));
}

/** The ids of `siblings` (the clicked stop's own agency) that are the clicked stop's station, the clicked stop included. */
export function sameStationStopIds(clicked: StationStop, siblings: readonly StationStop[]): Set<string> {
  const ids = new Set([clicked.stopId]);
  const parent = stationParent(clicked);
  const name = stationNameOf(clicked.stopName);
  for (const s of siblings) {
    if (s.stopId === clicked.stopId) continue;
    const sParent = stationParent(s);
    // Both have parent data: the parent decides. Otherwise the station name does.
    const same = parent && sParent ? parent === sParent : name != null && stationNameOf(s.stopName) === name;
    if (same) ids.add(s.stopId);
  }
  return ids;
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
