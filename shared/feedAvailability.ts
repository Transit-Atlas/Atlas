import { localDateIn } from './onDemandAvailability.js';
import { runNow } from './runClock.js';
import { agencyShowsPublicly, type ShowsEntry } from './agencyShows';
import { ENDED_SCHEDULE_HIDE_DAYS, PLACEHOLDER_EXPIRY_YEARS } from './rules/limits';
import { addDaysYmd } from './ymdDates';

/**
 * Today's date (YYYYMMDD) where the agency is: every check of whether its feed has ended reads this
 * (Ryan, 2026-10-27), so the site, the refresh and the release gate agree near midnight. With no
 * time zone on file it is the last place on Earth to reach midnight (localDateIn), so a feed never
 * reads as ended before its last day is over anywhere.
 */
export function agencyTodayYmd(agency: { timezone?: string | null }, now: Date = runNow()): string {
  return localDateIn(agency.timezone, now).replace(/-/g, '');
}

/** Whether the agency's published service (every feed, earliestFeedExpiry) has ended, in its own local date. */
export function isAgencyFeedExpired(agency: SupplementalFeedExpiryEntry & { timezone?: string | null }, now: Date = runNow()): boolean {
  return isExpiredFeedExpiry(earliestFeedExpiry(agency), agencyTodayYmd(agency, now));
}

/** YYYYMMDD (or YYYY-MM-DD) plus whole years, as YYYYMMDD. */
export function addYearsYmd(ymd: string, years: number): string {
  const d = ymd.replace(/-/g, '');
  return `${Number(d.slice(0, 4)) + years}${d.slice(4, 8)}`;
}

/**
 * CIV-5281 (Atlas-Internal#1640): whether a schedule gives no real end date. The weekly refresh flags it (noFeedEnd,
 * CIV-3115), but a feed_info end far in the future wins over the calendar (#875) and was stored as it stands: Petaluma
 * read "valid through 2099-12-31". An end past today + PLACEHOLDER_EXPIRY_YEARS, the refresh's own placeholder cap, is
 * never a real one, so it reads as no end date too. `todayYmd` YYYYMMDD; the end YYYYMMDD or YYYY-MM-DD.
 */
export function givesNoEndDate(a: { noFeedEnd?: boolean; end?: string | null }, todayYmd: string): boolean {
  if (a.noFeedEnd) return true;
  const end = a.end?.replace(/-/g, '');
  return isYmd(end) && end > addYearsYmd(todayYmd, PLACEHOLDER_EXPIRY_YEARS);
}

/**
 * CIV-4443 (Ryan picked 1): whether a schedule that ended on `endYmd` has been over ENDED_SCHEDULE_HIDE_DAYS days ended on
 * `todayYmd` (both YYYYMMDD). The one test the map, the cards, the agency page and the MCP all use to stop showing figures.
 * An undated schedule never counts; exactly 90 days after the end date still shows figures, the 91st hides them.
 */
export function endedScheduleHidden(endYmd: string | null | undefined, todayYmd: string): boolean {
  return isYmd(endYmd) && todayYmd > addDaysYmd(endYmd, ENDED_SCHEDULE_HIDE_DAYS);
}

/** Whether the agency's schedule (earliestFeedExpiry) has been over ENDED_SCHEDULE_HIDE_DAYS days ended, in its own local date. */
export function scheduleEndedLong(agency: SupplementalFeedExpiryEntry & { timezone?: string | null }, now: Date = runNow()): boolean {
  return endedScheduleHidden(earliestFeedExpiry(agency), agencyTodayYmd(agency, now));
}

/** The slugs of the agencies whose schedule has been over ENDED_SCHEDULE_HIDE_DAYS days ended (CIV-4443): the ones the map draws and counts no lines for. */
export function longEndedSlugs<A extends SupplementalFeedExpiryEntry & { slug: string; timezone?: string | null }>(agencies: readonly A[], now: Date = runNow()): Set<string> {
  return new Set(agencies.filter(a => scheduleEndedLong(a, now)).map(a => a.slug));
}

/** The slugs of `selected` that aren't long-ended: the agencies the map draws and counts (CIV-4443). The agencies themselves stay listed. */
export function slugsWithFigures<A extends SupplementalFeedExpiryEntry & { slug: string; timezone?: string | null }>(selected: ReadonlySet<string>, agencies: readonly A[], now: Date = runNow()): Set<string> {
  const hidden = longEndedSlugs(agencies, now);
  return hidden.size === 0 ? new Set(selected) : new Set([...selected].filter(slug => !hidden.has(slug)));
}

/**
 * CIV-4830 (accuracy first, 2026-12-12): the agencies that still belong on the map, its search, the lists and the agency
 * pages: every one but those over ENDED_SCHEDULE_HIDE_DAYS days ended (scheduleEndedLong, CIV-4443's cutoff). History
 * keeps them; an agency returns by itself once a renewed feed moves its end date.
 */
