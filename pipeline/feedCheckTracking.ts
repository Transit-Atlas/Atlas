import { isFeedExpired } from './refreshMeta.js';

/**
 * First automatic refresh run represented by the backfilled check history: the stored start date of a counter for a feed
 * that had already expired then. A counter started since uses its first expired check's date (CIV-5012).
 */
export const FEED_CHECK_TRACKING_START = '20260622';

export interface FeedCheckFields {
  lastFeedCheckAt?: string | null;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string | null;
  expiredFeedCheckExpiry?: string | null;
}

/** Record one downloaded feed inspection and count it when the feed is expired. */
export function recordFeedCheck(
  agency: FeedCheckFields,
  opts: { feedExpiry: string | null; todayYmd: string; /** The agency's local date, for the expired check (default todayYmd). */ expiryTodayYmd?: string },
): void {
  agency.lastFeedCheckAt = opts.todayYmd;

  if (!isFeedExpired(opts.feedExpiry, opts.expiryTodayYmd ?? opts.todayYmd)) {
    agency.expiredFeedCheckCount = 0;
    agency.expiredFeedCheckSince = null;
    agency.expiredFeedCheckExpiry = opts.feedExpiry;
    return;
  }

  // CIV-5012 (#2347): the counter starts on this, its first expired check, never before the schedule's last day (Mountain
  // Metro read "checked 6 times since Jun 22, 2026" for a schedule that ended Oct 24, 2026).
  const since = opts.feedExpiry && opts.feedExpiry > opts.todayYmd ? opts.feedExpiry : opts.todayYmd;
  if (agency.expiredFeedCheckExpiry !== opts.feedExpiry) {
    agency.expiredFeedCheckCount = 0;
    agency.expiredFeedCheckSince = since;
    agency.expiredFeedCheckExpiry = opts.feedExpiry;
  }

  agency.expiredFeedCheckCount = (agency.expiredFeedCheckCount ?? 0) + 1;
  agency.expiredFeedCheckSince ??= since;
}
