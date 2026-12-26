import { NEARBY_ROUTES_METERS } from '../connections.js';
import { agencyPossessive } from '../agencyArticle.js';
import { longMonthDay, monthDay } from '../dateText.js';
import { metresText } from '../unitText.js';

// ---- Loading, errors and empty lists ----
// N65 loading, N67 loading-selection
/** Wording for loading and error states in panels and badges, so every screen says it the same way. */
/** "Loading night service…": the noun after the verb, then an ellipsis character (not three dots). */
export const loadingText = (noun: string) => `Loading ${noun}…`;

// N51 night-failed, N54 history-failed, N66 agencies-failed, N67 selection-failed
/** "This route couldn't load.": the thing first. */
export const loadErrorText = (subject: string) => `${subject.charAt(0).toUpperCase()}${subject.slice(1)} couldn’t load.`;

/** The frequency map's zoomed-out note, in the map export (CIV-1337). */
export const ZOOMED_OUT_NOTICE = 'Zoomed out. Some less frequent routes are hidden.';

/**
 * The research modes' zoomed-out line (overnight and frequent service), where below the detail zoom no route is drawn at
 * all (#1817, CIV-2946; Ryan, 2026-11-25: "1").
 */
export const ZOOM_IN_TO_SEE_ROUTES = 'Zoom in to see the routes.';

// N54 history-failed (hint)
/** Added after a load error that the person can retry. */
export const RETRY_HINT = 'Check your connection and try again.';

// N28 routes-loading
/** A route list with nothing to show: the agency card's wording, shared with History's agency view. */
export const NO_ROUTES_LOADED = 'No routes loaded yet.';

// N29 no-routes-match
/** A route list whose mode pill (or search) leaves nothing: "No streetcar routes match.", or "No routes match." with no pill. */
export const noRoutesMatchText = (modeLabel?: string | null) => `No ${modeLabel ? `${modeLabel.toLowerCase()} ` : ''}routes match.`;

// N149 route-stopped (CIV-6292; Ryan, 2026-12-16, picked "MiWay · Not running, back Jan 4"): a search row, or a link's card, for a route out for a break.
export const stoppedRouteText = (backOn: string) => `Not running, back ${monthDay(backOn)}`;

/**
 * CIV-6177 (Ryan, 2026-12-20, "1 but worded better"): an agency's page while none of its service runs, with its name as a sentence starts:
 * "Galloping Goose isn’t running until January 10."
 */
export const agencyStoppedText = (agency: string, backOn: string) => `${agency} isn’t running until ${longMonthDay(backOn)}.`;

// N38 no-search-matches
export const NO_SEARCH_MATCHES = 'No matches found.';

// N130 route-search-area (CIV-959 gap 6): route search covers only the networks near the map.
export const NO_SEARCH_MATCHES_NEAR_MAP = 'No routes in this map area match. Open the agency to see all its routes.';

// N40 no-agencies-match
export const NO_AGENCIES_MATCH = 'No agencies match.';

/** The internal Research page's stage filter with nothing at that stage (CIV-5769); internal, so it has no notice code. */
export const NO_STORIES_MATCH = 'No stories match.';

// N41 in-view-no-agencies: the same words as N40, from one place.
export const NO_MATCHING_AGENCIES = NO_AGENCIES_MATCH;

// N42 in-view-no-routes: N29 with no mode pill.
export const NO_MATCHING_ROUTES = noRoutesMatchText();

// N37 no-routes-nearby
// CIV-4007 (#2167): the distance Near you lists routes within (the stop card's Nearby rule), not the MCP's wider default.
export const NO_ROUTES_NEARBY = `No routes within ${metresText(NEARBY_ROUTES_METERS)}.`;

// N44 no-suggestions
export const NO_ROUTE_SUGGESTIONS = 'No route suggestions in this area.';

// N43 no-agencies-in-view
export const NO_AGENCIES_IN_VIEW = 'No agencies in view.';

// N115, N116 settings-list-no-search-matches (CIV-957): "No hidden routes match your search."
export const noSearchMatchText = (things: string) => `No ${things} match your search.`;

