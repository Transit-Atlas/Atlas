import { EXPIRED_FEED_EXPLANATION, NO_ROUTE_SHAPE_SENTENCE, expiredFeedSentence } from './routeCardNotices';
import { FIRST_LAST_TRIP_ALLOWANCE_SENTENCE, STILL_BEING_VERIFIED, WEEKDAY_VARIATION_SENTENCE, onlyOnBetaText } from './cards';
import { LATE_LIMIT_TEXT } from '../liveWording';
import { type LiveDiversion } from '../liveDashboard';
import { agencyNames } from '../agencyName';
import { agencyPossessive, agencyPossessiveSentenceStart, agencySentenceStart } from '../agencyArticle';
import { longDate } from '../dateText';

// ---- Explainers: the Learn more panels (InfoPanel), E1 to E8 ----
/** Each panel's code and title; the panel text is below, in the panel's own order. */
export const EXPLAINERS = {
  'outdated-schedule': { code: 'E1', title: 'Outdated schedule' },
  'new-schedule-data': { code: 'E2', title: 'New schedule data' },
  'corrected-data': { code: 'E3', title: 'Corrected data' },
  'beta-rollout': { code: 'E4', title: 'Beta testing' },
  'route-data-quality': { code: 'E5', title: 'Route data quality' },
  'no-route-shape': { code: 'E6', title: 'Route map unavailable' },
  'edge-gap-allowance': { code: 'E7', title: 'First and last trips' },
  'weekday-variation': { code: 'E8', title: 'Weekday variation' },
  'route-rating': { code: 'E9', title: 'Route rating' },
  /** E10 (CIV-1978): title and paragraph 2 approved by Ryan (2026-11-20). */
  'official-data': { code: 'E10', title: 'Official data' },
  /** E11 (CIV-2222): title Ryan's pick, "Late departures" (2026-11-25). */
  'late-limit': { code: 'E11', title: 'Late departures' },
  /** E12 (CIV-3478): title Ryan's pick, "Service change" (2026-11-30). */
  'service-change': { code: 'E12', title: 'Service change' },
  /** E13 (CIV-6069): opened by the temporary-schedule note's Learn more, on a route card or an agency card. */
  'temporary-schedule': { code: 'E13', title: 'Temporary schedule' },
} as const;

export type HelpTopic = keyof typeof EXPLAINERS;

// ---- Explainer paragraph 1, one per explainer (Ryan's approved text, CIV-1051) ----
// Paragraphs 2 and 3 are shared pieces, below. E1's lead is the notice plus EXPIRED_FEED_EXPLANATION;
// E3's is the agency's correction note; E6's is N7 itself.
// E1, N2 and N3 version: the full sentence, then why it's still shown.
export const expiredFeedPanelLead = (agencyName: string, expDateStr?: string): string =>
  `${expiredFeedSentence(agencyName, expDateStr)} ${EXPIRED_FEED_EXPLANATION}`;

// E1, N25 version (CIV-1051): "ends" before the listing-end date, "ended" from it on. Paragraphs 2 and 3 are N2's.
export function listingEndedPanelLead(agencyName: string, date: string, ended: boolean): string {
  const { primary } = agencyNames(agencyName).card;
  return `${agencyPossessiveSentenceStart(primary)} scheduled service for most routes ${ended ? 'ended' : 'ends'} ${date}, and they haven’t released updated data. The map shows the last full week in their schedule, for every route.`;
}

// E2 (Ryan, CIV-1814 item 5, 2026-11-17): the day Atlas added the schedule, as on agency pages, and the cards' status note.
export const newScheduleDataLead = (agencyName: string, onMapOn?: string | null) =>
  `${agencyPossessiveSentenceStart(agencyNames(agencyName).card.primary)} new schedule was added${onMapOn ? ` on ${onMapOn}` : ''}, and ${STILL_BEING_VERIFIED}.`;

// E4
export const betaRolloutLead = (agencyName: string) => onlyOnBetaText(agencySentenceStart(agencyNames(agencyName).card.primary));

// E5
export const ROUTE_DATA_QUALITY_LEAD = "Part of this route’s line on the map may be missing or drawn in the wrong place.";

// E6: N7's full sentence (CIV-2896: its own, not the card line).
export const NO_ROUTE_SHAPE_LEAD = NO_ROUTE_SHAPE_SENTENCE;

