import { countText, countWord } from './numberText.js';
import { plural } from './overflowText.js';
import { apiPath } from './rules/paths.js';
import { LOADING_LABEL } from './noticeCopy/emptyStates.js';
import type { AnalyticsFilterRow } from './analyticsFilters.js';
import { isoDate, recentDateTimeText, figuresUpdatedLine, shortDate } from './dateText.js';

/**
 * CIV-2068: the internal Analytics page (dev server only). Ryan: "Well GA we have been using though", then picked 1: the
 * page reads Google Analytics (the GA4 Data API) through the local API (local-api/analytics.ts), with a read-only
 * service-account key kept on this Mac, never in the browser bundle. The words are new UI text, all here.
 */

export const ANALYTICS_API_URL = apiPath('analytics');
/**
 * The page's periods, in days, ending yesterday (today is still filling in). Ryan, 2026-11-22: "Maybe last 14 and 28?",
 * then "instead of a 7/14/28 day switcher ... what if we just showed all that data without needing a switcher": every
 * chart and key figure shows the longer one (ANALYTICS_MAIN_DAYS), and the shorter one's count is no longer repeated
 * beside each figure.
 */
export const ANALYTICS_RANGES = [14, 28] as const;
export const ANALYTICS_MAIN_DAYS = 28;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];
/** Rows in the top pages and countries tables. */
export const ANALYTICS_TOP_ROWS = 10;

export interface AnalyticsTotals {
  visits: number; visitors: number; pageViews: number;
  /** Average visit length in seconds (GA's averageSessionDuration). */
  visitSeconds: number;
}
export interface AnalyticsRow { name: string; value: number }
/** One day's visitors; `date` is GA's yyyymmdd. */
export interface AnalyticsDay {
  date: string;
  visitors: number;
  /** CIV-5783: the day's new and returning visitors (GA's newVsReturning); missing from an older local API. */
  newVisitors?: number;
  returning?: number;
}
export interface AnalyticsWindow {
  days: AnalyticsRange;
  totals: AnalyticsTotals;
  /** The same figures for the window just before (the 7 or 28 days before it), for the change beside each figure. */
  previous: AnalyticsTotals;
  pages: AnalyticsRow[];
  countries: AnalyticsRow[];
  /** Visits by where they came from (GA's session source). */
  sources: AnalyticsRow[];
  /** Visitors per day across the window, oldest first, a day with no visits as 0. */
  daily: AnalyticsDay[];
  /** Visitors by state or province (GA's region names), for the tile map. */
  regions: AnalyticsRow[];
  /** Visitors who had been before (GA's newVsReturning "returning"). */
  returning: number;
  /** Atlas's own events (lib/analytics.ts trackEvent) by count, GA's automatic events left out. */
  actions: AnalyticsRow[];
  /** Visitors by city, GA's "(not set)" left out. */
  cities: AnalyticsRow[];
  /** CIV-5784: filter_changed by filter and value (shared/analyticsFilters.ts). */
  filters: AnalyticsFilterRow[];
  /** CIV-5781: engaged visits (ENGAGED_EVENTS) in the window and the one before it. */
  engaged: { now: number; previous: number };
}

/**
 * CIV-5781 (Ryan, 2026-12-14, "Sure" to "engaged visits: share of visits that picked a route or stop or exported a map"):
 * the one definition of an engaged visit, a visit with at least one of these events (src/lib/analyticsEvents.ts names;
 * engagedVisits-5781.test.ts checks each is one). ANALYTICS_COPY.engagedDefinition says it on the tile's hover.
 */
export const ENGAGED_EVENTS: readonly string[] = ['route_selected', 'stop_selected', 'map_exported'];

