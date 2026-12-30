/**
 * CIV-7449 (with CIV-7139 and CIV-7174): how many buses leave in each hour of a service day, as one short text, for a stop card's line
 * with no figure of its own (one text per route and stop) and a route card's hours note (one per route and direction).
 *
 * The first character is the first hour, then one character per hour gives the number of buses. '' is a real zero: the schedule was
 * read and none leave that day. Nothing saved means not known, and so does UNKNOWN in an hour; readers then keep their own words.
 * Buses on their last stop, or at a stop where nobody may board, are never counted: whoever writes the text leaves them out.
 */
import { totalDepartures } from './combinedService.js';
import { DAY_TYPES, NIGHT_AFTER, NIGHT_BEFORE, type DayType } from './dayTypes.js';
import { TIME_PERIODS, toGtfsHour, type PeriodKey } from './rules/periods.js';
import { noTripsInPeriod } from './stopRoutePeriods.js';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** The most buses an hour's character can say; it means this many or more, so it is never given as a number of trips. */
export const MOST_IN_AN_HOUR = DIGITS.length - 1;
/** An hour the schedule's representative day can't answer for: a bus leaves then on another weekday. */
const UNKNOWN = '?';

/** The hour of the service day a time (minutes after midnight) counts in, 6 to 29. The one place that says which day a night bus belongs to: 2:30 and 26:30 are both that day's 2 AM hour. */
export const serviceHourOf = (minutes: number): number => toGtfsHour(Math.floor(minutes / 60) % 24);

/** The text for the buses leaving at these times, with the hours that can't be answered for. */
export function leavingHoursText(minutes: Iterable<number>, unknownHours: Iterable<number> = []): string {
  const counts = new Map<number, number>();
  for (const minute of minutes) { const hour = serviceHourOf(minute); counts.set(hour, (counts.get(hour) ?? 0) + 1); }
  const unknown = new Set(unknownHours);
  const hours = [...counts.keys(), ...unknown];
  if (!hours.length) return '';
  const first = Math.min(...hours), last = Math.max(...hours);
  let text = DIGITS[first];
  for (let hour = first; hour <= last; hour++) text += unknown.has(hour) ? UNKNOWN : DIGITS[Math.min(counts.get(hour) ?? 0, MOST_IN_AN_HOUR)];
  return text;
}

/** The buses leaving in each hour of a part of the day ({} where none do), or null where that isn't known. `from`: read only that hour of the service day and later. */
export function leavingHoursIn(text: string | null | undefined, period: PeriodKey, from = 0): Record<number, number> | null {
  const part = TIME_PERIODS.find(p => p.key === period);
  if (typeof text !== 'string' || !part) return null;
  const out: Record<number, number> = {};
  const first = text === '' ? 0 : DIGITS.indexOf(text[0]);
  if (first < 0) return null;
  for (let i = 1; i < text.length; i++) {
    const hour = first + i - 1;
    if (hour < Math.max(part.startHour, from) || hour >= part.endHour) continue;
    const buses = DIGITS.indexOf(text[i]);
    if (buses < 0 || buses === MOST_IN_AN_HOUR) return null;
    if (buses > 0) out[hour] = buses;
  }
  return out;
}

/**
 * Route id -> stop id -> the day's text for each of DAY_TYPES. A station's own entry counts each bus once, whichever of its bays it calls at.
 * A fourth text (LEFT_OUT), only where there is any: the days and periods, as stopRoutePeriodBits in base 36, in which the timetable has a departure
 * here the hours leave out: a trip's second call (secondCalls.ts), a stop time the agency left blank, or a later time of a trip written as a window. After midnight, also those where a day's hours
 * are neither of its two mornings' buses. A fifth (MORNING), only where a route's stops differ: whose morning the hours after midnight are.
 */
export type LeavingHoursByStop = Record<string, Record<string, string[]>>;
/** Each agency's (its stop-edges file), with each stop's station. `hours`: missing while the file isn't read, and in a file built before them. */
export type LeavingByAgency = Readonly<Record<string, { hours: LeavingHoursByStop | undefined; stationOf: (stopId: string) => string | null | undefined }>>;

/**
 * The buses of these routes (one line's route ids) leaving a stop card's stops in each hour of a part of the day, or null where it isn't
 * known for one of them. `stationOf`: the station a stop belongs to. A stop the route has no entry for is one it doesn't call at.
 */
