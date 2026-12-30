/**
 * CIV-7449: the buses people can board on each route at each stop, by hour, for the stop card's lines with no figure (shared/leavingHours.ts).
 * Read from the trips of the published timetable, which the MCP's answers read too, so the card and the MCP count the same buses.
 */
import { DAY_BIT, VISIT_FIELDS } from '../shared/timetable.js';
import { DAY_TYPES, type DayType } from '../shared/dayTypes.js';
import { LEFT_OUT, MORNING, leavingHoursText, serviceHourOf, type LeavingHoursByStop } from '../shared/leavingHours.js';
import { MINUTES_PER_DAY, PERIOD_KEYS, PERIOD_MINUTES, TIME_PERIODS, periodKeyForHour, type PeriodKey } from '../shared/rules/periods.js';
import { NIGHT_AFTER, NIGHT_BEFORE } from '../shared/rules/days.js';
import { stopRoutePeriodBit } from '../shared/stopRoutePeriods.js';
import { secondCallTest } from './secondCalls.js';
import { hoursOfTwoMornings, keptAtStop, nightsJoined, timesAtStop, type DayTrip, type PlacedTrip, type ServiceDay, type TripList } from './serviceNight.js';
import { LIST_BIT, type ListedTrips } from './timetable.js';

/** The timetable's places are stations already. */
const NO_STATIONS: ReadonlyMap<string, string> = new Map();
const LISTS = Object.keys(LIST_BIT) as TripList[];
/** The day type whose bits say what leaves on a list's own date. */
const DAY_OF: Record<TripList, DayType> = { Weekday: 'Weekday', Saturday: 'Saturday', Sunday: 'Sunday', Monday: 'Weekday', Friday: 'Weekday' };
const startOf = (period: PeriodKey) => TIME_PERIODS.find(p => p.key === period)!.startHour;
const periodOf = (minute: number): PeriodKey | null => periodKeyForHour(serviceHourOf(minute));

/** Stop id -> route id -> the periods a bus leaves the stop in, on any date of the day type (buildStopRoutePeriodBits' leavingBits). */
export type LeavingBits = ReadonlyMap<string, ReadonlyMap<string, number>>;
/** One feed's trips (timetableWithNights). */
export interface FeedTrips { published: ListedTrips; nights: ListedTrips; feedDays: ReadonlySet<TripList>; incomplete?: ReadonlySet<TripList>; /** Each stop's and station's name. */ stopNames: ReadonlyMap<string, string> }
/**
 * CIV-7567: the overnight buses of each destination at each stop, on the day whose night they belong to, for a stop card's rows. `signOf`: the
 * row key a trip counts on. `at`: row key -> stop -> each of DAY_TYPES' departures; `listed`: whether that day's own list has any there, since
 * the timetable's one weekday can miss a destination's own; `onDay`: that list's own; `unknown`: where the next morning isn't read whole, so a zero proves nothing; `twoMornings`: an hour holds two mornings' buses (hoursOfTwoMornings). `stops`: every stop the timetable lists by itself.
 * `ends`: row key -> stop -> the last stop (id -> name) of each of its trips from there, day and night.
 */
export interface SignNights { signOf: (tripId: string) => string | undefined; at: Map<string, Map<string, SignNight[]>>; stops: Set<string>; ends: Map<string, Map<string, Map<string, string>>> }
export interface SignNight { minutes: Set<number>; /** Those buses' last stops. */ lasts: Set<string>; onDay: Set<number>; listed: boolean; unknown: boolean; twoMornings: boolean }
/** One trip of a set, by its place there. */
interface Run { set: ListedTrips; trip: number }

/** What a route's trips do at its stops: stop id -> run -> the minutes it leaves at, as its own list writes them. A stop it only sets down at has an entry with no minutes. */
type CallsByStop = Map<string, Map<Run, number[]>>;
/** Stop id -> the periods, as stopRoutePeriodBits, a trip leaves in again with no count of its own (LEFT_OUT). */
type LeftOutByStop = Map<string, number>;

