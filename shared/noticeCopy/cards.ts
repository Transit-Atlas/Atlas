import { BACK_PLACES, backLinkLabel } from '../backLinks';
import { MODE_VEHICLES } from '../modeVehicles';
import { PERIOD_LABELS, type PeriodKey } from '../config';
import { clockTime } from '../timeText';
import { dayInSentence } from '../dayTypes';
import { plural } from '../overflowText';
import { searchPlaceholder } from './emptyStates';
import { agencyPreviewOnly, type ShowsEntry } from '../agencyShows';
import { FEATURE_NAMES } from '../pageNames';
import { devPlaceholder } from '../devPlaceholder';

// ---- Route card ----
// N1 weekday-variation. CIV-2896: the full sentence opens E8; the card shows it too until Ryan picks its short line.
export const WEEKDAY_VARIATION_SENTENCE = "This route’s weekday schedules vary by day.";

export const WEEKDAY_VARIATION_NOTICE = WEEKDAY_VARIATION_SENTENCE;

// N15 variants
/** "Includes variants 51A, 51B" (beta route variants). */
export const variantsIncludedNotice = (shortNames: string) => `Includes variants ${shortNames}`;

// N14 first-last-allowance
/** The route card's notice when a row's frequency allows a longer first or last trip (CIV-1916: said once, never on the row). */
// CIV-2896: the full sentence opens E7; the card shows it too until Ryan picks its short line.
export const FIRST_LAST_TRIP_ALLOWANCE_SENTENCE = "This route’s frequency allows a slightly longer wait for the first or last trip of the day.";

export const FIRST_LAST_TRIP_ALLOWANCE_HINT = FIRST_LAST_TRIP_ALLOWANCE_SENTENCE;

// ---- Route and agency cards ----
// N6 route-shape-problem
/** A route whose line had a confirmed shape problem in the source feed (shared/routeDataQuality.ts has the code). */
export const ROUTE_DATA_QUALITY_WARNING_MESSAGE =
  "This route’s line on the map may be incomplete because of an error in the agency’s data.";

/** N108, N20 and E4's lead (CIV-1077: one sentence): "This agency is only available on Atlas beta." */
export const onlyOnBetaText = (subject: string) => `${subject} is only available on Atlas beta.`;

// N108 beta-agency (replaces N19's wording; Ryan)
export const BETA_ROLLOUT_NOTICE = onlyOnBetaText('This agency');

// N20 beta-on-demand
/** The same for an on-demand service on the beta site; Ryan's approval named the agency notice only, so this one is unchanged. */
export const BETA_SERVICE_ROLLOUT_NOTICE = onlyOnBetaText('On-demand service');

/** N20 and N108's link (Ryan): the same page on the beta site; never preview, and not shown on beta itself. */
export const VIEW_ON_BETA = 'View';

/** The agency's rollout notice: its own (an on-demand service's), else the beta-only agency one. */
export function getRolloutNotice(agency: ShowsEntry & { rolloutNotice?: string }): string | undefined {
  return agencyPreviewOnly(agency) ? (agency.rolloutNotice ?? BETA_ROLLOUT_NOTICE) : agency.rolloutNotice;
}

// N4 new-schedule (route), N21 new-schedule (agency)
/** The route card and the agency card word these for what they show (CIV-941). */
/** A new schedule's status note (cards and E2): data-specific, so not a disclaimer (TEXT.md, Words; Ryan, 2026-11-17). */
export const STILL_BEING_VERIFIED = 'is still being verified';

export const NEW_SCHEDULE_DATA_NOTICE = { route: `This route’s new schedule ${STILL_BEING_VERIFIED}.`, agency: `This agency’s new schedule ${STILL_BEING_VERIFIED}.` } as const;

// N5 corrected (route), N22 corrected (agency)
export const CORRECTED_DATA_NOTICE = { route: "We corrected an error in this route’s schedule.", agency: "We corrected an error in this agency’s schedule." } as const;

// N23 routes-outside-show
export const routesOutsideFiltersNotice = (count: number) => `${count} ${plural(count, 'route')} outside your filters.`;

// N24 routes-outside-hide
export const ROUTES_OUTSIDE_FILTERS_NOTICE = 'These routes are outside your filters.';

// N31 on-demand-not-mapped
/** An on-demand agency whose zone isn't drawn (the card's on-demand pill). */
export const ON_DEMAND_NOT_MAPPED_NOTE = "This agency’s on-demand service runs by request in a zone that isn’t on the map yet.";

// N32 zone-part-not-mapped
/** "This service's north zone isn't on the map yet." */
// CIV-4918: several parts read "aren't" ("Sherwood, Conway and Hensley zones aren't on the map yet").
export const notOnMapYetNotice = (missing: string) => {
  const part = missing.replace(/^the /, '');
  const plural = /\b(zones|areas)$/.test(part) || /\band\b/.test(part);
  return `This service’s ${part} ${plural ? 'aren’t' : 'isn’t'} on the map yet.`;
};

// N70 report-form-hint
/** The report form's line under its title (CIV-1814 item 6, Ryan): where a card's numbers can be clicked to flag them (beta,
 * FEATURES.cardClickToFlag), it says so; elsewhere it doesn't promise what the card can't do. */
export const reportFormHint = (cardClickToFlag: boolean) => (cardClickToFlag ? 'Choose what’s wrong, or click the number on the card that’s wrong.' : 'Choose what’s wrong.');

// N135 report-map-spot-question
/** The question over the report form's choices when it opens from the map's right-click menu (CIV-4660). */
export const REPORT_MAP_SPOT_QUESTION = 'What’s wrong at this spot?';

// N69 report-needs-detail
export const REPORT_NEEDS_FREQUENCY_DETAIL = 'Select at least one frequency detail.';

