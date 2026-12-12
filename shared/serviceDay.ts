/** CIV-5080: the service-day rule every "now" reader shares (the MCP's nowClock, Live's scheduled gap, the app's opening day). */
import { dayTypeOfDow, type DayType } from './rules/days';
import { toGtfsHour } from './rules/periods';

/**
 * #1690: the service day a local clock time belongs to, for every "now" tool. Before 6 AM is the previous day's service
 * (the late and overnight periods run to 6 AM, written 24:00 and later), so 12:37 AM Sunday is Saturday's late period.
 * `dow` is the local day of the week (0 = Sunday).
 */
export function serviceDayOf(dow: number, hour: number): { day: DayType; afterMidnight: boolean } {
  const afterMidnight = toGtfsHour(hour) >= 24;
  return { day: dayTypeOfDow(afterMidnight ? (dow + 6) % 7 : dow), afterMidnight };
}
