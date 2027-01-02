import { PUBLIC_TIER_MAXES } from './frequency.ts';
/**
 * Every limit and fixed size Atlas uses, in one place (rules audit 4.1, move 7): the public API rate limit, search-result
 * text lengths, the default map view and its padding, the zoom steps, the zoom where detailed data starts, and the
 * earth's radius. Imports nothing, so any bundle, the pipeline and the scripts can read it.
 */

/** The groups a route is placed in at a connection hub (Ryan, 2026-11-04: "within 15 mins, 30 mins, 60 mins"); CIV-4875 moved it here from shared/connections.ts. */
export const CONNECTION_WINDOWS = [15, 30, 60] as const;

/** Default public API budget: requests per window, per IP. In-memory only, so it resets per Vercel isolate. */
export const DEFAULT_RATE_LIMIT = 60;
export const DEFAULT_RATE_WINDOW_MS = 60_000;

/** Search-result text limits: titles are cut at about 60 characters, descriptions at about 155 to 160. */
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 155;
export const DESCRIPTION_MIN = 110;
/** Browser tab titles stay within this many characters (search results cut the rest): the search title limit. */
export const TAB_TITLE_MAX = TITLE_MAX;

/** Default map center when no saved view (GTHA), [lat, lon]. */
export const DEFAULT_MAP_CENTER: [number, number] = [43.65, -79.45];
export const DEFAULT_MAP_ZOOM = 11;
/**
 * The map's frequency filter when no link or saved choice sets one: All (no filter), so on-demand zones, which pass no
 * frequency filter, show on a fresh map (Ryan, 2026-11-27, CIV-2898). The Filters count leaves it out.
 */
export const DEFAULT_MAX_HEADWAY = Infinity;

/**
 * A stop placed here has no location: Atlas leaves out its stop times, for every agency (Ryan, 2026-11-30, CIV-3558,
 * picked "1"). Brownsville Metro's "buffer (not a stop)" and "Out of service" placeholders sat here, drawn as a hub off
 * the coast of Africa and named as where routes go.
 */
export const NO_LOCATION_COORD = { lat: 0, lon: 0 } as const;

/** Bbox padding from agency center when index.json has no explicit bbox. */
export const AGENCY_BBOX_PAD = { lat: 0.4, lon: 0.5 } as const;
/** Initial viewport padding around center. */
export const VIEWPORT_BBOX_PAD = { lat: 0.5, lon: 0.6 } as const;
/** Agency chip visibility check padding. */
export const AGENCY_CHIP_PAD = 0.5;

/** A zoom step's max headway that means "no limit": every route shows. */
export const NO_HEADWAY_LIMIT = 9999;
/** A route-list headway at or above this is a no-service marker, not a spacing (the route list, its filter and the MCP). */
export const HEADWAY_NO_SERVICE_FROM = 999;
/**
 * CIV-4833 (Ryan picked 1, 2026-12-09; he had asked for "a more granular setu pfor this", CIV-4783): the runtime map zoom gate
 * steps through the public frequency grades one at a time. Zoomed out only the best grade draws; from
 * MAP_ZOOM_FIRST_GRADE_STEP each MAP_ZOOM_PER_GRADE zooms in lets the next grade draw, and one step after the last grade
 * every route draws. [zoom threshold, max headway] steps after the zoomed-out default.
 */
export const MAP_ZOOM_FIRST_GRADE_STEP = 5;
export const MAP_ZOOM_PER_GRADE = 1;
export const MAP_ZOOM_DEFAULT_MAX_HEADWAY = PUBLIC_TIER_MAXES[0];
export const MAP_ZOOM_HEADWAY_STEPS: ReadonlyArray<readonly [zoom: number, maxHeadway: number]> = [
  ...PUBLIC_TIER_MAXES.slice(1), NO_HEADWAY_LIMIT,
].map((maxHeadway, i) => [MAP_ZOOM_FIRST_GRADE_STEP + i * MAP_ZOOM_PER_GRADE, maxHeadway] as const);

