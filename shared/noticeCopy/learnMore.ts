import { CORRECTED_DATA_NOTICE, FIRST_LAST_TRIP_ALLOWANCE_HINT, NEW_SCHEDULE_DATA_NOTICE, ROUTE_DATA_QUALITY_WARNING_MESSAGE, WEEKDAY_VARIATION_NOTICE } from './cards';
import { DIVERSION_LINE, LIVE_DIVERSIONS } from '../liveDashboard';
import { EDGE_GAP_ALLOWANCE_LEAD, LATE_LIMIT_LEAD, type LearnMoreCode, NO_ROUTE_SHAPE_LEAD, TEMPORARY_SCHEDULE_LEAD, ROUTE_DATA_QUALITY_LEAD, WEEKDAY_VARIATION_LEAD, expiredFeedPanelLead, listingEndedPanelLead, newScheduleDataLead, noPublishedWindowNotice, officialDataLead, officialDataOnlyNotice, routeRatingLead, serviceChangeLead } from './explainers';
import { NO_ROUTE_SHAPE_NOTICE, expiredFeedNotice, keepRangeTogether, selectedRouteOutsideFilterNotice, temporaryScheduleNotice } from './routeCardNotices';
import { type OnDemandPickupStop, type OnDemandServiceDetails, onDemandStopZoneNames, resolveOnDemandZone } from '../onDemandAvailability';
import { agencyNames } from '../agencyName';
import { agencyPossessive } from '../agencyArticle';
import { countOf, joinList, plural } from '../overflowText';
import { countText } from '../numberText';
import { headwayOrBetter } from '../headwayText';
import { listingEndedNotice } from '../agencyPages';
import { FEATURE_NAMES } from '../pageNames';
import { longDate } from '../dateText';

// ---- CIV-2896: each Learn-more notice's two parts ----
// Ryan (2026-11-24) picked "1": the card gets a short line, and its Learn more page keeps the full sentence and adds
// what's new. "card" is what the card shows; "page" is the opening of its Learn more panel (E1 to E10), as InfoPanel shows it.
/** Example values a notice is filled with, for the repeat guard and the review page. */
export interface NoticeSample { agencyName: string; date: string; ended: boolean; maxHeadway: number; periodRange: string; overrideNote: string }

type NoticeParts = { card: (s: NoticeSample) => string; page: (s: NoticeSample) => string };

/** N19 is left out: its card line is an agency's own rollout note from its config, and none is set. */
export const NOTICE_PARTS: Record<Exclude<LearnMoreCode, 'N19'>, NoticeParts> = {
  N1: { card: () => WEEKDAY_VARIATION_NOTICE, page: () => WEEKDAY_VARIATION_LEAD },
  N2: { card: s => expiredFeedNotice(s.agencyName, s.date), page: s => expiredFeedPanelLead(s.agencyName, s.date) },
  N3: { card: s => expiredFeedNotice(s.agencyName, s.date, true), page: s => expiredFeedPanelLead(s.agencyName, s.date) },
  N4: { card: () => NEW_SCHEDULE_DATA_NOTICE.route, page: s => newScheduleDataLead(s.agencyName, s.date) },
  N21: { card: () => NEW_SCHEDULE_DATA_NOTICE.agency, page: s => newScheduleDataLead(s.agencyName, s.date) },
  N5: { card: () => CORRECTED_DATA_NOTICE.route, page: s => s.overrideNote },
  N22: { card: () => CORRECTED_DATA_NOTICE.agency, page: s => s.overrideNote },
  N6: { card: () => ROUTE_DATA_QUALITY_WARNING_MESSAGE, page: () => ROUTE_DATA_QUALITY_LEAD },
  N7: { card: () => NO_ROUTE_SHAPE_NOTICE, page: () => NO_ROUTE_SHAPE_LEAD },
  N12: {
    card: s => selectedRouteOutsideFilterNotice(s.maxHeadway, s.periodRange),
    page: s => routeRatingLead(selectedRouteOutsideFilterNotice(s.maxHeadway, s.periodRange)),
  },
  N14: { card: () => FIRST_LAST_TRIP_ALLOWANCE_HINT, page: () => EDGE_GAP_ALLOWANCE_LEAD },
  N25: { card: s => listingEndedNotice(s.date, s.ended), page: s => listingEndedPanelLead(s.agencyName, s.date, s.ended) },
  N148: { card: s => temporaryScheduleNotice('route', s.date), page: () => TEMPORARY_SCHEDULE_LEAD },
  N131: { card: s => officialDataOnlyNotice(s.agencyName), page: s => officialDataLead(s.agencyName) },
  N133: { card: s => noPublishedWindowNotice(s.agencyName), page: () => LATE_LIMIT_LEAD },
  // N134 (CIV-3478): the page's sample is the first stored diversion.
  N134: { card: () => DIVERSION_LINE, page: () => serviceChangeLead(Object.values(LIVE_DIVERSIONS)[0]) },
};