/** Events GA sends by itself (page loads, scrolls, sessions); the Actions chart shows only Atlas's own. */
export const GA_AUTOMATIC_EVENTS: readonly string[] = ['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll', 'click', 'file_download', 'form_start', 'form_submit', 'video_start', 'video_progress', 'video_complete', 'view_search_results'];
/** "filter_changed" as "Filter changed": an event name in words. */
export const actionName = (event: string): string => {
  const words = event.replace(/_/g, ' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : event;
};

/**
 * Google Analytics counted every map move and filter change as a view of the home page until this day, when the
 * "page changes based on browser history events" setting was turned off (2026-11-22, #1722's sibling fix for GA). Page
 * views from a window that starts before it read high, so the page says so until the window has moved past it.
 */
export const PAGE_VIEWS_FIXED_ON = '2026-11-22';
/**
 * CIV-5807 (Ryan asked whether the note is still relevant): true while the window or the one before it, which every "vs
 * prior N days" change compares with, reaches back before PAGE_VIEWS_FIXED_ON. `lastDay` is the window's last day
 * (yyyy-mm-dd, yesterday); the note goes by itself once the comparison window has moved past the fix.
 */
export function pageViewsOverCounted(days: number, lastDay: string): boolean {
  const comparisonStart = new Date(`${lastDay}T00:00:00Z`);
  comparisonStart.setUTCDate(comparisonStart.getUTCDate() - (days * 2 - 1));
  return comparisonStart.toISOString().slice(0, 10) < PAGE_VIEWS_FIXED_ON;
}
/** `reason` (CIV-4931): why Google's answer failed, in a few words, for the page's unavailable line. Absent without the key. */
/**
 * CIV-5980: `asOf` is when Google last answered (ISO). `staleBecause` is set when the latest read failed and the page shows
 * the last good figures instead.
 */
/**
 * CIV-6372 (Ryan, on the grid's empty eighth slot: "There's room for it so idk"): today's visitors so far, read with the
 * windows (same property, same filters), shown apart from them: the windows stay on finished days. Older reads: absent.
 */
export interface AnalyticsToday { visitors: number }
export type AnalyticsResponse = { available: true; windows: AnalyticsWindow[]; today?: AnalyticsToday; asOf?: string; staleBecause?: string } | { available: false; reason?: string };

/**
 * CIV-5980: the local API reads Google Analytics at most once in this many hours and keeps the answer (the figures end
 * yesterday, so they change once a day). Every page load used to read GA afresh (6 batches, 24 reports) and ran out
 * Google's hourly quota (429).
 */
export const ANALYTICS_FRESH_HOURS = 1;

export const ANALYTICS_COPY = {
  title: 'Analytics',
  card: 'Visits, top pages and countries from Google Analytics.',
  /**
   * CIV-6850 (Ryan: the typed "up to yesterday" "is now wrong too"): the charts' own days and last day, which is older than
   * yesterday when the page shows kept figures, and today where the page has its tile (CIV-6372). Not asked for: "plus today so far".
   */
  intro: (days: number, lastDay: string | null, hasToday: boolean) =>
    `Visits to the public site from Google Analytics over the last ${days} days${lastDay ? `, up to ${lastDay}` : ''}${hasToday ? `${lastDay ? ',' : ''} plus today so far` : ''}.`,
  figuresHeading: 'Overview',
  /**
   * CIV-5781: the tiles' window, said once under Overview, and the two new tiles. Not asked for: the wording of these and
   * of ownVisits (Strategy's critique on CIV-5774), held for the marketing round.
   */
  window: (days: number) => `Last ${days} days, compared with the ${days} days before`,
  engaged: 'Engaged visits',
  engagedDefinition: 'Share of visits that picked a route or stop or exported a map',
  topSource: 'Top source',
  /** The engaged tile's line: how many visits that is. */
  engagedCount: (count: string, visits: string) => `${count} of ${visits} visits`,
  /** The top source's line. */
  sourceShare: (percent: string) => `${percent} of visits`,
  /** CIV-6072 (Ryan, of the Internal tab: "it never showed anything in the first place"): the tab is gone; this one line stays. */
  ownVisits: 'Atlas’s own visits aren’t counted when the site is opened with ?atlas_internal=1.',
  /** "On this page" labels, one or two words each (Ryan, 2026-11-22: "On this page stuff is supposed to be 1-2 words max"). */
  nav: { overview: 'Overview', daily: 'Visitors', actions: 'Actions', sources: 'Sources', pages: 'Pages', where: 'Locations' },
  actions: 'What Visitors Did',
  action: 'Action',
  times: 'Times',
  /** CIV-5784: the filter breakdown under the actions chart. Not asked for: this heading (marketing panel 2026-12-14, _review/civ-5808/marketing-panel.md). */
  filters: 'Filters Visitors Changed',
  /** CIV-6119: opens the rest of a filter's choices. Not asked for: these words and the next line's. */
  moreChoices: (n: number) => `${countText(n)} more ${plural(n, 'choice')}`,
  /** CIV-6119: the last line, for the filters changed too seldom for a row. */
  fewChanges: (n: number, filters: readonly { name: string; count: number }[]) => `Changed fewer than ${countWord(n)} times: ${filters.map(f => `${f.name} (${countText(f.count)})`).join(', ')}`,
  cities: 'Top Cities',
  city: 'City',
  /**
   * CIV-6372: the card for today so far, in the grid's eighth slot. Ryan, of "Today so far" over "Visitors": "should today
   * and visitors be closer to each other": the name says both, as the other tiles name what they count ("Visitors"), and the
   * line says it is a part day. No tile names the period (CIV-6255). Not asked for: these words, held for the marketing round.
   */
  today: 'Visitors today',
  todayNote: 'So far',
  /** The returning-visitors card's second line: their share of all visitors. */
  returningShare: (percent: string) => `${percent} of visitors`,
  unavailable: 'Analytics can’t be read: the Google Analytics key isn’t on this Mac, or Google didn’t answer.',
  /** CIV-4931: the unavailable line when the local API says why. */
  unavailableBecause: (reason: string) => `Analytics can’t be read: ${reason}.`,
  /** CIV-5980: the latest read failed, so the page shows the last good figures. */
  staleBecause: (reason: string, when: string) => `Showing figures from ${when}: the latest read failed (${reason}).`,
  /** CIV-4931: the reasons the local API gives (analyticsFailureReason). */
  reasons: {
    timedOut: 'Google Analytics timed out',
    signIn: (status: string) => `Google sign-in failed (${status})`,
    report: (status: string) => `Google Analytics answered with an error (${status})`,
    unreachable: 'Google Analytics couldn’t be reached',
  },
  loading: LOADING_LABEL,
  totals: { visits: 'Visits', visitors: 'Visitors', pageViews: 'Page views', visitSeconds: 'Time per visit', returning: 'Returning visitors' },
  pages: 'Top Pages',
  where: 'Where Visitors Are',
  mapLabel: (days: number) => `Tile map of visitors by US state and Canadian province over the last ${days} days`,
  region: 'State or province',
  /** A tile's screen-reader sentence. */
  regionSentence: (region: string, visitors: string) => `${region}: ${visitors} visitors`,
  otherCountries: 'Outside the US and Canada',
  page: 'Page',
  country: 'Country',
  views: 'Views',
  visitorsColumn: 'Visitors',
  /** A figure's line when the period before had none (else it's the change, "+78%"). Not asked for: these words. */
  noEarlier: 'None before',
  daily: 'Visitors per Day',
  dailyAxis: 'Visitors',
  /** The line's hover sentence and screen-reader text for one day. */
  daySentence: (visitors: string, returning: string | null = null) => `${visitors} visitors${returning == null ? '' : `, ${returning} returning`}`,
  dayStackSentence: (fresh: string, returning: string) => `${fresh} new, ${returning} returning`,
  dailyLabel: (days: number) => `Line chart of visitors per day over the last ${days} days`,
  // CIV-5783 test (Ryan, 2026-12-14): both charts side by side until he picks one.
  dailyOptionA: 'A: Bar and line',
  dailyOptionB: 'B: Stacked bars',
  newVisitors: 'New visitors',
  dailyBarsLabel: (days: number) => `Bar chart of visitors per day over the last ${days} days, with returning visitors as a line`,
  dailyStackLabel: (days: number) => `Stacked bar chart of new and returning visitors per day over the last ${days} days`,
  sources: 'Where Visitors Came From',
  source: 'Source',
  visitsColumn: 'Visits',
  /** The home page's row in Top Pages: it's the map. */
  /** The line above the Pages bars: the map's views, kept out of the bars so the other pages' bars can be read. */
  mapViews: (views: string) => `The map (/) had ${views} views; the bars show every other page.`,
  barsLabel: (heading: string) => `Bar chart: ${heading}`,
  /** The date is shortDate(PAGE_VIEWS_FIXED_ON). */
  pageViewsNote: (date: string) => `Page views before ${date} read high, and so does the map’s count under Pages: Google Analytics also counted each map move and filter change as a view of the map.`,
} as const;

/** GA's placeholder names (sources and countries), in words. */
const PLACEHOLDER_NAMES: Record<string, string> = { '(direct)': 'Direct', '(not set)': 'Not known' };
/**
 * Where a visit came from, by name: GA reports the referring site as it saw it ("m.facebook.com", "ig",
 * "teams.public.onecdn.static.microsoft"). Sites with several addresses are named once, so their visits add up in one bar.
 */
const SOURCE_NAMES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(www\.)?google(\.|$)/, 'Google'],
  [/^(www\.)?bing(\.|$)/, 'Bing'],
  [/^(duckduckgo|ddg)(\.|$)/, 'DuckDuckGo'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/(^|\.)facebook\.com$|^fb$/, 'Facebook'],
  [/(^|\.)instagram\.com$|^ig$/, 'Instagram'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X'],
  [/(^|\.)bsky\.app$/, 'Bluesky'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
  [/(^|\.)chatgpt\.com$|^openai$/, 'ChatGPT'],
  [/(^|\.)perplexity\.ai$/, 'Perplexity'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/\.static\.microsoft$|(^|\.)teams\.microsoft\.com$/, 'Microsoft Teams'],
  [/^open\.toronto\.ca$/, 'City of Toronto open data'],
];
/** GA's region names that the tile grid (shared/regionTileGrid.ts) knows by another name. */
export const GA_REGION_ALIASES: Readonly<Record<string, string>> = { 'Newfoundland and Labrador': 'Newfoundland', 'District of Columbia': 'Washington DC' };
/** The countries the tile map covers, as GA names them; the rest are listed beside it. */
export const TILE_MAP_COUNTRIES: readonly string[] = ['United States', 'Canada'];
/** Rows asked for in the regions report (every state and province with a visit). */
export const ANALYTICS_REGION_ROWS = 100;
/** Rows in the actions chart (Atlas sends about 15 kinds of event). */
export const ANALYTICS_ACTION_ROWS = 20;

/** Longest name a bar's label shows before it's cut short (the full name stays in the bar's sentence and table). */
export const ANALYTICS_LABEL_MAX = 24;

export function sourceName(raw: string): string {
  return PLACEHOLDER_NAMES[raw] ?? SOURCE_NAMES.find(([re]) => re.test(raw))?.[1] ?? raw;
}
export function placeName(raw: string): string {
  return PLACEHOLDER_NAMES[raw] ?? raw;
}
/** Rows renamed, those that now share a name added together, largest first. */
export function renamedRows(rows: readonly AnalyticsRow[], nameOf: (raw: string) => string): AnalyticsRow[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(nameOf(r.name), (sums.get(nameOf(r.name)) ?? 0) + r.value);
  return [...sums].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}
/** A bar label cut to ANALYTICS_LABEL_MAX characters with an ellipsis. */
export const shortLabel = (name: string): string => (name.length > ANALYTICS_LABEL_MAX ? `${name.slice(0, ANALYTICS_LABEL_MAX - 1)}…` : name);

/**
 * CIV-4931: a few words on why the local API's call to Google failed, from the error it caught: a timeout, the sign-in
 * (token) or report request's HTTP status, or anything else as unreachable. Never the error's own text, which could carry
 * request details.
 */
export function analyticsFailureReason(error: unknown): string {
  const R = ANALYTICS_COPY.reasons;
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : '';
  if (name === 'TimeoutError' || name === 'AbortError') return R.timedOut;
  const status = /^(token|report) (\d{3})$/.exec(message);
  if (status) return status[1] === 'token' ? R.signIn(status[2]) : R.report(status[2]);
  return R.unreachable;
}

/**
 * CIV-5980: when the figures were read from Google, and why they are older when the latest read failed. CIV-6102: the
 * fresh line is the shared "Figures as of …" words (figuresUpdatedLine), shown in the side menu; a missing reading says so.
 */
export function analyticsAsOfLine(asOf: string | undefined, staleBecause?: string): string {
  const when = asOf ? (recentDateTimeText(asOf) ?? asOf) : null;
  return staleBecause ? ANALYTICS_COPY.staleBecause(staleBecause, when ?? 'not recorded') : figuresUpdatedLine(when);
}

/** CIV-6850: the line under the title, from the same window and today figure the page draws. */
export function analyticsIntro(w: Pick<AnalyticsWindow, 'days' | 'daily'>, today?: AnalyticsToday): string {
  return ANALYTICS_COPY.intro(w.days, shortDate(isoDate(w.daily[w.daily.length - 1]?.date)), !!today);
}
