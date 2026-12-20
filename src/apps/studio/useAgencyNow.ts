import { useEffect, useState } from 'react';
import type { DayType } from '../../../shared/rules/days';
import { periodKeyForHour, type PeriodKey } from '../../../shared/rules/periods';
import { SERVICE_DAY_END_HOUR, serviceDayOf } from '../../../shared/serviceDay';
import { localDate, localDow, localHour } from '../../../shared/liveAgencyConfig';
import { LIVE_AGENCY_TIMEZONES } from '../../../shared/livePollingConfig';
import { NOW_PERIOD_CHECK_MS } from '../../../shared/nowPeriod';

/** The agency's day type and part of the day now, and the date its service day started (a new one from 6 AM). */
export interface AgencyNow { day: DayType; period: PeriodKey; serviceDate: string; /** The agency's local clock hour (0-23), for Fleet's current-hour scheduled count. */ hour: number }

function read(slug: string, timezone: string | null | undefined): AgencyNow | null {
  const timeZone = timezone || LIVE_AGENCY_TIMEZONES[slug];
  if (!timeZone) return null; // none on record: the page falls back to its own period
  const ms = Date.now();
  const hour = localHour(ms, timeZone);
  const { day } = serviceDayOf(localDow(ms, timeZone), hour);
  return { day, period: periodKeyForHour(hour)!, serviceDate: localDate(ms - SERVICE_DAY_END_HOUR * 3_600_000, timeZone), hour };
}

/**
 * CIV-6205: the agency's own "now", by the shared service-day and period rules the MCP's clock reads, kept current while the page stays open. Fleet read it
 * once when it opened, so left open past midnight or into the next part of the day it showed the old scheduled count beside live
 * ones. It redraws the page only
 * when the day or part of the day changes.
 */
export function useAgencyNow(slug: string, timezone: string | null | undefined): AgencyNow | null {
  const [, tick] = useState('');
  const now = read(slug, timezone);
  const key = (n: AgencyNow | null) => (n ? `${n.serviceDate} ${n.day} ${n.period} ${n.hour}` : '');
  useEffect(() => {
    const id = setInterval(() => tick(key(read(slug, timezone))), NOW_PERIOD_CHECK_MS);
    return () => clearInterval(id);
  }, [slug, timezone]);
  return now;
}
