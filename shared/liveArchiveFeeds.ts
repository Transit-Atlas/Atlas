import { LIVE_TTC_FOLLOWED_ROUTES } from './rules/live.js';
import { LIVE_AGENCIES } from './rules/liveAgencies.js';
/**
 * Cloudflare Worker archiver canary feeds (atlas-live).
 *
 * Subset of LIVE_POLLING agencies — URLs must match shared/livePollingConfig.ts
 * (enforced by shared/__tests__/liveArchiveFeeds.test.ts), except feeds marked
 * `archiveOnly`, which are recorded without being a Live agency. Keep route filters
 * and archive membership decisions here; not every Live UI agency is archived.
 */

/**
 * CIV-5342: each feed URL named once. The archive lists below and the Live routes in shared/livePollingConfig.ts (which
 * imports these) both read them, so a feed that moves is changed in one place.
 */
export const TTC_TRIP_UPDATES_URL = 'https://gtfsrt.ttc.ca/trips/update?format=binary';
export const TTC_VEHICLE_POSITIONS_URL = 'https://gtfsrt.ttc.ca/vehicles/position?format=binary';
export const BURLINGTON_TRIP_UPDATES_URL = 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb';
export const BURLINGTON_VEHICLE_POSITIONS_URL = 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb';
export const HAMILTON_TRIP_UPDATES_URL = 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb';
export const HAMILTON_VEHICLE_POSITIONS_URL = 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb';
export const HALIFAX_TRIP_UPDATES_URL = 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb';
export const HALIFAX_VEHICLE_POSITIONS_URL = 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb';
export const STM_TRIP_UPDATES_URL = 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates';
export const STM_VEHICLE_POSITIONS_URL = 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions';

export interface LiveArchiveTripFeed {
  slug: string;
  /** TripUpdates URL — must equal LIVE_TRIP_UPDATES_FEEDS[slug]. */
  url: string;
  /** Env binding name for `apikey` header when the feed requires a secret. */
  apiKeyHeader?: 'STM_API_KEY';
  /** Recorded for analysis only (not in LIVE_POLLING_ROUTES, so it never shows in Live). */
  archiveOnly?: true;
}

export interface LiveArchivePositionFeed {
  slug: string;
  /** VehiclePositions URL — must equal LIVE_VEHICLE_POSITIONS_FEEDS[slug]. */
  url: string;
  /**
   * Only archive vehicles whose route_id matches.
   * String source form so the Worker can compile `new RegExp(...)` without
   * serializing RegExp across bundles.
   */
  routeFilterSource: string;
  apiKeyHeader?: 'STM_API_KEY';
  /** Recorded for analysis only (not in LIVE_POLLING_ROUTES, so it never shows in Live). */
  archiveOnly?: true;
  /**
   * CIV-2046: also on the main app's Live map (and so Studio's Live list), read from this same entry: its URL, its route
   * filter, and the trip feed of the same slug when there is one (Ryan: Live in Studio and the main app list the same cities).
   */
  liveMap?: true;
  /** CIV-2046: the feed's data is MassDOT's, used under its Developers License Agreement: the map credits MassDOT while
   *  these vehicles are on screen, and About's schedule sources say so (Ryan picked both). */
  creditMassDot?: true;
}

/**
 * The one source for whether each Live feed is recording (Ryan, 2026-11-19: "This is why we need to centralize all the
 * information"). A shard is `recording: true` (its Worker has a cron) or carries `paused` with the date and reason;
 * shared/__tests__/liveArchiveFeeds.test.ts checks both against the Workers' wrangler files. Studio, Live, the MCP and
 * docs/operations/LIVE_POLLING.md read it from here.
 *
 * Free-plan Workers have a 10 ms CPU limit per invocation and five Cron
 * Triggers per account. These shards keep each invocation small while
 * preserving one-minute positions and five-minute trip-update archives.
 */
/** The 2026-10-14 pause: crons removed to stay within the free Workers plan’s five cron triggers (CIV-1856; the shard split is 1c08c18cd). */
const FIVE_CRON_PAUSE = { since: '2026-10-14', reason: "Cron removed to stay within the free Workers plan’s five cron triggers (CIV-1856)." } as const;
/** CIV-2217: the v1 Workers stopped once every reader of positions/ read the cloud recorder (live-v2) first. */
const ON_RECORDER = { since: '2026-11-26', reason: 'Recorded by the cloud recorder instead (CIV-2217).' } as const;

