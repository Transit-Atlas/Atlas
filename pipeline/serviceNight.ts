/**
 * CIV-7522 (Strategy, 2026-12-25): the one answer to "which night does this bus belong to?", for one route and direction.
 * A bus before 6 AM belongs to the night before, if its route runs at night in that direction and service carries on up to it:
 * - Runs at night: a trip sets off from 2:00 up to 3:30 AM (CIV-1764). If none does, only the trips before 2:00 are the night
 *   before's; the later ones start the new day (CIV-4587).
 * - Carries on (Strategy, 7b153b88, final 2026-12-26): from 3:30 on, the first wait over 90 minutes that is also over 1.75 times the longest
 *   wait before it that night ends the night, and every trip after it starts the new day. Only waits between trips after midnight count.
 * - A trip the evening's own list writes past midnight stays on that night, after such a wait too, unless the morning's list has the same bus:
 *   it then counts once, on the morning, as it starts the new day (Strategy, 3b3abcea).
 * - A Weekday's night runs into the typical weekday's morning (CIV-6666), a Saturday's into Sunday's (CIV-1384), and a Sunday's
 *   into the services that really run that Monday. A feed with no service on that Monday gives Sunday no next morning.
 * - 24:52 on one day and 0:52 on the next are the same night, and one bus written both ways counts once.
 * - It is decided once a trip, from when it sets off. Each stop and row then picks its own buses (timesAtStop); from 6:00 at a
 *   stop, the bus is the new day's, even if it set off at 5:50.
 * - A bus Friday writes past midnight that reaches a stop from 6:00 on Saturday is on Saturday's list there, as a Saturday row is a real
 *   Saturday (Strategy, 900183ef). A Sunday one that reaches a stop on Monday morning is on no day: a Weekday row isn't that Monday.
 * - No bus leaves a day unless the day it goes to counts it, and none goes to another day from a list that isn't complete. An early
 *   bus no other day can take is kept apart as `stayed`, never as this day's own night: a route that runs at night only on Fridays,
 *   or on Sundays with no Saturday service, and every night bus of a day whose list isn't complete.
 * - A stop's early bus leaves its day only if the night before shows a bus of its own there to the same place, one for one (Strategy,
 *   6e2f742d). Friday's night is the case: a Weekday row is a typical weekday, which may not have it. keptAtStop gives those, with `stayed`.
 * - So a reader that counts only `trips` loses buses: it has to count or name keptAtStop's too, and never use them in a wait.
 * Nothing reads this yet: the counts, the waits and the MCP move over one at a time.
 */
import { MINUTES_PER_DAY, NIGHT_MIDPOINT_MIN, PERIOD_MINUTES, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN, STRETCH_NIGHT_START_MIN } from '../shared/rules/periods.js';
import { waitStandsOut } from '../shared/combinedService.js';
import { DAY_TYPES, NIGHT_BEFORE, type DayType } from '../shared/rules/days.js';

/** The lists trips are read from: each day type's, the services that really run on the Monday after Sunday, and on the Friday before Saturday. */
export type TripList = DayType | 'Monday' | 'Friday';

export interface DayTrip {
  /** May repeat: a repeating timetable gives each of its buses the same id, told apart by `start`. */
  id: string;
  /** Minutes after midnight the trip sets off, as its own day writes it (1:30 AM the next morning may be 25:30). */
  start: number;
  /** What makes two trips the same run (its stops): one bus written both ways has the same path and minute. */
  path: string;
}

export interface NightInput {
  trips: Readonly<Partial<Record<TripList, readonly DayTrip[]>>>;
  /** The lists the feed has any service on. The day's own morning stands in for a next day the feed doesn't have, but never for Monday. */
  feedDays: ReadonlySet<TripList>;
  /** Lists that may be missing trips: nothing moves to or from them. */
  incomplete?: ReadonlySet<TripList>;
}