// E7: N14's full sentence, then the allowance (CIV-1077); 10 minutes is EDGE_GAP_ALLOWANCE_MINUTES (shared/tierDeterminer.ts).
export const EDGE_GAP_ALLOWANCE_LEAD = `${FIRST_LAST_TRIP_ALLOWANCE_SENTENCE} That trip can come up to 10 minutes later than usual.`;

// E8: N1's full sentence, then one more sentence.
export const WEEKDAY_VARIATION_LEAD = `${WEEKDAY_VARIATION_SENTENCE} Some weekdays run more or less often than others.`;

// E9 (CIV-1199, Ryan 2026-11-14, word for word): N12's full sentence with its live values, then one more sentence.
// CIV-2896: the card passes the full sentence (CardNotice.pageText), never its own card line.
export const routeRatingLead = (filterNotice: string) => `${filterNotice} A part of the route runs less often than the rest.`;

// E11 (CIV-2222, Ryan 2026-11-25, word for word; the whole page, no third paragraph: "Do we need a third paragraph then", then "1").
export const LATE_LIMIT_LEAD = 'We check each vehicle’s location once per minute. The departure times can be up to 30 seconds off, so we add a 30 second buffer to the limit to allow for this.';

// E13 (CIV-6069): what a temporary schedule is. Paragraph 2 is X18; nothing for the reader to do, so no paragraph 3.
export const TEMPORARY_SCHEDULE_LEAD = 'Agencies sometimes run a different schedule for a short time, such as over the holidays or a school break.';

// E12 (CIV-3478, Ryan 2026-11-30: "This is an explainer tho so lol should we not be explaining right", "the Toronto Transit Commission
// is replacing X on the Y with Z"; route named "the 509 Harbourfront", his pick "2"; "weekly figures" dropped as confusing). Every part is filled in from the one stored
// diversion (LIVE_DIVERSIONS) and the agency's full name, so a future replacement reads right with no new wording.
// Three paragraphs (Ryan, 2026-11-30: "I asked for 3 paras so why is there 2 now"); paragraph 2 one sentence with the date in it
// ("Can the secon para be one sentence instead tho like instead of 2").
/** E12 paragraph 1: what can't be compared and why. */
export const serviceChangeLead = (d: LiveDiversion): string =>
  `We can’t compare this week with last week while ${d.replacement} replace ${d.vehicles} on this route.`;

/** E12 paragraph 2: who is replacing what, where, until when (Ryan, 2026-11-30: "with buses east of spadina" is confusing; "between x and y", "1 is mihch better"). */
export const serviceChangeP2 = (d: LiveDiversion, agencyName: string): string =>
  `The ${agencyName} is replacing ${d.vehicles} with ${d.replacement} on the ${d.route} ${d.routeName} between ${d.stretchStart} and ${d.stretchEnd} until ${longDate(d.to)}.`;

/** E12 paragraph 3's last two sentences, after X17. The first is Ryan's own words (2026-11-30), with what runs instead from the stored diversion. */
export const serviceChangeP3After = (d: LiveDiversion): string =>
  `Because the replacement ${d.replacement} aren’t included in the schedule, we’re unable to match them to their scheduled departures. We’ll bring the comparison back when the change ends.`;

// ---- Explainer pieces (CIV-1061): every paragraph 2 and 3 sentence, written once ----
/** Where a paragraph-3 piece's links go, in order. */
export type ExplainerLink = 'agency-website' | 'report-schedule' | 'report-data' | 'technical-details';

type ExplainerPieceDef = {
  /** Permanent code (X1, X2…), never reused, like N and E codes. */
  code: string;
  text: string;
  /** Paragraph 3 only: the links under it. */
  links?: readonly ExplainerLink[];
  /** Paragraph 3 only: shown only when the agency has a website (its only link is the website). */
  needsWebsite?: boolean;
};

