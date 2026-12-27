/**
 * CIV-7359: the daily feed check starts nothing on December 25, 26 and 27, 2026. Agencies would refresh into the holiday
 * week they already show, in the middle of the site's move. The dates end by themselves: from December 28 the check looks
 * its usual days ahead. Remove this file once that day's run has been seen.
 */
const PAUSED_FROM = '20261225';
const PAUSED_THROUGH = '20261227';

/** Whether the check starts nothing on this date in Toronto (YYYYMMDD). */
export function feedCheckPaused(torontoYmd: string): boolean {
  return torontoYmd >= PAUSED_FROM && torontoYmd <= PAUSED_THROUGH;
}