/** Reads each run's calls that take someone somewhere. A later call counts by the one second-call rule (CIV-6721): a bus looping round a block is one trip. */
function callReader(set: ListedTrips, coords: ReadonlyMap<string, { lat: number; lon: number }>) {
  const { timetable, closedFrom } = set;
  const noPickup = new Set<string>();
  const pairs = timetable.noPickup ?? [];
  for (let i = 0; i + 1 < pairs.length; i += 2) noPickup.add(`${pairs[i]}|${pairs[i + 1]}`);
  const bayCalls = new Map<number, Map<string, number[]>>();
  for (const [stopId, calls] of Object.entries(timetable.childStops ?? {})) {
    for (let i = 0; i + 1 < calls.length; i += 2) {
      let bays = bayCalls.get(calls[i]);
      if (!bays) { bays = new Map(); bayCalls.set(calls[i], bays); }
      bays.set(stopId, [...(bays.get(stopId) ?? []), calls[i + 1]]);
    }
  }
  return (run: Run, into: CallsByStop, leftOut: LeftOutByStop) => {
    const { trip } = run, visits = timetable.trips[trip][3];
    const stopTimes = Array.from({ length: visits.length / VISIT_FIELDS }, (_, i) => ({ stop_id: timetable.places[visits[i * VISIT_FIELDS]] }));
    const atPlace = new Map<string, number[]>();
    const leaveOut = (stopId: string, minute: number) => {
      const period = periodOf(minute);
      if (period) for (const list of LISTS) if (set.lists[trip] & LIST_BIT[list]) leftOut.set(stopId, (leftOut.get(stopId) ?? 0) | stopRoutePeriodBit(DAY_OF[list], period));
    };
    let from = 0;
    const again: Array<[stopId: string, call: number]> = [];
    stopTimes.forEach(({ stop_id }, i) => {
      if (stopTimes[i - 1]?.stop_id !== stop_id) from = i;
      const calls = atPlace.get(stop_id) ?? [];
      // Two bays of one station in a row are one call, at the first where people can board.
      if (calls.some(call => call >= from && !noPickup.has(`${trip}|${call}`))) { again.push([stop_id, i]); return; }
      atPlace.set(stop_id, [...calls, i]);
    });
    // A bus running on only to a closed layover takes nobody anywhere: its trip ends at its last open stop (LA Metro 35 at Washington / Fairfax).
    let lastRun = (closedFrom.get(trip) ?? stopTimes.length) - 1;
    while (lastRun > 0 && stopTimes[lastRun - 1].stop_id === stopTimes[lastRun].stop_id) lastRun--;
    for (const [stopId, call] of again) if (call < lastRun && !noPickup.has(`${trip}|${call}`)) leaveOut(stopId, visits[call * VISIT_FIELDS + 1]);
    let countsAgain: ReturnType<typeof secondCallTest> | undefined;
    const add = (stopId: string, calls: readonly number[]) => {
      let byRun = into.get(stopId);
      if (!byRun) { byRun = new Map(); into.set(stopId, byRun); }
      const minutes: number[] = [];
      let seen: { first: number; periods: Set<PeriodKey | undefined> } | undefined;
      for (const call of calls) {
        if (noPickup.has(`${trip}|${call}`) || call >= lastRun) continue;
        const minute = visits[call * VISIT_FIELDS + 1], period = periodOf(minute) ?? undefined;
        if (seen && !(countsAgain ??= secondCallTest(stopTimes, NO_STATIONS, coords))(seen, call, period)) { leaveOut(stopId, minute); continue; }
        seen ??= { first: call, periods: new Set() };
        seen.periods.add(period);
        minutes.push(minute);
      }
      if (minutes.length) byRun.set(run, minutes);
    };
    for (const [place, calls] of atPlace) add(place, calls);
    for (const [bay, calls] of bayCalls.get(trip) ?? []) add(bay, calls.sort((a, b) => a - b));
  };
}

/** Where a run takes people: its last open stop, by name, as one terminal can have several stops. */
function lastStopOf({ set: { timetable, closedFrom }, trip }: Run): string {
  const visits = timetable.trips[trip][3], last = (closedFrom.get(trip) ?? visits.length / VISIT_FIELDS) - 1;
  return timetable.places[visits[Math.max(0, last) * VISIT_FIELDS]];
}
function endOfRun(run: Run, stopNames: ReadonlyMap<string, string>): string {
  const place = lastStopOf(run);
  return stopNames.get(place) || place;
}