export interface PlacedTrip {
  id: string;
  /** The list it was read from. A trip ID can be on more than one. */
  from: TripList;
  /** Minutes to add to its own times to read them on this day: a day when it was written on the next morning. */
  shift: number;
  /** When it sets off, on this day's clock. */
  start: number;
}

export interface ServiceDay {
  trips: PlacedTrip[];
  /** This day's own early trips that belong to the night before, which has no day to count them. A reader counts them or names them
   *  itself; reading them beside `trips` as one night would put two nights' buses together. */
  stayed: PlacedTrip[];
  /** This day's own trips that belong to the night before. Their stops from 6:00 on are still this day's. */
  gaveAway: PlacedTrip[];
  /** Trips written past midnight on the night before (24:00 on) whose stops from 6:00 on are this day's. */
  ranOver: PlacedTrip[];
}

const DAY_STARTS = PERIOD_MINUTES.amPeak.start;
const NIGHT_ENDS = DAY_STARTS + MINUTES_PER_DAY;
const MORNING_AFTER: Record<DayType, TripList> = { Weekday: 'Weekday', Saturday: 'Sunday', Sunday: 'Monday' };

const early = (trips: readonly DayTrip[]) => trips.filter(t => t.start < DAY_STARTS);
const pastMidnight = (trips: readonly DayTrip[]) => trips.filter(t => t.start >= MINUTES_PER_DAY);
const runKey = (t: DayTrip, shift: number) => `${Math.floor(t.start + shift)}|${t.path}`;

/** When a night's service ends: the first trip of the new day, in minutes on the night's clock. `starts` holds every trip after midnight. */
function nightEndsAt(starts: readonly number[]): number {
  const sorted = [...starts].sort((a, b) => a - b);
  if (!sorted.some(t => t >= STRETCH_NIGHT_START_MIN && t < NIGHT_MIDPOINT_MIN)) return STRETCH_NIGHT_START_MIN;
  let longest = 0;
  for (let i = 1; i < sorted.length; i++) {
    const wait = sorted[i] - sorted[i - 1];
    if (sorted[i] >= NIGHT_MIDPOINT_MIN && waitStandsOut(wait, longest, PREVIOUS_NIGHT_TAIL_MAX_GAP_MIN)) return sorted[i];
    longest = Math.max(longest, wait);
  }
  return NIGHT_ENDS;
}

/** The morning's trips that belong to the night `evening` starts. */
function nightsShare(evening: readonly DayTrip[], morning: readonly DayTrip[]): DayTrip[] {
  const candidates = early(morning), late = pastMidnight(evening);
  const ends = nightEndsAt([...late.map(t => t.start), ...candidates.map(t => t.start + MINUTES_PER_DAY)]);
  return candidates.filter(t => t.start + MINUTES_PER_DAY < ends);
}