/** The search distance around a place, in metres: Atlas Studio's routes_near and on_demand_zones default, and the stops
 * Near you gathers before its list rule. Not the "Nearby routes" list's own distance, which is NEARBY_ROUTES_METERS
 * (shared/connections, CIV-4007): Near you and the stop card list only routes within that. */
export const NEARBY_SEARCH_METERS = 500;
/** A feed whose schedule ends within this many days counts as expiring: the expiring-feeds check peeks at it, and the MCP warns beside its figures (CIV-2081). */
export const FEED_EXPIRING_DAYS = 7;
/** A schedule that has been over this many days ended shows no figures anywhere (map, cards, agency page, MCP); the agency stays listed (Ryan picked 1, "u wanna show incorrect info for what reason i really dont understand", CIV-4443, 2026-12-07). Exactly this many days after the end date still shows them. */
export const ENDED_SCHEDULE_HIDE_DAYS = 90;
/** Placeholder calendar ends (e.g. 20500101) are capped this far out (CIV-3115); an end past it is no real end date (CIV-5281). */
export const PLACEHOLDER_EXPIRY_YEARS = 2;
/** The most agencies one rank_agencies answer lists: each reads a file, and the hosted MCP's plan allows 50 reads a call, shared with the parent agencies' route-name files (30 went over on the live pilot, 2026-11-22; 20 fits). */
export const RANK_AGENCIES_MAX = 20;
/** The most places one rank_agencies answer gives when asked for more than RANK_AGENCIES_MAX: the ones past it carry their place and counts alone, which read no file (Atlas-Internal#1776: a top 30 was pieced together from country rankings and lost a tied agency). */
export const RANK_PLACES_MAX = 100;
/** The most routes meeting the bar each rank_agencies row names (Atlas-Internal#1555: full lists ran a PM-peak every-30 ranking to 102,000 characters, which Claude Code refused); the counts stay whole and routes_at_frequency gives one agency's full list. */
export const RANK_ROUTES_SHOWN = 10;
/** The most agencies, and routes for each, that find_route lists for a name that didn't settle (CIV-4445: "the 2-3 closest"). */
export const FIND_ROUTE_SHOWN = 3;
/** CIV-5764: the most agencies find_route lists for a route number asked with no agency (53 agencies run a 29), biggest first; the count says how many more. */
export const FIND_ROUTE_NUMBER_SHOWN = 10;
/** CIV-5772: the test questions MCP Analytics lists, most recently asked first; the Questions page lists every one. */
export const MCP_RECENT_QUESTIONS_SHOWN = 10;
/** CIV-5773 (Ryan picked: the last 5 versions by default, then "Show all versions"). */
export const MCP_VERSIONS_SHOWN = 5;
/** CIV-7289: how many of the most-called tools the MCP pages' Calls table shows before "Show more results". */
export const MCP_TOOLS_SHOWN = 10;
/** The most routes find_route lists for a route word several of an agency's routes share (CIV-4980: Brampton's five Zum routes); past FIND_ROUTE_SHOWN, so a family isn't cut to its first three. */
export const FIND_ROUTE_FAMILY_MAX = 12;
/** CIV-4982 (#1537): the farthest apart a station's platforms and bays may be and still be read as one station when a name matches them all (MiWay's Kipling Terminal platforms 3-14). */
export const STATION_STOPS_MAX_APART_M = 400;
/** CIV-7849 (Strategy): on a stop card, stops with the same station name are one station only within this distance of each other, or linked by others of that name each this close to the next. 10 names of two places 827 m to 6.8 km apart split; 34 St-Penn (290 m), Oceanside (links of 273 and 308 m) and Orillia's Downtown Terminal (549 m, as one bay is drawn at the hospital: CIV-8140) stay whole. */
export const SAME_NAME_STATION_LINK_M = 600;
/** CIV-6368: the farthest apart two stops whose names differ only by letter case may be and still be read as one stop written two ways ("McCaul St", "Mccaul St"); 47 such pairs are farther apart, on other corners or other streets. */
export const CASE_TWIN_MAX_APART_M = 150;
/** CIV-6763: how far apart two stop records of one name can be and still be the same stop under two ids (STL's running and next timetables). */
export const SAME_STOP_MAX_APART_M = 5;
/** How often the MCP servers re-read a published release's pointer (the data release, the on-demand zones). */
export const MCP_POINTER_RECHECK_MS = 60_000;
/** How long the hosted MCP keeps its call log before deleting it (Ryan picked a fixed 12 months, 2026-11-22, #1691). The privacy page states it. */
export const MCP_CALL_LOG_RETENTION_MONTHS = 12;

