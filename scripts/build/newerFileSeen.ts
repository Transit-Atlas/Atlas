/**
 * CIV-7925: whether our check has seen a newer schedule file than the one an agency's page shows, so the page doesn't say the
 * agency hasn't published one. Read from the config at every site build, not saved with the page figures: a hold that starts or
 * clears between two map updates shows at the next deploy.
 */
import { readFileSync } from 'node:fs';
import type { AgencyPageSummary } from '../../shared/agencyPages';

/** The config's own fields (FeedMetaFields in pipeline/refreshMeta.ts, which isn't in the site build). */
type NewerFile = { heldFeedStart?: string | null; refusedSince?: string | null; replacedTimetableEnd?: string | null };

/**
 * A newer file is held until its start date, was refused by the release gate, or has itself ended. The end dates alone can't
 * say: one file's calendar and its stated end can differ (Mountain Line, Benton).
 */
export const newerFileSeen = (c: NewerFile): boolean => !!(c.heldFeedStart || c.refusedSince || c.replacedTimetableEnd);

export function withNewerFileSeen(agencies: AgencyPageSummary[], configDir = 'config/agencies'): AgencyPageSummary[] {
  return agencies.map(a => newerFileSeen(JSON.parse(readFileSync(`${configDir}/${a.slug}.json`, 'utf8')) as NewerFile) ? { ...a, newerFileSeen: true } : a);
}