/** One route and direction's trips, each on the day whose night or day it belongs to. */
export function nightsJoined({ trips, feedDays, incomplete = new Set() }: NightInput): Record<DayType, ServiceDay> {
  const list = (day: TripList) => trips[day] ?? [];
  const placed = (t: DayTrip, from: TripList, shift = 0): PlacedTrip => ({ id: t.id, from, shift, start: t.start + shift });
  /** The list a day's night runs into; null: not known, so nothing moves. */
  const morningOf = (day: DayType): TripList | null => {
    const next = MORNING_AFTER[day], known = feedDays.has(next) ? next : day;
    if (next === 'Monday' && known !== next) return null;
    return incomplete.has(day) || incomplete.has(known) || !list(day).length ? null : known;
  };
  const taken = Object.fromEntries(DAY_TYPES.map(day => {
    const morning = morningOf(day);
    return [day, morning ? nightsShare(list(day), list(morning)) : []];
  })) as Record<DayType, DayTrip[]>;

  /** A day's own trips that the night before really counts. */
  const givenBy = (day: DayType): Set<DayTrip> => {
    if (morningOf(day) === day) return new Set(taken[day]);
    if (day === 'Sunday') return new Set(morningOf('Saturday') === 'Sunday' ? taken.Saturday : []);
    // Saturday morning is Friday's night, and the Weekday row counts a typical weekday's night in its place. Where that has no
    // such buses (a route that runs at night only on Fridays), they stay on Saturday.
    if (incomplete.has(day) || !morningOf('Weekday')) return new Set();
    const night = [...pastMidnight(list('Weekday')).map(t => t.start), ...taken.Weekday.map(t => t.start + MINUTES_PER_DAY)];
    const [tail, through] = [night.some(t => t < STRETCH_NIGHT_START_MIN), night.some(t => t >= STRETCH_NIGHT_START_MIN && t < NIGHT_MIDPOINT_MIN)];
    return new Set(nightsShare(list('Weekday'), list(day)).filter(t => (t.start + MINUTES_PER_DAY < STRETCH_NIGHT_START_MIN ? tail || through : through)));
  };

  return Object.fromEntries(DAY_TYPES.map(day => {
    const own = list(day), given = givenBy(day), morning = morningOf(day);
    // The same bus on both lists: the night's own copy stays.
    const written = new Map<string, number>();
    for (const t of pastMidnight(own)) written.set(runKey(t, 0), (written.get(runKey(t, 0)) ?? 0) + 1);
    const fromMorning = taken[day].filter(t => {
      const key = runKey(t, MINUTES_PER_DAY), copies = written.get(key) ?? 0;
      if (copies) written.set(key, copies - 1);
      return !copies;
    });
    // The same bus on both lists after the night ended: the new day's copy stays.
    const startsMorning = new Map<string, number>();
    if (morning) for (const t of early(list(morning))) if (!taken[day].includes(t)) startsMorning.set(runKey(t, MINUTES_PER_DAY), (startsMorning.get(runKey(t, MINUTES_PER_DAY)) ?? 0) + 1);
    const dropped = new Set(pastMidnight(own).filter(t => {
      const copies = startsMorning.get(runKey(t, 0)) ?? 0;
      if (copies) startsMorning.set(runKey(t, 0), copies - 1);
      return copies > 0;
    }));
    const before: TripList = day === 'Sunday' ? 'Saturday' : day === 'Weekday' ? 'Weekday' : 'Friday';
    const runsInto = before === 'Friday' ? !incomplete.has(before) && !incomplete.has(day) && feedDays.has(day) : morningOf(before as DayType) === day;
    const eve: DayType = day === 'Sunday' ? 'Saturday' : 'Weekday';
    const stayed = new Set(nightsShare(list(eve), own).filter(t => !given.has(t)));
    const alsoHere = new Set(own.map(t => runKey(t, MINUTES_PER_DAY)));
    return [day, {
      trips: [...own.filter(t => !given.has(t) && !stayed.has(t) && !dropped.has(t)).map(t => placed(t, day)), ...fromMorning.map(t => placed(t, morning!, MINUTES_PER_DAY))]
        .sort((a, b) => a.start - b.start),
      stayed: own.filter(t => stayed.has(t)).map(t => placed(t, day)),
      gaveAway: own.filter(t => given.has(t)).map(t => placed(t, day)),
      ranOver: runsInto
        ? pastMidnight(list(before)).filter(t => !alsoHere.has(runKey(t, 0))).map(t => placed(t, before, -MINUTES_PER_DAY)) : [],
    }];
  })) as unknown as Record<DayType, ServiceDay>;
}

/**
 * When a day's buses leave one stop, in order, on that day's clock (1:30 AM the next morning is 25:30). `timesOf` gives a trip's
 * departures there as its own list writes them, and nothing for a trip the stop or row doesn't count. It is given the whole placed
 * trip, because an id alone can stand for many buses. A bus that `stayed` counts here only from 6:00 at the stop.
 */