/** A route's trips by direction, each on the day whose night or day it belongs to (serviceNight.ts). Trips of a direction alike in every stop and time are one bus (Strategy, 2026-12-25, CIV-7277). */
function daysByDirection(runs: readonly Run[], calls: CallsByStop, feedDays: ReadonlySet<TripList>, incomplete?: ReadonlySet<TripList>): { days: Array<Record<DayType, ServiceDay>>; runOf: Run[] } {
  const directions = new Map<number, Partial<Record<TripList, DayTrip[]>>>();
  const seen = new Set<string>();
  // The places are whole stations, so the bays a trip leaves from are part of what makes two alike.
  const stopsOf = new Map<Run, string[]>();
  for (const [stopId, byRun] of calls) for (const run of byRun.keys()) stopsOf.set(run, [...(stopsOf.get(run) ?? []), stopId]);
  runs.forEach((run, id) => {
    const { timetable, lists } = run.set, [, , , visits] = timetable.trips[run.trip], direction = timetable.tripDirections?.[run.trip] ?? 0;
    const places: string[] = [];
    for (let i = 0; i < visits.length; i += VISIT_FIELDS) places.push(timetable.places[visits[i]]);
    const path = places.join('\n'), left = (stopsOf.get(run) ?? []).sort().join('\n'), times = visits.filter((_, i) => i % VISIT_FIELDS !== 0).join();
    let byList = directions.get(direction);
    if (!byList) { byList = {}; directions.set(direction, byList); }
    for (const list of LISTS) {
      if (!(lists[run.trip] & LIST_BIT[list])) continue;
      const alike = `${direction}|${list}|${times}|${path}|${left}`;
      if (seen.has(alike)) continue;
      seen.add(alike);
      (byList[list] ??= []).push({ id: String(id), start: visits[1], path });
    }
  });
  return { days: [...directions.values()].map(trips => nightsJoined({ trips, feedDays, incomplete })), runOf: [...runs] };
}

/** A departure left out after midnight is missing from the days on both sides of that night too. */
const onEitherMorning = (bits: number): number => DAY_TYPES.reduce((all, day) => AFTER_MIDNIGHT.reduce((sum, period) =>
  [NIGHT_BEFORE[day], NIGHT_AFTER[day]].some(near => (bits & stopRoutePeriodBit(near, period)) !== 0) ? sum | stopRoutePeriodBit(day, period) : sum, all), bits);

/**
 * The lists beside a day's own that its two mornings are written on. Saturday's morning has the real Friday's night and Sunday's night the real Monday's
 * morning, or the typical weekday's where that day isn't read whole: MBTA 39 leaves stop 175 at 2:00 AM after a Friday, not after other weekdays.
 */
const besides = (day: DayType, whole: (list: TripList) => boolean): { before: TripList; after: TripList } => ({
  before: day === 'Saturday' && whole('Friday') ? 'Friday' : NIGHT_BEFORE[day], after: day === 'Sunday' && whole('Monday') ? 'Monday' : NIGHT_AFTER[day],
});
const AFTER_MIDNIGHT = TIME_PERIODS.filter(p => p.endHour * 60 > MINUTES_PER_DAY).map(p => p.key as PeriodKey);

/**
 * Which of a day's two mornings its hours at a stop are, in each period after midnight: `before`, its own early buses beside the night before's;
 * `after`, its night's beside the next morning's; both where the two are alike. Neither: a Saturday's hours can hold its own 5 AM buses beside its
 * night's 2 AM ones (MiWay 48 at 0057: 3, with 2 on Sunday morning). No card gives a number for those (Strategy, 2026-12-27).
 * No bus at all is neither morning's where both have some (CIV-7863): at Houston 800's stop 25054, Sunday's 3:39 AM buses are Saturday night's and
 * Monday's 3:42 ones start Monday, so Sunday's hours held none, and nothing said that 8 leave either morning.
 * `counted`: minutes on the day's clock. Trips alike in direction, stops and minute are one bus, as in the count.
 */
