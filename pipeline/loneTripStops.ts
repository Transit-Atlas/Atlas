// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): phase 1 flags such a trip (RawRouteDepartures.lone) and serviceWeek splits it off before any route
// figure is computed. This reads its stop_times and gives each stop's departures to the route row of the same route, direction
// and day (the row with the same headsign where rows split by headsign), as the sparse stopLoneDepartures.
// CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves, never in the route's own
// figure"): the same per-row map goes to computeRowStopValues, which adds these departures to the row's published per-stop
// figures only (rowStopValues.ts). Nothing a route figure, grade, colour or trip count reads changes.
import { DAY_TO_TYPE, type RawRouteDepartures } from '../types/gtfs.js';
import { t2m } from './transit-utils.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';

type StopTimeRow = { stop_id: string; stop_sequence: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string };
type Slot = { shortName: string; dirId: string; day: string };

type Feature = { properties: Record<string, unknown> };

/** Each row's lone departures by stop (minutes of day, ascending); rows with none are absent. */
export function loneStopDepartures<F extends Feature>(
  slots: Iterable<[F, Slot]>,
  loneGroups: readonly RawRouteDepartures[],
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
  noDirectionIdRouteIds: ReadonlySet<string> = new Set(),
): Map<F, Record<string, number[]>> {
  const out = new Map<F, Record<string, number[]>>();
  if (loneGroups.length === 0) return out;
  const rows = [...slots];
  // One entry per distinct trip: a lone group repeats on each weekday it runs, with the same trip.
  const tripsByGroup = new Map<string, { route: string; dir: string; dayType: string; headsign?: string; tripIds: Set<string> }>();
  for (const g of loneGroups) {
    const dayType = DAY_TO_TYPE[g.day];
    const key = `${g.route}::${g.dir}::${dayType}::${g.headsign ?? ''}`;
    const entry = tripsByGroup.get(key) ?? { route: g.route, dir: g.dir, dayType, headsign: g.headsign, tripIds: new Set<string>() };
    for (const id of g.loneTripIds ?? []) entry.tripIds.add(id);
    tripsByGroup.set(key, entry);
  }
  for (const { route, dir, dayType, headsign, tripIds } of tripsByGroup.values()) {
    const candidates = rows.filter(([feature, slot]) => feature.properties.routeId === route && slot.dirId === dir && slot.day === dayType);
    // CIV-5483: where the feed has no direction_id, directions are inferred and a lone trip can land in the other one from its
    // destination's row (Kingston 2's 04:42 to the Bus Terminal is direction 0, the Bus Terminal row direction 1). Its headsign
    // names the destination, so the route's other directions that day are searched before the first row. Only there: where the
    // feed gives direction_id, the trip's direction is the agency's, and a headsign naming the origin or a via point would pull
    // it into the opposite row (NJT 400's Saturday 07:02 to Sicklerville, "400 PHILADELPHIA GP OUTLETS"; BARTA 14's 04:51).
    const otherDirections = noDirectionIdRouteIds.has(route)
      ? rows.filter(([feature, slot]) => feature.properties.routeId === route && slot.dirId !== dir && slot.day === dayType)
      : [];
    // CIV-5483 (#1414): rows carry the display headsign (resolveDisplayHeadsign, as featureDedupe names them) and a lone group
    // the feed's raw one, so the raw one alone missed: Kingston 2's 04:42 "B - Bus Terminal" trip fell to the first row, Division
    // Street, and the stop card and stop_frequency filed it there while Bus Terminal had no row. The first row stays only for a
    // headsign no row carries, raw or display.
    const rawMatch = ([feature]: [F, Slot]) => headsign != null && feature.properties.headsign === headsign;
    const displayMatch = ([feature, slot]: [F, Slot]) => {
      if (headsign == null) return false;
      const longName = (feature.properties.routeLongName ?? feature.properties.longName ?? null) as string | null;
      return feature.properties.headsign === resolveDisplayHeadsign(headsign, slot.shortName, longName);
    };
    const target = (candidates.find(rawMatch) ?? candidates.find(displayMatch) ?? otherDirections.find(rawMatch) ?? otherDirections.find(displayMatch) ?? candidates[0])?.[0];
    if (!target) continue;
    const byStop = out.get(target) ?? {};
    for (const tripId of tripIds) {
      const stopTimes = [...(stopTimesByTripId.get(tripId) ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
      // The last stop has no departure to board, and a drop-off-only stop time (pickup_type 1) is not one a rider can take.
      stopTimes.slice(0, -1).forEach(st => {
        if (st.pickup_type === '1') return;
        const mins = t2m(st.departure_time || st.arrival_time || '');
        if (mins === null) return;
        const list = (byStop[st.stop_id] ??= []);
        if (!list.includes(mins)) list.push(mins);
      });
    }
    for (const list of Object.values(byStop)) list.sort((a, b) => a - b);
    if (Object.keys(byStop).length > 0) out.set(target, byStop);
  }
  return out;
}

/**
 * CIV-7656: the lone departures a row's own times are checked against (loneInOwnTimes): those of every row of its route, direction,
 * day and destination, as the stop card adds them together (stopRoutes' loneKey). A lone trip sits on one row only, so where a route
 * has two rows to a destination the other's own count held it unmarked, and the card counted it twice (NJ Transit 34 to Newark South
 * Street at 40945, weekday 3-7 PM: "8 trips" where 7 leave).
 */
export function loneByDestination<F extends Feature>(loneByRow: ReadonlyMap<F, Record<string, number[]>>): (row: F) => Record<string, number[]> | undefined {
  const keyOf = ({ properties: p }: F) => JSON.stringify([p.routeId, p.directionId ?? 0, p.day, p.headsign ?? '']);
  const byKey = new Map<string, Record<string, number[]>>();
  for (const [row, byStop] of loneByRow) {
    const all = byKey.get(keyOf(row)) ?? {};
    for (const [stopId, mins] of Object.entries(byStop)) all[stopId] = [...new Set([...(all[stopId] ?? []), ...mins])].sort((a, b) => a - b);
    byKey.set(keyOf(row), all);
  }
  return row => byKey.get(keyOf(row));
}

/** Writes each row's map as RouteProperties.stopLoneDepartures (what the lone-only stop row and the first/last trip read). */
export function applyLoneTripStops<F extends Feature>(
  slots: Iterable<[F, Slot]>,
  loneGroups: readonly RawRouteDepartures[],
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
  noDirectionIdRouteIds?: ReadonlySet<string>,
): void {
  for (const [feature, byStop] of loneStopDepartures(slots, loneGroups, stopTimesByTripId, noDirectionIdRouteIds)) feature.properties.stopLoneDepartures = byStop;
}

/**
 * CIV-5720 (#1798): a stop no row of its route, direction and day lists (on no row's stopOrder) reads only that row's
 * stopLoneDepartures, so a trip that is neither lone nor on a published row's stop list went missing there: Centro Sy 86
 * toward Hub, weekday, at W Taft Rd & Henry Clay Blvd (1852) read 4 trips where the feed has 8. Two one-trip patterns merged
 * at a terminal (mergeTerminalBays) lost the dedupe to another 2-trip row, and that row has no stop list. At such a stop the
 * row's list takes every boarding the route's trips make there that day (the trips the stop's all-routes figure counts:
 * inGroup, as stopDepsByGroup), as loneStopDepartures reads them: not a trip's last stop, not a drop-off-only stop time.
 * Only where the slot has one row or one row already holds the stop's lone trips. A stop a row lists is never touched, so
 * a row's own figures and what it counts at its listed stops (CIV-4834) don't change; this only lists trips at stops
 * (CIV-4537: "it still shows ... at its stops").
 */
export function addOffListDepartures<F extends Feature>(
  slots: Iterable<[F, Slot]>,
  tripGroupByTripId: ReadonlyMap<string, readonly { shortName: string; dirId: string; dayType: string; inGroup: boolean }[]>,
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
  skipTripIds: ReadonlySet<string> = new Set(),
): void {
  const bySlot = new Map<string, F[]>();
  for (const [feature, slot] of slots) {
    const key = `${slot.shortName}::${slot.dirId}::${slot.day}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), feature]);
  }
  const listedBySlot = new Map([...bySlot].map(([k, rows]) => [k, new Set(rows.flatMap(f => (f.properties.stopOrder as string[] | undefined) ?? []))]));
  const depsBySlot = new Map<string, Map<string, Set<number>>>();
  for (const [tripId, groups] of tripGroupByTripId) {
    if (skipTripIds.has(tripId)) continue;
    for (const g of groups) {
      const key = `${g.shortName}::${g.dirId}::${g.dayType}`;
      const listed = listedBySlot.get(key);
      if (!g.inGroup || !listed) continue;
      const stopTimes = [...(stopTimesByTripId.get(tripId) ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
      stopTimes.slice(0, -1).forEach(st => {
        if (st.pickup_type === '1' || listed.has(st.stop_id)) return;
        const mins = t2m(st.departure_time || st.arrival_time || '');
        if (mins === null) return;
        const byStop = depsBySlot.get(key) ?? new Map<string, Set<number>>();
        depsBySlot.set(key, byStop);
        byStop.set(st.stop_id, (byStop.get(st.stop_id) ?? new Set()).add(mins));
      });
    }
  }
  for (const [key, byStopDeps] of depsBySlot) {
    const rows = bySlot.get(key)!;
    for (const [stopId, times] of byStopDeps) {
      const holders = rows.filter(f => ((f.properties.stopLoneDepartures as Record<string, number[]> | undefined)?.[stopId]?.length ?? 0) > 0);
      const target = holders.length === 1 ? holders[0] : holders.length === 0 && rows.length === 1 ? rows[0] : null;
      if (!target) continue;
      const byStop = (target.properties.stopLoneDepartures as Record<string, number[]> | undefined) ?? {};
      byStop[stopId] = [...new Set([...(byStop[stopId] ?? []), ...times])].sort((a, b) => a - b);
      target.properties.stopLoneDepartures = byStop;
    }
  }
}

/**
 * CIV-7834: a row can have its own count at a stop (stopOwnDepartures) and still no stopOrder. addOffListDepartures then adds the
 * trips it already counts to its lone ones, and the stop card added the two (Washington State Ferries, Clinton to Mukilteo,
 * 11 PM-2 AM: "4 trips" where 2 boats leave). At a stop no row of the route, direction and day lists, the lone departures at the
 * row's own times are marked as held (stopLoneInOwn), on every row to that destination, as the stop card adds those rows together
 * (stopRoutes' loneKey). A trip the row's count lacks stays unmarked and still adds (Montgomery 2, Saturday 3-7 PM: 3 leave, its own
 * count has 2). `ownTimes`: when the buses under the row's sign leave each stop, not the ones that only end there.
 */
export function markOffListCounted<F extends Feature>(slots: Iterable<[F, Slot]>, ownTimes: (row: F, slot: Slot) => ReadonlyMap<string, readonly number[]> | undefined): void {
  const rows = [...slots];
  const slotKey = (slot: Slot) => `${slot.shortName}::${slot.dirId}::${slot.day}`;
  const listed = new Set(rows.flatMap(([row, slot]) => ((row.properties.stopOrder as string[] | undefined) ?? []).map(stopId => `${slotKey(slot)}::${stopId}`)));
  const loneOf = loneByDestination(new Map(rows.map(([row]) => [row, (row.properties.stopLoneDepartures as Record<string, number[]> | undefined) ?? {}])));
  for (const [row, slot] of rows) {
    for (const stopId of Object.keys((row.properties.stopOwnDepartures as Record<string, unknown> | undefined) ?? {})) {
      const lone = loneOf(row)?.[stopId];
      if (!lone || listed.has(`${slotKey(slot)}::${stopId}`)) continue;
      const own = new Set(ownTimes(row, slot)?.get(stopId));
      const marks = (row.properties.stopLoneInOwn as Record<string, number[]> | undefined) ?? {};
      const held = lone.filter(mins => own.has(mins) || marks[stopId]?.includes(mins));
      if (held.length > 0) row.properties.stopLoneInOwn = { ...marks, [stopId]: held };
    }
  }
}
