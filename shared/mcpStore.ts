import type { RowFirsts } from './timetable';
import type { FeedCreditKey } from './feedCredits';
import type { AgencyDataLicense } from './agencyCatalog';
/**
 * What the Atlas Studio MCP tools read, behind one async interface (CIV-1840): the local server reads files on the
 * Mac (mcp/diskStore.ts), the hosted one reads the published release on R2, and tests use memory. The tools
 * never touch a file or a URL themselves, so every store must give them the same answers from the same data.
 */
import type { NightServiceFrequency } from './nightService';
import type { RouteFilterReading } from './routeHeadwayFilter';
import type { DayName, DayType } from './rules/days';
import type { ServiceDateTable } from './serviceDates';
import type { AgencyStopEdges } from './stopEdges';
import type { PeriodKey } from './config';
import type { StudioBeforeAfterFile } from './studioBeforeAfter';
import type { StudioVehiclesFile } from './studioVehicles';
import type { HistoryNetwork } from './historyNetwork';
import type { TimetableIndex } from './timetable';

/** One public agency as the catalog lists it. */
export interface McpAgency { slug: string; name: string; /** Its parent agency's slug (config/parent-agencies.json), when it is one feed of a larger agency. */ parentAgency?: string; /** The agency's own time zone (its catalog meta), so end-date wording reads its local date. */ timezone?: string | null; region?: string; cities?: string[]; lastFeedExpiry?: string | null; /** CIV-3115: the feed gives no real end date (lastFeedExpiry is only the placeholder cap). */ noFeedEnd?: boolean; /** CIV-7339: its file leaves the time blank at some stops and Atlas doesn't fill it in, so a stop's times can miss buses. */ blankStopTimes?: true; noFeedEndRolling?: boolean; /** CIV-3115: when its timetable last changed (YYYYMMDD). */ timetableChangedAt?: string | null; lastRefreshedAt?: string | null; /** CIV-6870: most of its usual weekday routes are on a temporary schedule until `temporaryUntil` (AgencyCatalogEntry's fields); both or neither. */ temporaryService?: boolean; temporaryUntil?: string; temporaryWeekend?: import('./feedAvailability').TemporaryWeekend; /** CIV-7090: the date its file lists most of its routes to, YYYYMMDD (AgencyCatalogEntry's field). */ listingEndedOn?: string | null; center?: [number, number]; /** #1694: a credit the feed's publisher requires (shared/feedCredits.ts). */ feedCredit?: FeedCreditKey; /** CIV-3102: the agency's data licence (config dataLicense), for the credit it requires. */ dataLicense?: AgencyDataLicense }

/** A route line from an agency's published route file (GeoJSON LineString), before the map's own normalisation. */
export interface McpFeature { geometry: { type: string } | null; properties: Record<string, unknown> }

/** A stop from the route file: name, place and the routes that stop there. */
export interface McpStop {
  id: string; name: string; lat: number; lon: number; routeIds: string[]; /** #1778: the stop's GTFS parent station, where it has one. */ parent?: string;
  /** CIV-5730 (Atlas-Internal#1801): each route's periods with trips here (the stop point's routePeriodBits, parallel to routeIds), so the MCP's stop card lists a no-number route as the app's does. */
  routePeriodBits?: number[];
}

/** CIV-5730: a stop point's routePeriodBits, when it has them (older builds don't). */
export const stopPeriodBitsOf = (props: Record<string, unknown>): { routePeriodBits?: number[] } =>
  Array.isArray(props.routePeriodBits) ? { routePeriodBits: (props.routePeriodBits as unknown[]).map(b => (typeof b === 'number' ? b : 0)) } : {};