function morningsCounted(day: DayType, counted: readonly number[], byRun: ReadonlyMap<Run, readonly number[]>, whole: (list: TripList) => boolean): Array<{ period: PeriodKey; before: boolean; after: boolean }> {
  const hoursIn = (minutes: readonly number[], period: PeriodKey) => minutes.map(serviceHourOf).filter(hour => periodKeyForHour(hour) === period).sort().join();
  const busesOn = (list: TripList, keep: (minute: number) => boolean, shift: number) => [...byRun].flatMap(([run, minutes]) => {
    if (!(run.set.lists[run.trip] & LIST_BIT[list])) return [];
    const { timetable } = run.set, [, , , visits] = timetable.trips[run.trip];
    const path = `${timetable.tripDirections?.[run.trip] ?? 0}|${visits.filter((_, i) => i % VISIT_FIELDS === 0).join()}`;
    return minutes.filter(keep).map(minute => [`${path}|${minute + shift}`, minute + shift] as const);
  });
  const morning = (before: TripList, after: TripList) => [...new Map([
    ...busesOn(before, minute => minute >= MINUTES_PER_DAY, 0), ...busesOn(after, minute => minute < PERIOD_MINUTES.amPeak.start, MINUTES_PER_DAY),
    ...busesOn(day, minute => minute >= PERIOD_MINUTES.amPeak.start && minute < MINUTES_PER_DAY, 0),
  ]).values()];
  const lists = besides(day, whole), [before, after] = [morning(lists.before, day), morning(day, lists.after)];
  return AFTER_MIDNIGHT.map(period => { const own = hoursIn(counted, period); return { period, before: hoursIn(before, period) === own, after: hoursIn(after, period) === own }; });
}

const isOvernight = (minute: number) => periodOf(minute) === 'overnight';

/** Adds one route's overnight buses at one stop to each destination's (SignNights). A bus moves to the night before only where one to the same destination stands for it there, so none is lost. */
function addSignNights(
  { signOf, at, stops: listedStops, ends }: SignNights, stopId: string, byRun: ReadonlyMap<Run, number[]>, days: ReturnType<typeof daysByDirection>['days'], runOf: readonly Run[],
  minutesOf: (p: PlacedTrip) => number[], endOf: (p: PlacedTrip) => string, noMonday: boolean, stopNames: ReadonlyMap<string, string>,
): void {
  listedStops.add(stopId);
  const runsOf = new Map<string, Set<Run>>();
  for (const [run, minutes] of byRun) {
    const id = run.set.ids?.[run.trip], sign = id === undefined ? undefined : signOf(id);
    if (sign === undefined) continue;
    const goes = ends.get(sign) ?? ends.set(sign, new Map()).get(sign)!;
    (goes.get(stopId) ?? goes.set(stopId, new Map()).get(stopId)!).set(lastStopOf(run), endOfRun(run, stopNames));
    if (minutes.some(isOvernight)) (runsOf.get(sign) ?? runsOf.set(sign, new Set()).get(sign)!).add(run);
  }
  for (const [sign, runs] of runsOf) {
    const stops = at.get(sign) ?? at.set(sign, new Map()).get(sign)!;
    const nights = stops.get(stopId) ?? stops.set(stopId, DAY_TYPES.map(() => ({ minutes: new Set<number>(), lasts: new Set<string>(), onDay: new Set<number>(), listed: false, unknown: false, twoMornings: false }))).get(stopId)!;
    const ofSign = (p: PlacedTrip) => (runs.has(runOf[Number(p.id)]) ? minutesOf(p) : []), lasts = new Set([...runs].map(lastStopOf));
    DAY_TYPES.forEach((day, i) => {
      for (const direction of days) {
        const buses = [...timesAtStop(direction[day], ofSign), ...keptAtStop(direction, day, ofSign, endOf)].filter(isOvernight);
        for (const minute of buses) nights[i].minutes.add(minute % MINUTES_PER_DAY);
        if (buses.length > 0) for (const last of lasts) {
          const toLast = (p: PlacedTrip) => (lastStopOf(runOf[Number(p.id)]) === last ? ofSign(p) : []);
          if (lasts.size === 1 || [...timesAtStop(direction[day], toLast), ...keptAtStop(direction, day, toLast, endOf)].some(isOvernight)) nights[i].lasts.add(last);
        }
        if (hoursOfTwoMornings(day, buses).length > 0) nights[i].twoMornings = true;
      }
      for (const run of runs) {
        if (run.set.lists[run.trip] & DAY_BIT[day]) {
          nights[i].listed = true;
          for (const minute of byRun.get(run)!) if (isOvernight(minute)) nights[i].onDay.add(minute % MINUTES_PER_DAY);
        }
        if (noMonday && day === 'Sunday' && run.set.lists[run.trip] & DAY_BIT.Weekday) nights[i].unknown = true;
      }
    });
  }
}