/**
 * Notices whose card still shows its page's full sentence: each waits for Ryan's word-for-word OK of its short line
 * (CIV-2896). When he approves one, its card part takes the approved line and its code leaves this list; the guard test
 * (noticeParts.test.ts) fails while a listed card stops repeating its page, or an unlisted one starts.
 */
export const CARD_LINE_PENDING = ['N1', 'N2', 'N3', 'N7', 'N12', 'N14', 'N25', 'N131'] as const satisfies readonly (keyof typeof NOTICE_PARTS)[];

/** Drafts for Ryan's review, not shown anywhere in the app: the short card line proposed for each pending notice (N4 and N21 optional). */
export const CARD_LINE_DRAFTS: Partial<Record<keyof typeof NOTICE_PARTS, (s: NoticeSample) => string>> = {
  N1: () => 'Weekdays run different schedules.',
  N2: s => `Schedule ended ${s.date}; times may be out of date.`,
  N3: s => `Schedule ended ${s.date}; times may be out of date.`,
  N4: () => 'New schedule, still being verified.',
  N21: () => 'New schedule, still being verified.',
  N7: () => 'Route line missing from the agency’s data.',
  N12: s => `Not ${headwayOrBetter(s.maxHeadway)} for all of ${keepRangeTogether(s.periodRange)}.`,
  N14: () => 'First and last trips can have a longer wait.',
  N25: s => `Most routes’ schedules ${s.ended ? 'ended' : 'end'} ${s.date}.`,
  N131: s => `Stops from ${agencyPossessive(agencyNames(s.agencyName).card.primary)} official data, not checked.`,
};

/**
 * CIV-5800 (Ryan, on "RTS On Demand ends in this zone after its last day (myRTS service changes page).": "what"): a zone's
 * last day is said from its validUntil, with the date, the one wording for the card (and any reader); never hand-typed.
 */
export function onDemandEndsSentence(serviceName: string | undefined, validUntil: string | undefined): string | null {
  const date = longDate(validUntil);
  return date ? `${serviceName ?? 'On-demand service'} ends in this zone after ${date}.` : null;
}

// N125 on-demand-pickup: how riders board an on-demand zone (CIV-941, moved here from shared/onDemandAvailability.ts unchanged).
/**
 * One sentence on how riders board, specific to the selected zone (or the
 * service when no zone is selected). Returns null when the data says nothing.
 */