export const EXPLAINER_PIECES = {
  // Paragraph 2: what we're doing about it.
  WEEKLY_CHECK: { code: 'X1', text: "We check for new schedules every week." },
  /** N76: the kept-by-hand version of WEEKLY_CHECK. */
  MANUAL_FEED: { code: 'X2', text: "This agency doesn’t publish a feed we can check automatically. We update it when a newer file is provided and verified." },
  VERIFYING_NEW_SCHEDULE: { code: 'X3', text: "We’re verifying it for missing service and other errors, and we’ll correct anything we find." },
  CORRECTED_BEFORE_MAP: { code: 'X4', text: "We correct errors like this before a schedule goes on the map." },
  VERIFYING_BETA: { code: 'X5', text: "We’re still verifying its schedule, and some routes or times may change." },
  FREQUENCY_FROM_TIMETABLE_LINE_WRONG: { code: 'X6', text: "We still show the route. Its frequency on this card comes from the schedule and is still accurate." },
  FREQUENCY_FROM_TIMETABLE_NO_LINE: { code: 'X7', text: "We still show the route on this card. Its frequency comes from the schedule and is still accurate." },
  MIDDAY_GAPS: { code: 'X8', text: "Many routes start or end their day with one longer gap. Gaps in the middle of the day don’t get this allowance." },
  WEEKDAYS_SEPARATE: { code: 'X9', text: "We check each weekday separately, which means one busier day can’t make the route look more frequent than it usually is." },
  // Paragraph 3: what the reader can do.
  AGENCY_WEBSITE_NEWER: { code: 'X10', text: "A newer schedule may be on the agency’s website.", links: ['agency-website', 'report-schedule'] },
  AGENCY_WEBSITE_CURRENT: { code: 'X11', text: "The agency’s website has its current schedule.", links: ['agency-website'], needsWebsite: true },
  AGENCY_WEBSITE_EACH_DAY: { code: 'X12', text: "The agency’s website has each day’s schedule.", links: ['agency-website'], needsWebsite: true },
  REPORT_BELOW: { code: 'X13', text: "If something still looks wrong, report it below.", links: ['report-data', 'technical-details'] },
  REPORT_WITH_FLAG: { code: 'X14', text: "If something looks wrong, report it with the flag on this card." },
  // Paragraph 2 of E9 (CIV-1199), after X9.
  STRETCH_AND_BRANCHES_SEPARATE: { code: 'X15', text: "We check the shared stretch and each branch separately, which means one busier part can’t make the whole route look more frequent than it is." },
  // Paragraph 2 of E10 (CIV-1978), approved word for word by Ryan (2026-11-20).
  OFFICIAL_DATA_AS_PUBLISHED: { code: 'X16', text: "We show this data as the agency published it." },
  // Paragraph 3's first sentence of E12 (CIV-3478, Ryan 2026-11-30); serviceChangeP3After adds the rest from the stored diversion.
  WEEKLY_FIGURES_NEED_SCHEDULE: { code: 'X17', text: 'We match each vehicle to a trip in the schedule.' },
  // Paragraph 2 of E13 (CIV-6069): how Atlas knows, and when it says nothing.
  TEMPORARY_SCHEDULE_KNOWN: { code: 'X18', text: 'We know it’s temporary because the agency’s own schedule goes back to usual service after the date on the card. If its schedule ends before usual service returns, we don’t show this note.' },
} as const satisfies Record<string, ExplainerPieceDef>;

export type ExplainerPiece = keyof typeof EXPLAINER_PIECES;

export const pieceText = (piece: ExplainerPiece): string => EXPLAINER_PIECES[piece].text;

/** E1 opened from N3 (a schedule kept by hand) swaps its paragraph 2. */
export type ExplainerLayoutKey = HelpTopic | 'outdated-schedule-manual';

/** Each explainer after its own paragraph 1: its paragraph-2 piece(s), then at most one paragraph-3 piece. */
export const EXPLAINER_LAYOUT: Record<ExplainerLayoutKey, { p2: readonly ExplainerPiece[]; p3?: ExplainerPiece }> = {
  'outdated-schedule': { p2: ['WEEKLY_CHECK'], p3: 'AGENCY_WEBSITE_NEWER' },
  'outdated-schedule-manual': { p2: ['MANUAL_FEED'], p3: 'AGENCY_WEBSITE_NEWER' },
  'new-schedule-data': { p2: ['VERIFYING_NEW_SCHEDULE'], p3: 'AGENCY_WEBSITE_CURRENT' },
  'corrected-data': { p2: ['CORRECTED_BEFORE_MAP'], p3: 'REPORT_BELOW' },
  'beta-rollout': { p2: ['VERIFYING_BETA'] },
  'route-data-quality': { p2: ['FREQUENCY_FROM_TIMETABLE_LINE_WRONG'], p3: 'REPORT_WITH_FLAG' },
  'no-route-shape': { p2: ['FREQUENCY_FROM_TIMETABLE_NO_LINE'], p3: 'REPORT_WITH_FLAG' },
  'edge-gap-allowance': { p2: ['MIDDAY_GAPS'] },
  'weekday-variation': { p2: ['WEEKDAYS_SEPARATE'], p3: 'AGENCY_WEBSITE_EACH_DAY' },
  'route-rating': { p2: ['STRETCH_AND_BRANCHES_SEPARATE'], p3: 'REPORT_WITH_FLAG' },
  // E10: no "agency's website has its current schedule" line or link: Atlas never points riders elsewhere to plan or book (DECISIONS 2026-11-24).
  'official-data': { p2: ['OFFICIAL_DATA_AS_PUBLISHED'] },
  // E11: Ryan's two sentences are the whole page (2026-11-25): nothing for the reader to do, so no paragraph 3.
  'late-limit': { p2: [] },
  // E12: Ryan's two paragraphs are the whole page: nothing for the reader to do.
  // E12: paragraph 2 is the stored diversion's sentence (serviceChangeP2); paragraph 3 explains the matching, with no links.
  'service-change': { p2: [], p3: 'WEEKLY_FIGURES_NEED_SCHEDULE' },
  'temporary-schedule': { p2: ['TEMPORARY_SCHEDULE_KNOWN'] },
};

