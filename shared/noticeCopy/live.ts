import { AGENCY_NOT_FOUND, LOADING_LABEL } from './emptyStates';
import { LIVE_PATH } from '../pagePaths';
import { METHOD_TITLE, updatedAgoText } from '../liveWording';
import { countOf, joinList } from '../overflowText';
import { headwayAmount, headwayOrBetter } from '../headwayText';
import { countText } from '../numberText';
import { PERIOD_IN_SENTENCE } from '../periodWords';
import type { PeriodKey } from '../rules/periods';
import { cutoffFactorText, cutoffMinutesText, type Cutoffs } from '../liveCutoffs';

// ---- Live ----
// Live's notice, empty-state and error texts (CIV-1045), word for word as they were in the Live components.
// Live's own figure wording stays in shared/liveWording.ts.

/** A Live section that failed to draw (its error boundary). */
export const liveDrawError = (what: string) => `${what} couldn’t be drawn.`;

export const LIVE_METHOD_DRAW_ERROR = `${METHOD_TITLE} couldn’t be drawn.`;

/** `agency`: the agency's short name (useLiveAgencyName), never the address in capitals (CIV-1160 question 7). */
/** Live covers none of an agency's routes: the Live map's line, also the report page's (Ryan, item 40, 2026-11-17). */
const liveCoversNoRoutes = (agency: string) => `Live doesn’t cover any ${agency} routes.`;

/** Live doesn't cover this route: the Live map's line, also the report page's (Ryan, item 40, 2026-11-17). */
const liveDoesNotCover = (agency: string, route: string) => `Live doesn’t cover ${agency} ${route}.`;

/**
 * CIV-5810 (Editorial's line): an agency Live records but without enough good days yet (MiWay, recorded since about
 * Dec 13) says it is recording, never that Live doesn't cover it. `recordingDays`: the good days a week needs
 * (LIVE_MIN_DAYS_TO_SHOW), passed only when Live records the agency.
 */
export const liveRecordingTooFewDays = (agency: string, days: number) => `Live is recording ${agency}. Its figures show once a week has ${days} days of good recordings.`;

export const liveNoAgencyAnalysis = (agency: string, recordingDays?: number | null) =>
  recordingDays != null ? liveRecordingTooFewDays(agency, recordingDays) : liveCoversNoRoutes(agency);

export const liveNoRoute = (route: string, agency: string) => liveDoesNotCover(agency, route);

export const LIVE_API_NO_ANSWER = 'The Live API didn’t answer. Start Live with "npm run live" and open this page on the address it prints.';

export const LIVE_OFF_TITLE = 'Live is switched off in this copy of Atlas';

/** The switched-off page's line, in parts around its two code snippets. */
export const LIVE_OFF_BODY = { start: 'Live only runs on your own computer. Start it with', command: 'npm run live', middle: 'and open', path: LIVE_PATH, end: 'on the address it prints.' } as const;

/**
 * Why a picked route has no vehicles on the Live map. `feedFailed`: the agency's feed isn't answering (the pill reads
 * Unavailable), so Atlas has no reading, which is not "none running" (#1923): the pill's own "Unable to load".
 * `recordingDays` (liveRecordingDays, CIV-5810): an agency the cloud recorder records says so, as the Live report page does.
 */
export function liveRouteEmptyNotice(agencyName: string, routeShortName: string, polled: boolean, followed: readonly string[], feedFailed = false, recordingDays: number | null = null): string {
  if (!polled) {
    return followed.length > 0
      ? `${liveDoesNotCover(agencyName, routeShortName)} It covers ${agencyName} routes ${joinList(followed)}.`
      : liveNoAgencyAnalysis(agencyName, recordingDays);
  }
  if (feedFailed) return LIVE_UNABLE_TO_LOAD;
  return `No ${agencyName} ${routeShortName} vehicles are running right now.`;
}

export const LIVE_NO_VEHICLES_ON_ROUTE = 'No vehicles on this route';

/** CIV-5788 (Ryan, 2026-12-14: "instead of justs aying its not running right now"): no trip of the route under way now, with the next one's time where the schedule gives it that day. */
export const liveNotRunningText = (next: string | null) => next ? `Not running right now. Next trip at ${next}.` : 'Not running right now.';

