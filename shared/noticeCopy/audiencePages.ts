import { BACK_PLACES } from '../backLinks';
import { searchPlaceholder } from './emptyStates';
import { stopRouteNoTripsNotice } from './routeCardNotices';

// The About, For Transit Planners, For Researchers and AI assistant pages' card words are in marketingCards.ts (CIV-4304).

/** The top bar's hint on a phone, where the box has room for one word. */
export const SEARCH_SHORT_PLACEHOLDER = 'Find';

/** The map's search box hint. */
export const SEARCH_ROUTES_PLACEHOLDER = searchPlaceholder('routes');

/** The Bustang connections list with no trips on the chosen day (CIV-101). */
export const NO_BUSTANG_TRIPS = 'No Bustang trips this day.';

/** The Bustang connections view's search box (CIV-101): it finds routes. */
export const SEARCH_BUSTANG_PLACEHOLDER = searchPlaceholder('routes');

/** The Night service view's search box. */
export const SEARCH_NIGHT_PLACEHOLDER = searchPlaceholder('agencies or routes');

/** Live's search box. */
export const SEARCH_VEHICLES_PLACEHOLDER = searchPlaceholder('vehicles');

/** About's agency list. */
export const SEARCH_AGENCIES_PLACEHOLDER = searchPlaceholder('agencies');

/** Settings: the hidden-routes list. */
export const SEARCH_HIDDEN_ROUTES_PLACEHOLDER = searchPlaceholder('hidden routes');

/** Settings: the hidden agencies list, named for agencies as the list shows them (wording sweep 4: no "feeds" on screen). */
export const SEARCH_FEEDS_PLACEHOLDER = SEARCH_AGENCIES_PLACEHOLDER;

/** The agency filter chip's list, where the box is narrow. */
export const SEARCH_ANY_PLACEHOLDER = searchPlaceholder();

/** The nearby-routes panel's title and the back link to it, in sentence case (Ryan, CIV-1160 question 7, 2026-11-13). */
export const NEAR_YOU_TITLE = 'Near you';

/** The report action's name on the map menu, the cards and the info panel (Ryan, CIV-1160 question 6, 2026-11-13). */
export const REPORT_A_PROBLEM = 'Report a problem';
/** CIV-4175 (Ryan picked 1: "under the "if you see xyz report" then add a technical details link"): the corrected-data panel's link to the agency's GitHub issue. */
export const TECHNICAL_DETAILS_LABEL = 'Technical details';

/** The day, time and mode pickers' names, the same on every filter surface (Ryan, CIV-1160 question 6, 2026-11-13). */
export const DAY_LABEL = 'Day';

export const TIME_LABEL = 'Time';

/** CIV-4422 (Editorial, 2026-12-07): the Time menus' Now choice, which follows the clock. Its menu row, its hint, and the
 *  chip once picked ("Now · Midday": the period name follows the clock). The hint: CIV-4609 (Editorial, 2026-12-08, from
 *  Ryan's "Follows the clock and auto-updates the map's time"); Now changes the time of day only, never the day. */
export const NOW_PERIOD_LABEL = 'Now';
export const NOW_PERIOD_HINT = 'Follows the clock and updates the map’s time of day on its own.';
/** CIV-5798: what sits between a pill's label and its value ("Now · PM peak"); the value and this mark show light (PILL_COUNT). */
export const PILL_VALUE_SEPARATOR = '·';
export const nowPeriodChipLabel = (periodName: string) => `${NOW_PERIOD_LABEL} ${PILL_VALUE_SEPARATOR} ${periodName}`;

export const MODE_LABEL = 'Mode';

/** The full-day frequency chart's axis unit (CIV-1311, Ryan's wording 2026-11-03). */
export const TRIPS_PER_HOUR_LABEL = 'Trips per hour';

// The default title of an exported map image.
export const DEFAULT_EXPORT_TITLE = 'Transit map';

// The privacy settings title and the About panel link that opens it.
export const PRIVACY_SETTINGS_TITLE = 'Privacy and analytics';

// The button that tries a failed load again.
export const RETRY_LABEL = 'Retry';

/**
 * Every close (X) button's screen-reader name, in one place (CIV-1569), mirroring backLinkLabel: "Close " + the thing
 * it closes ("Close filters", "Close chart", "Close About Atlas"). A common thing is lower case; a name keeps its case.
 */
export const CLOSE_PLACES = {
  filters: 'filters',
  settings: 'settings',
  schedule: 'schedule',
  chart: 'chart',
  reportForm: 'report form',
  exportDialog: 'export dialog',
  whatsNew: 'what’s new',
  privacySettings: 'privacy and analytics settings',
  aboutAtlas: BACK_PLACES.aboutAtlas,
} as const;

export function closeLabel(place: string): string {
  return `Close ${place}`;
}

/** The clear (X) button inside a search box, to screen readers. */
export const CLEAR_SEARCH_LABEL = 'Clear search';

// Route card: a direction with no rows in the chosen period, by its times as the stop card says it (CIV-1251): "No trips from 9 AM–3 PM".
export const noServiceInPeriodText = (periodRange: string) => stopRouteNoTripsNotice(periodRange);

// Filter panel: the route settings shown outside the Frequency view.
export const SETTINGS_APPLY_TO_FREQUENCY_MAP = 'These settings apply to the Frequency map.';

// Filter panel: the Compare map B note beside the B badge.
export const COMPARE_B_PICKER_NOTE = 'The frequency, day and time above are map A; pick map B here. Modes and agencies apply to both maps. Leave Compare from the More menu.';