export const LIVE_ARCHIVE_SHARDS = [
  { id: 'ttc-positions', positionSlugs: ['ttc'], tripSlugs: [], paused: ON_RECORDER },
  { id: 'ttc-trips', positionSlugs: [], tripSlugs: ['ttc'], paused: FIVE_CRON_PAUSE },
  { id: 'hamilton', positionSlugs: ['hamilton'], tripSlugs: ['hamilton'], paused: ON_RECORDER },
  { id: 'stm', positionSlugs: ['stm'], tripSlugs: ['stm'], paused: { since: '2026-11-24', reason: 'Needs an STM developer key; dropped 2026-11-24' } },
  {
    id: 'burlington-halifax',
    positionSlugs: ['burlington', 'halifax'],
    tripSlugs: ['burlington', 'halifax'],
    paused: FIVE_CRON_PAUSE,
  },
  // Atlas Studio demo agency (CIV-1682). Its own worker writes to atlas-live like the rest (CIV-1906).
  { id: 'kingston', positionSlugs: ['kingston'], tripSlugs: ['kingston'], paused: ON_RECORDER },
  // Boston's MBTA (CIV-1930, Ryan): positions only, recorded for analysis (not a Live agency yet). Green Line, Silver Line, Mattapan Line and buses 23, 57, 66 and 111.
  { id: 'mbta', positionSlugs: ['mbta'], tripSlugs: [], paused: ON_RECORDER },
  // CIV-2073: the cloud recorder (atlas.live.v2, workers/gtfs-rt-archiver/src/v2.ts, run by wrangler.recorder.toml), Hamilton first as the canary. Its
  // feeds and paces come from shared/liveRecorderFeeds.ts.
  {
    // Recording since 2026-11-23 (Ryan: "Yes" to the Hamilton canary): atlas-live-recorder, wrangler.recorder.toml.
    // Step B (Ryan approved 2026-11-24): TTC with its trip updates, Kingston, MBTA, YRT's Viva, DRT's 9XX and Brampton's 5XX join
    // (Montréal dropped 2026-11-24). Their v1 shards stopped once the readers of positions/ read v2 first (CIV-2217). CIV-2897 (Ryan, 2026-11-24, "1"): Burlington joins (routes 1
    // and 10 on Live); its v1 shard and Halifax's stay paused. CIV-3173 (Ryan, 2026-11-28, "1"): Edmonton, Halifax and Muni join, so every
    // agency on Live's map has recordings (and in time weekly figures); Muni positions only at 90 s, inside 511's hourly limit.
    // CIV-4071 (2026-12-04): Spokane Transit joins, every route with its trip updates, recorder only (not on Live's map),
    // so days of recordings exist before the Spokane demo (CIV-4070).
    id: 'live-v2', positionSlugs: [], tripSlugs: [], v2Slugs: Object.keys(LIVE_AGENCIES), recording: true, // the recorder's agencies: shared/rules/liveAgencies.ts (CIV-4112)
  },
] as const;

/** The slugs a shard carries: its v1 position and trip feeds and its cloud-recorder agencies. */
export const shardSlugs = (s: (typeof LIVE_ARCHIVE_SHARDS)[number]): readonly string[] => [...s.positionSlugs, ...s.tripSlugs, ...('v2Slugs' in s ? s.v2Slugs : [])];

/** CIV-4525: who records, who's analysed and who's served is built from these shards in shared/liveAccess.ts; readers import them from there. */

/**
 * CIV-2073: the agencies the cloud recorder covers now: in a v2 shard that is recording. Live reads these from the
 * recorder instead of polling the agency's feed itself. Includes the agencies recorded privately (CIV-4071), whatever their
 * `shows` setting (CIV-4187), so readers that face the public go by RECORDING_SLUGS or LIVE_ARCHIVE_SLUGS instead.
 */
