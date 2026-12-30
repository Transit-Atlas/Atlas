import { type DayType, dayPlural, isDayType } from '../dayTypes';
import { NIGHT_HOURS_LABEL } from '../nightService';
import { RETRY_HINT, loadErrorText } from './emptyStates';
import { countOf, joinList } from '../overflowText';
import { headwayOrBetter } from '../headwayText';
import { keepRangeTogether, noTripsText } from './routeCardNotices';

// ---- Map ----
// N46 networks-failed
export const networksFailedText = (count: number) => `${countOf(count, 'agency', 'agencies')} couldn’t load`;

// N46 networks-failed (hover)
/** The agencies' names: "TTC and YRT couldn't load." */
export const networksFailedHint = (names: readonly string[]) => `${joinList(names)} couldn’t load.`;

// N45 networks-loading
// CIV-4889: the count is the agencies still loading. Ryan, 2026-12-09: "Why not just how it used to be - loading x agencies
// or x agencies loading or smth" (first form); it had read "Loading 10 of 12 agencies…" with those 10 already loaded.
export const networksLoadingText = (loaded: number, requested: number) => `Loading ${countOf(Math.max(0, requested - loaded), 'agency', 'agencies')}…`;

// N34 on-demand-failed
export const ON_DEMAND_AREAS_FAILED = loadErrorText('on-demand areas');

// N121 map-errors (phones): one pill in place of the map's error notices; tapping it lists them (CIV-1057, Ryan's pick).
export const MAP_ERRORS_PILL = 'Error';

// N122 map-errors-title (phones): the title of the card the "Error" pill opens (CIV-1057, approved by Ryan).
export const MAP_ERRORS_TITLE = 'Map errors';

// N33 removed (Ryan, 2026-10-27: scheduled service and Live carry no such notice; CIV-1063 adds a per-agency one).
// N47 link-copied
export const LOCATION_URL_COPIED = 'Location link copied.';

// CIV-2117 copy-button: the shared copy button's words (Ryan, 2026-11-22: "For the one copy/paste command to add should we add a copy button", yes).
export const COPY_BUTTON = { copy: 'Copy', copied: 'Copied', failed: 'Couldn’t copy' } as const;

// N47 copy-denied
export const CLIPBOARD_DENIED = "The link couldn’t be copied. Clipboard access was denied.";

// N48 location-denied
export const LOCATION_DENIED = "Location access was denied. Check your browser’s site permissions.";

// N49 approximate-location
export const approximateLocationHint = (city?: string | null) => (city
  ? `The map shows the approximate area of ${city}. Your precise location wasn’t available.`
  : "The map shows an approximate location. Your precise location wasn’t available.");

// N50 location-timeout
export const LOCATION_TIMED_OUT = 'Finding your location took too long. Try again.';

// N50 location-unavailable
export const LOCATION_UNAVAILABLE = "Your location couldn’t be found. Check your device’s location services.";

// ---- Map image export ----
/** N57 and N58 open with the same sentence (CIV-1077). */
const MAP_STILL_LOADING = 'The map is still loading.';

// N58 export-timeout, N59 export-no-routes, N60 export-failed-networks
/** Why an image can't be saved yet, by reason (utils/mapExport.ts). */
export const MAP_EXPORT_BLOCKED_MESSAGES = {
  timeout: `${MAP_STILL_LOADING} Try again in a moment to get every route in the image.`,
  // Only when the view has no route data; routes hidden by filters still save.
  'no-routes': "There’s no transit data in this view to save. Move the map to an area with service and try again.",
  'failed-networks': "Some agencies’ routes didn’t load. Reload the page and try again to get every route in the image.",
} as const;

// N61 export-not-ready
/** N142 map-export-progress (CIV-4697, moved from MapExportDialog): the export buttons while they work. */
export const MAP_EXPORT_PROGRESS = { waitingForMap: 'Map still loading…', download: 'Preparing download…', share: 'Preparing share…' } as const;
export const MAP_EXPORT_NOT_READY = "The map wasn’t ready. Try again in a moment.";

// N57 export-waiting
export const MAP_EXPORT_WAITING = `${MAP_STILL_LOADING} The image will save once every route is drawn.`;

// ---- Site ----
// N62 update-available
export const UPDATE_AVAILABLE_NOTICE = 'This page was updated. Reload?';

export const UPDATE_RELOAD_ACTION = 'Reload';

// CIV-98 slow-connection prompt. Proposed wording, waiting on Ryan's word-for-word OK.
// CIV-98 (Ryan, 2026-11-20, word for word): the prompt and its button.
export const SLOW_CONNECTION_PROMPT = 'Data saver helps on slow connections. Enable?';

export const SLOW_CONNECTION_ACCEPT = 'Enable';

export const SLOW_CONNECTION_DECLINE = 'Not now';

// N63 analytics-prompt
export const ANALYTICS_CONSENT_PROMPT = 'Optional analytics help improve Atlas.';

// N64 analytics-setting
export const ANALYTICS_SETTING_NOTE = 'Optional analytics help us understand which parts of Atlas people use.';

// N145 analytics-settings-intro (moved here unchanged from the Privacy and analytics panel, CIV-3405; CIV-4751: was N134, which the
// diversion line already had)
export const ANALYTICS_SETTINGS_INTRO = 'When enabled, Atlas sends page views and basic usage information to Google Analytics. Atlas doesn’t use this information for advertising or account profiling.';

