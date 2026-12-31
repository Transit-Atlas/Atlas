import { agencyNames } from '../agencyName';
import { agencyPossessiveSentenceStart } from '../agencyArticle';
import { countOf, plural } from '../overflowText';
import { headwayAbout, headwayOrBetter, longGapAmount } from '../headwayText';
import { monthDay, shortDate } from '../dateText';

// N2 timetable-ended, N3 manual-timetable-ended
/** Shared user-facing copy for every expired-feed notice. */
// CIV-2896: the full sentence belongs to E1's page; the card shows it too until Ryan picks its short line (CARD_LINE_DRAFTS).
const scheduleEndedSentence = (agencyName: string, expDateStr?: string): string => {
  const { primary } = agencyNames(agencyName).card;
  return `${agencyPossessiveSentenceStart(primary)} schedule ended${expDateStr ? ` on ${expDateStr}` : ''}.`;
};
export const expiredFeedSentence = (agencyName: string, expDateStr?: string): string =>
  `${scheduleEndedSentence(agencyName, expDateStr)} Times shown may be out of date.`;
/** CIV-4443 (Ryan picked 1): a schedule over 90 days ended shows no times; the card says it ended, with the same sentence as N2.
 *  CIV-7943: only that where our check has seen a newer file, or couldn't read the agency's (CIV-7983). */
export const scheduleEndedNoFiguresNotice = (agencyName: string, expDateStr?: string, mayHaveNewerFile = false): string =>
  `${scheduleEndedSentence(agencyName, expDateStr)}${mayHaveNewerFile ? '' : ' Times will show again when the agency publishes a new schedule.'}`;

export function expiredFeedNotice(agencyName: string, expDateStr?: string, manualFeedSource = false): string {
  // N3 (Ryan): the kept-by-hand detail is in its explainer (E1's MANUAL_FEED piece, N76), not the notice.
  void manualFeedSource;
  return expiredFeedSentence(agencyName, expDateStr);
}

// N148 temporary-schedule (CIV-6069): the week the map reads is a holiday or break week for this route or agency. The one source for
// the route card, the agency card and the MCP. `until` is the last day of the temporary schedule; with none known
// there is no note (temporaryScheduleUntil).
export const temporaryScheduleNotice = (subject: 'route' | 'agency', until: string): string =>
  `This ${subject} is on a temporary schedule until ${monthDay(until)}.`;

/**
 * A time range kept on one line in running text (#1133): no break at its dash ("7–" / "11 PM") or before
 * its AM/PM. Word joiners hold the dash to its numbers and a no-break space holds the AM/PM; both are
 * invisible, so the words read and copy the same.
 */
export function keepRangeTogether(range: string): string {
  return range
    .replace(/\s*–\s*/g, '\u2060–\u2060')
    .replace(/ (AM|PM|a\.m\.|p\.m\.)/gi, '\u00a0$1');
}

/**
 * A route search row's words with every figure kept whole where the row wraps (CIV-6936, CIV-6954): "every 6 min", "22 and
 * 24 min", "one 60 min gap", "5 PM", and Compare's letter with its first word ("B every 6 min"). Only where a line may break
 * changes: the spaces become no-break spaces, so the words read and copy the same.
 */
export const keepFiguresTogether = (words: string): string => keepRangeTogether(words)
  .replace(/(\d) and (\d+) min\b/g, '$1\u00a0and\u00a0$2 min')
  .replace(/(\d) min\b(?: (gaps?)\b)?/g, (_all, n: string, gap?: string) => `${n}\u00a0min${gap ? `\u00a0${gap}` : ''}`)
  .replace(/\b(every) (\d)/gi, '$1\u00a0$2')
  .replace(/(\d) (trips?)\b/g, '$1\u00a0$2')
  .replace(/^([AB]) /, '$1\u00a0');

// N13 part-period-filter. CIV-1251 (Ryan, 2026-11-01): one sentence shape with N9, "This route runs every 45 min, only from
// 9 AM–1 PM.", and the rest of the period as a second sentence ("It has no trips from 6–7 AM.", "It runs less often after
// 9 AM."). A part the data can't tell about adds nothing: the sentence just stops.
export function selectedRouteFilterNotice(options: {
  /** The route's own filter value for the period; without one the notice names no frequency. */
  headway?: number | null;
  activeRange: string;
  periodRange: string;
  /** The period's parts outside the run of service, with their times formatted: no trips there, fewer, or unknown. */
  outside?: Array<{ service: 'none' | 'less' | 'unknown'; /** A part at the start: "6–7 AM". */ range?: string; /** A part at the end: "9 AM". */ after?: string }>;
}): string {
  const only = `only from ${keepRangeTogether(options.activeRange)}`;
  const lead = options.headway != null ? `This route runs ${headwayAbout(options.headway)}, ${only}.` : `This route runs ${only}.`;
  const where = (part: NonNullable<typeof options.outside>[number]) => (part.after != null ? `after ${keepRangeTogether(part.after)}` : `from ${keepRangeTogether(part.range ?? '')}`);
  const of = (service: 'none' | 'less') => (options.outside ?? []).filter(part => part.service === service).map(where).join(' or ');
  const rest = [of('none') && `It has no trips ${of('none')}.`, of('less') && `It runs less often ${of('less')}.`].filter(Boolean);
  return [lead, ...rest].join(' ');
}