/** What config/agencies/<slug>.json says that the tools use. */
export interface McpAgencyMeta { shortName: string; parentAgency: string | null; /** The agency's own time zone (config/agencies/<slug>.json), for "now" (#1627). */ timezone?: string | null; /** #2049: names the agency went by before (Pittsburgh Regional Transit was "Port Authority"), from its config. */ formerNames?: string[]; /** CIV-6268: the official full name behind an agency named by its letters (STM), from its config: one of its own names. */ fullNames?: string[]; /** CIV-5279: other names it is searched by (config searchAliases: a brand such as Sudbury's "GOVA", or a place spelled another way). */ searchAliases?: string[]; /** CIV-4792: the agency's own direction words per route short name and GTFS direction_id (config directionLabels, such as RFTA's Inbound and Outbound), which the route card uses before it names a direction by its shape. */ directionLabels?: Record<string, Record<string, string>>; /** CIV-6277: the agency's own destination per route short name and GTFS direction_id (config directionHeadsigns), which the route card names the direction's rows by. */ directionHeadsigns?: Record<string, Record<string, string>>; /** CIV-4954: the agency's lastOpenStopNames setting (CIV-4022): a stop named as a layover never names where a branch starts or ends. */ lastOpenStopNames?: boolean }

/** One agency's routes and each route's waitMinutes per period, on each day type: what ranking reads. */
export interface IndexedAgency { slug: string; name: string; region: string | null; country: string | null; /** The larger operator this feed is part of (MTA New York for its borough bus feeds), if any. */ partOf: string | null; /** Weekday routes that are rail (subway, light rail, commuter rail, streetcar, monorail). */ railRoutes: number; days: Partial<Record<DayType, Array<{ route: string; name: string | null; mode?: string; wait: Partial<Record<PeriodKey, number | null>>; /** CIV-2014: the filter reading's breaks per period, where not 0. */ breaks?: Partial<Record<PeriodKey, number>>; /** CIV-5241: RouteSummary.occasional. */ occasional?: true }>>> }

/** One route's wait in one period in the ranking files: the filter reading's wait, or [wait, breaks] where its edge waits break a grade (CIV-2014). */
export type RankWait = number | null | [number, number];

/**
 * One part of the day's figure for a route, as the map shows it (periodFigure in mcp/atlasData.ts). `filter` is the
 * map filter's reading (shared/routeHeadwayFilter.ts routeFilterReading): what "every N or better" counts by (CIV-2014).
 * Summaries built before it have none; they count by waitMinutes.
 */
export interface PeriodFigure {
  period: string; hours: string; waitMinutes: number | null; shown: string; meaning?: string; warning?: string; filter?: RouteFilterReading;
  /** CIV-5687: a list row's schedule where directions end at different times inside the period, with both ends (shown names one direction's). Absent otherwise, and in files built before it. */
  schedule?: string;
  /** CIV-7718: when the buses leave each way, in minutes, where a list gives the route's trips instead of its wait, so the list tests their waits. Absent otherwise, and never in an answer. */
  leaves?: Array<{ at: number[] }>;
}

/** CIV-6783: a bus that runs only part of the route, before its first full-route bus (Decatur 52): when it leaves and its stop count. */
export interface ShorterTrip { leaves: string; stops: number }

/**
 * Everything the list-style tools need about one route on one day, so they never read its rows: its names and mode,
 * each period's figure, its first and last trips, and the route ids it carries (routes near a place).
 */
export interface RouteSummary {
  key: string; name: string; shortName: string; longName: string | null; mode: string;
  routeIds: string[];
  figures: Record<PeriodKey, PeriodFigure>;
  span: { first: string | null; last: string | null; breaks: string[]; shorterTripsFirst?: ShorterTrip[] } | null;
  /** CIV-7740: its first and last trips as route_frequency gives them (mcp/lineHours.ts), so every list says the same. Absent where it runs all night and in files built before it. */
  hours?: { first: string | null; last: string | null; shorterTripsFirst?: ShorterTrip[]; firstIsShort?: string; lastIsShort?: string };
  /** First and last trip in minutes after midnight, as routes_by_hours compares them; null when the data has no per-hour departures. */
  bounds: { first: number | null; last: number | null } | null;
  /** The Night Service page's grade for the route (shared/nightService.ts): every 30, 60 or 90 min or better from 2 to 5 AM, null when it doesn't run through the night. Absent in files built before CIV-2080. */
  night?: NightServiceFrequency | null;
  /** CIV-7341: true where the map marks the route's night service as on part of the route (nightServicePartOfRoute). Absent on other routes and in files built before it. */
  nightPartOfRoute?: true;
  /** CIV-6783: each direction's first full-route bus, [direction, minutes], given only where the span's first is said by the hour. Absent in files built before it. */
  fullFirsts?: Array<[direction: number, minutes: number]>;
  /** CIV-6937: each direction's own first bus, [direction, minutes], given only where the span's first is earlier than all of them. Absent in files built before it. */
  laterFirsts?: Array<[direction: number, minutes: number]>;
  /** CIV-6970: what its rows say of its first bus, for the timetable to be read against. Absent in files built before it. */
  rowFirsts?: RowFirsts;
  /** #710: the weekdays the route runs on (Weekday summaries only, below five); absent in files built before it and on full-week routes. */
  weekdayDays?: DayName[];
  /** CIV-5241: true where the map's "Hide occasional routes" setting hides every row of the route. Absent on other routes and in files built before it. */
  occasional?: true;
}