export function routeLeavesIn(
  saved: LeavingHoursByStop | null | undefined, routeIds: Iterable<string>, stopIds: Iterable<string>, stationOf: (stopId: string) => string | null | undefined, day: DayType, period: PeriodKey, from = 0,
): Record<number, number> | null {
  const out: Record<number, number> = {};
  const ids = [...new Set(stopIds)];
  const d = DAY_TYPES.indexOf(day);
  for (const routeId of routeIds) {
    const byStop = saved?.[routeId];
    const called = ids.filter(id => byStop?.[id]);
    if (!byStop || !called.length) return null;
    // A station listed beside its bays already holds their buses.
    const read = called.filter(id => { const station = stationOf(id); return !station || station === id || !called.includes(station); });
    const byStation = new Map<string, string[]>();
    for (const id of read) { const place = stationOf(id) || id; byStation.set(place, [...(byStation.get(place) ?? []), id]); }
    for (const [station, bays] of byStation) {
      const each = bays.map(id => leavingHoursIn(byStop[id][d], period, from));
      // A bus calling at two of the bays leaves the station once, so never more than the station's own count.
      const whole = bays.length > 1 && byStop[station] ? leavingHoursIn(byStop[station][d], period, from) : undefined;
      if (whole === null || each.includes(null)) return null;
      for (const hour of new Set(each.flatMap(h => Object.keys(h!).map(Number)))) {
        const buses = Math.min(totalDepartures(each.map(h => h![hour] ?? 0)), whole ? whole[hour] ?? 0 : Infinity);
        if (buses > 0) out[hour] = totalDepartures([out[hour] ?? 0, buses]);
      }
    }
  }
  return out;
}

/**
 * Whether one saved count holds every bus of each of these routes at a stop card's stops, so their hours may be given as a number of trips: only one stop
 * has buses, or all of them are the route's platforms in one station with a count of its own. Two nearby stops never do: one bus can call at both, and
 * the file doesn't say which (Milton 6 at MI2169 and MI2019 beside Milton GO said 5 trips for 3 buses; Strategy, 2026-12-27; CIV-7277 step 3.1).
 */
export function oneCountHoldsAll(
  saved: LeavingHoursByStop | null | undefined, routeIds: Iterable<string>, stopIds: Iterable<string>, stationOf: (stopId: string) => string | null | undefined, day: DayType, period: PeriodKey,
): boolean {
  const ids = new Set(stopIds), d = DAY_TYPES.indexOf(day);
  return [...routeIds].every(routeId => {
    const byStop = saved?.[routeId] ?? {}, place = (id: string) => stationOf(id) || id;
    const leaves = Object.keys(byStop).filter(id => ids.has(id) && Object.keys(leavingHoursIn(byStop[id][d], period) ?? { 0: 1 }).length > 0);
    if (leaves.length < 2) return true;
    const station = place(leaves[0]);
    if (!byStop[station] || leaves.some(id => place(id) !== station)) return false;
    return ids.has(station) || Object.keys(byStop).every(id => id === station || place(id) !== station || ids.has(id));
  });
}

/** Where a stop's texts keep the periods its hours leave a departure out in, after its days'. */
export const LEFT_OUT = DAY_TYPES.length;

/** Whether the hours leave out a departure the timetable has for one of these routes at these stops in the period, so their count is too low to give. The pipeline has read both mornings after midnight. */
export function countLeavesOneOut(saved: LeavingHoursByStop | null | undefined, routeIds: Iterable<string>, stopIds: Iterable<string>, day: DayType, period: PeriodKey): boolean {
  const ids = [...stopIds];
  return [...routeIds].some(routeId => ids.some(id => {
    const bits = saved?.[routeId]?.[id]?.[LEFT_OUT];
    return bits !== undefined && noTripsInPeriod([parseInt(bits, 36)], day, period) === false;
  }));
}

/**
 * Where a stop's texts say which morning its hours after midnight are: two sets of stopRoutePeriodBits in base 36, "a.b". a: the hours aren't the day's
 * own morning's, only the next one's; b: the other way round. Neither: both mornings are alike there, or no stop of the route differs.
 */
export const MORNING = LEFT_OUT + 1;

/**
 * Whether these stops' hours in the period are two different mornings' buses, so adding them up gives neither's (CIV-7878, Strategy, 2026-12-28):
 * TriMet 100 at Lloyd Center, Sunday 2-6 AM, has Sunday's trains at one platform and Monday's at the other: 9, when 6 and 10 leave.
 */
export function stopsCountTwoMornings(saved: LeavingHoursByStop | null | undefined, routeIds: Iterable<string>, stopIds: Iterable<string>, day: DayType, period: PeriodKey): boolean {
  const ids = [...stopIds], seen = new Set<number>();
  for (const routeId of routeIds) for (const id of ids) {
    const text = saved?.[routeId]?.[id]?.[MORNING];
    if (text) text.split('.').forEach((bits, side) => { if (noTripsInPeriod([parseInt(bits, 36)], day, period) === false) seen.add(side); });
  }
  return seen.size > 1;
}

