/**
 * CIV-7522 (Strategy, 2026-12-25): the one answer to "which night does this bus belong to?", for one route and direction.
 * A bus before 6 AM belongs to the night before, if its route runs at night in that direction:
 * - Runs at night: a trip sets off from 2:00 up to 3:30 AM (CIV-1764). If none does, only the trips before 2:00 are the night
 *   before's; the later ones start the new day (CIV-4587).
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
 * - So a reader that counts only `trips` loses buses: it has to count or name `stayed` too.
 * Nothing reads this yet: the counts, the waits and the MCP move over one at a time.
 */
import { MINUTES_PER_DAY, NIGHT_MIDPOINT_MIN, PERIOD_MINUTES, STRETCH_NIGHT_START_MIN } from '../shared/rules/periods.js';
import { DAY_TYPES, type DayType } from '../shared/rules/days.js';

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

/** The morning's trips that belong to the night `evening` starts. */
function nightsShare(evening: readonly DayTrip[], morning: readonly DayTrip[]): DayTrip[] {
  const candidates = early(morning);
  const starts = [...pastMidnight(evening).map(t => t.start), ...candidates.map(t => t.start + MINUTES_PER_DAY)];
  const runsAtNight = starts.some(t => t >= STRETCH_NIGHT_START_MIN && t < NIGHT_MIDPOINT_MIN);
  return runsAtNight ? candidates : candidates.filter(t => t.start + MINUTES_PER_DAY < STRETCH_NIGHT_START_MIN);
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
    const before: TripList = day === 'Sunday' ? 'Saturday' : day === 'Weekday' ? 'Weekday' : 'Friday';
    const runsInto = before === 'Friday' ? !incomplete.has(before) && !incomplete.has(day) && feedDays.has(day) : morningOf(before as DayType) === day;
    const eve: DayType = day === 'Sunday' ? 'Saturday' : 'Weekday';
    const stayed = new Set(nightsShare(list(eve), own).filter(t => !given.has(t)));
    const alsoHere = new Set(own.map(t => runKey(t, MINUTES_PER_DAY)));
    return [day, {
      trips: [...own.filter(t => !given.has(t) && !stayed.has(t)).map(t => placed(t, day)), ...fromMorning.map(t => placed(t, morning!, MINUTES_PER_DAY))]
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