// N8 no-trips-in-period, N11 not-in-period, N17 and N26 (CIV-1077: one sentence; CIV-1251 "no trips", as the stop card says): "This route has no trips from 6–9 AM."
export const noTripsText = (subject: 'route' | 'agency', when: string) => `This ${subject} has no trips ${when}.`;

const routeNoTripsText = (when: string) => noTripsText('route', when);

// N8 no-trips-in-period, N9 limited-in-period. CIV-1251: N13's shape, "This route runs only from 7–9 AM." The card already
// shows whether there is a number, so no sentence says so.
export function periodServiceNotice(periodRange: string, partial: boolean, activeRange?: string): string {
  return partial
    ? selectedRouteFilterNotice({ activeRange: activeRange || periodRange, periodRange })
    : routeNoTripsText(`from ${keepRangeTogether(periodRange)}`);
}

/**
 * CIV-1251: the stop card's N9 for a route the route card says runs only part of the period, in the row's value column.
 * CIV-3421 (Ryan, 2026-11-30: "2 trips from 7-9 but bolded same style as every 29 until 804 etc"): "2 trips from 7–9 PM"
 * where the trips are counted; "Runs only from 7–9 PM" on data without the counts.
 */
export function stopRunsOnlyText(activeRange: string, trips?: number | null): string {
  const range = keepRangeTogether(activeRange);
  return trips != null && trips > 0 ? `${countOf(trips, 'trip')} from ${range}` : `Runs only from ${range}`;
}

// N10 uneven-gaps (Ryan's wording, CIV-1202)
export function unevenServiceNotice(longestGap: number): string {
  return `Gaps between trips can be up to ${longGapAmount(longestGap)}.`;
}

// N7 no-route-line. CIV-2896: the full sentence is E6's lead; the card shows it too until Ryan picks its short line.
export const NO_ROUTE_SHAPE_SENTENCE = "This route’s line can’t be shown on the map because it’s missing from the agency’s data.";

export const NO_ROUTE_SHAPE_NOTICE = NO_ROUTE_SHAPE_SENTENCE;

// N16 retired (CIV-1784: Atlas shows no booking info; CIV-4684). The code is not reused.

// N11 not-in-period, N12 misses-filter
/** Notices name the chosen time of day, never "the selected period" (Ryan); `periodRange` is "6–9 AM", or null for no chosen time ("across the day"). */
export function selectedRouteOutsideFilterNotice(maxHeadway: number, periodRange: string | null): string {
  const when = periodRange ? keepRangeTogether(periodRange) : null;
  return maxHeadway === Infinity
    ? routeNoTripsText(when ? `from ${when}` : 'across the day')
    // CIV-1251: a threshold in a sentence reads "every 15 min or better" (docs/style/TEXT.md).
    : `This route doesn’t run ${headwayOrBetter(maxHeadway)} ${when ? `for all of ${when}` : 'across the day'}.`;
}

// N123 part-of-route-meets-filter (CIV-514; CIV-1251, Ryan 2026-11-01): the selected route misses the filter, but its shared
// stretch qualifies, as the shared-stretch overlay draws (failingRouteSharedRanges). Names the times, and the direction when
// only one is like this: "Northbound, only the shared stretch runs every 15 min or better from 3–7 PM."
export function selectedRoutePartMeetsFilterNotice(maxHeadway: number, periodRange: string | null, direction?: string): string {
  const when = periodRange ? `from ${keepRangeTogether(periodRange)}` : 'across the day';
  return `${direction ? `${direction}, only` : 'Only'} the shared stretch runs ${headwayOrBetter(maxHeadway)} ${when}.`;
}

// E1 outdated-schedule, paragraph 1 end (N2 and N3 versions); the rest of E1 is pieces (EXPLAINER_PIECES).
export const EXPIRED_FEED_EXPLANATION =
  'This is the latest schedule the agency has published that we could verify.';

// N77 check-history / E1 line 2. No last-checked or last-refreshed date (Ryan, CIV-1242), so N78 is gone.
export function expiredFeedCheckHistory(options: { count?: number; since?: string }): string {
  if (options.count != null && options.since && shortDate(options.since)) {
    return `We’ve checked for a new schedule ${options.count} ${plural(options.count, 'time')} since ${shortDate(options.since)}.`;
  }
  return '';
}

/** CIV-1052: a stop's own route that has no trips at the stop in the whole chosen period (Ryan, wording approved 2026-10-27). */
export function stopRouteNoTripsNotice(periodRange: string): string {
  return `No trips from ${keepRangeTogether(periodRange)}`;
}