/** CIV-3047 B (Ryan, 2026-11-27, his words): the Live route card's clock beside the flag, shown once the route's vehicles stop reporting. */
export const liveLocationsUpdatedAt = (time: string) => `Locations last updated at ${time}`;

export const LIVE_NO_ROUTE_MATCHES = 'No routes match your search.';

/** CIV-1795: the approved "can’t be shown right now" line (CIV-941). */
export const LIVE_FEED_INCOMPLETE = 'These figures can’t be shown right now.';

/** The Live route card when Live has no analysis for the route, so "Right now" can't show (Ryan approved word for word, CIV-1413 B, 2026-11-14). */
export const LIVE_ROUTE_FIGURES_UNAVAILABLE = 'Live figures for this route aren’t available yet.';

/**
 * CIV-1768 (Ryan, 2026-11-16: "Unable to load then a countdown until it retries", then "Yes" to "Unable to load ·
 * Retrying in 11s" in the map's loading pill): every Live feed in view failed; the countdown is to the next poll.
 */
export const LIVE_UNABLE_TO_LOAD = 'Unable to load';

export const liveRetryCountdown = (seconds: number) => `Retrying in ${seconds}s`;

export const liveUnableToLoadPill = (seconds: number) => `${LIVE_UNABLE_TO_LOAD} · ${liveRetryCountdown(seconds)}`;

/** CIV-2084 (Ryan picked 1): the Live status pill's words, by state. */
export const LIVE_FEED_STATE_LABEL = { live: 'Live', delayed: 'Delayed', unavailable: 'Unavailable' } as const;

/**
 * CIV-3237 (Ryan, 2026-11-30: "changed the word "Unavailable" to "Last Updated" then "No locations right now" becomes
 * unavailable" then "Updated 4 min ago" becomes just "4 mins ago"): the list the Live button opens is titled "Last
 * Updated", one agency row per late or unavailable agency, its value on the right: "4 mins ago", or "Unavailable" when
 * the agency has no locations. "mins" is his word (not the vehicle card's "min").
 */
export const LIVE_STATUS_LIST_TITLE = 'Last Updated';

export const liveAgencyUpdatedText = (ageSec: number | null) => {
  if (ageSec == null) return LIVE_FEED_STATE_LABEL.unavailable;
  const sec = Math.max(0, Math.round(ageSec));
  if (sec < 60) return updatedAgoText(sec);
  return `${countOf(Math.floor(sec / 60), 'min')} ago`;
};

/** Some feeds in view failed while others work: "Live vehicles from TTC and YRT can't be shown right now." (CIV-941 #57; "vehicles", as Live tracks streetcars too). */
export const liveUnreachableText = (agencyNames: readonly string[]) => `Live vehicles from ${joinList(agencyNames)} can’t be shown right now.`;

export const LIVE_NO_WEEK_COMPARISON = 'No comparison with last week';

export const LIVE_NO_STOPS_MEASURED = 'No stops were measured.';

export const LIVE_NO_STOP_TO_RANK = 'No stop has enough departures to rank.';

export const LIVE_NO_STOP_TO_RANK_YET = 'No stop has enough departures to rank yet.';

export const LIVE_NO_STRETCH_STANDS_OUT = 'No stretch stands out on the analysed routes.';

/** Extra wait's empty message: the measure's definition, kept with its 15 min (Ryan, CIV-1160 question 3, 2026-11-13). */
export const LIVE_NO_FREQUENT_STOP = `No stop on this route has a vehicle ${headwayOrBetter(15)} at this time of day.`;

/** The Extra wait section's intro: what the measure is and where it applies. */
export const LIVE_EXTRA_WAIT_INTRO = `How much longer the wait at a stop is than scheduled, where a vehicle is due ${headwayOrBetter(15)}.`;

export const LIVE_NOTHING_LINKED = 'Nothing measured here is linked to it';

export const LIVE_LESS_EXACT_HERE = 'Less exact here, as vehicles report their location less often';

export const LIVE_FEW_MEASUREMENTS = 'Few measurements. Treat with care.';

export const LIVE_NO_DEPARTURES_IN_PERIOD = 'No departures in this part of the day.';