/**
 * Which explainer each notice's Learn more opens (N-code to panel). Every Learn-more notice is listed here; components
 * ask explainerFor(code) instead of naming a panel, and a test fails on a Learn more with no pairing.
 */
export const NOTICE_EXPLAINERS = {
  N1: 'weekday-variation',
  N2: 'outdated-schedule',
  N3: 'outdated-schedule',
  N4: 'new-schedule-data',
  N5: 'corrected-data',
  N6: 'route-data-quality',
  N7: 'no-route-shape',
  N14: 'edge-gap-allowance',
  /** CIV-1199 case 1: only when every row meets the filter but a part of the route doesn't (routeCardNotices learnMore). */
  N12: 'route-rating',
  N131: 'official-data',
  /** CIV-2222 line B: an agency with no published on-time window (Live's week figures). */
  N133: 'late-limit',
  /** CIV-3478: a diversion-held route's line (Studio's Live card). */
  // N134 diversion-held (DIVERSION_LINE, shared/liveDashboard.ts)
  N134: 'service-change',
  /** An agency's own rollout note from its config (none set today); the beta-only notices link to beta instead. */
  N19: 'beta-rollout',
  N21: 'new-schedule-data',
  N22: 'corrected-data',
  N25: 'outdated-schedule',
  /** CIV-6069: the route card's and the agency card's note. */
  N148: 'temporary-schedule',
} as const satisfies Record<string, HelpTopic>;

export type LearnMoreCode = keyof typeof NOTICE_EXPLAINERS;

export const explainerFor = (code: LearnMoreCode): HelpTopic => NOTICE_EXPLAINERS[code];

// N126 on-demand-partial: on-demand coverage is partial, so a place with no shading isn't read as having no service. Shown as
// the map key's last line and under On-demand in the Mode menu (CIV-23; Ryan's word-for-word OK, 2026-11-11).
export const ON_DEMAND_PARTIAL_COVERAGE = 'Some on-demand zones aren\u2019t on the map yet.';

// N131 official-data-only (CIV-1978; Ryan, 2026-11-20, word for word: "Actually 2 but as one sentence with a comma and the
// Learn More link"): an on-demand service whose stops come only from the agency's official data, which can't be checked
// against another source. Shown at the foot of the on-demand card for the services in ON_DEMAND_OFFICIAL_DATA_ONLY.
// CIV-2896: the full sentence is E10's lead; the card shows it too until Ryan picks its short line.
const officialDataOnlySentence = (agencyName: string): string =>
  `This on-demand service’s stops are from ${agencyPossessive(agencyNames(agencyName).card.primary)} official data, and their accuracy can’t be confirmed.`;

export const officialDataOnlyNotice = officialDataOnlySentence;

// E10's lead: N131's full sentence.
export const officialDataLead = officialDataOnlySentence;

// N133 no-published-window (CIV-2222 line B; Ryan's word-for-word OK): under Live's week figures, for an agency that publishes
// no on-time window, with Learn more opening E11. 5½ min is LATE_LIMIT_TEXT.
export const noPublishedWindowNotice = (agencyName: string): string =>
  `${agencySentenceStart(agencyNames(agencyName).card.primary)} doesn’t publish its on-time window, so Atlas counts late as ${LATE_LIMIT_TEXT} behind schedule.`;