// N52 night-no-agencies (CIV-1077: "your search", as N115)
export const NO_AGENCIES_MATCH_SEARCH = noSearchMatchText('agencies');

// N113 settings-no-limited-routes
export const NO_LIMITED_ROUTES_IN_VIEW = 'No part-time routes in view.';

// CIV-1251: the list "See all part-time routes" opens, as the setting names them.
export const PART_TIME_ROUTES_TITLE = 'Part-time routes';

export const PART_TIME_ROUTES_SEARCH = searchPlaceholder('part-time routes');

export const PART_TIME_ROUTES_NOUN = 'part-time routes';

// N114 settings-hidden-routes-unavailable
export const HIDDEN_ROUTES_UNAVAILABLE = 'The hidden-route list is unavailable right now.';

// N117 settings-no-degraded-feeds
export const NO_DEGRADED_FEEDS = 'No agencies have known data-quality problems right now.';

// N119 story-map-loading: loadingText with the agency's network, "Loading MiWay’s network…".
export const storyMapLoadingText = (agencyName: string) => loadingText(`${agencyPossessive(agencyName)} network`);

// N120 story-map-failed
export const storyMapFailedText = (agencyName: string) => `The ${agencyName} network preview is unavailable.`;

// N118 settings-no-feed-matches
export const NO_FEED_MATCHES = 'No agencies match your search or filter.';

/**
 * Every search box's hint, in one place (CIV-1569): "Find " + what the box finds + "…" ("Find routes…", "Find an
 * agency…", "Find a MARTA route…"). Search box hints start with "Find" (Ryan, 2026-11-14); the "…" is from CIV-1160
 * question 8. With nothing named it reads "Find…". `things` is in lower case unless it holds a name ("a MARTA route"). The top bar's one-word phone hint
 * is SEARCH_SHORT_PLACEHOLDER.
 */
export function searchPlaceholder(things?: string): string {
  return things ? `Find ${things}…` : 'Find…';
}

// N30 agency-not-found (Ryan)
export const AGENCY_NOT_FOUND = "This agency couldn’t be found.";

export const LOADING_LABEL = 'Loading…';

/*
 * CIV-4697 (Editorial, 2026-12-08, CIV-4304 rule; Ryan on "Live isn't available here. These cities have it:": "This isnt the
 * wording format we use in situations like this elsewhere"): notes that were typed into their components, moved here in
 * the patterns of TEXT.md (Patterns). A mode a place lacks reads like Live's own approved "Live doesn’t cover …" (item 40).
 */
// N146 mode-not-covered (CIV-4697; first drafted as N135, which main gave the map-spot question): a dimmed Live or History tab, tapped; the cities that have it are listed under it.
export const modeNotCoveredText = (mode: string) => `${mode} doesn’t cover this area. These cities have it.`;
// N136 agency-no-live-or-history: the agency panel when the agency is in neither (CIV-5202, Editorial under the CIV-4304 rule: Live's "doesn’t cover" form).
export const AGENCY_NO_LIVE_OR_HISTORY = 'Live and History don’t cover this agency.';
// N137 agency-history-coverage: the agency panel's History line (CIV-5202, Editorial under the CIV-4304 rule: Live's "doesn’t cover" form).
export const historyCoversText = (routes: string, years: string) => `History covers ${routes}${years ? ` ${years}` : ''}.`;
// N138 no-local-stop-within: a Bustang stop with no local stop near it.
export const noLocalStopWithinText = (metres: number) => `No local stop within ${metresText(metres)}.`;
// N139 bustang-pick-departure: the Bustang card before a departure is picked.
export const BUSTANG_PICK_DEPARTURE_HINT = 'Pick a departure to see the local routes at each stop.';
// N140 bustang-no-stop-side: a Bustang stop with no drop-offs (after) or no pick-ups (before) that day.
export const bustangNoStopSideText = (side: 'before' | 'after') =>
  side === 'after' ? 'Bustang drops nobody off here this day.' : 'Bustang picks nobody up here this day.';
// N141 agency-data-load-failed: a page whose agency data failed; a Retry button sits under it.
export const AGENCY_DATA_LOAD_FAILED = loadErrorText('agency data');