// N69 report-needs-reason
export const REPORT_NEEDS_REASON = 'Select a reason or describe what’s wrong.';
/** N143 report-form-question (CIV-4697, moved from reportButton; "what’s wrong", as the form's hint says): the question above a category's reasons. */
export const REPORT_CATEGORY_QUESTION = {
  route: 'What’s wrong with this route?',
  stop: 'What’s wrong with this stop?',
  filter: 'What’s wrong with the map, filter or search?',
  live: 'What’s wrong with the Live vehicle information?',
} as const;
/** N144 report-details: the details box's label note, a short word that is true at that moment, and its placeholder. */
export const REPORT_DETAILS_REQUIRED = 'Required';
export const REPORT_DETAILS_OPTIONAL = 'Optional';
export const REPORT_DETAILS_PLACEHOLDER = 'Describe what you saw and what you expected.';

// ---- History ----
// N53 history-trip-time
/** Ryan's wording, 2026-11-12 (CIV-1127): about the length of the frequency box's sentence. */
export const HISTORY_TRIP_TIME_NOTE = 'This compares one typical weekday trip, end to end, over the same stops and path.';

// CIV-4851, CIV-6036: the note on a History row whose figure was read the older way. A draft until Ryan OKs the words: the
// dev server shows it as a placeholder, and nothing shows on beta, preview and public.
export const HISTORY_OLDER_READING_NOTE = devPlaceholder('CIV-6036 draft: Read with an older method, so it can’t always be compared with other schedules.');

// N56 history-order
export const HISTORY_ROUTE_ORDER_NOTE = 'Biggest changes first';

// History's own labels, moved here with the same words (CIV-451, approved by Ryan 2026-11-13).
/** The History panel's title. */
export const HISTORY_TITLE = 'Historical service';

/** The History button's screen-reader name, off and on. */
export const HISTORY_BUTTON_LABEL = FEATURE_NAMES.history;

export const HISTORY_BUTTON_ACTIVE_LABEL = backLinkLabel(BACK_PLACES.frequencyMap);

/** The agency card's back link in History: the map's word for the agency list (CIV-1462). */
export const HISTORY_BACK_TO_AGENCIES = BACK_PLACES.agencies;

/** The year slider's hover hint and screen-reader name. */
export const HISTORY_YEAR_HINT = 'Older to newer';

export const HISTORY_YEAR_LABEL = 'History year';

/** The route chart's expand button and its window's screen-reader name. */
export const HISTORY_EXPAND_CHART = 'Expand chart';

export const HISTORY_CHART_LABEL = 'Route history chart';

/** The search box in History before an agency is open. */
export const HISTORY_AGENCY_SEARCH_PLACEHOLDER = searchPlaceholder('an agency');

/** Ryan's wording (CIV-1127): the frequency change box's sentence on weekdays. */
export const HISTORY_FREQUENCY_CHANGE_NOTE = 'This compares the oldest and newest weekday schedules available for this route.';

/** The frequency change box's sentence on Saturday or Sunday (Ryan approved word for word, CIV-1436, 2026-11-13; the weekday sentence stays his CIV-1127 wording). */
export const historyWeekendFrequencyChangeNote = (day: 'Saturday' | 'Sunday') =>
  `This compares the oldest and newest ${dayInSentence(day)} schedules available for this route.`;

/** A History row whose weekend day has no trips at all: docs/style/TEXT.md's approved "a route that doesn't run reads 'no trips'" (CIV-1251). */
export const HISTORY_NO_TRIPS_LABEL = 'no trips';

/**
 * N127 no-trips-in-period (CIV-471, Ryan approved word for word 2026-11-13: "No {period} {vehicles}"): a History row whose
 * year ran no trip at all in the chosen period. The period is its shared name in lower sentence case (AM and PM stay
 * capitals); the vehicle word is by the route's effective mode. A mode with no word here gets none: its row stays blank.
 */
const NO_TRIPS_VEHICLES = MODE_VEHICLES;

export function noTripsInPeriodText(period: string, mode: number | null): string | null {
  const vehicles = mode == null ? undefined : NO_TRIPS_VEHICLES[mode];
  const name = PERIOD_LABELS[period as PeriodKey];
  return vehicles && name ? `No ${name.replace(/^\p{Lu}(?=\p{Ll})/u, c => c.toLowerCase())} ${vehicles}` : null;
}

/**
 * The period name above the route card's chart, with the hovered hour beside it (#1819, CIV-2949: Ryan, 2026-11-25,
 * picked "Hour beside the period name, no hover text": "PM peak · 5 PM" on hover, plain "PM peak" otherwise).
 * Wording pending Ryan's word-for-word OK.
 */
export const periodWithHourText = (period: PeriodKey, hour: number | null | undefined): string =>
  hour == null ? PERIOD_LABELS[period] : `${PERIOD_LABELS[period]} · ${clockTime(hour * 60)}`;

/** Above an agency's History list when no route has the picked weekend day's values by time of day (Ryan approved word for word, CIV-1436, 2026-11-13). */
export const historyWeekendPeriodsMissingNote = (day: 'Saturday' | 'Sunday') =>
  `${day} values by time of day aren’t available for this agency yet.`;

// CIV-6221 (Ryan, 2026-12-20, picked 1: "1 but reword the explanation to not use a ;"): a stop time Atlas worked out, for an agency whose
// feed times only some stops, reads "about 7:42 AM" with a dotted underline and this explanation. The stop card and the MCP's note read it from here.
export const ESTIMATED_TIME_PREFIX = 'about ';
export const ESTIMATED_TIME_HINT = 'The agency times only some stops. Atlas worked this time out from the distance between them.';