// N132 umami-note (CIV-2023: Umami runs for everyone, Google Analytics only after accepting; CIV-5693: map actions too)
export const UMAMI_NOTE = 'Atlas also counts page views and map actions with Umami, which sets no cookies and runs for every visitor.';

// N68 view-error
export const VIEW_ERROR_TEXT = "This view couldn’t load because of an error.";

// N68 map-error
export const MAP_ERROR_TEXT = "The map couldn’t be shown because of an error.";

// N71 not-found
export const NOT_FOUND_TITLE = 'This page took the wrong route';

// N71 not-found
export const NOT_FOUND_BODY = "We couldn’t find that page.";

// N72 page-not-found
export const AGENCY_PAGE_NOT_FOUND_TITLE = 'No page for this agency';

// N72 page-not-found
export const AREA_PAGE_NOT_FOUND_TITLE = 'No page for this area';

// N72 page-not-found. A region is a state or province (CIV-1614).
export const REGION_PAGE_NOT_FOUND_TITLE = 'No page for this region';

// N72 page-not-found
export const NO_FREQUENCY_PAGE_BODY = 'This address has no frequency page.';

/** Every in-page link that sends people to the map: page heroes, empty and not-found pages (the header keeps "Go to Atlas", #1509) (CIV-1594; Ryan, 2026-11-15, CIV-1703). */
export const MAP_LINK = 'Try Atlas';

// N17 route-no-service-day, N26 agency-no-service-day (Ryan; "trips", as N8, CIV-1077)
export const noServiceOnDayNotice = (subject: 'route' | 'agency', day: string) => noTripsText(subject, `on ${isDayType(day) ? dayPlural(day) : day}`);

// N35 stop-no-routes-in-period (Ryan)
export const stopNoRoutesNotice = (periodRange: string) => `No routes stop here from ${keepRangeTogether(periodRange)}.`;

// The same on a day none of the stop's routes run at all, named as N17 names it (CIV-6120: the card was blank). Not asked for: these words.
export const stopNoRoutesOnDayNotice = (day: string) => `No routes stop here on ${isDayType(day) ? dayPlural(day) : day}.`;

// N150 stop-no-pickups (CIV-6785; Editorial, 2026-12-22): routes come to the stop in the period, but none of them pick anyone up.
export const stopNoPickupsNotice = (periodRange: string) => `No routes pick up riders here from ${keepRangeTogether(periodRange)}.`;

// N36 stop-not-found (Ryan)
export const STOP_NOT_FOUND = "This stop couldn’t be found. It may have been moved or removed.";

// N51 night-failed (Ryan)
export const NIGHT_LOAD_FAILED = loadErrorText('overnight service');

/** N52 night-empty (Ryan): the Night mode's own rule, fixed at 2-5 AM (FREQUENCY_RULES rule 10), at its 30 or 60. A real search with no match keeps N52's old text. */
export const nightNoRoutesNotice = (frequency: number) => `No routes here run ${headwayOrBetter(frequency)} from ${NIGHT_HOURS_LABEL}.`;

/** N129 frequent-empty (CIV-959 gap 11): the Frequent Service view's own rule, as N52 for Night ("…from 7 AM–7 PM on weekdays."). */
export const frequentNoRoutesNotice = (frequency: number, windowLabel: string, days: readonly DayType[]) =>
  `No routes here run ${headwayOrBetter(frequency)} from ${windowLabel}${days.length ? ` on ${joinList(days.map(dayPlural))}` : ''}.`;

// N147 filters-empty-view (CIV-5801, Ryan: "like why do i see nothing here rn omfg"): the map's frequency filter leaves no
// route in view, so the map would sit blank. N129's sentence for the map's own filter, its time and day; SHOW_ALL_ROUTES
// clears the filter.
export const filtersEmptyViewNotice = (frequency: number, periodRange: string | null, day: DayType) =>
  `No routes here run ${headwayOrBetter(frequency)}${periodRange ? ` from ${keepRangeTogether(periodRange)}` : ''} on ${dayPlural(day)}.`;

// CIV-5801: beside N147, for when the mode or agency filter is what empties the view. N43's form for an empty map view, naming the mode
// when one is picked. SHOW_ALL_ROUTES clears the filters.
export const filteredViewEmptyNotice = (modeLabel?: string | null) => `No ${modeLabel ? `${modeLabel.toLowerCase()} ` : ''}routes in view.`;

/** The frequency filter's "all" choice (its option's label for screen readers), and N147's button. */
export const SHOW_ALL_ROUTES = 'Show all routes';

// N54 history-failed (Ryan; with RETRY_HINT in the sidebar)
export const HISTORY_LOAD_FAILED = loadErrorText('history');

// N55 history-route-not-covered (Ryan)
export const HISTORY_ROUTE_NOT_COVERED = 'This route has no past schedules in History yet.';

// N18 route-not-found (Ryan)
export const ROUTE_NOT_FOUND = "This route couldn’t be found. It may have been renumbered or removed.";

// N27 agency-routes-failed (Ryan)
export const AGENCY_ROUTES_FAILED = `${loadErrorText("this agency’s routes")} ${RETRY_HINT}`;

// On-demand service from a link that Atlas doesn't have (#1191). Proposed wording, waiting on Ryan's word-for-word OK.
export const ON_DEMAND_NOT_FOUND = "This on-demand service couldn’t be found.";