export function onDemandPickupSentence(service: OnDemandServiceDetails, areaName: string | undefined): string | null {
  const resolved = resolveOnDemandZone(service, areaName);
  const stops = (service.stopFeatures ?? []).filter(stop => {
    const zones = onDemandStopZoneNames(service, stop.properties);
    return areaName ? zones.includes(areaName) : zones.length === 0;
  });
  const count = stops.length;
  const allTransferPoints = count > 0 && stops.every(stop => (stop.properties as OnDemandPickupStop | undefined)?.serviceType === 'on-demand-transfer-point');
  const scope = areaName ? 'This zone' : 'This service';
  const pickup = resolved.pickup;
  // Set and virtual stops read the same way (CIV-5216: one copy of the sentence).
  const atStops = (stop: 'set stop' | 'virtual stop'): string => count > 0
    ? `Pickups and drop-offs are at ${countOf(count, stop, `${stop}s`)}, shown on the map.`
    : `Pickups and drop-offs are at ${stop}s, not door to door.`;
  let sentence: string | null = null;
  switch (pickup?.method) {
    case 'door-to-door':
      sentence = 'Pickups and drop-offs are door to door within the shaded area.';
      break;
    case 'curb-to-curb':
      sentence = 'Pickups and drop-offs are curb to curb within the shaded area.';
      break;
    case 'fixed-stops':
      sentence = atStops('set stop');
      break;
    case 'virtual-stops':
      sentence = atStops('virtual stop');
      break;
    case 'connection-points':
      sentence = 'This area is a connection point.';
      break;
    case 'transfer-point-trips':
      sentence = count > 0
        ? `Every trip starts or ends at this zone’s ${plural(count, 'transfer point')}, shown on the map.`
        : 'Every trip starts or ends at a transfer point.';
      break;
    default:
      if (count > 0) {
        sentence = `${scope} has ${allTransferPoints ? countOf(count, 'transfer point', 'transfer points') : countOf(count, 'stop', 'stops')}, shown on the map.`;
      }
  }
  if (!sentence) return null;
  return pickup?.note ? `${sentence} ${pickup.note}` : sentence;
}

// CIV-1774 (Ryan, 2026-11-16: "in one place only for grammar reasons /branding"): button, link, tag, control and
// heading labels that were typed into their components, moved here word for word.
/** The shared page header's link to the map. */
export const GO_TO_ATLAS_LABEL = 'Go to Atlas';

/** The page header's nav, for screen readers. */
export const SITE_NAV_LABEL = 'Site navigation';

/** CIV-1872: the local-only links beside it, for screen readers. */
export const INTERNAL_NAV_LABEL = 'Internal pages';

/** CIV-6113: the shared header's skip link, shown only while it holds keyboard focus. */
export const SKIP_TO_CONTENT = 'Skip to content';

export const SITE_FOOTER_LABEL = 'Site footer';

export const FOOTER_LINKS_LABEL = 'Footer links';

export const LEGAL_LINKS_LABEL = 'Legal links';

/** A long page's contents list. */
export const ON_THIS_PAGE_LABEL = 'On this page';

export const ZOOM_IN_LABEL = 'Zoom in';

export const ZOOM_OUT_LABEL = 'Zoom out';

export const CLEAR_REGION_FILTERS_LABEL = 'Clear region filters';

/** The frequency split bar's screen-reader name. */
export const ROUTES_BY_MIDDAY_FREQUENCY_LABEL = 'Routes by weekday midday frequency';

/** A research page's method section. */
export const METHOD_HEADING = 'Method';

/** The stop card's section. */
export const NEARBY_ROUTES_LABEL = 'Nearby routes';

export const ROUTE_CHOOSER_LABEL = 'Route chooser';

export const LIVE_DATA_AVAILABLE_LABEL = 'Live data available';

/** The agency card's link to the agency's own site, its screen-reader name and its hover hint. */
export const SOURCE_LINK_LABEL = 'Source';

export const SOURCE_LINK_ARIA_LABEL = 'Source (opens in a new tab)';

export const OPENS_IN_NEW_TAB_HINT = 'Opens in a new tab';

/** The report form's buttons. */
export const CHANGE_LABEL = 'Change';

export const MAP_LEGEND_LABEL = 'Map legend';

/** A map key's screen-reader name. */
export const MAP_COLOURS_LABEL = 'Map colours';

export const EXPAND_SCHEDULE_LABEL = 'Expand schedule';

export const SCHEDULE_DIRECTION_LABEL = 'Schedule direction';

/** The map's filter controls. */
export const FILTERS_LABEL = 'Filters';

export const FILTERS_BOTH_MAPS_LABEL = 'Filters for both maps';

export const MORE_FILTERS_LABEL = 'More filters';

/** The settings panel's switches. */
export const TOGGLE_DARK_MODE_LABEL = 'Toggle light/dark mode';

export const TOGGLE_HIGH_CONTRAST_LABEL = 'Toggle high contrast mode';

export const TOGGLE_LEGEND_LABEL = 'Toggle persistent legend';

export const TOGGLE_DATA_SAVER_LABEL = 'Toggle data saver';