/** The zoom from which an agency's detailed GeoJSON loads. */
export const DETAIL_GEOJSON_MIN_ZOOM = 8;

/** The earth's mean radius in metres, the one sphere every distance is measured on. */
export const EARTH_RADIUS_M = 6_371_000;
/** The same radius in kilometres. */
export const EARTH_RADIUS_KM = EARTH_RADIUS_M / 1000;
/** route_speed and network_slow_spots (CIV-4073): stretches listed when no limit is asked for, and at most. */
export const SPEED_LIST_DEFAULT = 10;
export const SPEED_LIST_MAX = 50;
/** CIV-5508 (#1710): the cuts the MCP's lists make, each named so the answer's "N of M shown" line reads the same number the cut uses. */
/** combined_frequency and trip_time: the from and to stop names listed. */
export const TRIP_STOPS_SHOWN = 8;
/** route_bunching: the worst stops listed for each direction. */
export const BUNCHING_WORST_STOPS_SHOWN = 3;
/** The MCP's paged lists (route_standards, schedule_changes; CIV-5339): the rows one page lists when no limit is asked for, and at most. */
export const LIST_PAGE_DEFAULT = 40;
export const LIST_PAGE_MAX = 200;
/** list_agencies near a place (CIV-5339): the distance in km searched when none is asked for. */
export const AGENCIES_NEAR_DEFAULT_KM = 60;
/** on_demand_zones (#2247, CIV-4385): the most zone entries one answer lists, zones with the same hours and rules counted as one entry; the rest are asked for by place. */
export const ON_DEMAND_ZONES_MAX = 20;
/**
 * Stop direction tags (CIV-4357, Ryan 2026-12-07, picked "Check each stop's label against where its buses actually head, and keep
 * it only if at least half go that way"): the share of a stop's departures that must head the tagged way for the tag to stay.
 */
export const STOP_DIRECTION_BEARING_SHARE = 0.5;

/**
 * CIV-6970 (Atlas-Internal#2169): on a day with this many trips one way or more, one longer trip is not the route's whole line because it runs
 * once on other day types too: MBTA B has one 32-stop trip a day beside 135 of 23. Smaller days have 2 to 4 (Ontario Northland).
 */
export const LONE_LONG_TRIP_DAY_TRIPS = 10;

/**
 * Within one route direction, a shape shorter than this share of the longest is a short turn: the map's analysis shapes
 * (pipeline/shape-selection.ts) leave it out, and History never takes it as the representative (pipeline/historyShapes.ts).
 * One number for both (it was typed twice).
 */
export const SHORT_TURN_LEN_RATIO = 0.75;

/**
 * CIV-7471 (Strategy, 2026-12-27; a judgement, not a measured gap): in a route standard check, the whole route is the longest trip that at
 * least this share of a direction's trips that day match in stops. A longer trip is a rare one (MBTA 32 has 2 of 151).
 */
export const WHOLE_ROUTE_TRIP_SHARE = 0.25;

/** CIV-7471: from this share of trips up to WHOLE_ROUTE_TRIP_SHARE, longer trips are checked too: the route may pass on its main part only (TransLink 9). */
export const LONGER_TRIP_SHARE = 0.1;

/** #1518: how close another agency's stop must be to one of a route's stops for the MCP to name that agency beside the route. */
export const ALONG_ROUTE_METRES = 400;
