/**
 * The size limits for one downloaded GTFS feed, in one place: the compressed zip as downloaded, and the
 * unpacked sizes inside it. Each limit sits well above the biggest feeds Atlas reads (measured in the
 * local feed archive and the pipeline notes): the largest held zip is about 67 MB compressed (OC Transpo),
 * the largest unzipped total about 409 MB (CTA), and BODS South West's stop_times.txt alone is about
 * 1.3 GB unzipped (CIV-114, see parseGtfs.ts). A feed over a limit is refused like any other bad feed,
 * so its agency keeps its live data and the refresh report says why.
 */
export const FEED_DOWNLOAD_MAX_BYTES = 256 * 1024 * 1024;
export const FEED_ZIP_ENTRY_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const FEED_ZIP_TOTAL_MAX_BYTES = 4 * 1024 * 1024 * 1024;
