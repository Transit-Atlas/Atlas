/**
 * CIV-4892 (Ryan picked a dot on each row of the MCP page's Data / How current table): how current each kind of data
 * Atlas answers from is, page-wide, in Live's own three states, so the row's dot is LiveStatusDot. Each reading uses the
 * rule its own page already uses: Live's per-agency rule for Live now, the analysis's STALE_AFTER_DAYS for Live past.
 */
import { liveAgencyStatus, type LiveAgencyFeed, type LiveStatus } from './liveStatus.js';
import { analysisAge } from './liveDashboard.js';

/** Schedules: current when today's release is ready to answer from, unavailable otherwise. */
export const schedulesFreshness = (releaseReady: boolean | null): LiveStatus | null =>
  releaseReady == null ? null : releaseReady ? 'live' : 'unavailable';

/**
 * Live now: the recorded agency with the newest reading, by Live's own per-agency rule. Unavailable when no agency
 * answered with a reading; null while nothing has been read yet.
 */
export function liveNowFreshness(feeds: readonly Pick<LiveAgencyFeed, 'slug' | 'newestSec' | 'failed'>[] | null, nowSec: number): LiveStatus | null {
  if (feeds == null) return null;
  const read = feeds.filter(f => !f.failed && f.newestSec != null);
  if (!read.length) return 'unavailable';
  const newest = read.reduce((a, b) => (b.newestSec! > a.newestSec! ? b : a));
  return liveAgencyStatus(newest, nowSec);
}

/**
 * Live past: the newest analysed day across agencies (YYYY-MM-DD), against the analysis's own stale rule. Delayed once
 * past it, unavailable with no analysed day, null while nothing has been read yet.
 */
export function livePastFreshness(newestDays: readonly (string | null)[] | null, now: number): LiveStatus | null {
  if (newestDays == null) return null;
  const days = newestDays.filter((d): d is string => !!d).sort();
  const newest = days[days.length - 1];
  if (!newest) return 'unavailable';
  return analysisAge(newest, now).stale ? 'delayed' : 'live';
}
