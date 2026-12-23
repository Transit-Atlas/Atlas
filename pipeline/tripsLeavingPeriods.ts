/**
 * CIV-6822 (Atlas-Internal#2046): the parts of the day in which a row's trips leave a stop. A trip counts for the part it starts
 * in everywhere else, so a bus that set off at 2:40 PM and still stops at 3:20 PM looked like no service from 3 PM (RTS's
 * Rochester school routes). Ryan's test (CIV-5144): a row runs in a part of the day while one of its own trips leaves any of its
 * stops then. Arriving at the last stop is no departure, and neither is passing a stop closed to riders.
 */
import { ALL_DAYS, DAY_TO_TYPE, type GtfsData, type RawRouteDepartures } from '../types/gtfs.js';
import { MINUTES_PER_DAY, TIME_PERIODS, type PeriodKey } from '../shared/rules/periods.js';
import { isClosedStop } from './lastOpenStop.js';
import { readStopTimes } from './stopTimesView.js';
import { t2m } from './transit-utils.js';

/** The part of the day a minute falls in; 12:30 AM (30) and 24:30 (1470) are both late. */
export function periodOfMinute(minute: number): PeriodKey | undefined {
  const inWindow = (m: number) => TIME_PERIODS.find(p => m >= p.startHour * 60 && m < p.endHour * 60)?.key;
  return inWindow(minute) ?? inWindow(minute + MINUTES_PER_DAY);
}

const WEEKDAY_COUNT = ALL_DAYS.filter(d => DAY_TO_TYPE[d] === 'Weekday').length;
/** computeRawDepartures' id for one departure of a frequency-based trip. */
const FREQUENCY_ID = /^(.*)__freq_\d+$/;

/**
 * Sets leavesInPeriods on the weekday rows of the route directions that don't run every weekday, the only rows that can be part-week
 * (phase 2 decides which are). `departureOf` gives each trip's own start, which moves a frequency-based trip's stop times.
 */
export function markLeavingPeriods(rows: readonly RawRouteDepartures[], tripIdsOf: ReadonlyMap<RawRouteDepartures, readonly string[]>, departureOf: (tripId: string) => number | undefined, stopTimes: GtfsData['stopTimes']): void {
  const days = new Map<string, Set<string>>();
  const slot = (r: RawRouteDepartures) => `${r.route}::${r.dir}`;
  const weekdayRows = rows.filter(r => DAY_TO_TYPE[r.day] === 'Weekday');
  for (const r of weekdayRows) days.set(slot(r), (days.get(slot(r)) ?? new Set()).add(r.day));
  const wanted = weekdayRows.filter(r => days.get(slot(r))!.size < WEEKDAY_COUNT);
  if (wanted.length === 0) return;
  const baseId = (id: string) => FREQUENCY_ID.exec(id)?.[1] ?? id;
  const timesOf = new Map<string, Array<[sequence: number, minute: number | null]>>();
  for (const r of wanted) for (const id of tripIdsOf.get(r) ?? []) timesOf.set(baseId(id), []);
  for (const st of readStopTimes({ stopTimes })) {
    const list = timesOf.get(st.trip_id);
    if (list && !isClosedStop(st)) list.push([Number(st.stop_sequence), t2m(st.departure_time) ?? t2m(st.arrival_time)]);
  }
  for (const list of timesOf.values()) list.sort((a, b) => a[0] - b[0]);
  for (const r of wanted) {
    const periods = new Set<PeriodKey>();
    for (const id of tripIdsOf.get(r) ?? []) {
      const list = timesOf.get(baseId(id))!;
      const first = list.find(([, m]) => m !== null)?.[1];
      const start = baseId(id) === id ? first : departureOf(id);
      if (first == null || start == null) continue;
      for (const [, m] of list.slice(0, -1)) {
        const period = m === null ? undefined : periodOfMinute(m + start - first);
        if (period) periods.add(period);
      }
    }
    r.leavesInPeriods = [...periods];
  }
}

/** A part-week row's periods where no trip of its own starts but one still leaves stops; none on any other row. */
export function stillRunning(row: { partialWeekday?: boolean; partialWeekdayPeriods?: readonly PeriodKey[]; leavesInPeriods?: readonly PeriodKey[] }): PeriodKey[] | undefined {
  const periods = row.partialWeekday ? (row.leavesInPeriods ?? []).filter(p => !row.partialWeekdayPeriods?.includes(p)) : [];
  return periods.length > 0 ? periods : undefined;
}