/**
 * `leavingBits` covers every weekday, and never misses a bus. A period it has no bus in is a zero whatever the timetable lists; a period it
 * has one in and the timetable's one weekday doesn't (a Friday-only trip) is not known.
 * A stop it doesn't cover is not known all day, since nothing then shows that a zero is real. Every stop a route calls at gets an entry, so a
 * stop with none beside one that has some is a stop the route doesn't call at. `childToParent`: each stop's station. `coords`: where each
 * stop and station is, for the second-call rule.
 * `uncountedBits`: the periods a bus may leave a stop in that the timetable doesn't list: a time the feed leaves blank, or a frequencies.txt row read as one trip. Those, and a trip's later calls the second-call rule doesn't
 * count, are kept beside the hours (LEFT_OUT), so a card knows the count is short of the timetable. So are those that are neither morning's (morningsCounted).
 * A bus before 6 AM counts on the day whose night it belongs to (CIV-7522): SEPTA 108 leaves the airport at 3:24 AM on Monday's list, in Sunday's night.
 * Where the night before doesn't show it at the stop, it counts on its own day (keptAtStop), so no bus is lost; an hour that then holds two
 * mornings' buses is not known.
 */
export function leavingHoursByStop({ published, nights, feedDays, incomplete, stopNames }: FeedTrips, leavingBits: LeavingBits, childToParent: ReadonlyMap<string, string>, coords: ReadonlyMap<string, { lat: number; lon: number }>, uncountedBits: LeavingBits = new Map(), signNights?: SignNights): LeavingHoursByStop {
  const wholeDay = PERIOD_KEYS.map(startOf);
  const byRoute = new Map<string, Run[]>();
  const readers = new Map([published, nights].map(set => [set, callReader(set, coords)] as const));
  for (const set of [published, nights]) set.timetable.trips.forEach(([route], trip) => {
    const id = set.timetable.routes[route][0];
    (byRoute.get(id) ?? byRoute.set(id, []).get(id)!).push({ set, trip });
  });
  const out: LeavingHoursByStop = {};
  // Route number -> its stops' periods whose hours aren't the day's own morning's, and aren't the next one's.
  const notMorning = new Map<string, Array<{ routeId: string; stopId: string; before: number; after: number }>>();
  const numberOf = new Map([published, nights].flatMap(set => set.timetable.routes.map(([id, number]) => [id, String(number || id)] as const)));
  for (const [routeId, runs] of byRoute) {
    const calls: CallsByStop = new Map();
    const leftOut: LeftOutByStop = new Map();
    for (const run of runs) readers.get(run.set)!(run, calls, leftOut);
    const { days, runOf } = daysByDirection(runs, calls, feedDays, incomplete);
    for (const [stopId, byRun] of calls) {
      const bits = leavingBits.get(stopId)?.get(routeId);
      if (bits === undefined) { (out[routeId] ??= {})[stopId] = DAY_TYPES.map(() => leavingHoursText([], wholeDay)); continue; }
      const leaves = (list: TripList, minute: number) => { const period = periodOf(minute); return period !== null && (bits & stopRoutePeriodBit(DAY_OF[list], period)) !== 0; };
      const minutesOf = (p: PlacedTrip) => (byRun.get(runOf[Number(p.id)]) ?? []).filter(minute => leaves(p.from, minute));
      const endOf = (p: PlacedTrip) => endOfRun(runOf[Number(p.id)], stopNames);
      let mixed = 0, notBefore = 0, notAfter = 0;
      if (signNights) addSignNights(signNights, stopId, byRun, days, runOf, minutesOf, endOf, incomplete?.has('Monday') ?? false, stopNames);
      (out[routeId] ??= {})[stopId] = DAY_TYPES.map(day => {
        const own = [...byRun].flatMap(([run, minutes]) => (run.set.lists[run.trip] & DAY_BIT[day] ? minutes : []));
        const answered = new Set(own.map(periodOf));
        const unknown: number[] = PERIOD_KEYS.filter(period => (bits & stopRoutePeriodBit(day, period)) !== 0 && !answered.has(period)).map(startOf);
        // Where the real Friday or Monday isn't read whole, its buses in this day's early hours are not known. Any day's night buses still out
        // after 6 AM say which of Saturday's hours those are; a typical weekday's early buses say which of Sunday night's.
        const [noFriday, noMonday] = [day === 'Saturday' && incomplete?.has('Friday'), day === 'Sunday' && incomplete?.has('Monday')];
        if (noFriday || noMonday) for (const [run, minutes] of byRun) for (const minute of minutes) {
          const [runsOver, early] = [minute >= PERIOD_MINUTES.amPeak.start + MINUTES_PER_DAY, minute < PERIOD_MINUTES.amPeak.start && (run.set.lists[run.trip] & DAY_BIT.Weekday) !== 0];
          if (noFriday ? runsOver : early) unknown.push(serviceHourOf(minute));
        }
        const leaving: number[] = [];
        for (const direction of days) {
          const buses = [...timesAtStop(direction[day], minutesOf), ...keptAtStop(direction, day, minutesOf, endOf)];
          leaving.push(...buses);
          unknown.push(...hoursOfTwoMornings(day, buses).map(serviceHourOf));
        }
        for (const { period, before, after } of morningsCounted(day, leaving, byRun, list => feedDays.has(list) && !incomplete?.has(list))) {
          const bit = stopRoutePeriodBit(day, period);
          if (!before && !after) mixed |= bit;
          else if (!before) notBefore |= bit;
          else if (!after) notAfter |= bit;
        }
        return leavingHoursText(leaving, unknown);
      });
      const missed = onEitherMorning((leftOut.get(stopId) ?? 0) | (uncountedBits.get(stopId)?.get(routeId) ?? 0)) | mixed;
      if (missed) out[routeId][stopId][LEFT_OUT] = missed.toString(36);
      if (notBefore | notAfter) (notMorning.get(numberOf.get(routeId)!) ?? notMorning.set(numberOf.get(routeId)!, []).get(numberOf.get(routeId)!)!).push({ routeId, stopId, before: notBefore, after: notAfter });
    }
  }
  // CIV-7878: which morning each stop's hours are, only where stops of one route number differ, so a card never adds up two mornings.
  for (const stops of notMorning.values()) {
    const all = (side: 'before' | 'after') => stops.reduce((bits, stop) => bits | stop[side], 0), differ = all('before') & all('after');
    for (const { routeId, stopId, before, after } of stops) {
      if (!((before | after) & differ)) continue;
      const texts = out[routeId][stopId];
      texts[LEFT_OUT] ??= '0';
      texts[MORNING] = `${(before & differ).toString(36)}.${(after & differ).toString(36)}`;
    }
  }
  // The timetable holds one weekday, and lists a station's bays apart only where it calls at several. A station's only bay reads as its station;
  // any other stop a bus leaves from with no entry (a Friday-only stop) is not known then, never a zero.
  const bays = new Map<string, number>();
  for (const stopId of leavingBits.keys()) { const station = childToParent.get(stopId); if (station !== undefined) bays.set(station, (bays.get(station) ?? 0) + 1); }
  for (const [stopId, routes] of leavingBits) {
    const station = childToParent.get(stopId);
    for (const [routeId, bits] of routes) {
      if (out[routeId]?.[stopId]) continue;
      const atStation = station !== undefined && bays.get(station) === 1 ? out[routeId]?.[station] : undefined;
      (out[routeId] ??= {})[stopId] = atStation ?? DAY_TYPES.map(day => leavingHoursText([], PERIOD_KEYS.filter(period => (bits & stopRoutePeriodBit(day, period)) !== 0).map(startOf)));
    }
  }
  return out;
}
