// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): phase 1 flags such a trip (RawRouteDepartures.lone) and serviceWeek splits it off before any route
// figure is computed. This reads its stop_times and gives each stop's departures to the route row of the same route, direction
// and day (the row with the same headsign where rows split by headsign), as the sparse stopLoneDepartures.
// CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves, never in the route's own
// figure"): the same per-row map goes to computeRowStopValues, which adds these departures to the row's published per-stop
// figures only (rowStopValues.ts). Nothing a route figure, grade, colour or trip count reads changes.
import { DAY_TO_TYPE, WEEKDAYS, type DayName, type RawRouteDepartures } from '../types/gtfs.js';
import { KEEPS_EVERY_WEEKDAY, oneDayDepartures, periodOf, type LoneDeparture } from './loneTripDays.js';
import { t2m } from './transit-utils.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';

type StopTimeRow = { stop_id: string; stop_sequence: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string };
type Slot = { shortName: string; dirId: string; day: string };
/** The part of a trip's stop group (StopTripGroup) read here: `inGroup`, whether it runs on its direction's own weekday. */
type TripGroup = { shortName: string; dirId: string; dayType: string; inGroup: boolean; displayHeadsign?: string | null };

/** The stop times a rider can board at, in order, as minutes: not a trip's last stop, not a drop-off-only one (pickup_type 1). */
function boardings(stopTimes: readonly StopTimeRow[] | undefined): { stopId: string; mins: number }[] {
  const ordered = [...(stopTimes ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
  return ordered.slice(0, -1).flatMap(st => {
    const mins = st.pickup_type === '1' ? null : t2m(st.departure_time || st.arrival_time || '');
    return mins === null ? [] : [{ stopId: st.stop_id, mins }];
  });
}

type Feature = { properties: Record<string, unknown> };

/** Each row's lone departures by stop (minutes of day, ascending); rows with none are absent. */
export function loneStopDepartures<F extends Feature>(
  slots: Iterable<[F, Slot]>,
  loneGroups: readonly RawRouteDepartures[],
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
  noDirectionIdRouteIds: ReadonlySet<string> = new Set(),
  tripGroupByTripId: ReadonlyMap<string, readonly TripGroup[]> = new Map(),
  agencySlug?: string,
): Map<F, Record<string, number[]>> {
  const out = new Map<F, Record<string, number[]>>();
  if (loneGroups.length === 0) return out;
  // CIV-7059: each lone departure of a Weekday row with the days it runs, read down to one day's below.
  const weekday = new Map<F, { slot: Slot; byStop: Map<string, LoneDeparture[]> }>();
  const onRowDay = (tripId: string): boolean => {
    const own = tripGroupByTripId.get(tripId)?.find(g => g.dayType === 'Weekday');
    return own?.inGroup ?? true;
  };
  const rows = [...slots];
  // One entry per distinct trip: a lone group repeats on each weekday it runs, with the same trip.
  const tripsByGroup = new Map<string, { route: string; dir: string; dayType: string; headsign?: string; tripIds: Map<string, Set<number>> }>();
  for (const g of loneGroups) {
    const dayType = DAY_TO_TYPE[g.day];
    const key = `${g.route}::${g.dir}::${dayType}::${g.headsign ?? ''}`;
    const entry = tripsByGroup.get(key) ?? { route: g.route, dir: g.dir, dayType, headsign: g.headsign, tripIds: new Map<string, Set<number>>() };
    for (const id of g.loneTripIds ?? []) entry.tripIds.set(id, (entry.tripIds.get(id) ?? new Set<number>()).add(WEEKDAYS.indexOf(g.day as DayName)));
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
    const found = candidates.find(rawMatch) ?? candidates.find(displayMatch) ?? otherDirections.find(rawMatch) ?? otherDirections.find(displayMatch) ?? candidates[0];
    if (!found) continue;
    const [target, slot] = found;
    const byStop = out.get(target) ?? {};
    for (const [tripId, weekdays] of tripIds) {
      for (const { stopId, mins } of boardings(stopTimesByTripId.get(tripId))) {
        const list = (byStop[stopId] ??= []);
        if (!list.includes(mins)) list.push(mins);
        if (dayType !== 'Weekday') continue;
        const days = weekday.get(target) ?? weekday.set(target, { slot, byStop: new Map() }).get(target)!;
        days.byStop.set(stopId, [...(days.byStop.get(stopId) ?? []), { mins, onRowDay: onRowDay(tripId), weekdays }]);
      }
    }
    for (const list of Object.values(byStop)) list.sort((a, b) => a - b);
    if (Object.keys(byStop).length > 0) out.set(target, byStop);
  }
  const offDay = [...weekday].filter(([, { byStop }]) => [...byStop.values()].some(list => list.some(d => !d.onRowDay)));
  if (offDay.length === 0) return out;
  const usualAt = usualBoardings(new Set(offDay.map(([, { slot }]) => `${slot.shortName}::${slot.dirId}`)), tripGroupByTripId, stopTimesByTripId);
  // Usual trips stand in only once the row pass has run: before it the rows' own figures are built, which hold those trips already.
  // A row of one-off trips alone never gets a stop list (BC Ferries' Long Harbour), so the row pass is read off any row.
  const rowPassRun = rows.some(([f]) => Array.isArray(f.properties.stopOrder));
  for (const [feature, { slot, byStop }] of offDay) {
    const usual = usualAt.get(`${slot.shortName}::${slot.dirId}::${feature.properties.headsign ?? ''}`);
    const lone = out.get(feature)!;
    const own = feature.properties.stopOwnDepartures as Record<string, unknown> | undefined;
    // They stand in where this row's own count holds them, or where no row of the destination lists the stop. At a stop only another row of the
    // same destination counts, they are that row's to say.
    const sameDestination = rows.filter(([f, s]) => f.properties.routeId === feature.properties.routeId && s.dirId === slot.dirId && s.day === slot.day && f.properties.headsign === feature.properties.headsign);
    const listed = new Set(sameDestination.flatMap(([f]) => (f.properties.stopOrder as string[] | undefined) ?? []));
    for (const [stopId, list] of byStop) {
      if (KEEPS_EVERY_WEEKDAY.has(`${agencySlug}::${feature.properties.routeId}::${slot.dirId}::${stopId}`)) continue;
      const usualHere = usual?.get(stopId) ?? [];
      const count = own?.[stopId] as Record<string, number> | undefined;
      const standIn = rowPassRun && (count != null || !listed.has(stopId));
      // Only as many as the row's own count holds: CTA 119's 12:49 AM ends at Ashland, so it isn't one of the row's 5 to 119th Street.
      const inCount = count == null ? usualHere : usualHere.filter(mins => usualHere.filter(m => periodOf(m) === periodOf(mins)).length <= (count[periodOf(mins)] ?? 0));
      const oneDay = oneDayDepartures(list, usualHere, standIn ? inCount : []);
      if (standIn) markInOwn(feature, stopId, oneDay.filter(mins => inCount.includes(mins)));
      if (oneDay.length > 0) lone[stopId] = oneDay; else delete lone[stopId];
    }
    if (Object.keys(lone).length === 0) out.delete(feature);
  }
  return out;
}

/** Usual trips listed with the one-off ones are in the stop's own count already, so the card must not add them to it (stopLoneInOwn, CIV-7055). */
function markInOwn(feature: Feature, stopId: string, mins: readonly number[]): void {
  const own = feature.properties.stopOwnDepartures as Record<string, unknown> | undefined;
  if (mins.length === 0 || !own?.[stopId]) return;
  const held = (feature.properties.stopLoneInOwn as Record<string, number[]> | undefined) ?? {};
  feature.properties.stopLoneInOwn = { ...held, [stopId]: [...new Set([...(held[stopId] ?? []), ...mins])].sort((a, b) => a - b) };
}

/** The boardings by stop of every trip on its direction's own weekday, for the directions given, by the destination rows are named by. */
function usualBoardings(
  directions: ReadonlySet<string>,
  tripGroupByTripId: ReadonlyMap<string, readonly TripGroup[]>,
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
): Map<string, Map<string, number[]>> {
  const out = new Map<string, Map<string, number[]>>();
  for (const [tripId, groups] of tripGroupByTripId) {
    for (const g of groups) {
      if (g.dayType !== 'Weekday' || !g.inGroup || !directions.has(`${g.shortName}::${g.dirId}`)) continue;
      const key = `${g.shortName}::${g.dirId}::${g.displayHeadsign ?? ''}`;
      const byStop = out.get(key) ?? out.set(key, new Map()).get(key)!;
      for (const { stopId, mins } of boardings(stopTimesByTripId.get(tripId))) byStop.set(stopId, [...(byStop.get(stopId) ?? []), mins]);
    }
  }
  return out;
}

/** Writes each row's map as RouteProperties.stopLoneDepartures (what the lone-only stop row and the first/last trip read). */
export function applyLoneTripStops<F extends Feature>(
  slots: Iterable<[F, Slot]>,
  loneGroups: readonly RawRouteDepartures[],
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>,
  noDirectionIdRouteIds?: ReadonlySet<string>,
  tripGroupByTripId?: ReadonlyMap<string, readonly TripGroup[]>,
  agencySlug?: string,
): void {
  for (const [feature, byStop] of loneStopDepartures(slots, loneGroups, stopTimesByTripId, noDirectionIdRouteIds, tripGroupByTripId, agencySlug)) feature.properties.stopLoneDepartures = byStop;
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
