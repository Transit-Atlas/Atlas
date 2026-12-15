/**
 * Choosing which archived GTFS zip to reprocess an agency from, and the
 * fail-closed checks around that choice.
 *
 * Archive keys look like `<expiry>-<hash>.zip`, `<expiry>.zip`,
 * `unknown-<date>-<hash>.zip` or a legacy upstream name (`AUG17_3_1.zip`,
 * `en.zip`). Alphabetical order of those names is not recency, so it is never
 * used. Every function here is pure so the rules can be tested without R2.
 *
 * CIV-5611: a zip's own dates are in feedDates.ts, the output-drop guard in dropGuard.ts and the reprocess targets and
 * argument checks in reprocessArgs.ts.
 */
import { addYearsYmd, PLACEHOLDER_EXPIRY_YEARS } from './refreshMeta.js';
import type { FeedDates } from './feedDates.js';

export interface ArchiveObject {
  key: string;
  lastModified: Date | null;
  size?: number | null;
}

export type ArchiveSelection =
  | { ok: true; key: string; reason: string }
  | { ok: false; noArchive: boolean; reason: string };

/** The leading YYYYMMDD service date in an archive key, or null (`unknown-…` and legacy names have none). */
export function archiveKeyServiceDate(key: string): string | null {
  const stem = key.split('/').pop() ?? key;
  const match = /^(\d{8})(?:[-.]|$)/.exec(stem);
  return match ? match[1] : null;
}

/** An archive key's file name without `.zip`, the form `lastRawArchiveKey` records. */
function archiveStem(key: string): string {
  return (key.split('/').pop() ?? key).replace(/\.zip$/, '');
}

/**
 * The live expiry a rebuild's source zip must not fall before (feedDateRefusal), or null when the zip is
 * the exact file the last refresh processed (`lastRawArchiveKey`). That file cannot be older than itself:
 * its end date only differs when the expiry rule changed after it was recorded (CIV-3091: Kingston,
 * recorded 20271115 before #1768 dropped services with no trips, now 20270103; MNR 20270523 vs 20270522).
 * The ended-before-today check still applies to it.
 */
export function liveExpiryToCompare(sourceKey: string | null | undefined, agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null }): string | null {
  if (sourceKey && agency.lastRawArchiveKey && archiveStem(sourceKey) === agency.lastRawArchiveKey) return null;
  return agency.lastFeedExpiry ?? null;
}

function refuse(reason: string): ArchiveSelection {
  return { ok: false, noArchive: false, reason: `cannot tell which archived zip is newest: ${reason}` };
}

/** The single most recently uploaded zip, or null when timestamps are missing or tied (also History's vote tie, CIV-5805). */
export function newestUpload(zips: ArchiveObject[]): ArchiveObject | null {
  if (zips.some(obj => !obj.lastModified)) return null;
  const byTime = [...zips].sort((a, b) => b.lastModified!.getTime() - a.lastModified!.getTime());
  const [top, second] = byTime;
  if (second && second.lastModified!.getTime() === top.lastModified!.getTime()) return null;
  return top;
}

/**
 * Pick the archived zip to reprocess an agency from.
 *
 * 1. The most recent upload (R2 LastModified) wins, unless another zip in the
 *    archive carries a later service date in its key. That happens when old
 *    feeds are backfilled or bulk-migrated after the current one was archived
 *    (norta, halifax, path), so upload time stops meaning recency. #1767: the
 *    most recent upload still wins when it is the zip the last refresh processed
 *    (`lastRawArchiveKey`): a later key date then belongs to an older file. A key's
 *    date is the feed's stated end, which can fall before its calendar's (TTC
 *    S1000544: feed_info 20261219, calendar 20261221), so the older file whose key
 *    carried the live record's expiry won and the rebuild brought back its stop names.
 * 2. In that case, or when upload times are missing or tied, take the zip whose
 *    service date is the expiry of the feed the live data was built from
 *    (`lastFeedExpiry`), whatever later date another zip carries: a zip with a
 *    placeholder service date years out (st-george's old feed, 20310130, #1355)
 *    never outranks the live feed. Hash variants sharing that date are ordered
 *    by upload time.
 * 3. Anything else is refused rather than guessed. Alphabetical order is never used.
 */
