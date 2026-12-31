import type { PeriodEdge } from '../periodEdge';
import type { DayName } from '../rules/days';
import type { PeriodKey } from '../rules/periods';
import type { ShowsSetting } from '../agencyShows';

/** CIV-5652: the agency page's period columns, in order, by the map's period key (COLUMN_OF_PERIOD); one list, not eight. */
export const AGENCY_PAGE_COLUMNS = ['am', 'midday', 'pm', 'evening', 'overnight'] as const;
export type AgencyPageColumn = (typeof AGENCY_PAGE_COLUMNS)[number];
/** The map's period key → the agency page's column (Late has no column). */
export const COLUMN_OF_PERIOD: Partial<Record<PeriodKey, AgencyPageColumn>> = { amPeak: 'am', midday: 'midday', pmPeak: 'pm', evening: 'evening', overnight: 'overnight' };

export interface AgencyPageRoute {
  /** The route's key and sort value on agency pages: the feed's short name, else its long name, else its route ID. */
  name: string;
  /**
   * CIV-984: the feed's own short name, '' when it has none, so pages label the route with routeLabels.
   * Missing in summaries written before it was added.
   */
  shortName?: string;
  longName: string | null;
  /** effectiveMode() (shared/modes.ts): 0 streetcar, 1 subway/metro, 2 commuter rail, 3 bus, 4 ferry, 100 light rail, ... */
  mode: number;
  /** Weekday headway in minutes: the map filter's own number (worst direction); null with no sustained service. */
  midday: number | null;
  am: number | null;
  pm: number | null;
  evening: number | null;
  overnight: number | null;
  /** Periods where the route runs but has no trustworthy cadence (the route card says "limited"). */
  limited?: Array<AgencyPageColumn>;
  /** CIV-6757: the days a part-week route (one to four weekdays) runs, weekend days included, as its route card names them; absent on older summaries and other routes. */
  runDays?: DayName[];
  /** #1249: periods where the route runs but the filter finds no regular cadence (the map list says "Irregular"). */
  noRegular?: Array<AgencyPageColumn>;
  /** CIV-7749: of those, the periods that say so only because the route has a trip or two then (RouteListDisplay.tripsOnly). */
  fewTrips?: Array<AgencyPageColumn>;
  /** Lower end of a shared-stretch range per period, where alternating branches combine (display only). */
  shared?: Partial<Record<AgencyPageColumn, number>>;
  /** #1292: a period whose value is a late start or early end: the card's reading of it ("every 9 min from 7:12 AM"). */
  /** #1510: `partOfRoute` when the time was read on a short tail (the cell says "on part of the route"). */
  edge?: Partial<Record<AgencyPageColumn, PeriodEdge & { partOfRoute?: boolean }>>;
  /**
   * CIV-1300 (#1311): a period whose route card reads differently from the filter's number: the card's own words, range or
   * "Irregular", as the map's lists show them ("every 15 min, with one 32 min gap"). The number above stays the filter's.
   */
  text?: Partial<Record<AgencyPageColumn, string>>;
  /** CIV-274: paged areas (config/areas slugs) where this route stops at two places inside (shared/areaBoundaries.ts). */
  areas?: string[];
  /** #1283: states and provinces (their config region names) where this route stops at two places inside, by the same rule. */
  regions?: string[];
}

export interface AgencyPageIdentity {
  slug: string;
  name: string;
  region?: string;
  cities?: string[];
  center?: [number, number];
  bbox?: [number, number, number, number];
  websiteUrl?: string;
  /** CIV-6177: the name riders use where it differs ("Galloping Goose" for Town of Telluride), read by the "isn't running until" sentence. */
  commonName?: string;
  /** A parent agency's own setting (its members' words, when all are preview-only); an agency's own is read by its slug (shared/agencyShows.ts). */
  shows?: ShowsSetting;
  /** CIV-1277: the parent agency it belongs to (config/parent-agencies.json), shown once on the map and the agency list. */
  parentAgency?: string;
  /** CIV-1277: its page's URL slug when its parent's page has taken its own slug ("exo" → "exo-trains"). */
  pageSlug?: string;
  /** CIV-1277: what tells it apart from a parent of the same name on its page ("Bustang · Interregional"). */
  pageTitleQualifier?: string;
  /** Only on a parent agency's summary (withParents): the slugs of its members counted there. */
  members?: string[];
}

/** Another agency whose stops are within walking distance of this one's, with the routes that serve them. */
export interface AgencyConnection {
  slug: string;
  /** Short name, e.g. "GO Transit". */
  name: string;
  /** Route labels, natural order. Written by hand in the connection config (nothing generates them from getRouteLabel). */
  routes: string[];
}

