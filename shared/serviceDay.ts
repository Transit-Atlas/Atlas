/** CIV-5080: the service-day rule every "now" reader shares (the MCP's nowClock, Live's scheduled gap, the app's opening day). */
import { dayTypeOfDow, type DayType } from './rules/days.js';
import { PERIOD_MINUTES, toGtfsHour } from './rules/periods.js';

/**
 * CIV-5478: the local hour a service day ends, 6 AM, where the Overnight period (2-6 AM, written 26:00-30:00) ends. Live reads it
 * for its service date too, so a vehicle at 4:30 AM is on the previous day's service, as every "now" tool counts it.
 */
export const SERVICE_DAY_END_HOUR = PERIOD_MINUTES.overnight.end / 60 - 24;

/**
 * #1690: the service day a local clock time belongs to, for every "now" tool. Before 6 AM is the previous day's service
 * (the late and overnight periods run to 6 AM, written 24:00 and later), so 12:37 AM Sunday is Saturday's late period.
 * `dow` is the local day of the week (0 = Sunday).
 */
export function serviceDayOf(dow: number, hour: number): { day: DayType; afterMidnight: boolean } {
  const afterMidnight = toGtfsHour(hour) >= 24;
  return { day: dayTypeOfDow(afterMidnight ? (dow + 6) % 7 : dow), afterMidnight };
}
