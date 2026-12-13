/**
 * CIV-5219: where a raw zip the release gate held is kept in the private archive bucket. It sits apart from
 * gtfs/archive/, which reprocess, the same-season check and archive selection read as published feeds, so a
 * held zip is never picked up as one. Kept so a hold can be read later (the CIV-5219 count could read only 5
 * of 16 past holds: held zips were never kept).
 */
export const HELD_FEED_ARCHIVE_PREFIX = 'gtfs/held/';

/** The archive key for an agency's held zip, from the same stem a published zip gets (rawFeedArchiveKey). */
export function heldFeedArchiveKey(slug: string, stem: string): string {
  return `${HELD_FEED_ARCHIVE_PREFIX}${slug}/${stem}.zip`;
}
