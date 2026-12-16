import { useEffect, useState } from 'react';
import { agencyNow, type NowInfo } from '../../../mcp/nowClock';
import { SERVICE_DAY_END_HOUR } from '../../../shared/serviceDay';
import { NOW_PERIOD_CHECK_MS } from '../../../shared/nowPeriod';

/** The agency's day type and part of the day now, and the date its service day started (a new one from 6 AM). */
export type AgencyNow = Pick<NowInfo, 'day' | 'period'> & { serviceDate: string };

function read(slug: string, name: string, timezone: string | null | undefined): AgencyNow | null {
  try {
    const { day, period, timeZone } = agencyNow({ slug, name }, timezone, Date.now());
    return { day, period, serviceDate: new Intl.DateTimeFormat('en-CA', { timeZone }).format(Date.now() - SERVICE_DAY_END_HOUR * 3_600_000) };
  } catch {
    return null; // no time zone on record: the page falls back to its own period
  }
}

/**
 * CIV-6205: the agency's own "now", as the MCP reads it (mcp/nowClock.ts), kept current while the page stays open. Fleet read it
 * once when it opened, so left open past midnight or into the next part of the day it showed the old scheduled count beside live
 * ones. It redraws the page only
 * when the day or part of the day changes.
 */
export function useAgencyNow(slug: string, name: string, timezone: string | null | undefined): AgencyNow | null {
  const [, tick] = useState('');
  const now = read(slug, name, timezone);
  const key = (n: AgencyNow | null) => (n ? `${n.serviceDate} ${n.day} ${n.period}` : '');
  useEffect(() => {
    const id = setInterval(() => tick(key(read(slug, name, timezone))), NOW_PERIOD_CHECK_MS);
    return () => clearInterval(id);
  }, [slug, name, timezone]);
  return now;
}
