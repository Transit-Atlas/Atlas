import { BACK_PLACES } from '../backLinks';

// ---- Route labels and setting definitions (CIV-957 item 2): each written once, used by every card, list and setting ----
// D1 route-limited: a History year with no steady frequency (CIV-5952). Every other card and list says "Irregular" (CIV-7451).
export const LIMITED_SERVICE_LABEL = 'limited';

/**
 * CIV-1251: the one word a card row with no number reads, whichever check found it. The Night card: "Runs irregularly
 * overnight"; a time period: D3, the same word as lists and tables (Ryan, CIV-3136). The card has no All day row
 * (CIV-1279: the map has no All day, so no rider reaches one).
 */
export function noNumberRowLabel(options: { nightView?: boolean }): string {
  return options.nightView ? IRREGULAR_OVERNIGHT_LABEL : IRREGULAR_PERIOD_SHORT_LABEL;
}

/** CIV-1251: a Night card row with no grade. The Night mode isn't a period in the picker, so not "in this period". */
export const IRREGULAR_OVERNIGHT_LABEL = 'Runs irregularly overnight';

// D3 irregular-period (Ryan's word, CIV-1238; on cards too since CIV-3136): the route runs in the period, but the filter
// finds no regular cadence. Card rows, table cells and list values.
export const IRREGULAR_PERIOD_SHORT_LABEL = 'Irregular';

// D4 setting-hide-occasional (Ryan, CIV-1238: "Occasional", not "one-off")
export const HIDE_ONE_OFF_SETTING = { label: 'Hide occasional routes', description: 'School runs, a few trips a day, on-demand.' } as const;

// D5 setting-hide-part-time
export const HIDE_PART_TIME_SETTING = { label: 'Hide part-time routes', description: 'Only at rush hour, evenings or some days.' } as const;

// D6 setting-hide-degraded-feeds (Ryan, CIV-1814 item 30: "1")
export const HIDE_DEGRADED_FEEDS_SETTING = { label: 'Hide agencies with data-quality problems', description: 'Hides agencies with known data-quality problems. Agencies whose schedules are still being reviewed stay visible.' } as const;

/** The list the setting opens (CIV-1814 item 30). */
export const DATA_QUALITY_AGENCIES_TITLE = 'Agencies with data-quality problems';

// ---- Shared labels and card sentences (CIV-1160): moved here with the same words; no review-page codes yet ----
// The back link from an agency or stop card to the map (CIV-1462: the words live in backLinks.ts).
export const BACK_TO_MAP_LABEL = BACK_PLACES.map;
/** CIV-5989: brings back a panel hidden by a click on the map, by its name ("Spokane Transit", "Vehicles needed"). */
export const showPanelLabel = (panel: string) => `Show ${panel}`;

// The region pill and group for an agency with no region.
export const OTHER_REGION_LABEL = 'Other';

// The row for the shared main stretch above a direction's branch rows (route card, stop card).
export const SHARED_STRETCH_LABEL = 'Shared stretch';
/** CIV-6260 (Ryan, 2026-12-16: "the card doesn't say it includes the 54 and 54M"): the buses the line counts, where its branch lines carry two or more of the agency's own branch IDs. */
export const sharedStretchLabel = (codes: readonly string[]) => (codes.length < 2 ? SHARED_STRETCH_LABEL
  : `${SHARED_STRETCH_LABEL} of ${codes.slice(0, -1).join(', ')} and ${codes[codes.length - 1]}`);
/** Whether a card line is the Shared stretch line, with or without the buses it counts (CIV-6260). */
export const isSharedStretchLabel = (label: string) => label === SHARED_STRETCH_LABEL || label.startsWith(`${SHARED_STRETCH_LABEL} of `);

// CIV-4392 (#2233): a stop card row whose trips loop back to the stop being read (RFTA BG at Rubey Park), where no
// direction word is shown. Wording pending Editorial and Ryan (CIV-4304).
export const LOOPS_BACK_HERE_ROW_LABEL = 'loops back here';

// The frequency heading and button (full-day chart, filter chip, Frequency picker).
export const FREQUENCY_LABEL = 'Frequency';

/** The schedule chart's default title (HeadwaySparkline), and the full-day view's note under it (CIV-2973: moved here, unchanged). */
export const SCHEDULE_OVERVIEW_TITLE = 'Schedule overview';

export const ALL_PERIODS_SHOWN_NOTE = 'All time periods are shown together.';

// The button at the end of the For Transit Planners and For Researchers pages that emails us (CIV-1706); also the email's subject.
export const REQUEST_DEMO_LABEL = 'Request a demo';
