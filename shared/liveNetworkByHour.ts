/**
 * CIV-3763 (CIV-3319 step 2; Ryan, 2026-12-01, round 4 "1": one chart at the top that switches on hover): Studio Fleet's
 * whole-network counts through the day, one reading each hour, for the chart to show when a row ("In service", "not on
 * a trip", "at garages") is hovered. Read from the recorder's own snapshots, which carry the three counts every minute
 * (LiveSnapshotV2.network, CIV-2939): no new file and no write.
 *
 * The day read is the last complete service day of the same day type as today's (manager's pick 1, 2026-12-02, the shape
 * of the mock Ryan approved): on a Wednesday, Tuesday; on a Saturday, last Saturday. A service day runs to 6 AM the next
 * morning (serviceDayOf), so it is complete once the next day's service has begun. Each hour reads the snapshot at half past.
 */
import { dayTypeOfDow, type DayType } from './rules/days';
import { SPARKLINE_HOURS } from './rules/periods';
import { epochSecOfLocalWallTime } from './liveVehicleDelay';
import type { LiveSnapshotV2 } from './liveContract';
import { localDate, localDow, localHour } from './liveAgencyConfig.js';
import { serviceDayOf } from './serviceDay';

export interface NetworkHourPlan {
  /** The service day read, YYYY-MM-DD in the agency's time zone. */
  date: string;
  day: DayType;
  /** One reading per chart hour (SPARKLINE_HOURS, GTFS hours: 25 is 1 AM the next morning), at half past. */
  slots: { hour: number; atSec: number }[];
}

/** The hours to read for the last complete service day of today's day type. */
export function networkHourPlan(nowSec: number, timeZone: string, hours: readonly number[] = SPARKLINE_HOURS): NetworkHourPlan {
  const nowMs = nowSec * 1000;
  const [y, m, d] = localDate(nowMs, timeZone).split('-').map(Number);
  const now = { y, m, d, hour: localHour(nowMs, timeZone) % 24 };
  // Today's service date: before the service-day end (serviceDayOf) is still the previous day's service.
  const back = serviceDayOf(localDow(nowMs, timeZone), now.hour).afterMidnight ? 1 : 0;
  // Noon UTC of a local date stays inside that date for every time zone Atlas records (UTC-10 to UTC+12).
  const noonOf = (daysBack: number) => Date.UTC(now.y, now.m - 1, now.d - back - daysBack, 12) / 1000;
  const todayType = dayTypeOfDow(new Date(noonOf(0) * 1000).getUTCDay());
  let k = 1;
  while (k < 7 && dayTypeOfDow(new Date(noonOf(k) * 1000).getUTCDay()) !== todayType) k++;
  const noonDate = new Date(noonOf(k) * 1000);
  const date = noonDate.toISOString().slice(0, 10);
  // Each slot is half past its chart hour on the wall clock (hour 25 is 1:30 AM the next morning), read in the
  // agency's zone: elapsed hours from a start read an hour out whenever the clocks change in between.
  const slots = hours.map(hour => {
    const wallDate = new Date(Date.UTC(noonDate.getUTCFullYear(), noonDate.getUTCMonth(), noonDate.getUTCDate() + Math.floor(hour / 24)));
    return { hour, atSec: epochSecOfLocalWallTime({ year: wallDate.getUTCFullYear(), month: wallDate.getUTCMonth() + 1, day: wallDate.getUTCDate(), hour: hour % 24, minute: 30 }, timeZone) };
  });
  return { date, day: todayType, slots };
}

/** A reading counts for its hour when it was taken within half an hour before the slot (the recorder writes every minute). */
export const NETWORK_HOUR_TOLERANCE_SEC = 1800;

export interface NetworkByHourBody {
  agency: string;
  date: string;
  day: DayType;
  /** Each chart hour's counts, where the recorder has a reading for it. */
  hours: Record<number, { onTrip: number; noTrip: number; atGarage?: number }>;
}

/** The answer from each slot's snapshot (null where the recorder has none near it). */
export function networkByHourAnswer(agency: string, plan: NetworkHourPlan, snaps: readonly (LiveSnapshotV2 | null)[]): NetworkByHourBody {
  const hours: NetworkByHourBody['hours'] = {};
  plan.slots.forEach(({ hour, atSec }, i) => {
    const s = snaps[i];
    if (!s?.network || s.capturedAt < atSec - NETWORK_HOUR_TOLERANCE_SEC || s.capturedAt > atSec) return;
    hours[hour] = { onTrip: s.network.onTrip, noTrip: s.network.noTrip, ...(s.network.atGarage != null ? { atGarage: s.network.atGarage } : {}) };
  });
  return { agency, date: plan.date, day: plan.day, hours };
}
