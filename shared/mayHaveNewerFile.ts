/** The config's own fields (FeedMetaFields in pipeline/refreshMeta.ts, which isn't in the site build). */
export type NewerFile = {
  heldFeedStart?: string | null; refusedSince?: string | null; replacedTimetableEnd?: string | null; endedFileSeen?: string; feedCheckProblem?: string;
};

/**
 * CIV-7925, CIV-7943, CIV-7983: whether the agency may have a newer schedule file than the one Atlas shows, so a page or card gives
 * only the date the schedule ended. Either our check has seen one (held until its start date, refused by the release gate, or itself
 * ended), or our last check couldn't read the agency's file. Only a check that read the file and found nothing newer lets the page say
 * so. The one test, for the agency pages and the map's agency catalog. The end dates alone can't say: one file's calendar and its
 * stated end can differ (Mountain Line, Benton).
 */
export const mayHaveNewerFile = (c: NewerFile): boolean =>
  !!(c.heldFeedStart || c.refusedSince || c.replacedTimetableEnd || c.endedFileSeen || c.feedCheckProblem);
