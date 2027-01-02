/**
 * CIV-7788: which feed an agency's files on show were built from, as its settings record it (lastFeedContentKey). A refresh that found
 * nothing changed, and a rebuild, recorded none, so 73 agencies' feeds could be compared only by end date and version.
 */
import { readFeedReviewHistory, reviewStatusForNewFeed } from './feedReview.js';
import { clearOverrideUserFacingOnFeedChange, upstreamFeedChanged } from './overrideAudit.js';

type NoteFields = Parameters<typeof clearOverrideUserFacingOnFeedChange>[0] & { slug: string; feedReviewStatus?: string; reviewFeedVersion?: string | null };
type FeedRecord = { lastFeedContentKey?: string | null };

/** The feed an agency file names (builtFrom.feed), or null when it names none. */
export const builtFeedNamed = (file: { builtFrom?: unknown }): string | null => {
  const feed = (file.builtFrom as { feed?: unknown } | undefined)?.feed;
  return typeof feed === 'string' && feed ? feed : null;
};

/**
 * For an agency about to be skipped as unchanged: records the feed its own file was built from, one that was processed and accepted, never
 * the download itself. Returns true when that is another feed than the download (the end dates matched and the contents don't, or a rebuild
 * that recorded its feed never went live): the refresh step then starts again with the right record, and treats the download as new.
 */
export function mapHasOtherFeed(agency: FeedRecord, built: string | null, downloaded: string | null, log: (message: string) => void): boolean {
  if (!built || !downloaded) return false;
  if (agency.lastFeedContentKey !== built) log(`\n  [info] feed recorded from its map: ${built}\n`);
  agency.lastFeedContentKey = built;
  if (built === downloaded) return false;
  log(`\n  [info] its map was built from another file than today's (${downloaded}): not skipped\n`);
  return true;
}

/** What a new feed file changes in the settings besides its dates: the override note and the review status. True when it cleared a note. */
export function noteFeedChange(agency: NoteFields, expiry: string | null, version: string | null, contentsChanged: boolean | null): boolean {
  const cleared = clearOverrideUserFacingOnFeedChange(agency, expiry, version, contentsChanged);
  if (upstreamFeedChanged(agency, expiry, version, contentsChanged)) {
    const status = reviewStatusForNewFeed(readFeedReviewHistory().agencies[agency.slug] ?? [], agency.reviewFeedVersion, version);
    if (status) agency.feedReviewStatus = status;
    else delete agency.feedReviewStatus;
    // CIV-828: the hand-set version is for one file; a different file retires it.
    if (agency.reviewFeedVersion && agency.reviewFeedVersion !== version) delete agency.reviewFeedVersion;
  }
  return cleared;
}

/** CIV-7339: whether the file just read leaves a bus's time at a stop blank; undefined leaves the setting as it was. */
export function stampBlankStopTimes(agency: { blankStopTimes?: true }, blank: boolean | undefined): void {
  if (blank) agency.blankStopTimes = true;
  else if (blank === false) delete agency.blankStopTimes;
}

/** `mapFeed` is the feed the map on show was built from, for an agency with none on record. */
export interface RebuiltFrom<Q> { feedQuality: Q; configKey: string; contentKey: string | null; mapFeed: string | null; feedVersion: string | null; fileDate: string | null; blankStopTimes?: boolean }

/**
 * What a rebuild records once its files are written: their settings, and the feed it read. When that is another file than the last one
 * recorded or on show, its own date and notes come with it, since the next refresh finds nothing new in it. When it is an older saved file, the next
 * refresh processes the newer download. A refused feed's own record (refusedFeedSha256) stays.
 */
export function stampRebuiltFrom<Q>(agency: NoteFields & FeedRecord & { feedQuality?: Q; lastProcessConfigKey?: string | null; feedObtainedAt?: string | null; blankStopTimes?: true }, from: RebuiltFrom<Q>): void {
  agency.feedQuality = from.feedQuality;
  agency.lastProcessConfigKey = from.configKey;
  stampBlankStopTimes(agency, from.blankStopTimes);
  const last = agency.lastFeedContentKey ?? from.mapFeed;
  if (last && from.contentKey && last !== from.contentKey) {
    noteFeedChange(agency, null, from.feedVersion, true);
    if (from.fileDate) agency.feedObtainedAt = from.fileDate;
  }
  if (from.contentKey) agency.lastFeedContentKey = from.contentKey;
  else delete agency.lastFeedContentKey;
}