export function selectArchiveForAgency(
  objects: ArchiveObject[],
  agency: { lastFeedExpiry?: string | null; lastRawArchiveKey?: string | null },
  /** #1355: a live feed that has already ended is not matched; the second look finds the current zip (grt). */
  todayYmd?: string,
): ArchiveSelection {
  const zips = objects.filter(obj => obj.key.endsWith('.zip'));
  if (zips.length === 0) return { ok: false, noArchive: true, reason: 'no archived GTFS zip' };
  if (zips.length === 1) return { ok: true, key: zips[0].key, reason: 'only archived zip' };

  const dates = zips.map(obj => archiveKeyServiceDate(obj.key)).filter((date): date is string => date !== null);
  const maxDate = dates.length ? dates.sort().at(-1)! : null;

  const newest = newestUpload(zips);
  if (newest) {
    const newestDate = archiveKeyServiceDate(newest.key);
    if (newestDate === null || maxDate === null || newestDate >= maxDate) {
      return { ok: true, key: newest.key, reason: `newest upload (${newest.lastModified!.toISOString()})` };
    }
    if (agency.lastRawArchiveKey && archiveStem(newest.key) === agency.lastRawArchiveKey) {
      return { ok: true, key: newest.key, reason: `newest upload (${newest.lastModified!.toISOString()}), the zip the last refresh processed; the later ${maxDate} is an older file (#1767)` };
    }
  }

  const why = newest
    ? `newest upload ${newest.key} has an older service date than another archived zip (${maxDate})`
    : 'upload times are missing or tied';
  if (!maxDate) return refuse(`${why}, and no zip carries a service date`);
  const liveExpiry = agency.lastFeedExpiry ?? null;
  const liveCurrent = liveExpiry != null && (todayYmd == null || liveExpiry >= todayYmd);
  const candidates = liveCurrent ? zips.filter(obj => archiveKeyServiceDate(obj.key) === liveExpiry) : [];
  if (candidates.length === 0) {
    return refuse(`${why}, and no archived zip carries the live feed's ${liveExpiry ?? 'unknown'} expiry (latest service date ${maxDate})`);
  }
  const pick = candidates.length === 1 ? candidates[0] : newestUpload(candidates);
  if (!pick) return refuse(`${why}, and ${candidates.length} zips share the live feed's service date ${liveExpiry} with no upload order`);
  const later = liveExpiry === maxDate ? '' : `; the later ${maxDate} is not the live feed (#1355)`;
  return { ok: true, key: pick.key, reason: `service date ${liveExpiry}, matching the live feed (${why}${later})` };
}

/**
 * #1423: the archive stem (`<label>-<hash>`, no `.zip`) of the zip an agency's live data most likely came
 * from, for refresh's unchanged check on records without lastRawArchiveKey. Same pick as reprocess
 * (selectArchiveForAgency); null when the archive is empty or the pick is ambiguous.
 */
export function newestArchivedZipStem(objects: ArchiveObject[], agency: { lastFeedExpiry?: string | null }, todayYmd?: string): string | null {
  const selection = selectArchiveForAgency(objects, agency, todayYmd);
  if (!selection.ok) return null;
  return (selection.key.split('/').pop() ?? selection.key).replace(/\.zip$/, '');
}

/** An archived zip with the service dates read from inside it (`peekFeedDates`). */
export interface PeekedArchive {
  obj: ArchiveObject;
  dates: FeedDates;
}

/**
 * Second look after `selectArchiveForAgency` refuses (#859). Key dates and upload order can both
 * mislead: an expired feed re-uploaded after the current one (grt), or legacy `YYYYMMDD.zip` keys
 * whose date is not the service end (cascades-east). Here only the dates inside each zip count:
 * among the zips still in service today, the one running latest wins. Zips tied on that date must
 * be the same feed (same start, end and feed_version); then the newest upload is taken. No zip in
 * service, or a tie between different feeds, stays refused. #1355: a zip in service whose own end date
 * is the live feed's expiry is the live feed, and is taken before any zip running later by its own
 * dates (st-george's old feed carried a 2031 placeholder and won over the city feed ending 20271231).
 */