/**
 * CIV-5991 (Ryan picked 1). The approved draft: "On weekday middays a bus came about every 11 min, against 10 scheduled. Buses fall
 * behind the timetable as the day goes on, so most trips count as late." It says "trips" where the draft says "buses", since the
 * same line reads for rail (San Francisco's J), and "most" or "many", never the percentage: the Late row under it has that.
 */
export const nearNormalSpacingLateText = (o: { band: PeriodKey | 'all'; recordedGapMin: number; scheduledGapMin: number; mostLate: boolean; fallsBehind: boolean }): string => {
  const when = o.band === 'all' ? 'On weekdays' : o.band === 'midday' ? 'On weekday middays' : `On weekdays ${PERIOD_IN_SENTENCE[o.band]},`;
  const late = o.mostLate ? 'most' : 'many';
  return `${when} trips came about every ${headwayAmount(o.recordedGapMin)}, against ${countText(o.scheduledGapMin)} scheduled. ${
    o.fallsBehind ? `They fall behind the schedule as the day goes on, so ${late} count as late.` : `${late[0].toUpperCase()}${late.slice(1)} still count as late.`}`;
};

/** A kind of day with no good recordings this week ("No weekends with good recordings this week."). */
export const liveNoGoodDays = (dayKindLabel: string) => `No ${dayKindLabel.toLowerCase()} with good recordings this week.`;

export const LIVE_TOO_FEW_SCHEDULED_DEPARTURES = 'Not enough departures at stops with a scheduled time.';

export const LIVE_TOO_FEW_DEPARTURES = 'too few departures';

/** Run time with too few trips for a time of day ("in the AM peak"). */
export const liveTooFewTrips = (bandWords: string) => `Too few trips were measured ${bandWords} to draw this.`;

/** Live: one agency's feed failed ("<message> It will retry automatically."). */
/** Live: nothing running on any followed route in view. */
export const LIVE_NOTHING_ACTIVE = 'No vehicles running on the routes Live covers here';

export const LIVE_NOTHING_ACTIVE_HINT = 'Vehicles appear here when one is running on a route Live covers.';

/**
 * The Live map's report titles (CIV-1795): "TTC 504" for a route, "TTC 504 · Bus 8123" for a vehicle, in the vehicle
 * card's own name ("Vehicle 3" with no usable number). `agency` is null while the agency list loads ("Loading…") and
 * when the agency isn't in it ("This agency couldn’t be found.", N30).
 */
export function liveReportFlagTitle(agency: string | null, loaded: boolean, routeShortName: string, vehicleName?: string): string {
  if (!agency) return loaded ? AGENCY_NOT_FOUND : LOADING_LABEL;
  return `${agency} ${routeShortName}${vehicleName ? ` · ${vehicleName}` : ''}`;
}

/** The Live map's list of the routes it covers in view (CIV-1795: "covers", Atlas's own verb). */
export const LIVE_COVERED_ROUTES_HEADING = 'Routes Live covers here';

// N25 listing-ended (Ryan's exact text, CIV-1011; shown since CIV-1055). Defined beside the agency page text it shares.
export { listingEndedNotice, listingEndedPageLine, listingEndHasPassed, NO_END_DATE_LEAD, timetableStaleLine } from '../agencyPages';

// ---- Studio's cut-offs card (CIV-4779: moved here from src/apps/studio/StudioCutoffs.tsx unchanged) ----
/** The card's wording, pending Ryan's word-for-word OK (CIV-1886 wording list); the chip and its rows are approved (STUDIO_SETTINGS_TEXT). */
export const STUDIO_CUTOFFS_PENDING = {
  reset: 'Use the standard cut-offs',
  title: 'Your cut-offs',
  figure: (k: keyof Cutoffs, v: number) => ({
    lateAfterMin: `Late, more than ${cutoffMinutesText(v)}`,
    earlyBeforeMin: `Early, ${cutoffMinutesText(v)} or more ahead`,
    bunchedWithinMin: `Bunched, gap under ${cutoffMinutesText(v)}`,
    gappedFactor: `Gapped, gap over ${cutoffFactorText(v)} scheduled`,
  })[k],
  standardNote: 'The figures above and every ranking use the standard cut-offs.',
  bothNote: 'At your own cut-offs a gap can count as both bunched and gapped, so there is no combined Bunching figure.',
  noCounts: 'No figure at this cut-off yet for this route.',
} as const;