export const RECORDER_SLUGS: readonly string[] = LIVE_ARCHIVE_SHARDS.flatMap(s => ('v2Slugs' in s && 'recording' in s && s.recording ? [...s.v2Slugs] : []));

/** Agencies whose snapshots live in their own bucket instead of atlas-live (none since CIV-1906): shared/rules/live.ts. */
export { LIVE_ARCHIVE_BUCKET_BY_SLUG } from './rules/live.js';

/** Trip-update archives → atlas-live/{slug}/{date}/{ts}.json (every ~5 min). */
export const LIVE_ARCHIVE_TRIP_FEEDS: readonly LiveArchiveTripFeed[] = [
  { slug: 'ttc', url: TTC_TRIP_UPDATES_URL },
  { slug: 'burlington', url: BURLINGTON_TRIP_UPDATES_URL },
  { slug: 'hamilton', url: HAMILTON_TRIP_UPDATES_URL },
  { slug: 'halifax', url: HALIFAX_TRIP_UPDATES_URL },
  {
    slug: 'stm',
    url: STM_TRIP_UPDATES_URL,
    apiKeyHeader: 'STM_API_KEY',
  },
  { slug: 'kingston', url: 'https://api.cityofkingston.ca/gtfs-realtime/tripupdates.pb', archiveOnly: true },
] as const;

/** Vehicle-position archives → atlas-live/positions/{slug}/{date}/{ts}.json (every 1 min). */
export const LIVE_ARCHIVE_POSITION_FEEDS: readonly LiveArchivePositionFeed[] = [
  // The routes Live analyses (CIV-2174: the streetcars and the Ten-Minute Network), not the whole fleet: the weekly Live
  // report needs each analysed route's positions.
  {
    slug: 'ttc',
    url: TTC_VEHICLE_POSITIONS_URL,
    routeFilterSource: `^(${LIVE_TTC_FOLLOWED_ROUTES.join('|')})$`,
  },
  {
    slug: 'burlington',
    url: BURLINGTON_VEHICLE_POSITIONS_URL,
    routeFilterSource: '.+',
  },
  {
    slug: 'hamilton',
    url: HAMILTON_VEHICLE_POSITIONS_URL,
    routeFilterSource: '.+',
  },
  {
    slug: 'halifax',
    url: HALIFAX_VEHICLE_POSITIONS_URL,
    routeFilterSource: '.+',
  },
  {
    slug: 'stm',
    url: STM_VEHICLE_POSITIONS_URL,
    routeFilterSource: '.+',
    apiKeyHeader: 'STM_API_KEY',
  },
  {
    slug: 'kingston',
    url: 'https://api.cityofkingston.ca/gtfs-realtime/vehicleupdates.pb',
    routeFilterSource: '.+',
    archiveOnly: true,
    liveMap: true,
  },
  // Green Line (B, C, D, E), Mattapan Line, Silver Line (SL1 741, SL2 742, SL3 743, SL5 749, SLW 746, SL4 751) and buses
  // 23, 57, 66 and 111: route_ids from MBTA GTFS routes.txt, 2026-11-19, anchored so 57A, 230 and the like stay out. The
  // full feed also carries the rest of the subway, buses and commuter rail. Data is MassDOT's, used under its Developers License Agreement (credit MassDOT as the provider).
  {
    slug: 'mbta',
    url: 'https://cdn.mbta.com/realtime/VehiclePositions.pb',
    routeFilterSource: '^(Green-[BCDE]|Mattapan|741|742|743|746|749|751|111|57|66|23)$',
    archiveOnly: true,
    liveMap: true,
    creditMassDot: true,
  },
] as const;

/** CIV-2046: the recorded feeds the main Live map also shows (whole feed, by its route filter). */
export const LIVE_MAP_ARCHIVE_FEEDS: readonly LiveArchivePositionFeed[] = LIVE_ARCHIVE_POSITION_FEEDS.filter(f => f.liveMap);

/** The Live agencies whose vehicle locations the map credits to MassDOT while they are on screen. */
export const MASSDOT_CREDITED_SLUGS: ReadonlySet<string> = new Set(LIVE_MAP_ARCHIVE_FEEDS.filter(f => f.creditMassDot).map(f => f.slug));

