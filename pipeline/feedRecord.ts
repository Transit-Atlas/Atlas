/**
 * CIV-7788: which feed an agency's files on show were built from, as its settings record it (lastFeedContentKey). A refresh that found
 * nothing changed, and a rebuild, recorded none, so 73 agencies' feeds could be compared only by end date and version.
 */
interface FeedRecord { lastFeedContentKey?: string }

/** The feed an agency file names (builtFrom.feed), or null when it names none. */
const builtFeedNamed = (file: { builtFrom?: unknown }): string | null => {
  const feed = (file.builtFrom as { feed?: unknown } | undefined)?.feed;
  return typeof feed === 'string' && feed ? feed : null;
};

/**
 * For an agency about to be skipped as unchanged, with no feed recorded: records the download when the agency's own file was built from
 * it, so only a feed that was processed and accepted is ever recorded. Returns true when that file names another feed: the end dates
 * matched and the contents don't, so the agency is processed, with every check, instead of skipped.
 */
export function skippedFeedDiffers(agency: FeedRecord, file: { builtFrom?: unknown }, downloaded: string | null, log: (message: string) => void): boolean {
  const built = builtFeedNamed(file);
  if (agency.lastFeedContentKey || !downloaded || !built) return false;
  if (built !== downloaded) {
    log(`\n  [info] same dates, but the map was built from another file (${built}, now ${downloaded}): processed\n`);
    return true;
  }
  agency.lastFeedContentKey = downloaded;
  log(`\n  [info] feed recorded: ${downloaded}\n`);
  return false;
}

/**
 * What a rebuild records once its files are written: their feed and settings. The feed is always the one it read: when that is an older saved
 * file, the next refresh sees the newer download as changed and processes it. A refused feed's own record (refusedFeedSha256) stays.
 */
export function stampRebuiltFrom<Q>(agency: FeedRecord & { feedQuality?: Q; lastProcessConfigKey?: string }, from: { feedQuality: Q; configKey: string; contentKey: string | null }): void {
  agency.feedQuality = from.feedQuality;
  agency.lastProcessConfigKey = from.configKey;
  if (from.contentKey) agency.lastFeedContentKey = from.contentKey;
  else delete agency.lastFeedContentKey;
}
