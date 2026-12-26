// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): phase 1 flags such a trip (RawRouteDepartures.lone) and serviceWeek splits it off before any route
// figure is computed. This reads its stop_times and gives each stop's departures to the route row of the same route, direction
// and day (the row with the same headsign where rows split by headsign), as the sparse stopLoneDepartures.
// CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves, never in the route's own
// figure"): the same per-row map goes to computeRowStopValues, which adds these departures to the row's published per-stop
// figures only (rowStopValues.ts). Nothing a route figure, grade, colour or trip count reads changes.
import { DAY_TO_TYPE, WEEKDAYS, type DayName, type RawRouteDepartures } from '../types/gtfs.js';
import { oneDayDepartures, periodOf, usualWeekdayDepartures, withKeptWeekdays, type LoneDeparture } from './loneTripDays.js';
import { t2m } from './transit-utils.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';

type StopTimeRow = { stop_id: string; stop_sequence: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string };
type Slot = { shortName: string; dirId: string; day: string };
/** What a Weekday row's own counts at its stops (stopOwnDepartures) read: the weekday, and the minutes its trips call at each stop that day. */
export interface RowDay {
  weekday: DayName | undefined;
  calls: ReadonlyMap<string, readonly number[]> | undefined;
  arrivesOnly: (stopId: string, mins: number) => boolean;
  /** The same on the direction's weekday, where that is another day: what a stop no row of the direction lists reads. */
  offList?: RowDay;
  /** The destination's boardable minutes at these stops on each weekday (0-4): what a stop with no count of its own picks its usual weekday from. */
  byWeekday?: (stopIds: ReadonlySet<string>) => ReadonlyMap<string, readonly ReadonlySet<number>[]> | undefined;
}
export type RowDayOf<F> = (feature: F, slot: Slot) => RowDay;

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
  noDirectionIdRouteIds: ReadonlySet<string>,
  // Required, so a merge that drops it fails the type check instead of bringing the double count back (CIV-7059).
  rowDayOf: RowDayOf<F>,
  agencySlug: string | undefined,
): Map<F, Record<string, number[]>> {
  const out = new Map<F, Record<string, number[]>>();
  if (loneGroups.length === 0) return out;
  // CIV-7059: each lone departure of a Weekday row with the days it runs, read down to one day's below.
  const weekday = new Map<F, { slot: Slot; rowDay: RowDay; byStop: Map<string, Omit<LoneDeparture, 'onRowDay'>[]> }>();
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
        const days = weekday.get(target) ?? weekday.set(target, { slot, rowDay: rowDayOf(target, slot), byStop: new Map() }).get(target)!;
        days.byStop.set(stopId, [...(days.byStop.get(stopId) ?? []), { mins, weekdays }]);
      }
    }
    for (const list of Object.values(byStop)) list.sort((a, b) => a - b);
    if (Object.keys(byStop).length > 0) out.set(target, byStop);
  }
  // Usual trips stand in only once the row pass has run: before it the rows' own figures are built, which hold those trips already.
  // A row of one-off trips alone never gets a stop list (BC Ferries' Long Harbour), so the row pass is read off any row.
  const rowPassRun = rows.some(([f]) => Array.isArray(f.properties.stopOrder));
  for (const [feature, { slot, rowDay: ownDay, byStop }] of weekday) {
    const lone = out.get(feature)!;
    const own = feature.properties.stopOwnDepartures as Record<string, unknown> | undefined;
    // They stand in where this row's own count holds them, or where no row of the destination lists the stop. At a stop only another row of the
    // same destination counts, they are that row's to say.
    const sameDestination = rows.filter(([f, s]) => f.properties.routeId === feature.properties.routeId && s.dirId === slot.dirId && s.day === slot.day && f.properties.headsign === feature.properties.headsign);
    const listed = new Set(sameDestination.flatMap(([f]) => (f.properties.stopOrder as string[] | undefined) ?? []));
    // At a stop no row of the direction lists, addOffListDepartures adds the direction's trips of the direction's weekday. The one-off
    // trips are that day's too, or two days' trips would be counted as one's.
    const anyRowLists = rowPassRun
      ? new Set(rows.filter(([, s]) => s.shortName === slot.shortName && s.dirId === slot.dirId && s.day === slot.day).flatMap(([f]) => (f.properties.stopOrder as string[] | undefined) ?? [])) : null;
    // A direction with no weekday of its own keeps the one weekday with the most one-off trips, never every weekday's (Marin 625 at 40472:
    // 3:29 on three days and 3:46 on Fridays read 2 trips).
    const stops = [...byStop].map(([stopId, trips]) => {
      const rowDay = ownDay.offList && anyRowLists && !anyRowLists.has(stopId) ? ownDay.offList : ownDay, day = rowDay.weekday;
      return { stopId, rowDay, list: trips.map(d => ({ ...d, onRowDay: day !== undefined && d.weekdays.has(WEEKDAYS.indexOf(day)) })) };
    });
    // Where the destination has no count of its own at a stop another row lists, the list is the usual weekday's (Strategy 2026-12-26): the row's
    // day can be the one busy day, as a day with one trip counts as no service when it is picked (TransLink N19 to New West: one trip from
    // Monday to Thursday, two on Fridays). At a stop no row lists, addOffListDepartures adds the direction's day, so the list stays that day's.
    const uncounted = new Set(stops.map(({ stopId }) => stopId).filter(id => anyRowLists?.has(id) && own?.[id] == null && !listed.has(id)));
    const byWeekday = uncounted.size > 0 ? ownDay.byWeekday?.(uncounted) : undefined;
    if (!byWeekday && stops.every(({ list }) => list.every(d => d.onRowDay))) continue;
    for (const { stopId, rowDay, list } of stops) {
      if (byWeekday && uncounted.has(stopId)) {
        const usual = usualWeekdayDepartures(WEEKDAYS.map((_, i) => [...(byWeekday.get(stopId)?.[i] ?? []), ...list.filter(d => d.weekdays.has(i)).map(d => d.mins)]));
        lone[stopId] = [...withKeptWeekdays(agencySlug, slot.shortName, slot.dirId, stopId, list, usual)];
        continue;
      }
      // The very minutes the row's own count holds, less the buses that only arrive: CTA 119's 12:49 AM ends at Ashland. Each minute once, as
      // that count has them, or two usual trips in one minute would look like more than it holds and leave the stop with no line.
      const usualHere = [...new Set(rowDay.calls?.get(stopId))].filter(mins => !rowDay.arrivesOnly(stopId, mins));
      const count = own?.[stopId] as Record<string, number> | undefined;
      const standIn = rowPassRun && (count != null || !listed.has(stopId));
      const inCount = count == null ? usualHere : usualHere.filter(mins => usualHere.filter(m => periodOf(m) === periodOf(mins)).length <= (count[periodOf(mins)] ?? 0));
      const oneDay = withKeptWeekdays(agencySlug, slot.shortName, slot.dirId, stopId, list, oneDayDepartures(list, usualHere, standIn ? inCount : []));
      if (standIn) markInOwn(feature, stopId, oneDay.filter(mins => inCount.includes(mins)));
      if (oneDay.length > 0) lone[stopId] = [...oneDay]; else delete lone[stopId];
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

type StopLists = ReadonlyMap<string, ReadonlyMap<string, readonly number[]>>;
type TripGroup = { shortName: string; dirId: string; dayType: string; serviceId: string; headsign: string | null; inGroup: boolean; inHeadsign: boolean };

/**
 * Reads each Weekday row's day from what its own count at a stop reads: its destination's list and weekday, or its direction's for a row with
 * no destination. The direction's weekday can be another one: with a trip at 9:10 that day and 9:12 on the destination's, the stop
 * listed the 9:10 beside a count that held the 9:12.
 */
export function rowDayReader<F extends Feature>(ctx: {
  headsignOf: (feature: F) => string | null;
  representativeWeekday: { group: ReadonlyMap<string, DayName>; headsign: ReadonlyMap<string, DayName> };
  activeServiceIdsByCalendarDay: ReadonlyMap<string, ReadonlySet<string>>;
  frequencyTemplateTripIds: ReadonlySet<string>;
  stopDepsByGroup: StopLists;
  stopDepsByHeadsignGroup: StopLists;
  tripGroupByTripId: ReadonlyMap<string, readonly TripGroup[]>;
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>;
}): RowDayOf<F> {
  const { headsignOf, representativeWeekday, activeServiceIdsByCalendarDay, frequencyTemplateTripIds, stopDepsByGroup, stopDepsByHeadsignGroup, tripGroupByTripId, stopTimesByTripId } = ctx;
  let tripsByGroup: Map<string, [string, TripGroup][]> | undefined;
  const tripsOf = (group: string) => {
    if (!tripsByGroup) {
      tripsByGroup = new Map();
      for (const [tripId, groups] of tripGroupByTripId) {
        const own = groups.find(g => g.dayType === 'Weekday');
        if (!own) continue;
        const key = `${own.shortName}::${own.dirId}`, list = tripsByGroup.get(key);
        if (list) list.push([tripId, own]); else tripsByGroup.set(key, [[tripId, own]]);
      }
    }
    return tripsByGroup.get(group) ?? [];
  };
  // The minutes the row's trips are at each stop, true where one can be boarded: read only for a row with another weekday's one-off trip.
  const visitsOf = (group: string, headsign: string | null, directionDay = false) => {
    const byStop = new Map<string, Map<number, boolean>>();
    for (const [tripId, own] of tripsOf(group)) {
      if (headsign === null || directionDay ? !own.inGroup : !own.inHeadsign) continue;
      if (headsign !== null && own.headsign !== headsign) continue;
      const stopTimes = stopTimesByTripId.get(tripId);
      for (const st of stopTimes ?? []) {
        const mins = t2m(st.departure_time || st.arrival_time || '');
        if (mins === null) continue;
        const at = byStop.get(st.stop_id) ?? byStop.set(st.stop_id, new Map()).get(st.stop_id)!;
        if (!at.has(mins)) at.set(mins, false);
      }
      for (const { stopId, mins } of boardings(stopTimes)) byStop.get(stopId)!.set(mins, true);
    }
    return byStop;
  };
  /** A destination's boardable minutes on the direction's weekday, from its trips: its own list is another day's. */
  const directionDayOf = (group: string, headsign: string, weekday: DayName | undefined): RowDay => ({
    weekday,
    calls: new Map([...visitsOf(group, headsign, true)].map(([stopId, at]) => [stopId, [...at].flatMap(([mins, boards]) => (boards ? [mins] : [])).sort((a, b) => a - b)])),
    arrivesOnly: () => false,
  });
  /**
   * None for a row with no destination (the direction's other rows count its buses too), or where a trip stands for a frequency table: its
   * times are not in the trip's own.
   */
  const weekdaysOf = (group: string, headsign: string | null): RowDay['byWeekday'] => stopIds => {
    if (headsign === null) return undefined;
    const trips = tripsOf(group).filter(([, own]) => own.headsign === headsign);
    if (trips.some(([tripId]) => frequencyTemplateTripIds.has(tripId))) return undefined;
    const byStop = new Map([...stopIds].map(id => [id, WEEKDAYS.map(() => new Set<number>())]));
    for (const [tripId, { serviceId }] of trips) {
      const days = WEEKDAYS.flatMap((day, i) => (activeServiceIdsByCalendarDay.get(day)?.has(serviceId) ? [i] : []));
      for (const { stopId, mins } of boardings(stopTimesByTripId.get(tripId))) for (const i of days) byStop.get(stopId)?.[i].add(mins);
    }
    return byStop;
  };
  return (feature, slot) => {
    const group = `${slot.shortName}::${slot.dirId}`, headsign = headsignOf(feature);
    const own = headsign ? stopDepsByHeadsignGroup.get(`${group}::Weekday::${headsign}`) : undefined;
    let visits: ReturnType<typeof visitsOf> | undefined;
    const directionDay = representativeWeekday.group.get(group);
    const weekday = (own ? representativeWeekday.headsign.get(`${group}::${headsign}`) : undefined) ?? directionDay;
    return {
      weekday,
      byWeekday: weekdaysOf(group, headsign),
      ...(directionDay !== weekday ? { offList: directionDayOf(group, headsign!, directionDay) } : {}),
      calls: own ?? (headsign ? undefined : stopDepsByGroup.get(`${group}::Weekday`)),
      // A minute from a frequency table is in no trip's own times: it leaves where any of the row's trips can be boarded.
      arrivesOnly: (stopId, mins) => {
        const at = (visits ??= visitsOf(group, own ? headsign : null)).get(stopId);
        return at !== undefined && !(at.get(mins) ?? [...at.values()].some(Boolean));
      },
    };
  };
}

/** Writes each row's map as RouteProperties.stopLoneDepartures (what the lone-only stop row and the first/last trip read). */
export function applyLoneTripStops<F extends Feature>(...args: Parameters<typeof loneStopDepartures<F>>): void {
  for (const [feature, byStop] of loneStopDepartures<F>(...args)) feature.properties.stopLoneDepartures = byStop;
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