export interface AgencyPageSummary extends AgencyPageIdentity {
  /** Name plus its city in brackets, e.g. "TTC (Toronto)". */
  displayName: string;
  /** Display city for the breadcrumb and areaServed. */
  city: string;
  country?: string;
  /** Distinct weekday routes in the release. */
  routeCount: number;
  /** CIV-6177: with no routes on any day and no on-demand zone running, the first day a route runs again (yyyymmdd). */
  resumesOn?: string;
  /** Unique stops and stations (same-name stops within 150 m count once). */
  stops?: number;
  /** Other agencies with a stop within 150 m of one of this agency's stops, most routes first. */
  connections?: AgencyConnection[];
  routes: AgencyPageRoute[];
  /** First and last hour (0-28, past 24 is after midnight) with weekday headways. */
  span: { first: number; last: number } | null;
  lastRefreshedAt: string | null;
  /** Last day the published service covers, yyyymmdd: the earliest end across every feed (earliestFeedExpiry), the date the map reads. */
  validThrough?: string | null;
  /** CIV-7925: our check has seen a newer schedule file than the one shown, or couldn't read the agency's file (mayHaveNewerFile.ts). */
  mayHaveNewerFile?: boolean;
  /** The agency's time zone, so "ended" turns on its own local date, as on the map (isAgencyFeedExpired). */
  timezone?: string | null;
  /** CIV-1011: the catalog's listingEndedOn, yyyymmdd: most routes stopped being listed then (Ryan's notice). */
  listingEndedOn?: string | null;
  /** CIV-3115: the feed gives no real end date (validThrough is then only the placeholder cap, never shown). */
  noFeedEnd?: boolean;
  /** CIV-5548: the no end date is a feed_info end rolling ahead of a blanket-year calendar (its own wording). */
  noFeedEndRolling?: boolean;
  /** CIV-3115: when the agency's timetable last changed, yyyymmdd. */
  timetableChangedAt?: string | null;
  /** Whether the release has Saturday / Sunday service for this agency (published day types). */
  sat?: boolean;
  sun?: boolean;
}

export interface AgencyPageSummaries {
  releaseId: string;
  generatedAt: string;
  agencies: AgencyPageSummary[];
}

/** A page's own numbers plus links to nearby agencies: all one page needs, embedded in its HTML. */
export interface AgencyPageData {
  agency: AgencyPageSummary;
  /** The page's own path: /agencies/<page slug> for an agency (agencyPagePath), /agencies/<parent slug> for a parent (CIV-1277). */
  path: string;
  /** CIV-1277: the parent agency a member belongs to, with its page. */
  parent?: { name: string; path: string };
  /** The map link for this page: the agency, or a parent's members all on (CIV-1277). */
  mapHref: string;
  /** The page heading and the name its sentences use: agencyTitle, told apart from same-named agencies (#1245). */
  title: string;
  /** The search title without the beta prefix (agencyPageTitle), told apart from every other agency page's (#1291). */
  pageTitle: string;
  nearby: Array<{ slug: string; name: string; /** Its page: a parent agency's own path for a parent (one entry per agency or region). */ path: string }>;
  /** generatedAt of the data release the numbers come from. */
  releaseDate: string | null;
  /** The metro area this agency belongs to, when it has one; `page` is false when the area has too few agencies for a page. */
  area?: { slug: string; name: string; page: boolean };
  /** Its state's or province's page (CIV-976), when there is one: the place link when the agency has no area page. */
  regionPage?: string;
  /** The one-sentence introduction, also the opening of the meta description. */
  intro: string;
  /** The search-result description: the intro, cut as the registry-named intro would be (#1245). */
  description: string;
  /** CIV-6177: the intro and description for the day a stopped agency is back (agencyPageWords), in case the page isn't rebuilt by then. */
  onceBack?: { intro: string; description: string };
  /** The place the intro names, and the text before it, so the page can link each area it names to its page (#1283). */
  place: string;
  /** The places named in `place`, each area with its page; `others` more are counted ("and 2 other areas"). */
  places: { named: IntroPlace[]; others: number };
  introLead: string;
  /** Connecting agencies (stops within 150 m), with whether each has a page to link to. */
  connections: Array<AgencyConnection & { page: boolean }>;
}

export type AreaRef = { slug: string; name: string; bbox?: [number, number, number, number] };

/** One place the intro names: an area links to its own page; a city is never a link (#1283: a link names its page). */
export interface IntroPlace {
  name: string;
  href?: string;
  /** An area's standalone name, for structured data: "Bay Area". */
  title?: string;
}

export interface AgencyPageStats {
  /** Distinct weekday routes in the release. */
  totalRoutes: number;
  byMode: Array<{ mode: number; label: string; routes: AgencyPageRoute[] }>;
}

export interface Crumb {
  name: string;
  /** Only crumbs that have a real page link; the country has no hub page yet. */
  href?: string;
}
