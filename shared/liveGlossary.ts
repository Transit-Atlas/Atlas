/**
 * The Live terms: the one home for their words. The Live agency and route pages' "How this is measured" lines
 * (src/apps/live/components/methodLines.tsx) are built from these pieces, and the Docs page's Glossary shows LIVE_GLOSSARY.
 * Each `text` is the rest of the sentence after the bold term, no colon (CIV-1075). A page that adds its own clause
 * passes it through the function, so the clause lands before the full stop.
 */
import { SWAP_FIT_SEC, SWAP_OFF_SEC } from './rules/live.js';
import { COLOURED_CHANGES } from './liveDashboard.js';
import { HOLDS_M, HOLDS_STOPS } from './stopDelay.js';
import { TRIP_STOP_STATUS_LABELS } from './segmentTripStatus.js';
import { AGENCY_FIGURES_TERM, BUNCHING_LABEL, DELAY_LEGEND_TITLE, DELAY_STEP_LABELS, DELIVERED_LABEL, DELIVERED_SHARE_WORDS, EARLY_STEP_LABEL, EXTRA_WAIT_LABEL, LATE_DEFINITION, LATE_LABEL, LATE_LIMIT_TEXT, RECORDING_GAPS, TRIP_TIME_LABEL } from './liveWording.js';

/** `legend`: a chart key rather than a definition, shown as "**Term**: …" (E22) and not on the agency page. */
export interface LiveTerm { term: string; text: string; legend?: boolean }

/** The terms that have no label elsewhere in Live. */
export const POSITIONS_TERM = 'Vehicle positions';
export const TRIP_MATCH_TERM = 'Trip matching';
export const STOPS_TERM = 'Stops';
export const COLOURED_CHANGES_TERM = 'Coloured changes';
export const RECORDING_GAPS_TERM = 'Recording gaps';

/** A definition with an optional page-only clause before its full stop. */
const sentence = (stem: string, clause = '') => `${stem}${clause}.`;

export const tripTimeText = (clause = '') => sentence('is how long a typical trip takes over the main stretch, compared with the schedule', clause);
export const EXTRA_WAIT_TEXT = 'is how much longer the wait at a stop is than the schedule says, worked out from the gaps between vehicles at each stop.';
export const bunchingText = (underMin = 2) => `is when the gap between vehicles is under ${underMin} min, or more than twice the scheduled gap.`;
// #1620 (CIV-5242): an unseen trip isn't known not to have run, so the remainder is told in the not_seen status's own words.
const NOT_SEEN_TEXT = TRIP_STOP_STATUS_LABELS.not_seen;
export const deliveredText = (clause = '') =>
  `${sentence(`is the share ${DELIVERED_SHARE_WORDS}`, clause)} The rest: ${NOT_SEEN_TEXT.charAt(0).toLowerCase()}${NOT_SEEN_TEXT.slice(1)}`;
export const POSITIONS_TEXT = 'are recorded once a minute for each vehicle. The time it left each stop is estimated from those and compared with the schedule.';
export const tripMatchText = (clause = '') => sentence('links each vehicle to its scheduled trip by trip number', clause);
/** CIV-5585: the swap rule's clause for tripMatchText, in the check's own numbers (SWAP_OFF_SEC, SWAP_FIT_SEC). */
export const TRIP_MATCH_RULE = `; a trip ${SWAP_OFF_SEC / 60}+ minutes off its own slot counts as another trip that fits within ${SWAP_FIT_SEC / 60} minutes at most stops, or else is left out`;
export const AGENCY_FIGURES_TEXT = 'combine every trip on every covered route. A route with more trips has more effect on the total.';
export const STOPS_TEXT = 'are listed once they have 30 or more departures, with up to 3 per route direction.';

/**
 * "How this is measured" on phones (Ryan, 2026-11-22, #1151 / CIV-1912, option 1): one short line per figure, "**Late**: …",
 * then the link to the Docs glossary. Wider screens keep the full lines above.
 */
export const PHONE_METHOD_TEXT = {
  late: `${LATE_LIMIT_TEXT} behind schedule.`,
  ahead: (aheadMin: number) => `${aheadMin} min or more early.`,
  tripTime: 'the usual time from end to end.',
  extraWait: 'how much longer the wait at a stop is than scheduled.',
  bunching: (underMin = 2) => `a gap under ${underMin} min, or more than twice the scheduled gap.`,
  // CIV-5261 (#1620): the settled share words, never "trips that ran".
  delivered: `the share ${DELIVERED_SHARE_WORDS}.`,
} as const;
/** The link under the method block to the Docs glossary. */
export const METHOD_TERMS_LINK = 'What these terms mean';

export const LIVE_GLOSSARY: readonly LiveTerm[] = [
  { term: LATE_LABEL, text: LATE_DEFINITION },
  { term: TRIP_TIME_LABEL, text: tripTimeText() },
  { term: EXTRA_WAIT_LABEL, text: EXTRA_WAIT_TEXT },
  { term: BUNCHING_LABEL, text: bunchingText() },
  { term: DELIVERED_LABEL, text: deliveredText() },
  { term: POSITIONS_TERM, text: POSITIONS_TEXT },
  { term: TRIP_MATCH_TERM, text: tripMatchText() },
  { term: AGENCY_FIGURES_TERM, text: AGENCY_FIGURES_TEXT },
  { term: STOPS_TERM, text: STOPS_TEXT },
  { term: COLOURED_CHANGES_TERM, text: COLOURED_CHANGES },
  { term: RECORDING_GAPS_TERM, text: RECORDING_GAPS },
  { term: DELAY_LEGEND_TITLE, text: [EARLY_STEP_LABEL, ...DELAY_STEP_LABELS].join(' · '), legend: true },
];

// CIV-5584: "Delay starts" in the rule's own numbers (shared/stopDelay.ts: the delay stays up for HOLDS_STOPS stops or HOLDS_M).
/** The map key's note after the measure's name (Ryan, 2026-10-26, word for word). */
export const DELAY_STARTS_NOTE = `delay added that lasts ${HOLDS_STOPS}+ stops`;
/** The method section's definition. */
export const DELAY_STARTS_TEXT = `is the stop where vehicles fall furthest behind and don’t catch up over the next ${HOLDS_STOPS} stops (about ${HOLDS_M / 1000} km).`;
