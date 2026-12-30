import { isoDate, monthYearText, shortDate } from '../dateText';
import { agencyTodayYmd, earliestFeedExpiry, givesNoEndDate, isExpiredFeedExpiry, type SupplementalFeedExpiryEntry } from '../feedAvailability';
import { isTimetableStale } from '../timetableAge';
import type { AgencyPageSummary } from './types';

/** The year, month and day of an ISO or yyyymmdd date (match groups 1 to 3), or null. */
function dateParts(value: string | null | undefined): RegExpExecArray | null {
  return value ? /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value) : null;
}

/**
 * The page footer in plain words: what the numbers are based on, when Atlas added the timetable and how long it runs,
 * and when Atlas last updated the page. A clause whose date is missing is left out; an ended timetable says so.
 */
// N25 listing-ended (Ryan's exact text, CIV-1011). One definition for the agency page and the map (content/noticeCopy re-exports it).
// Ryan: "ended is past but ends is upcoming": "ends" before the listing-end date (agency-local), "ended" from it on.
export const listingEndedNotice = (date: string, ended: boolean) => `This agency’s scheduled service for most routes ${ended ? 'ended' : 'ends'} ${date}, and they haven’t released updated data.`;
/** Whether the listing-end date (yyyymmdd) has arrived, given today's agency-local yyyymmdd. */
export const listingEndHasPassed = (listingEndedOn: string, todayYmd: string) => todayYmd >= listingEndedOn;
// N112 listing-ended-page (Ryan's exact text, CIV-1055): agency pages only, when the timetable has a through date.
// Cards and notices keep N25.
export const listingEndedPageLine = (through: string, date: string, ended: boolean) => `This schedule covers service until ${through}, but most of its routes ${ended ? 'ended' : 'end'} ${date}.`;

// CIV-3115 (Ryan's exact text, 2026-11-27): a feed that gives no end date, and the warning once its timetable hasn't changed
// for TIMETABLE_STALE_MONTHS (shared/config). Without the warning, only the first sentence.
export const NO_END_DATE_LEAD = 'Based on the agency’s published schedule, which has no end date.';
export const timetableStaleLine = (monthYearText: string) => `The agency hasn’t changed its timetable since ${monthYearText}, so it may be out of date.`;
// CIV-3115 (Ryan's exact text, 2026-11-27): the MCP's "schedule valid through" for a feed with no end date, with the same
// warning as the page once its timetable hasn't changed for TIMETABLE_STALE_MONTHS.
export const NO_END_DATE_SHORT = 'no end date';
// CIV-5548 (Ryan picked 1, 2026-12-14; Editorial's words): a feed whose end date rolls about a month ahead of a blanket-year
// calendar (noFeedEndRolling) has no fixed end either; the plain lines above stay for feeds that give none at all.
export const ROLLING_END_LEAD = 'Based on the agency’s published schedule, which has no fixed end date. The agency keeps it published about a month ahead.';
export const ROLLING_END_SHORT = 'no fixed end date, renewed about a month ahead';
/** CIV-5548: the short "no end date" words for an agency, by the kind of no end date it has. */
export const noEndDateShort = (a: { noFeedEndRolling?: boolean }) => a.noFeedEndRolling ? ROLLING_END_SHORT : NO_END_DATE_SHORT;
/**
 * CIV-5569: the schedule end a card's report sends ("Schedule covers until"): the earliest feed's end, or "no end date" when
 * that end is a placeholder (givesNoEndDate, CIV-3115/CIV-5281). The cards read earliestFeedExpiry as it stands, so
 * Petaluma's report said 2099-12-31.
 */
export function scheduleCoversUntilText(a: SupplementalFeedExpiryEntry & { noFeedEnd?: boolean; noFeedEndRolling?: boolean; timezone?: string | null }, todayYmd: string = agencyTodayYmd(a)): string {
  const end = earliestFeedExpiry(a);
  if (givesNoEndDate({ noFeedEnd: a.noFeedEnd, end }, todayYmd)) return noEndDateShort(a);
  return isoDate(end) ?? 'unknown';
}

export function noEndDateValidThrough(a: { timetableChangedAt?: string | null; noFeedEndRolling?: boolean }, todayYmd: string): string {
  const changed = isTimetableStale(a.timetableChangedAt, todayYmd) ? monthYearText(a.timetableChangedAt) : null;
  return changed ? `${noEndDateShort(a)}; ${timetableStaleLine(changed).replace(/^The /, 'the ').replace(/\.$/, '')}` : noEndDateShort(a);
}

export function agencyDatesText(a: Pick<AgencyPageSummary, 'lastRefreshedAt' | 'validThrough' | 'listingEndedOn' | 'timezone' | 'noFeedEnd' | 'noFeedEndRolling' | 'timetableChangedAt' | 'mayHaveNewerFile'>, releaseDate: string | null, todayYmd: string = agencyTodayYmd(a)): string {
  const published = shortDate(a.lastRefreshedAt);
  const release = shortDate(releaseDate);
  // CIV-6256: most routes ending on the schedule's own last day is that day said twice.
  const listingEnded = a.listingEndedOn && a.listingEndedOn === a.validThrough?.replace(/-/g, '') ? null : shortDate(a.listingEndedOn);
  if (givesNoEndDate({ noFeedEnd: a.noFeedEnd, end: a.validThrough }, todayYmd)) {
    // CIV-3115 (CIV-5281: or an end past the placeholder cap): no made-up end date. The warning names the month the timetable last changed.
    const changed = isTimetableStale(a.timetableChangedAt, todayYmd) ? monthYearText(a.timetableChangedAt) : null;
    const datesClause = listingEnded ? listingEndedNotice(listingEnded, listingEndHasPassed(a.listingEndedOn!, todayYmd))
      : published ? `This schedule was added on ${published}.` : '';
    return [a.noFeedEndRolling ? ROLLING_END_LEAD : NO_END_DATE_LEAD, changed ? timetableStaleLine(changed) : '', datesClause, release ? `This page was last updated ${release}.` : ''].filter(Boolean).join(' ');
  }
  const through = shortDate(a.validThrough);
  // The map's rule (isAgencyFeedExpired): ended from the day after the last day, in the agency's own date.
  const datesClause = through && isExpiredFeedExpiry(a.validThrough, todayYmd)
    // CIV-7925: the second half is untrue once our check has seen a newer file, and unknown where it couldn't read the agency's (CIV-7983).
    ? `This schedule ended on ${through}${a.mayHaveNewerFile ? '' : '; the agency hasn’t published a newer one yet'}.`
    // N112 with a through date, else N25 (CIV-1055): "covers service until" alone would overstate a timetable whose routes mostly stopped.
    : listingEnded && through ? listingEndedPageLine(through, listingEnded, listingEndHasPassed(a.listingEndedOn!, todayYmd))
    : listingEnded ? listingEndedNotice(listingEnded, listingEndHasPassed(a.listingEndedOn!, todayYmd))
    // CIV-1814 item 5 (Ryan: "This schedule was added on X and covers service until X"): the day Atlas added it, not the agency's.
    : published && through ? `This schedule was added on ${published} and covers service until ${through}.`
    : published ? `This schedule was added on ${published}.`
    : through ? `This schedule covers service until ${through}.`
    : '';
  return ["Based on the agency’s published schedule.", datesClause, release ? `This page was last updated ${release}.` : ''].filter(Boolean).join(' ');
}

/** "2026-10-12" from an ISO or yyyymmdd date; null when unusable. */
export function formatIso(value: string | null | undefined): string | null {
  const m = dateParts(value);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