/** The settings panel's section names, and each switch's title and line (CIV-3877: were typed in FilterPanel). */
export const SETTINGS_SECTION_APPEARANCE = 'Appearance';

export const SETTINGS_SECTION_MAP = 'Map';

export const SETTINGS_SECTION_DATA = 'Data and performance';

export const SETTINGS_SECTION_ROUTES_SHOWN = 'Routes shown';

export const SETTINGS_DARK_MODE = { title: 'Dark mode', line: 'Uses a dark colour theme across Atlas.' } as const;

export const SETTINGS_HIGH_CONTRAST = { title: 'High contrast mode', line: 'Uses stronger colours and thicker lines for easier route distinction.' } as const;

export const SETTINGS_PERSISTENT_LEGEND = { title: 'Persistent legend', line: 'Keeps the map legend visible while you explore.' } as const;

export const SETTINGS_DATA_SAVER = { title: 'Data saver', line: 'Loads fewer networks at once to reduce data use on slower connections.' } as const;

/** The connections bar's controls (CIV-1353). */
export const WAIT_LABEL = 'Wait';

export const WALK_LABEL = 'Walk';

export const SIDE_LABEL = 'Side';

/** The two sides (CIV-1766): you arrive on the picked trip, or you leave on it. */
export const CONNECTION_ARRIVING_LABEL = 'Arriving';

export const CONNECTION_LEAVING_LABEL = 'Leaving';

export const OVERNIGHT_FREQUENCY_LABEL = 'Overnight frequency';

export const TIME_WINDOW_LABEL = 'Time window';

/** The map's agency filter chip and its two bulk buttons. */
export const AGENCIES_FILTER_LABEL = 'Agencies';

export const SELECT_ALL_LABEL = 'All';

export const SELECT_NONE_LABEL = 'None';

/** The Compare button and its screen-reader name. */
export const COMPARE_LABEL = FEATURE_NAMES.compare;

export const COMPARE_ARIA_LABEL = 'Compare 2 maps';

export const ROUTES_IN_VIEW_LABEL = 'Routes in view';

export const AGENCIES_IN_VIEW_LABEL = 'Agencies in view';

/** The top bar's logo and apps menu. */
export const ATLAS_HOME_LABEL = 'Atlas home';

/** What the map's logo does, said after its words: "Atlas Internal by Civic Minds, home" (CIV-3838). */
export const ATLAS_HOME_PURPOSE = 'home';

export const MORE_APPS_LABEL = 'More Atlas apps';

/** The phone apps menu's name when no named app is on. */
export const MORE_LABEL = 'More';

export const LIVE_TAB_LABEL = 'Live';

/** The Live list's title with one agency in view: "Live · TTC" (CIV-2042, Ryan's wording as written). */
export const liveListTitle = (agency: string | null): string => (agency ? `${LIVE_TAB_LABEL} · ${agency}` : LIVE_TAB_LABEL);

/** Tags beside an agency or a What's New item. */
export const LIVE_TAG = 'Live';

export const HISTORY_TAG = FEATURE_NAMES.history;

/**
 * The agency list's "All" pill hover: the filter pills it turns off, named (Ryan, CIV-1795 question 1, option a):
 * "Clear the Live and History filters", "Clear the Live, History and Outdated filters". Was "Clear status filters".
 */
export const clearAgencyFiltersTitle = (pills: readonly string[]): string => `Clear the ${joinList(pills)} filters`;

/** The agency list's Sources view (CIV-1795: no "GTFS feed" jargon, as About Atlas says "published agency schedules"). */
export const SOURCES_LEAD = 'We use the schedules transit agencies publish, usually downloaded directly from each agency.';

/**
 * Ryan, 2026-11-27 (CIV-3118): not blame-y. Singular since Transitland's link went (CIV-4679); Editorial's words
 * (CIV-4304 rule), was "...from one of these public sources:".
 */
export const SOURCES_FALLBACK = 'For some agencies, we use their schedules from this public source.';

/** Above the agency credits in Sources (CIV-3096, Ryan, 2026-11-26, word for word). */
export const SOURCES_CREDITS_HEADING = 'Licences and attributions.';