export function selectByFeedDates(peeked: PeekedArchive[], todayYmd: string, priorReason: string, liveFeedExpiry?: string | null): ArchiveSelection {
  const current = peeked.filter(p => !!p.dates.feedExpiry && p.dates.feedExpiry >= todayYmd);
  if (current.length === 0) return refuse(`${priorReason}, and no archived zip is in service by its own dates`);
  const live = liveFeedExpiry ? current.filter(p => p.dates.feedExpiry === liveFeedExpiry) : [];
  const latest = live.length ? liveFeedExpiry! : current.map(p => p.dates.feedExpiry!).sort().at(-1)!;
  const top = current.filter(p => p.dates.feedExpiry === latest);
  const feedId = (d: FeedDates) => `${d.feedStart}|${d.feedExpiry}|${d.feedVersion}`;
  if (new Set(top.map(p => feedId(p.dates))).size > 1) {
    return refuse(`${priorReason}, and ${top.length} different feeds run to ${latest}`);
  }
  const pick = top.length === 1 ? top[0].obj : newestUpload(top.map(p => p.obj)) ?? top[0].obj;
  const same = top.length > 1 ? `; ${top.length} archived copies of the same feed` : '';
  const how = live.length ? `in service to ${latest} by its own dates, the live feed's expiry (#1355)` : `in service to ${latest} by its own dates`;
  return { ok: true, key: pick.key, reason: `${how}${same} (${priorReason})` };
}

/**
 * A one-off approval to rebuild an agency from its last official feed after that feed has ended
 * (`expiredFeedPin` in config/agencies/<slug>.json), so the map shows its last real timetable with
 * the expired notice instead of an older file (Rockford, #1036: Ryan 2026-10-27). It holds only for
 * the exact feed_version and expiry approved: once the agency publishes another feed, the pin no
 * longer matches and the normal rules apply.
 */
export interface ExpiredFeedPin {
  feedVersion: string;
  feedExpiry: string;
}

/** Whether a source zip is the exact feed an expiredFeedPin approves. */
export function matchesExpiredFeedPin(pin: ExpiredFeedPin | null | undefined, feed: { feedVersion: string | null; feedExpiry: string | null }): boolean {
  return !!pin && feed.feedVersion === pin.feedVersion && feed.feedExpiry === pin.feedExpiry;
}

/**
 * The pinned expiry when the feed an agency was last built from is the exact feed its
 * expiredFeedPin approves, else null. The publish gate reads the agency's recorded
 * lastFeedVersion/lastFeedExpiry; it is the same check the reprocess gate applies (CIV-3090).
 */
export function pinnedFeedExpiry(pin: ExpiredFeedPin | null | undefined, feed: { feedVersion: string | null; feedExpiry: string | null }): string | null {
  return pin && matchesExpiredFeedPin(pin, feed) ? pin.feedExpiry : null;
}

/**
 * A live expiry stamped before placeholder capping (e.g. 20991231) compared as today + 2 years,
 * the same cap recordedFeedExpiry puts on the source zip. Without this, a rebuild of the same
 * feed reads as older than live and is refused on every run (CIV-1245: Waukesha, Whitehorse,
 * St. George). A real end date within two years is compared as is.
 */
function capPlaceholderExpiry(liveFeedExpiry: string, todayYmd: string): string {
  const cap = addYearsYmd(todayYmd, PLACEHOLDER_EXPIRY_YEARS);
  return liveFeedExpiry > cap ? cap : liveFeedExpiry;
}

/**
 * Refuse a source zip whose service dates are unknown, already over, or older
 * than the feed the live data was built from. Returns a reason, or null if OK.
 * capTodayYmd is the date the zip's own expiry was capped with (recordedFeedExpiry), so a
 * placeholder live expiry is capped on the same day; it defaults to todayYmd.
 * A zip matching an expiredFeedPin may have ended; the other checks still apply.
 */
export function feedDateRefusal(feedExpiry: string | null, liveFeedExpiry: string | null | undefined, todayYmd: string, pinnedExpiry?: string | null, capTodayYmd: string = todayYmd): string | null {
  if (!feedExpiry) return 'source zip has no service dates, so it cannot be shown to be current';
  if (feedExpiry < todayYmd && feedExpiry !== pinnedExpiry) return `source zip service ended ${feedExpiry}, before today (${todayYmd})`;
  if (liveFeedExpiry && /^\d{8}$/.test(liveFeedExpiry) && feedExpiry < capPlaceholderExpiry(liveFeedExpiry, capTodayYmd)) {
    return `source zip service ends ${feedExpiry}, older than the live data's ${liveFeedExpiry}`;
  }
  return null;
}
