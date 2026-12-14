/**
 * CIV-5463 part B: a Live recorder feed that has recorded nothing for 2 hours in service hours.
 *
 * The recorder writes one snapshot per pace slot for as long as the feed answers (empty ones included), so a feed that
 * stops writing is a feed or recorder that stopped answering. Some feeds go dark every night by themselves; that is
 * not an outage. A feed's service hours therefore come from its own recent data: a local hour of the day is in service
 * when the feed recorded in that hour on most (2 of 3) of its last 3 local days. That is more accurate than a fixed
 * agency-wide bound (config serviceDayEndHour only says when a service date ends, not when the feed is on), and it
 * follows each feed's real pattern. A feed with no snapshots in those days has no pattern: every hour counts.
 *
 * Overnight gaps never count: only the in-service part of a gap is measured, so a gap that straddles the start of
 * service is judged on the minutes after the start.
 */
import { localDate, localHour } from '../../shared/liveAgencyConfig.ts';
import { daysAfter } from '../../shared/routeMetrics.ts';
import { keySec } from '../../shared/liveArchiveDay.ts';

/** Silent this long inside service hours, in seconds. */
export const RECORDER_SILENT_SEC = 2 * 3600;
/** The last local days a feed's service hours are read from. */
export const SERVICE_HOURS_DAYS = 3;
/** A local hour is in service when the feed recorded in it on at least this many of those days. */
export const SERVICE_HOURS_MIN_DAYS = 2;
/** How far back a gap is measured (a feed silent longer is simply silent: 24 h of minutes is plenty to pass the bar). */
const MEASURE_BACK_SEC = 24 * 3600;

/** The local hours (0-23) the feed was recording in, from snapshot keys covering its last SERVICE_HOURS_DAYS local days before `nowSec`'s local day. */
export function serviceHoursFromKeys(keys: readonly string[], timeZone: string, nowSec: number): boolean[] {
  const today = localDate(nowSec * 1000, timeZone);
  const days = new Set(Array.from({ length: SERVICE_HOURS_DAYS }, (_, i) => daysAfter(today, -(i + 1))));
  const seen = new Map<number, Set<string>>();
  for (const key of keys) {
    const sec = keySec(key);
    if (!Number.isFinite(sec)) continue;
    const day = localDate(sec * 1000, timeZone);
    if (!days.has(day)) continue;
    const hour = localHour(sec * 1000, timeZone);
    (seen.get(hour) ?? seen.set(hour, new Set()).get(hour)!).add(day);
  }
  if (!seen.size) return Array<boolean>(24).fill(true);
  return Array.from({ length: 24 }, (_, h) => (seen.get(h)?.size ?? 0) >= SERVICE_HOURS_MIN_DAYS);
}

/** Seconds of the gap from `newestSec` (null: nothing found) to `nowSec` that fall in service hours, to the minute. */
export function inServiceGapSec(newestSec: number | null, nowSec: number, timeZone: string, serviceHours: readonly boolean[]): number {
  const start = Math.max(newestSec ?? 0, nowSec - MEASURE_BACK_SEC);
  let total = 0;
  for (let t = Math.floor(start / 60) * 60; t < nowSec; t += 60) {
    const from = Math.max(t, start), to = Math.min(t + 60, nowSec);
    if (serviceHours[localHour((t + 30) * 1000, timeZone)]) total += to - from;
  }
  return total;
}

export interface RecorderFeedState { slug: string; newestSec: number | null; timeZone: string; serviceHours: readonly boolean[] }

/** The slugs silent for RECORDER_SILENT_SEC or more inside service hours. */
export function silentFeeds(feeds: readonly RecorderFeedState[], nowSec: number): string[] {
  return feeds.filter(f => inServiceGapSec(f.newestSec, nowSec, f.timeZone, f.serviceHours) >= RECORDER_SILENT_SEC).map(f => f.slug);
}

/** The issue line (a count only, never a slug or agency name, #1811). */
export const silentReason = (count: number): string =>
  `${count} Live recorder feed${count === 1 ? ' has' : 's have'} recorded nothing for 2 hours in service hours`;
