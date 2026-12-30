import { PERIOD_KEYS, PERIOD_MINUTES, type PeriodKey } from '../shared/config.js';
import { PERIOD_COVERAGE_MAX_HEADWAY } from '../shared/periodEligibility.js';
import { MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { MINUTES_PER_DAY } from '../shared/rules/periods.js';
import { departuresInWindow } from './headway/windows.js';

/**
 * CIV-6924: the first and last hour these buses leave a stop, in each part of the day when just enough leave for a wait and too few for a card row's
 * (3), over more than an hour. The stop card says those as trips, and needs their hours at this stop (shared/stopThreeHours.ts). Never overnight.
 */
export function threeBusHours(own: readonly number[]): Partial<Record<PeriodKey, [number, number]>> {
  const sorted = [...new Set(own)].sort((a, b) => a - b), out: Partial<Record<PeriodKey, [number, number]>> = {};
  for (const pk of PERIOD_KEYS as readonly PeriodKey[]) {
    if (pk === 'overnight') continue;
    const { start, end } = PERIOD_MINUTES[pk], buses = departuresInWindow(sorted, start, end, false).map(minute => (minute < start ? minute + MINUTES_PER_DAY : minute)).sort((a, b) => a - b);
    if (buses.length < MIN_SCHEDULE_DEPARTURES || buses.length >= MIN_CARD_ROW_DEPARTURES || buses[buses.length - 1] - buses[0] <= PERIOD_COVERAGE_MAX_HEADWAY) continue;
    out[pk] = [Math.floor(buses[0] / 60), Math.floor(buses[buses.length - 1] / 60)];
  }
  return out;
}
