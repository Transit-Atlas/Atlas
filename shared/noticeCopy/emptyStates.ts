import { NEARBY_ROUTES_METERS } from '../connections';
import { agencyPossessive } from '../agencyArticle';
import { metresText } from '../unitText';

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

// N38 no-search-matches
export const NO_SEARCH_MATCHES = 'No matches found.';

// N130 route-search-area (CIV-959 gap 6): route search covers only the networks near the map.
export const NO_SEARCH_MATCHES_NEAR_MAP = 'No routes in this map area match. Open the agency to see all its routes.';

// N40 no-agencies-match
export const NO_AGENCIES_MATCH = 'No agencies match.';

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