/**
 * CIV-2073 step B (Ryan, 2026-11-24): agencies only the cloud recorder (atlas.live.v2) polls, with no v1 archive shard and
 * no Live map entry. Route ids from each agency's GTFS routes.txt, 2026-11-24.
 */
export interface LiveRecorderOnlyFeed {
  slug: string;
  positionsUrl: string;
  tripsUrl: string;
  routeFilterSource: string;
  /** CIV-5313: more feed pairs for the same agency (GRT's ION light rail has its own), read with the first and joined as one feed. */
  extraFeeds?: readonly LiveRecorderFeedPair[];
}
/** A positions feed and its trip updates. */
export interface LiveRecorderFeedPair { positionsUrl: string; tripsUrl: string }
export const LIVE_RECORDER_ONLY_FEEDS: readonly LiveRecorderOnlyFeed[] = [
  // Durham Region Transit's 9XX routes (PULSE 900, 901, 915, 916 and routes 902, 905, 917, 920, 921), from DRT's open feed.
  {
    slug: 'drt',
    positionsUrl: 'https://drtonline.durhamregiontransit.com/gtfsrealtime/VehiclePositions',
    tripsUrl: 'https://drtonline.durhamregiontransit.com/gtfsrealtime/TripUpdates',
    routeFilterSource: '^9\\d\\d$',
  },
  // Brampton Transit's 5XX Züm routes (501, 502, 505, 511, 561), from the open feeds on geohub.brampton.ca/pages/brampton-transit.
  {
    slug: 'brampton',
    positionsUrl: 'https://gtfs-rt-merge.prod.bt-cadavl.com/BramptonTransit/GTFS/merged_VehiclePosition.pb',
    tripsUrl: 'https://gtfs-rt-merge.prod.bt-cadavl.com/BramptonTransit/GTFS/merged_TripUpdate.pb',
    routeFilterSource: '^5\\d\\d$',
  },
  // CIV-4071: Spokane Transit, every route, from STA's open feeds (no key; listed in the Mobility Database as tld-4363).
  {
    slug: 'spokane',
    positionsUrl: 'https://gtfsbridge.spokanetransit.com/realtime/vehicle/VehiclePositions.pb',
    tripsUrl: 'https://gtfsbridge.spokanetransit.com/realtime/TripUpdate/TripUpdates.pb',
    routeFilterSource: '.+',
  },
  // CIV-5313: Grand River Transit's iXpress 2XX routes (201-206) and ION light rail (301), from the Region of Waterloo's open
  // feeds (no key). ION has its own pair (/2), as its schedule comes from GRT's supplemental feed (staticfeeds/2); the bus
  // feed also carries 302, the ION bus, which the filter leaves out. Route ids match GRT's routes.txt, 2026-12-12.
  // CIV-5746 (Atlas-Internal#1804): the buses are on /1. The bare vehiclepositions and tripupdates froze on 2026-02-17 (header
  // 03:59:47 UTC, trips of Feb 16, ids GRT's static feed no longer has), so GRT matched 0% and never built in Studio Live.
  {
    slug: 'grt',
    positionsUrl: 'https://webapps.regionofwaterloo.ca/api/grt-routes/api/vehiclepositions/1',
    tripsUrl: 'https://webapps.regionofwaterloo.ca/api/grt-routes/api/tripupdates/1',
    routeFilterSource: '^(2\\d\\d|301)$',
    extraFeeds: [{
      positionsUrl: 'https://webapps.regionofwaterloo.ca/api/grt-routes/api/vehiclepositions/2',
      tripsUrl: 'https://webapps.regionofwaterloo.ca/api/grt-routes/api/tripupdates/2',
    }],
  },
  // CIV-5313: MiWay's 1XX Express routes (101, 103, 107, 108, 109, 110, 126, 135), from the City of Mississauga's open feeds
  // (no key). Route ids match MiWay's routes.txt, 2026-12-12.
  {
    slug: 'miway',
    positionsUrl: 'https://www.miapp.ca/GTFS_RT/Vehicle/VehiclePositions.pb',
    tripsUrl: 'https://www.miapp.ca/GTFS_RT/TripUpdate/TripUpdates.pb',
    routeFilterSource: '^1\\d\\d$',
  },
];
