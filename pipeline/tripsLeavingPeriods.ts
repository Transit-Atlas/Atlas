/**
 * CIV-6822 (Atlas-Internal#2046): the parts of the day in which a row's trips leave a stop. A trip counts for the part it starts
 * in everywhere else, so a bus that set off at 2:40 PM and still stops at 3:20 PM looked like no service from 3 PM (RTS's
 * Rochester school routes). Ryan's test (CIV-5144): a row runs in a part of the day while one of its own trips leaves any of its
 * stops then. Arriving at the last stop is no departure, and neither is passing a stop closed to riders or one that only lets them off
 * (CIV-7013: Quebec City's 550 to Sainte-Foy takes no one after 8:38 AM, so it isn't running from 9 AM).
 *
 * Trips of the same direction that no row holds count for its rows too: a lone trip on another path (Kern Transit 1367's 7:40 PM to
 * Mojave) is left out of every figure, but the direction still has a trip then, on that weekday or another.
 */
import { DAY_TO_TYPE, WEEKDAYS, type GtfsData, type RawRouteDepartures } from '../types/gtfs.js';
import { MINUTES_PER_DAY, PERIOD_KEYS, TIME_PERIODS, type PeriodKey } from '../shared/rules/periods.js';
import { isClosedStop } from './lastOpenStop.js';
import { boardsAt } from './stopEligibility.js';
import { readStopTimes } from './stopTimesView.js';
import { t2m } from './transit-utils.js';

/** A route direction with service on fewer than 3 weekdays (phase 2's partialWeekday). */
export const isPartWeekDirection = (serviceWeekdays: number): boolean => serviceWeekdays < 3;

/** The part of the day a minute falls in; 12:30 AM (30) and 24:30 (1470) are both late. */
export function periodOfMinute(minute: number): PeriodKey | undefined {
  const inWindow = (m: number) => TIME_PERIODS.find(p => m >= p.startHour * 60 && m < p.endHour * 60)?.key;
  return inWindow(minute) ?? inWindow(minute + MINUTES_PER_DAY);
}

export const directionDayKey = (route: string, dir: string, day: string): string => `${route}::${dir}::${day}`;

/** computeRawDepartures' id for one departure of a frequency-based trip. */
const FREQUENCY_ID = /^(.*)__freq_\d+$/;

/** The trips behind phase 1's rows, for markLeavingPeriods. */
export interface RowTrips {
  tripIdsOf: ReadonlyMap<RawRouteDepartures, readonly string[]>;
  /** Every trip of a direction on a weekday (directionDayKey), those no row holds included. */
  directionTrips: ReadonlyMap<string, readonly string[]>;
  /** Each trip's own start, which moves a frequency-based trip's stop times. */
  departureOf: (tripId: string) => number | undefined;
}

/**
 * Sets leavesInPeriods on the weekday rows of part-week route directions (`isPartWeek`, phase 2's own test: under 3 weekdays with 2
 * or more trips, so a school route with one trip a day is one too).
 */
export function markLeavingPeriods(rows: readonly RawRouteDepartures[], { tripIdsOf, directionTrips, departureOf }: RowTrips, isPartWeek: (route: string, dir: string) => boolean, stopTimes: GtfsData['stopTimes']): void {
  const wanted = rows.filter(r => DAY_TO_TYPE[r.day] === 'Weekday' && isPartWeek(r.route, r.dir));
  if (wanted.length === 0) return;
  const held = new Set(rows.flatMap(r => (tripIdsOf.get(r) ?? []).map(id => `${r.day}::${id}`)));
  // On every weekday, not only the row's: a day whose one trip is alone has no row to carry it (Clemson TL-8: 7 AM Monday to Thursday, row Friday evening).
  const alone = (r: RawRouteDepartures) => WEEKDAYS.flatMap(day => (directionTrips.get(directionDayKey(r.route, r.dir, day)) ?? []).filter(id => !held.has(`${day}::${id}`)));
  const tripsOf = new Map(wanted.map(r => [r, [...(tripIdsOf.get(r) ?? []), ...alone(r)]]));
  const baseId = (id: string) => FREQUENCY_ID.exec(id)?.[1] ?? id;
  const timesOf = new Map<string, Array<[sequence: number, minute: number | null, boards: boolean]>>();
  for (const ids of tripsOf.values()) for (const id of ids) timesOf.set(baseId(id), []);
  for (const st of readStopTimes({ stopTimes })) {
    const list = timesOf.get(st.trip_id);
    if (list && !isClosedStop(st)) list.push([Number(st.stop_sequence), t2m(st.departure_time) ?? t2m(st.arrival_time), boardsAt(st)]);
  }
  for (const list of timesOf.values()) list.sort((a, b) => a[0] - b[0]);
  for (const [r, ids] of tripsOf) {
    const periods = new Set<PeriodKey>();
    for (const id of ids) {
      const list = timesOf.get(baseId(id))!;
      const first = list.find(([, m]) => m !== null)?.[1];
      const start = baseId(id) === id ? first : departureOf(id);
      if (first == null || start == null) continue;
      for (const [, m, boards] of list.slice(0, -1)) {
        const period = m === null || !boards ? undefined : periodOfMinute(m + start - first);
        if (period) periods.add(period);
      }
    }
    r.leavesInPeriods = [...periods];
  }
}

/**
 * The periods a part-week row's flag leaves out where a trip still leaves stops; none on any other row. `leaves` joins every pattern
 * that competed for the row's place (feature dedupe), as the trips of those that lost it are on no row.
 */
export function leavesBeyondFlag(flag: Partial<Record<PeriodKey, boolean>> | undefined, leaves: ReadonlySet<PeriodKey> | undefined): PeriodKey[] | undefined {
  const periods = flag && leaves ? PERIOD_KEYS.filter(p => leaves.has(p) && !flag[p]) : [];
  return periods.length > 0 ? periods : undefined;
}
