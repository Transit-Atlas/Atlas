/** The config's own fields (FeedMetaFields in pipeline/refreshMeta.ts, which isn't in the site build). */
export type NewerFile = { heldFeedStart?: string | null; refusedSince?: string | null; replacedTimetableEnd?: string | null };

/**
 * CIV-7925, CIV-7943: whether our check has seen a newer schedule file than the one Atlas shows: held until its start date, refused by
 * the release gate, or itself ended. The one test, for the agency pages and the map's agency catalog. The end dates alone can't say:
 * one file's calendar and its stated end can differ (Mountain Line, Benton).
 */
export const newerFileSeen = (c: NewerFile): boolean => !!(c.heldFeedStart || c.refusedSince || c.replacedTimetableEnd);