/**
 * CIV-3142 (Ryan, 2026-11-27, picked option 1: "populate the search bar with \"On My Screen\" or smth then have a \"X\" or
 * clear button"): the filter set in Sources' search box when the map's "and N other agencies" opens it. Wording awaits his OK.
 */
export const SOURCES_ON_SCREEN_CHIP = 'On my screen';

export const NEW_TAG = 'New';
/** What's New tag on a line that improves a feature already out (CIV-4224). */
export const UPDATED_TAG = 'Updated';

export const DRAFT_TAG = 'Draft';

export const LOCAL_STOP_WITHIN_LABEL = 'Local stop within';

/** Bustang's card where no local route connects within its widest window (60 min). */
export const noLocalRouteWithinText = (window: string) => `No local route within ${window}.`;

export const notWithinLead = (window: string) => `Not within ${window}: `;

/** The analytics prompt. */
export const TOGGLE_ANALYTICS_LABEL = 'Toggle Google Analytics';

export const ANALYTICS_CONSENT_LABEL = 'Analytics consent';

export const ANALYTICS_CONSENT_ALLOW = 'Allow';

export const ANALYTICS_CONSENT_DECLINE = 'Decline';

export const GOOGLE_ANALYTICS_NAME = 'Google Analytics';

export const READ_PRIVACY_POLICY_LABEL = 'Read the Privacy Policy';

export const SHOW_MORE_RESULTS_LABEL = 'Show more results';

/** The search results' group names (the map's search and Studio's), one place for both (CIV-3874). */
export const SEARCH_GROUP_NAMES = { areas: 'Areas', agencies: 'Agencies', routes: 'Routes', stops: 'Stops' } as const;

/**
 * A search group's header: "Routes · 10 of 143 matches" while the list shows part of the group, "Routes · 143 matches"
 * once it shows all of it. Every group reads the same way (CIV-3874: Stops said "900 of 900 matches" once expanded).
 */
export function searchGroupHeadLabel(group: keyof typeof SEARCH_GROUP_NAMES, total: number, shown: number = total): string {
  const count = countOf(total, 'match', 'matches');
  return `${SEARCH_GROUP_NAMES[group]} · ${shown < total ? `${shown} of ${count}` : count}`;
}

/** The recent searches list. */
export const CLEAR_LABEL = 'Clear';

/**
 * The agency card's link to its agency page. CIV-3894 (Ryan, 2026-12-03: "rename to Agency detais? idk", then "1 try it"):
 * "Agency details", on the route count line as before; was "Details" (CIV-1780), before that "About".
 */
export const AGENCY_DETAILS_LABEL = 'Agency details';

export const SEE_ALL_CHANGES_LABEL = 'See all changes';

/** What's new: the link after an item that opens the feature (CIV-1999, Ryan: "a 'Try it' with an arrow text button next to things like Compare mode"). */
export const TRY_IT_LABEL = 'Try it';

/** What's new: the Agency and area pages item's link to the agencies index (CIV-1999, Ryan chose "Explore"). */
export const EXPLORE_LABEL = 'Explore';

/** About's link to the research (CIV-1780, Ryan: title case, as its heading). */
export const EXPLORE_RESEARCH_LABEL = 'Explore Research';

export const WHAT_ATLAS_SHOWS_LABEL = 'What Atlas shows';

export const FEEDBACK_LABEL = 'Feedback';

/** Section headings and table columns on the agency, area and index pages. */
export const AREAS_HEADING = 'Areas';

export const AGENCIES_FREQUENCY_HEADING = 'Agencies and Weekday Frequency';

export const AGENCY_COLUMN = 'Agency';

export const ROUTES_FREQUENCY_HEADING = 'Routes and Weekday Frequency';

export const ROUTE_COLUMN = 'Route';

export const SERVICES_HEADING = 'Services';

/** CIV-1786 (Ryan picked 1): an area or region page's line under an agency that only partly serves it, "1 route in West Virginia · 68 total". */
export const partOfAgencyRoutesNote = (here: number, place: string, total: number): string =>
  `${countOf(here, 'route', 'routes')} in ${place} · ${countText(total)} total`;