/** One agency in the ranking list: what the size and kind filters read, without its routes. */
export interface RankAgency { slug: string; name: string; region: string | null; country: string | null; partOf: string | null; railRoutes: number; weekdayRoutes: number; kind: 'bus' | 'rail' | 'ferry'; /** CIV-5241: the places of its occasional routes among its weekday route names (RouteLabel), which a "similar size" leaves out. Absent with none, and in files built before it. */ occasional?: number[] }
/** A route's name as ranking and search list it: [route, name]. */
export type RouteLabel = [route: string, name: string | null];

export interface McpHistoryRoute {
  routeShortName: string; routeName?: string; snapshots: Array<{ label: string; year: number } & Record<string, unknown>>;
  /** CIV-5110: extra readings at each schedule change (shared/historyScheduleChanges.ts); route_history lists them. */
  scheduleChanges?: Array<{ label: string; year: number } & Record<string, unknown>>;
}
export interface McpHistoryAgency { slug: string; routes: McpHistoryRoute[]; /** The years History has a schedule for the agency, when published (routesForYear). */ coverageYears?: number[] }

/** CIV-6292: a route out for a holiday week or a break, as each agency's file lists it (pipeline/stoppedRoutes.ts). `backOn`: the first day it runs again, YYYY-MM-DD. */
export interface McpStoppedRoute { routeId: string; shortName: string; longName: string; routeType: number; backOn: string }