/** Midnight, as an hour of the service day. */
const MIDNIGHT = 24;
const periodCrossesMidnight = (period: PeriodKey): boolean => TIME_PERIODS.find(p => p.key === period)!.endHour > MIDNIGHT;

/**
 * Whether a stop card may say none of these routes stop or pick up here, or leave a route's line out (Strategy, 2026-12-27). In the hours after midnight that needs both mornings
 * known to have no bus leaving: the day's own, and the one after it. An early bus is saved on the day whose night it belongs to, or on its own day
 * where that night doesn't show it (leavingHoursByStop), so the days on either side are read too: CTA 72 on North Ave leaves at 4:26 AM on Sunday,
 * saved as Sunday's, and Saturday's hours alone would say no 72 stops there on Saturday night. Any other hours: true.
 */
export function bothMorningsEmpty(
  routesByAgency: Readonly<Record<string, Iterable<string>>>, bitsByAgency: Readonly<Record<string, ReadonlyMap<string, ReadonlyArray<number | null | undefined>>>> | undefined,
  leavingByAgency: LeavingByAgency | undefined, stopIdsByAgency: Readonly<Record<string, Iterable<string>>>, day: DayType, period: PeriodKey,
): boolean {
  if (!periodCrossesMidnight(period)) return true;
  const days = [...new Set([NIGHT_BEFORE[day], day, NIGHT_AFTER[day]])];
  return Object.entries(routesByAgency).every(([slug, routeIds]) => [...routeIds].every(routeId => {
    const saved = leavingByAgency?.[slug], stopIds = [...stopIdsByAgency[slug] ?? []], byStop = saved?.hours?.[routeId];
    // No hours saved for the route here: its periods still say where none of its buses come.
    if (!saved || !stopIds.some(id => byStop?.[id])) return days.every(d => noTripsInPeriod(bitsByAgency?.[slug]?.get(routeId) ?? [], d, period) === true);
    return days.every(d => { const leaving = routeLeavesIn(saved.hours, [routeId], stopIds, saved.stationOf, d, period, MIDNIGHT); return leaving !== null && Object.keys(leaving).length === 0; });
  }));
}

/**
 * Whether none of a line's buses leaves in one of these hours of the service day, which its words name. After midnight an hour is empty only where
 * both mornings are known to have no bus in it (bothMorningsEmpty). Not known: false.
 */
export function namesAnEmptyHour(
  hours: Iterable<number>, saved: LeavingHoursByStop, routeIds: readonly string[], stopIds: readonly string[], stationOf: (stopId: string) => string | null | undefined, day: DayType, period: PeriodKey,
): boolean {
  const read = (d: DayType, from?: number) => routeLeavesIn(saved, routeIds, stopIds, stationOf, d, period, from);
  const own = read(day), mornings = periodCrossesMidnight(period) ? [NIGHT_BEFORE[day], NIGHT_AFTER[day]].map(d => read(d, MIDNIGHT)) : [];
  return !!own && [...hours].some(hour => !own[hour] && (hour < MIDNIGHT || mornings.every(m => m !== null && !m[hour])));
}

/**
 * For a stop card left with no lines: some route's buses come here in the period (its stopRoutePeriodBits) and no route has one leaving, so the
 * card says no route picks up here (CIV-6818), never that none stop. Not known, or none come: false. After midnight both mornings count
 * (bothMorningsEmpty).
 */
export function busesComeAndNoneLeave(
  bitsByAgency: Readonly<Record<string, ReadonlyMap<string, ReadonlyArray<number | null | undefined>>>>, leavingByAgency: LeavingByAgency,
  stopIdsByAgency: Readonly<Record<string, Iterable<string>>>, day: DayType, period: PeriodKey,
): boolean {
  let ends = false;
  for (const [slug, byRoute] of Object.entries(bitsByAgency)) {
    const saved = leavingByAgency[slug];
    for (const [routeId, bits] of byRoute) {
      const comes = bits.some(b => typeof b === 'number' && noTripsInPeriod([b], day, period) === false);
      const leaving = saved ? routeLeavesIn(saved.hours, [routeId], stopIdsByAgency[slug] ?? [], saved.stationOf, day, period) : null;
      // One route's bus leaving is enough, whichever others end here (Chapel Hill F at Fountain Ridge, whose two route ids do one each).
      if (leaving ? Object.keys(leaving).length > 0 : comes) return false;
      if (comes) ends = true;
    }
  }
  const routes = Object.fromEntries(Object.entries(bitsByAgency).map(([slug, byRoute]) => [slug, byRoute.keys()]));
  return ends && bothMorningsEmpty(routes, bitsByAgency, leavingByAgency, stopIdsByAgency, day, period);
}