export function withoutLongEnded<A extends SupplementalFeedExpiryEntry & { timezone?: string | null }>(agencies: readonly A[], now: Date = runNow()): A[] {
  return agencies.filter(a => !scheduleEndedLong(a, now));
}

/** Whether a value is a GTFS date (YYYYMMDD). */
export function isYmd(value: unknown): value is string {
  return typeof value === 'string' && /^\d{8}$/.test(value);
}

/** Whether a published feed has service through the requested date. */
export function isCurrentFeedExpiry(expiry: string | null | undefined, today = todayUtcYmd()): boolean {
  return isYmd(expiry) && expiry >= today;
}

/**
 * Whether a feed's known service end date has passed. An undated feed (open-ended
 * calendar or no calendar end) is not expired, matching the frontend's isFeedExpired.
 */
export function isExpiredFeedExpiry(expiry: string | null | undefined, today = todayUtcYmd()): boolean {
  return isYmd(expiry) && expiry < today;
}

/** CIV-7694: the last day (YYYY-MM-DD) of an agency's temporary Saturday and Sunday schedules; a day that isn't on one is absent. */
export type TemporaryWeekend = Partial<Record<'Saturday' | 'Sunday', string>>;

/**
 * CIV-6069: the last day of the temporary schedule a route or agency is on today, or null when it isn't on one. Only a schedule
 * whose end the agency's own file shows counts (Ryan, 2026-12-16), so there is no note without a date. Its last day passing ends
 * the note even where a late refresh left the fields in the data.
 */
export function temporaryScheduleUntil(
  p: { temporaryService?: boolean; temporaryUntil?: string | null }, agency: { timezone?: string | null } = {}, now: Date = runNow(),
): string | null {
  if (p.temporaryService !== true || !p.temporaryUntil) return null;
  return isExpiredFeedExpiry(p.temporaryUntil.replace(/-/g, ''), agencyTodayYmd(agency, now)) ? null : p.temporaryUntil;
}

/** UTC calendar date in the same YYYYMMDD form used by GTFS metadata. */
export function todayUtcYmd(now = runNow()): string {
  return now.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Per-feed metadata for an agency's supplemental feeds, in `supplementalFeedUrls` order (no URLs: this ships to the browser). */
export interface SupplementalFeedMeta {
  feedExpiry: string | null;
  feedVersion: string | null;
  rawArchiveKey: string | null;
}

export interface SupplementalFeedExpiryEntry {
  lastFeedExpiry?: string | null;
  lastSupplementalFeeds?: SupplementalFeedMeta[];
}

/**
 * The date the agency's published service runs out: the earliest dated expiry
 * across the main feed and every supplemental feed. A separately published
 * rail feed that has ended makes the agency outdated even when its bus feed is
 * still current (#630).
 */
export function earliestFeedExpiry(agency: SupplementalFeedExpiryEntry): string | null {
  const dated = [agency.lastFeedExpiry, ...(agency.lastSupplementalFeeds ?? []).map(feed => feed.feedExpiry)]
    .filter(isYmd)
    .sort();
  return dated[0] ?? agency.lastFeedExpiry ?? null;
}

export interface FeedAvailabilityEntry extends SupplementalFeedExpiryEntry, ShowsEntry {
  timezone?: string | null;
  lastRefreshedAt?: string | null;
}

/** Production-visible excludes staged and explicitly hidden agencies. */
export function isProductionVisibleFeed(agency: FeedAvailabilityEntry): boolean {
  return agencyShowsPublicly(agency);
}

/** The latest snapshot Atlas has published, whether current or stale. */
export function isActiveProductionFeed(agency: FeedAvailabilityEntry, today = agencyTodayYmd(agency)): boolean {
  return isProductionVisibleFeed(agency) && (
    (typeof agency.lastRefreshedAt === 'string' && agency.lastRefreshedAt.length > 0) ||
    isCurrentFeedExpiry(earliestFeedExpiry(agency), today)
  );
}

/** Production-visible and current through the requested date (default: the agency's local today). */
export function isCurrentProductionFeed(
  agency: FeedAvailabilityEntry,
  today = agencyTodayYmd(agency),
): boolean {
  return isActiveProductionFeed(agency, today) && !isExpiredFeedExpiry(earliestFeedExpiry(agency), today);
}

/** An active production feed whose published schedule may be outdated. */
export function isStaleProductionFeed(
  agency: FeedAvailabilityEntry,
  today = agencyTodayYmd(agency),
): boolean {
  return isActiveProductionFeed(agency, today) && isExpiredFeedExpiry(earliestFeedExpiry(agency), today);
}

/**
 * Stale judged on the main feed alone. restore-active-feeds can only replace a
 * stale main feed from its archive, so an expired supplemental must not make a
 * current agency a restore target.
 */
export function isStalePrimaryProductionFeed(
  agency: FeedAvailabilityEntry,
  today = agencyTodayYmd(agency),
): boolean {
  return isStaleProductionFeed({ ...agency, lastSupplementalFeeds: undefined }, today);
}
