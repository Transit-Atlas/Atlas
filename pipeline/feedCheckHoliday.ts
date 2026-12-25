/**
 * CIV-7359: the daily feed check over the 2026 holiday week. Agencies whose schedules end January 1 to 3 would refresh
 * into the holiday week they already show, in the middle of the site's move. The dates end by themselves: from
 * December 28 the check looks its usual days ahead. Remove this file once that day's run has been seen.
 */
const SHORT_FROM = '20261225';
const SHORT_THROUGH = '20261227';
const SHORT_DAYS = 3;
const PAUSED_ON = '20261226';

/** How many days ahead the check looks on this date in Toronto (YYYYMMDD), or null on a day it starts nothing. */
export function feedCheckDays(torontoYmd: string, usualDays: number): number | null {
  if (torontoYmd === PAUSED_ON) return null;
  return torontoYmd >= SHORT_FROM && torontoYmd <= SHORT_THROUGH ? Math.min(SHORT_DAYS, usualDays) : usualDays;
}