export function timesAtStop({ trips, stayed, gaveAway, ranOver }: ServiceDay, timesOf: (trip: PlacedTrip) => readonly number[]): number[] {
  const read = (list: readonly PlacedTrip[], keep: (t: number) => boolean) =>
    list.flatMap(p => timesOf(p).map(t => t + p.shift)).filter(keep);
  return [
    ...read(trips, t => t < NIGHT_ENDS),
    ...read([...gaveAway, ...stayed, ...ranOver], t => t >= DAY_STARTS && t < MINUTES_PER_DAY),
  ].sort((a, b) => a - b);
}

/**
 * How far apart, in whole minutes, a night's bus and the next morning's can be and still be the same one (Strategy, CIV-7522, f2de915c). Where
 * a bus comes every hour, two days' timetables can be 30 minutes apart at most once each bus is paired with its nearest.
 */
const SAME_BUS_MAX_APART_MIN = 30;
/** Whether a night's bus can stand for one the next morning's list has, going to the same place: close enough, and both before 2 AM or both from then on. */
const canStandFor = (night: number, morning: number) => Math.abs(Math.floor(night) - Math.floor(morning)) <= SAME_BUS_MAX_APART_MIN
  && (night >= STRETCH_NIGHT_START_MIN) === (morning >= STRETCH_NIGHT_START_MIN);

/**
 * A day's own early departures at a stop that stay on its card, before 6:00 and in order: the ones no other day can take (`stayed`), and any
 * the night before doesn't show. Each bus that moves needs one of its own on that night's list at the stop, to the same place, the nearest in
 * time first. They count in the day's trips and hours, and never in a wait or beside its own night. `endOf` names where a trip is going.
 */
export function keptAtStop(
  days: Readonly<Record<DayType, ServiceDay>>, day: DayType,
  timesOf: (trip: PlacedTrip) => readonly number[], endOf: (trip: PlacedTrip) => string,
): number[] {
  const at = (list: readonly PlacedTrip[], keep: (t: number) => boolean) =>
    list.flatMap(p => timesOf(p).map(t => ({ t: t + p.shift, end: endOf(p) })).filter(({ t }) => keep(t)));
  const { stayed, gaveAway } = days[day];
  const night = at(days[NIGHT_BEFORE[day]].trips, t => t >= MINUTES_PER_DAY && t < NIGHT_ENDS);
  const moving = at(gaveAway, t => t < DAY_STARTS);
  const pairs = moving.flatMap((m, i) => night.flatMap((n, j) =>
    (n.end === m.end && canStandFor(n.t, m.t + MINUTES_PER_DAY) ? [{ i, j, apart: Math.abs(n.t - m.t - MINUTES_PER_DAY) }] : [])));
  const shown = new Set<number>(), used = new Set<number>();
  for (const { i, j } of pairs.sort((a, b) => a.apart - b.apart)) if (!shown.has(i) && !used.has(j)) { shown.add(i); used.add(j); }
  return [...at(stayed, t => t < DAY_STARTS), ...moving.filter((_, i) => !shown.has(i))].map(({ t }) => t).sort((a, b) => a - b);
}

/**
 * A time in each hour before 6 AM that a Saturday's or Sunday's count of one direction's buses holds from two mornings, the day's own early buses
 * beside its night's. Adding them up says more than come on either (King County 4 at 41255 on Saturday: 6, with 3 each morning), so no number is
 * given there (CIV-7449, Strategy; CIV-7277 is to count them). A weekday's come from one list, one morning. `buses`: minutes on the day's clock.
 */
export function hoursOfTwoMornings(day: DayType, buses: readonly number[]): number[] {
  if (day === 'Weekday') return [];
  const hourOf = (t: number) => Math.floor(t / 60) % 24, own = new Set(buses.filter(t => t < DAY_STARTS).map(hourOf));
  return buses.filter(t => t >= MINUTES_PER_DAY && t < NIGHT_ENDS && own.has(hourOf(t)));
}