export interface AtlasStore {
  /** Every public agency (the catalog the public site shows), with or without route data here. */
  catalog(): Promise<McpAgency[]>;
  /** Slugs of the agencies this store has route data for. */
  available(): Promise<Set<string>>;
  /** Short name and parent agency by slug, from the agency configs. */
  meta(): Promise<Map<string, McpAgencyMeta>>;
  /** An agency's route lines, or null when this store has none. */
  routeFeatures(slug: string): Promise<McpFeature[] | null>;
  /** An agency's stops, or null when this store has none. */
  stops(slug: string): Promise<McpStop[] | null>;
  /** Optional (CIV-6292): an agency's routes out for a break, or null when it has none or the release was built before the list. */
  stoppedRoutes?(slug: string): Promise<McpStoppedRoute[] | null>;
  /** Optional (CIV-7293): the day types each of an agency's lines (by short name, else route id) runs on in its file's ordinary weeks; null in a release built before the list. */
  ordinaryDays?(slug: string): Promise<Record<string, DayType[]> | null>;
  /** Optional (CIV-7090): each route id's last day in its agency's file (YYYYMMDD), for the agencies with a listingEndedOn; null for any other, and in a release built before the list. */
  routeLastDays?(slug: string): Promise<Record<string, string> | null>;
  /** Optional: the agencies that have any, for a store that holds every agency's in one file. */
  agenciesWithStopped?(): Promise<Set<string>>;
  /** Optional (CIV-7507): what each of the next weeks' dates runs at every agency, or null when this release has no table. A store without it can't tell. */
  serviceDates?(): Promise<ServiceDateTable | null>;
  /** The ranking index, or null when it hasn't been built for the current data. */
  index(): Promise<IndexedAgency[] | null>;
  /** The routes History has for an agency, in order, as [short name, name]; null when it has none. */
  historyIndex(slug: string): Promise<Array<[string, string | null]> | null>;
  /** One of those routes' History, by its place in historyIndex. */
  historyRoute(slug: string, i: number): Promise<McpHistoryRoute | null>;
  /** Studio's schedule comparison for an agency, or null when none was built. */
  comparison(slug: string): Promise<StudioBeforeAfterFile | null>;
  /** Studio's buses-needed file for an agency, or null when none was built (CIV-1977: the hosted server reads it from the split release). */
  vehicles(slug: string): Promise<StudioVehiclesFile | null>;
  /** Optional, local only: the newest schedule file on this Mac for an agency, to say when a buses-needed file is from an older one. */
  newestFeedName?(slug: string): Promise<string | null>;
  /**
   * Optional, from here on: ready-made pieces a hosted store reads in small files (the split release). A store without
   * them is read through its route features and index and made on the fly, with the same functions.
   */
  /** CIV-3206: an agency's whole network in each History year (shared/historyNetwork.ts), or null when none was built. */
  historyNetwork?(slug: string): Promise<HistoryNetwork | null>;
  /** CIV-5382: every History agency's years (its network file's `years`), in one read; stores without it read each agency's network. */
  historyYears?(): Promise<Record<string, number[]> | null>;
  /** CIV-3205: an agency's timetable index (shared/timetable.ts), or null when none was built. */
  timetableIndex?(slug: string): Promise<TimetableIndex | null>;
  /** One shard of that timetable: each place's visits, by place id. */
  timetableShard?(slug: string, shard: number): Promise<Record<string, number[]> | null>;
  /** CIV-4437: each row's per-stop first / last / count (shared/stopEdges.ts), or null when none was built: the stop words then read the rows' own times. */
  stopEdges?(slug: string): Promise<AgencyStopEdges | null>;
  /** An agency's route summaries on one day. */
  summaries?(slug: string, day: DayType): Promise<RouteSummary[] | null>;
  /** One route's rows on a day, already normalised as the map normalises them. */
  routeRows?(slug: string, day: DayType, key: string): Promise<Array<Record<string, unknown>> | null>;
  /** routeRows and timetableShard for an answer that reads many of them and needs a little of each: nothing is kept, since a Worker has 128 MB for everything it holds (CIV-7338: the TTC's 175 routes are 50 MB). */
  unkept?: { routeRows: NonNullable<AtlasStore['routeRows']>; timetableShard: NonNullable<AtlasStore['timetableShard']> };
  /** The names of the stops one route's rows use, by stop id. */
  stopNames?(slug: string, day: DayType, key: string): Promise<Record<string, string> | null>;
  /** #1778: the parent station of each stop one route's rows use that has one, by stop id (empty on files built before it). */
  stopParents?(slug: string, day: DayType, key: string): Promise<Record<string, string> | null>;
  /** Each route id's names and mode, on whichever day the route last appears: [id, name, long name, mode]. */
  routeNames?(slug: string): Promise<Array<[string, string, string | null, string]> | null>;
  /** The agencies ranking reads. */
  rankAgencies?(): Promise<RankAgency[] | null>;
  /** Each agency's route waits on a day: per route, the wait in each part of the day (shared PERIOD_KEYS order). */
  rankWaits?(day: DayType): Promise<Record<string, Array<Array<RankWait>>> | null>;
  /** An agency's route names by day, in the order of its waits. */
  rankLabels?(slug: string): Promise<Partial<Record<DayType, RouteLabel[]>> | null>;
  /**
   * CIV-4940: every agency's route names on a day, by slug, in one file, so a ranking reads one file for them rather than
   * one per agency (null on a release built before it, which falls back to rankLabels).
   */
  rankLabelsDay?(day: DayType): Promise<Record<string, RouteLabel[]> | null>;
  /** Each agency's weekday route names as one text, a line per route, for finding a service brand in route names. */
  routeNameText?(): Promise<Record<string, string> | null>;
  /**
   * CIV-3289: where each agency runs, as thinned [lat, lon] points (its stops and route line ends, shared/agencyPlace.ts),
   * by slug, for list_agencies near. A store without it makes them from routeFeatures and stops.
   */
  agencyPlaces?(): Promise<Record<string, Array<[number, number]>> | null>;
  /** CIV-7818: its files are on this machine's disk or in memory, so opening every agency's costs nothing. */
  freeReads?: true;
  /** Frees an agency's loaded route data (the index build holds one agency at a time). */
  evict?(slug: string): void;
}
