/**
 * The size limits for one downloaded GTFS feed, in one place: the compressed zip as downloaded, and the
 * unpacked sizes inside it. Each limit sits at more than twice the biggest feed Atlas reads. Measured 2026-12-15:
 * in the feed archive the largest zip is Adirondack Trailways at 221 MB (stored without compression, and up 2 MB in a week), then STM
 * and NJ Transit at about 71 MB; the largest unzipped are CTA at 409 MB and Guadalajara at 358 MB, with no file
 * over 350 MB among the 12 largest zips. BODS South West (UK, not on Atlas) has a stop_times.txt of about
 * 1.3 GB unzipped (CIV-114, see parseGtfs.ts). A feed over a limit is refused like any other bad feed,
 * so its agency keeps its live data and the refresh report says why.
 */
export const FEED_DOWNLOAD_MAX_BYTES = 512 * 1024 * 1024;
export const FEED_ZIP_ENTRY_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const FEED_ZIP_TOTAL_MAX_BYTES = 4 * 1024 * 1024 * 1024;
