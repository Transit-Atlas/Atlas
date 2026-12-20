/**
 * Processing does its calendar math in local time (transit-calendar.ts, parseGtfs.ts,
 * process-core.ts: YYYYMMDD dates built with `new Date(y, m, d)`, the run date, day-of-week, and
 * midpoints and 24-hour steps that cross a DST change), so its output depended on the machine's
 * time zone: on a UTC runner MBTA 9 read span instead of every 14 (#923). Every run is pinned to
 * the zone the data was reviewed in, whatever the machine's, by setting it before any of that code
 * reads a date. Node applies a changed process.env.TZ to later Date calls.
 */
import { runNow } from '../shared/runClock.js';
import { localDate } from '../shared/liveAgencyConfig.js';

export const PIPELINE_TIME_ZONE = 'America/Toronto';

process.env.TZ = PIPELINE_TIME_ZONE;

/**
 * #1135: the run date as YYYYMMDD in the pipeline's zone, whatever the machine's. History's writer and backfill used the
 * UTC date (`toISOString()`), a day ahead of the map's run date every evening in Eastern time.
 */
export function pipelineRunDateYmd(now: Date = runNow()): string {
  // CIV-6162: the shared agency clock, as the web app and the MCP read it.
  return localDate(now.getTime(), PIPELINE_TIME_ZONE).replaceAll('-', '');
}
