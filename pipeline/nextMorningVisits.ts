/**
 * CIV-7566: the buses after midnight that follow each day's evening, for a stop card line's longest wait. A night belongs to the service day it starts on
 * (CIV-1384), but a feed that writes 12:30 AM as 0:30 files it under the next day, so a day's own list holds the night before's (CTA 49 at 8226, weekday:
 * Monday's 12:41, 1:08 and 1:36 are Sunday night's; its evening runs on to 12:38, 1:06 and 1:36). Trips made from "every N minutes" rows are left out.
 */
import { WEEKDAYS, type DayName, type DayType } from '../types/gtfs.js';
import { PERIOD_MINUTES } from '../shared/config.js';
import { MINUTES_PER_DAY } from '../shared/rules/periods.js';
import { boardsAt } from './stopEligibility.js';
import type { StopDepIndex } from './stopDepartureIndex.js';
import type { Visits } from './unevenStops.js';
import { t2m } from './transit-utils.js';

const LATE_END = PERIOD_MINUTES.late.end - MINUTES_PER_DAY;

type Index = Pick<StopDepIndex, 'tripGroupByTripId' | 'stopTimesByTripId' | 'firstDepartureByTripId' | 'chainedTripEnds' | 'isTripFinalStop'> & { representativeWeekday: { group: ReadonlyMap<string, DayName> } };

/** The day types whose evening runs into this trip's morning, given the calendar days it runs. */
function eveningsBefore(dayType: DayType, runsOn: (day: DayName) => boolean, weekday: DayName | undefined): DayType[] {
  if (dayType === 'Sunday') return ['Saturday'];
  if (dayType === 'Saturday') return weekday === 'Friday' ? ['Weekday'] : [];
  const next = weekday && WEEKDAYS[WEEKDAYS.indexOf(weekday) + 1];
  return [...(runsOn('Monday') ? ['Sunday' as const] : []), ...(next && runsOn(next) ? ['Weekday' as const] : [])];
}

/** Each route direction day's next-morning trips before 2 AM, with their visits as minutes after that day's midnight (24:41 is 1481). */
export function nextMorningVisits(index: Index, activeServiceIdsByCalendarDay: ReadonlyMap<DayName, ReadonlySet<string>>, frequencyTripIds: ReadonlySet<string>): Visits {
  const out = new Map<string, Map<string, Array<{ stopId: string; minutes: number; seq: number; counted?: boolean; final?: boolean; noPickup?: boolean }>>>();
  for (const [tripId, first] of index.firstDepartureByTripId) {
    if (first >= LATE_END || frequencyTripIds.has(tripId)) continue;
    for (const { shortName, dirId, dayType, serviceId } of index.tripGroupByTripId.get(tripId) ?? []) {
      const direction = `${shortName}::${dirId}`, runsOn = (day: DayName) => activeServiceIdsByCalendarDay.get(day)?.has(serviceId) === true;
      for (const evening of eveningsBefore(dayType, runsOn, index.representativeWeekday.group.get(direction))) {
        const seen = new Set<string>(), visits = [];
        for (const st of index.stopTimesByTripId.get(tripId) ?? []) {
          const minutes = t2m(st.departure_time || st.arrival_time || '');
          if (minutes === null || seen.has(st.stop_id)) continue;
          seen.add(st.stop_id);
          visits.push({
            stopId: st.stop_id, minutes: minutes + MINUTES_PER_DAY, seq: Number(st.stop_sequence), final: index.isTripFinalStop(tripId, st.stop_sequence) || undefined,
            counted: index.chainedTripEnds.has(`${tripId}|${st.stop_id}|${st.stop_sequence}`) ? false : undefined, noPickup: !boardsAt(st) || undefined,
          });
        }
        const key = `${direction}::${evening}`;
        (out.get(key) ?? out.set(key, new Map()).get(key)!).set(tripId, visits);
      }
    }
  }
  return out;
}
