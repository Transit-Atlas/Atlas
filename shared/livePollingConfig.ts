import { LIVE_ARCHIVE_TRIP_FEEDS, LIVE_MAP_ARCHIVE_FEEDS, LIVE_RECORDER_ONLY_FEEDS, RECORDER_SLUGS } from './liveArchiveFeeds.js';
import { agencyShows } from './agencyShows.js';
import scheduledHeadways from './data/live-scheduled-headways.json' with { type: 'json' };
import agencyTimezones from './data/agency-timezones.json' with { type: 'json' };
import { LIVE_TTC_ANALYSED_ROUTES } from './rules/live.js';

/**
 * CIV-2897 (Ryan, 2026-11-24): agencies whose Live routes take their scheduled headway from the published schedule (the
 * route's midday typical wait, scripts/live/live-route-setup.ts headways), never a typed number.
 */
export const HEADWAY_FROM_SCHEDULE = ['hamilton', 'burlington', 'yrt', 'brampton', 'drt'] as const;
const scheduled = (slug: (typeof HEADWAY_FROM_SCHEDULE)[number], route: string): number =>
  (scheduledHeadways.headways as Record<string, Record<string, number>>)[slug]?.[route] ?? Number.NaN;
/**
 * Shared GTFS-RT schedule-adherence config for on-demand API, POC scripts, and the UI.
 *
 * Each route lists 3–5 anchor stops: both termini where applicable, plus one or two
 * mid-corridor points for headway drift (not every stop on the line).
 */

export interface LiveRouteConfig {
  slug: string;
  /** route_short_name as stored in GeoJSON (Hamilton zero-pads King St as "01"). */
  displayRouteShortName: string;
  /** Human-readable label for routes that aren't "Route N" (e.g. "VIVA Blue"). */
  displayName?: string;
  /**
   * Live GTFS-RT route_id values — include schedule-period variants. Live also takes every route_id the agency's current
   * route file gives this short name (liveConfigRouteIds), so a feed that renumbers its routes keeps working (#1696).
   */
  routeIds: string[];
  scheduledHeadwayMin: number;
  /** 3–5 anchor stop_ids to read from TripUpdates. */
  targetStops: Record<string, string>;
  tripUpdatesUrl: string;
  vehiclePositionsUrl: string;
  scheduleOffsetMin: Record<string, Record<string, number>>;
  /** Env var name whose value is appended as `?apikey=VALUE` to the feed URLs (e.g. TransLink). */
  apiKeyParamEnvVar?: string;
  /** Query parameter name for apiKeyParamEnvVar when the provider uses a non-default spelling. */
  apiKeyParamName?: string;
  /** Env var name whose value is sent as the `apikey` HTTP header (e.g. STM). */
  apiKeyHeaderEnvVar?: string;
  /** Set to true once the API key is configured in Vercel — makes the route visible in the UI. */
  active?: boolean;
  /** Vehicles-map-only route: shows on the Live Vehicles map but has no anchor-stop
   *  adherence config — excluded from the adherence card, History, and live filters. */
  vehiclesOnly?: boolean;
  longPatternKey?: string;
  longPatternStops?: string[];
  longPatternScheduleOffsetMin?: Record<string, number>;
}

// [west, south, east, north] bounding boxes for each live-capable agency.
// Used by the Live Vehicles app to determine which agencies are in the current viewport.
// Keep generous — it's better to poll an agency you can almost see than to miss it.
export const LIVE_AGENCY_BBOXES: Record<string, [number, number, number, number]> = {
  burlington: [-80.10, 43.25, -79.55, 43.58],
  ttc:        [-79.68, 43.55, -79.10, 43.88],
  hamilton:   [-80.10, 43.15, -79.68, 43.42],
  edmonton:   [-113.90, 53.30, -113.10, 53.78],
  // CIV-4187: local build only (LOCAL_ONLY_LIVE_SLUGS); from the agency index's bbox, rounded outward.
  spokane:    [-117.75, 47.45, -117.00, 47.80],
  yrt:        [-79.85, 43.73, -79.00, 44.45],
  // CIV-5308: from Brampton Transit's GTFS stops (2026-12-12), rounded outward.
  brampton:   [-79.90, 43.52, -79.49, 43.92],
  // CIV-5308: from Durham Region Transit's GTFS stops (2026-12-12), rounded outward.
  drt:        [-79.30, 43.74, -78.54, 44.47],
  halifax:    [-63.92, 44.48, -63.38, 44.85],
  translink:  [-123.50, 49.00, -122.20, 49.50],
  stm:        [-74.07, 45.10, -73.07, 45.90],
  sfmta:      [-122.56, 37.65, -122.30, 37.90],
  // CIV-2046: shown from the archiver's feeds (LIVE_MAP_ARCHIVE_FEEDS).
  kingston:   [-76.70, 44.15, -76.30, 44.35],
  mbta:       [-71.25, 42.20, -70.90, 42.50],
  lacmta:     [-118.70, 33.65, -117.60, 34.40],
};

/** Human-readable place name per live-capable agency, for the Live Vehicles coverage list. */
export const LIVE_AGENCY_PLACES: Record<string, string> = {
  burlington: 'Burlington',
  ttc: 'Toronto',
  hamilton: 'Hamilton',
  edmonton: 'Edmonton',
  yrt: 'York Region',
  brampton: 'Brampton',
  drt: 'Durham Region',
  halifax: 'Halifax',
  translink: 'Vancouver',
  stm: 'Montréal',
  sfmta: 'San Francisco',
  lacmta: 'Los Angeles',
  kingston: 'Kingston',
  mbta: 'Boston',
};

/** Every agency Live knows: the Live map's places and the cloud recorder's (CIV-4526). */
export const LIVE_ZONE_SLUGS: readonly string[] = [...new Set([...Object.keys(LIVE_AGENCY_PLACES), ...RECORDER_SLUGS])];

/**
 * IANA timezone per Live agency (History hourly bucketing), from the agency index (CIV-4526): its config's
 * timezoneOverride, else its timezone, generated into shared/data/agency-timezones.json by npm run build:agency-index.
 */
export const LIVE_AGENCY_TIMEZONES: Record<string, string> = agencyTimezones.bySlug;

const recorderFeeds = (slug: string) => {
  const f = LIVE_RECORDER_ONLY_FEEDS.find(x => x.slug === slug);
  if (!f) throw new Error(`livePollingConfig: no recorder feed for ${slug}`);
  return { tripUpdatesUrl: f.tripsUrl, vehiclePositionsUrl: f.positionsUrl };
};
const BRAMPTON_FEEDS = recorderFeeds('brampton');
const DRT_FEEDS = recorderFeeds('drt');
export const LIVE_POLLING_ROUTES: LiveRouteConfig[] = [
  {
    slug: 'burlington',
    displayRouteShortName: '1',
    routeIds: ['311', '351'],
    scheduledHeadwayMin: scheduled('burlington', '1'),
    // Plains–Fairview: Appleby GO, Fairview/Brant (both platforms), Plains/Waterdown mid-corridor
    targetStops: {
      '535': 'Appleby GO Station',
      '54': 'Fairview at Brant (eastbound)',
      '52': 'Fairview at Brant (westbound)',
      '722': 'Plains at Waterdown',
    },
    tripUpdatesUrl: 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '722': 12, '54': 20, '535': 36 },
      '1': { '535': 0, '52': 12, '54': 20 },
    },
  },
  {
    slug: 'burlington',
    displayRouteShortName: '10',
    routeIds: ['3510', '3150', '3151', '3152'],
    scheduledHeadwayMin: scheduled('burlington', '10'),
    // New–Maple: Burlington GO, Fairview/Brant corridor, Appleby GO
    targetStops: {
      '85': 'Burlington GO Station',
      '52': 'Fairview at Brant (westbound)',
      '54': 'Fairview at Brant (eastbound)',
      '535': 'Appleby GO Station',
    },
    tripUpdatesUrl: 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '85': 0, '52': 2, '535': 40 },
      '1': { '535': 0, '54': 33, '85': 34 },
    },
  },
  {
    slug: 'ttc',
    displayRouteShortName: '503',
    routeIds: ['503'],
    scheduledHeadwayMin: 10,
    // Kingston Rd (York/King – Bingham Loop): both terminals + King/Sackville + Kingston Rd/Woodbine
    targetStops: {
      '18660': 'York St at King St West',
      '5587': 'King St East at Sackville',
      '1098': 'Kingston Rd at Woodbine Ave',
      '17664': 'Kingston Rd at Woodbine Ave (WB)',
      '5382': 'Bingham Loop',
    },
    tripUpdatesUrl: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
    vehiclePositionsUrl: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
    scheduleOffsetMin: {
      '0': { '18660': 0, '5587': 17, '1098': 34, '5382': 40 },
      '1': { '5382': 0, '17664': 9, '18660': 55 },
    },
  },
  {
    slug: 'ttc',
    displayRouteShortName: '504',
    routeIds: ['504'],
    scheduledHeadwayMin: 5,
    // King (Dundas West – Broadview): both terminals + Niagara mid-west + Church mid-east
    targetStops: {
      '3760': 'Dundas West Station',
      '6783': 'King St West at Niagara St',
      '11190': 'King St East at Church St',
      '7148': 'Queen St East at Broadview Ave',
      '11178': 'King St West at Bay St',
      '5008': 'Queen St East at Carroll St',
    },
    tripUpdatesUrl: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
    vehiclePositionsUrl: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
    scheduleOffsetMin: {
      '0': { '3760': 0, '6783': 27, '11190': 44, '7148': 54 },
      '1': { '5008': 0, '11178': 16, '6783': 34, '3760': 61 },
    },
  },
  // TTC streetcar network — vehicles-map-only (no anchor-stop adherence config).
  // The TTC's TripUpdates carry predicted times but no delay values, so these vehicles report
  // unknown lateness (status no_data), never on time (#866).
  // scheduledHeadwayMin values are fallbacks; the pipeline sidecar overrides them.
  ...([
    ['501', 5], ['505', 8], ['506', 7], ['507', 12],
    ['509', 8], ['510', 5], ['511', 9], ['512', 6],
  ] as [string, number][]).map(([route, headway]): LiveRouteConfig => ({
    slug: 'ttc',
    displayRouteShortName: route,
    routeIds: [route],
    scheduledHeadwayMin: headway,
    targetStops: {},
    tripUpdatesUrl: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
    vehiclePositionsUrl: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
    scheduleOffsetMin: {},
    vehiclesOnly: true,
  })),
  {
    slug: 'translink',
    displayRouteShortName: '099',
    routeIds: ['6641'],
    scheduledHeadwayMin: 5,
    // 99 B-Line (UBC – Commercial-Broadway): both terminals + Granville mid-corridor
    targetStops: {
      '12057': 'UBC Exchange',
      '12721': 'W Broadway at Granville (EB)',
      '11588': 'Commercial-Broadway Station',
      '545': 'W Broadway at Granville (WB)',
      '12600': 'UBC Exchange (WB)',
    },
    tripUpdatesUrl: 'https://gtfsapi.translink.ca/v3/gtfsrealtime',
    vehiclePositionsUrl: 'https://gtfsapi.translink.ca/v3/gtfsposition',
    apiKeyParamEnvVar: 'TRANSLINK_API_KEY',
    scheduleOffsetMin: {
      '0': { '12057': 0, '12721': 24, '11588': 40 },
      '1': { '11588': 0, '545': 15, '12600': 38 },
    },
  },
  {
    slug: 'stm',
    displayRouteShortName: '55',
    routeIds: ['55'],
    scheduledHeadwayMin: 6,
    // Saint-Laurent (Henri-Bourassa – Saint-Jacques): both termini + two mid-corridor stops
    targetStops: {
      '50314': 'Henri-Bourassa / Millen',
      '50869': 'Saint-Laurent / Guizot',
      '51827': 'Saint-Laurent / Saint-Joseph',
      '51848': 'Saint-Urbain / Villeneuve',
      '52947': 'Saint-Laurent / Saint-Jacques',
    },
    tripUpdatesUrl: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates',
    vehiclePositionsUrl: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions',
    apiKeyHeaderEnvVar: 'STM_API_KEY',
    scheduleOffsetMin: {
      '0': { '50314': 0, '50869': 22, '51848': 44, '52947': 65 },
      '1': { '52947': 0, '51827': 21, '51848': 46, '50314': 70 },
    },
  },
  // SF Muni Metro — vehicles-map-only until we have route-specific stop timing
  // baselines. 511's regional feed is filtered to Muni with agency=SF.
  ...(['J', 'K', 'L', 'M', 'N', 'T'] as string[]).map((route): LiveRouteConfig => ({
    slug: 'sfmta',
    displayRouteShortName: route,
    routeIds: [route],
    scheduledHeadwayMin: 10,
    targetStops: {},
    tripUpdatesUrl: 'https://api.511.org/Transit/TripUpdates?agency=SF',
    vehiclePositionsUrl: 'https://api.511.org/Transit/VehiclePositions?agency=SF',
    apiKeyParamEnvVar: 'MUNI_511_API_KEY',
    apiKeyParamName: 'api_key',
    active: true,
    scheduleOffsetMin: {},
    vehiclesOnly: true,
  })),
  // LA Metro rail — Swiftly's feed is already rail-scoped; route IDs come from
  // the current LACMTA supplemental static feed.
  ...([
    ['801', 'A Line'],
    ['802', 'B Line'],
    ['803', 'C Line'],
    ['804', 'E Line'],
    ['805', 'D Line'],
    ['807', 'K Line'],
  ] as [string, string][]).map(([route, displayName]): LiveRouteConfig => ({
    slug: 'lacmta',
    displayRouteShortName: route,
    displayName,
    routeIds: [route],
    scheduledHeadwayMin: 10,
    targetStops: {},
    tripUpdatesUrl: 'https://api.goswift.ly/real-time/lametro-rail/gtfs-rt-trip-updates',
    vehiclePositionsUrl: 'https://api.goswift.ly/real-time/lametro-rail/gtfs-rt-vehicle-positions',
    apiKeyHeaderEnvVar: 'SWIFTLY_API_KEY',
    active: false,
    scheduleOffsetMin: {},
    vehiclesOnly: true,
  })),
  {
    slug: 'hamilton',
    displayRouteShortName: '01',
    routeIds: ['5677', '5687'],
    scheduledHeadwayMin: scheduled('hamilton', '01'),
    // King St short-turn: Eastgate, Hamilton GO Centre, Jackson St (one stop per direction)
    targetStops: {
      '1403': 'Eastgate Terminal',
      '355415': 'Hamilton GO Centre',
      '1790': 'John at Jackson (outbound)',
      '1771': 'James at Jackson (inbound)',
    },
    tripUpdatesUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '355415': 0, '1790': 2, '1403': 31 },
      '1': { '1403': 0, '1771': 37, '355415': 39 },
    },
    longPatternKey: '1A',
    longPatternStops: ['2138'],
    longPatternScheduleOffsetMin: { '1403': 0, '2138': 45 },
  },
  {
    slug: 'edmonton',
    displayRouteShortName: '004',
    routeIds: ['004'],
    scheduledHeadwayMin: 10,
    // Lewis Farms – University – Capilano: both terminals + South Campus TC midpoint
    targetStops: {
      '8602': 'Lewis Farms Transit Centre',
      '2712': 'South Campus Fort Edmonton TC',
      '2306': 'Capilano Transit Centre',
      '22158': '113 Street & 67 Avenue',
    },
    tripUpdatesUrl: 'https://gtfs.edmonton.ca/TMGTFSRealTimeWebService/TripUpdate/TripUpdates.pb',
    vehiclePositionsUrl: 'https://gtfs.edmonton.ca/TMGTFSRealTimeWebService/Vehicle/VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '8602': 0, '2712': 27, '2306': 61 },
      '1': { '2306': 0, '22158': 31, '8602': 57 },
    },
  },
  {
    slug: 'yrt',
    displayRouteShortName: 'blue',
    displayName: 'VIVA Blue',
    routeIds: ['601', '60102'],
    scheduledHeadwayMin: 10,
    // VIVA Blue (Finch GO – Yonge – Newmarket): both terminals + two mid-corridor Yonge stops
    targetStops: {
      '9769': 'Finch GO Bus Terminal',
      '9783': 'Yonge / Major Mackenzie',
      '9797': 'Yonge / Bloomington',
      '9782': 'Yonge / Weldrick',
      '9809': 'Newmarket Terminal',
    },
    tripUpdatesUrl: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
    vehiclePositionsUrl: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    scheduleOffsetMin: {
      '0': { '9769': 0, '9783': 30, '9809': 80 },
      '1': { '9809': 0, '9797': 20, '9782': 42, '9769': 63 },
    },
  },
  // CIV-5308 (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved"): every Viva line, not only Blue. Route ids, target stops
  // and their minutes from the trip's start read from YRT's GTFS (2026-12-15 weekday, each direction's longest pattern:
  // first, middle and last stop) by scripts/live/live-route-setup.ts stops; headways from the schedule (HEADWAY_FROM_SCHEDULE).
  {
    slug: 'yrt',
    displayRouteShortName: 'purple',
    displayName: 'VIVA Purple',
    routeIds: ['603', '60301'],
    scheduledHeadwayMin: scheduled('yrt', 'purple'),
    targetStops: { '9820': 'Richmond Hill Centre Platform 1', '9865': 'Highway 7 / Warden Av', '9866': 'Highway 7 / Warden Av', '9886': 'Cornell Bus Terminal Platform 8' },
    tripUpdatesUrl: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
    vehiclePositionsUrl: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    scheduleOffsetMin: {
      '0': { '9820': 0, '9865': 28, '9886': 56 },
      '1': { '9886': 0, '9866': 24, '9820': 48 },
    },
  },
  {
    slug: 'yrt',
    displayRouteShortName: 'orange',
    displayName: 'VIVA Orange',
    routeIds: ['605'],
    scheduledHeadwayMin: scheduled('yrt', 'orange'),
    targetStops: { '9700': 'Hwy 7 / Martin Grove', '9854': 'Highway 7 / Keele St', '9821': 'Richmond Hill Centre Platform 2', '9858': 'Highway 7 / Creditstone Rd', '3525': 'Martin Grove Rd / Highway 7' },
    tripUpdatesUrl: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
    vehiclePositionsUrl: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    scheduleOffsetMin: {
      '0': { '9700': 0, '9854': 22, '9821': 44 },
      '1': { '9821': 0, '9858': 25, '3525': 44 },
    },
  },
  {
    slug: 'yrt',
    displayRouteShortName: 'yellow',
    displayName: 'VIVA Yellow',
    routeIds: ['607'],
    scheduledHeadwayMin: scheduled('yrt', 'yellow'),
    targetStops: { '9887': 'Newmarket Terminal Platform 10', '9856': 'Davis Dr / Highway 404 Park & Ride', '9847': 'Southlake Regional Health Centre', '9846': 'Davis Dr / Main St' },
    tripUpdatesUrl: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
    vehiclePositionsUrl: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    scheduleOffsetMin: {
      '0': { '9887': 0, '9847': 9, '9856': 17 },
      '1': { '9856': 0, '9846': 9, '9887': 16 },
    },
  },
  // CIV-5308 (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved"): Brampton Transit's 5 Züm routes the recorder keeps
  // (LIVE_RECORDER_ONLY_FEEDS' 5XX filter). Target stops and minutes from Brampton's GTFS (2026-12-15 weekday, each
  // direction's longest pattern: first, middle and last stop) by scripts/live/live-route-setup.ts stops; headways from the
  // schedule; feeds from the recorder's entry, never retyped.
  {
    slug: 'brampton',
    displayRouteShortName: '501',
    routeIds: ['501'],
    scheduledHeadwayMin: scheduled('brampton', '501'),
    targetStops: { '00050100': 'Downtown Terminal Zum Queen Stop', '00050126': 'Gore Zum Queen Stop EB', '18090455': 'Smart VMC Terminal - Route 501 Zum Queen WB', '00050156': 'Goreway - Zum Queen Station Stop WB' },
    ...BRAMPTON_FEEDS,
    scheduleOffsetMin: {
      '0': { '00050100': 0, '00050126': 35, '18090455': 68 },
      '1': { '18090455': 0, '00050156': 38, '00050100': 73 },
    },
  },
  {
    slug: 'brampton',
    displayRouteShortName: '502',
    routeIds: ['502'],
    scheduledHeadwayMin: scheduled('brampton', '502'),
    targetStops: { '00028180': 'City Centre Transit Terminal - Platform L', '00030110': 'Brampton Gateway Terminal Route 502 NB Stop', '00012430': 'Sandalwood Loop - Route 502 Stop', '00026815': 'Hurontario St at Derry Rd (Zum)', '00028190': 'City Centre Transit Terminal - Arrival' },
    ...BRAMPTON_FEEDS,
    scheduleOffsetMin: {
      '0': { '00028180': 0, '00030110': 37, '00012430': 60 },
      '1': { '00012430': 0, '00026815': 33, '00028190': 57 },
    },
  },
  {
    slug: 'brampton',
    displayRouteShortName: '505',
    routeIds: ['505'],
    scheduledHeadwayMin: scheduled('brampton', '505'),
    targetStops: { '14090132': 'Mount Pleasant GO Station - 5/5A/505 Zum Bovaird', '00016700': 'Airport Road - Zum Bovaird Station Stop EB', '26080305': 'NIU_Viscount Station - Route 505 Drop Off Only', '14090138': 'Dixie - Zum Bovaird Station Stop WB' },
    ...BRAMPTON_FEEDS,
    scheduleOffsetMin: {
      '0': { '14090132': 0, '00016700': 38, '26080305': 66 },
      '1': { '26080305': 0, '14090138': 38, '14090132': 68 },
    },
  },
  {
    slug: 'brampton',
    displayRouteShortName: '511',
    routeIds: ['511'],
    scheduledHeadwayMin: scheduled('brampton', '511'),
    targetStops: { '00044406': 'Lisgar GO Station - Route 11/511 Stop', '00051100': 'Kennedy - Zum Steeles Station Stop EB', '15090802': 'Humber College Terminal- Zum Steeles 511/511A/511C', '00030102': 'Brampton Gateway Terminal Route 11/511/511C WB' },
    ...BRAMPTON_FEEDS,
    scheduleOffsetMin: {
      '0': { '00044406': 0, '00051100': 38, '15090802': 77 },
      '1': { '15090802': 0, '00030102': 43, '00044406': 76 },
    },
  },
  {
    slug: 'brampton',
    displayRouteShortName: '561',
    routeIds: ['561'],
    scheduledHeadwayMin: scheduled('brampton', '561'),
    targetStops: { '15090711': 'Mount Pleasant GO Station - Route 1 / 561 Stop', '00092485': 'Creditview - Zum Queen West Station Stop EB', '00045510': 'Downtown Terminal Route 1/1A WB /561 Stop', '00091370': 'Creditview - Zum Queen West Station Stop WB' },
    ...BRAMPTON_FEEDS,
    scheduleOffsetMin: {
      '0': { '15090711': 0, '00092485': 12, '00045510': 24 },
      '1': { '00045510': 0, '00091370': 11, '15090711': 22 },
    },
  },
  // CIV-5308 (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved"; on CIV-5312: "ngl drt buses are fckn slow so doesnt
  // surprise me"): Durham's 900 series the recorder keeps, less 920 and 921 while the trip-number check holds them (Strategy's
  // pick C1). Stops and minutes from DRT's GTFS (2026-12-15 weekday) by live-route-setup.ts stops; headways from the schedule.
  {
    slug: 'drt',
    displayRouteShortName: '900',
    routeIds: ['900'],
    scheduledHeadwayMin: scheduled('drt', '900'),
    targetStops: { '3589': 'Centennial Circle', '2242': 'Eastbound @ 69 Kingston', '3118': 'Ritson Northbound @ Richmond', '1163': 'Bond Westbound @ Ritson', '1594_merged_94453': 'Kingston Westbound @ Harwood' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '3589': 0, '2242': 39, '3118': 75 },
      '1': { '1163': 0, '1594_merged_94453': 38, '3589': 75 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '901',
    routeIds: ['901'],
    scheduledHeadwayMin: scheduled('drt', '901'),
    targetStops: { '1029': 'Lakeview Park Westbound @ Ritson', '674': 'Simcoe Northbound @ John', '93026_merged_94459': 'Simcoe Southbound @ Windfields Farm', '659': 'Centre Southbound @ King' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '1029': 0, '674': 21, '93026_merged_94459': 41 },
      '1': { '93026_merged_94459': 0, '659': 22, '1029': 43 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '902',
    routeIds: ['902'],
    scheduledHeadwayMin: scheduled('drt', '902'),
    targetStops: { '2585': 'Oshawa Station', '1200': 'King Eastbound @ Townline', '1498': 'Simpson Northbound @ King', '1163': 'Bond Westbound @ Ritson' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '2585': 0, '1200': 31, '1498': 60 },
      '1': { '1498': 0, '1163': 32, '2585': 61 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '905',
    routeIds: ['905'],
    scheduledHeadwayMin: scheduled('drt', '905'),
    targetStops: { '2576': 'Whitby Station', '2733': 'Simcoe Northbound @ Greenway', '93704': 'Railway Southbound @ Albert', '2464': 'Simcoe Southbound @ Snow Ridge' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '2576': 0, '2733': 50, '93704': 93 },
      '1': { '93704': 0, '2464': 49, '2576': 93 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '915',
    routeIds: ['915'],
    scheduledHeadwayMin: scheduled('drt', '915'),
    targetStops: { '2569': 'Ajax Station', '380': 'Eastbound @ 435 Taunton', '94250': 'Harmony Southbound @ Conlin', '94249': 'Harmony Northbound @ Conlin', '90088': 'Taunton Westbound @ Garden (East side stop)' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '2569': 0, '380': 35, '94250': 59 },
      '1': { '94249': 0, '90088': 29, '2569': 56 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '916',
    routeIds: ['916'],
    scheduledHeadwayMin: scheduled('drt', '916'),
    targetStops: { '93112': 'Pickering Parkway Terminal Platform B12', '93611': 'Rossland Eastbound @ Coronation', '94249': 'Harmony Northbound @ Conlin', '94250': 'Harmony Southbound @ Conlin', '465': 'Rossland Westbound @ Brock Street' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '93112': 0, '93611': 31, '94249': 61 },
      '1': { '94250': 0, '465': 28, '93112': 61 },
    },
  },
  {
    slug: 'drt',
    displayRouteShortName: '917',
    routeIds: ['917'],
    scheduledHeadwayMin: scheduled('drt', '917'),
    targetStops: { '94125': 'Pickering Parkway Terminal Platform B13', '2308': 'Bayly Eastbound @ Porte', '2595': 'Oshawa Centre Terminal', '2312': 'Bayly Westbound @ Boone' },
    ...DRT_FEEDS,
    scheduleOffsetMin: {
      '0': { '94125': 0, '2308': 27, '2595': 57 },
      '1': { '2595': 0, '2312': 28, '94125': 60 },
    },
  },
  {
    slug: 'halifax',
    displayRouteShortName: '1',
    routeIds: ['1'],
    scheduledHeadwayMin: 15,
    // Spring Garden (Mumford Terminal – Bridge Terminal): both terminals + Spring Garden corridor
    targetStops: {
      '8640': 'Mumford Terminal',
      '7402': 'Oxford St at Waegwoltic',
      '6121': 'Barrington St at Sackville',
      '8330': 'Spring Garden at Dresden Row',
      '7410': 'Oxford St at Jubilee',
      '7605': 'Bridge Terminal',
    },
    tripUpdatesUrl: 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb',
    vehiclePositionsUrl: 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '8640': 0, '7402': 8, '6121': 16, '7605': 30 },
      '1': { '7605': 0, '8330': 14, '7410': 20, '8640': 30 },
    },
  },
  // Halifax frequent midday network — vehicles-map-only (weekday midday sustained ≤15).
  // Derived from published atlas/halifax.json (2026-08-08). Route 1 keeps full adherence above.
  // One agency poll; routeIds filter the shared VehiclePositions feed.
  ...([
    ['2', 15],   // Fairview
    ['4', 15],   // Universities
    ['5', 15],   // Portland
    ['7A', 15],  // Peninsula (loop A — not a 7B branch pair)
    ['7B', 15],  // Peninsula (loop B)
    ['FerD', 15, 'Alderney Ferry'],
  ] as [string, number, string?][]).map(([route, headway, displayName]): LiveRouteConfig => ({
    slug: 'halifax',
    displayRouteShortName: route,
    ...(displayName ? { displayName } : {}),
    routeIds: [route],
    scheduledHeadwayMin: headway,
    targetStops: {},
    tripUpdatesUrl: 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb',
    vehiclePositionsUrl: 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb',
    scheduleOffsetMin: {},
    vehiclesOnly: true,
  })),
  {
    slug: 'hamilton',
    displayRouteShortName: '10',
    routeIds: ['5678', '5696'],
    scheduledHeadwayMin: scheduled('hamilton', '10'),
    // B-Line: University Plaza, Main/Emerson, Main/Kenilworth, Eastgate
    targetStops: {
      '356299': 'University Plaza',
      '2137': 'Main at Emerson',
      '2094': 'Main at Kenilworth',
      '1400': 'Eastgate Terminal',
    },
    tripUpdatesUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '356299': 0, '2137': 6, '1400': 40 },
      '1': { '1400': 0, '2094': 10, '356299': 44 },
    },
  },
  // CIV-2897 (Ryan, 2026-11-24: "Yes to the 2 Barton, 51 University, and the 20"). Route ids, target stops and their
  // minutes from the trip's start read from HSR's GTFS (2026-11-25 weekday, each direction's longest pattern: first, middle
  // and last stop) by scripts/live/live-route-setup.ts stops; later renumbered ids are added from the route file (#1696).
  {
    slug: 'hamilton',
    displayRouteShortName: '02',
    routeIds: ['5780'],
    scheduledHeadwayMin: scheduled('hamilton', '02'),
    targetStops: { '355415': 'Hamilton GO Centre', '1056': 'Barton at Cavell', '356055': 'Bell Manor Loop', '1099': 'Barton at Ottawa' },
    tripUpdatesUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '355415': 0, '1056': 21, '356055': 42 },
      '1': { '356055': 0, '1099': 23, '355415': 49 },
    },
  },
  {
    slug: 'hamilton',
    displayRouteShortName: '20',
    routeIds: ['5793'],
    scheduledHeadwayMin: scheduled('hamilton', '20'),
    targetStops: { '356112': 'Haida at Pier 8', '2821': 'Upper James at Mohawk', '356385': 'Airport Passenger Terminal', '355491': 'Upper James opposite Monarch' },
    tripUpdatesUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '356112': 0, '2821': 26, '356385': 49 },
      '1': { '356385': 0, '355491': 27, '356112': 52 },
    },
  },
  {
    slug: 'hamilton',
    displayRouteShortName: '51',
    routeIds: ['5808'],
    scheduledHeadwayMin: scheduled('hamilton', '51'),
    targetStops: { '355432': 'Hamilton GO Centre', '1978': 'King at Sterling', '3181': 'West Hamilton Loop', '1973': 'King at Paisley' },
    tripUpdatesUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    vehiclePositionsUrl: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    scheduleOffsetMin: {
      '0': { '355432': 0, '1978': 17, '3181': 34 },
      '1': { '3181': 0, '1973': 18, '355432': 35 },
    },
  },
];

/**
 * CIV-1691 (Ryan: "Do we need to refactor this shit", then "1"): the one list of agencies with live buses, the
 * agencies whose live feeds are usable (no API key needed, or marked active). The agency list's "Live" tag and
 * filter read it; nothing else keeps its own list (oneLiveAgencyList.test.ts).
 */
/**
 * CIV-1797: the one rule for a usable live feed: it needs no API key, or it is marked active. Everything that asks
 * which routes or agencies are live reads it (oneLiveAgencyList.test.ts fails on a copy).
 */
export function isLiveEligibleRoute(r: LiveRouteConfig): boolean {
  return (!r.apiKeyParamEnvVar && !r.apiKeyHeaderEnvVar) || !!r.active;
}

/** An agency's polled routes whose live feeds are usable. */
export function liveEligibleRoutes(slug: string): LiveRouteConfig[] {
  return LIVE_POLLING_ROUTES.filter(r => r.slug === slug && isLiveEligibleRoute(r));
}

/** CIV-2046: an agency the Live map shows from the archiver's own feed entry (no polled-route config of its own). */
export function liveMapArchiveFeed(slug: string) {
  const positions = LIVE_MAP_ARCHIVE_FEEDS.find(f => f.slug === slug);
  return positions ? { positions, tripUpdatesUrl: LIVE_ARCHIVE_TRIP_FEEDS.find(f => f.slug === slug)?.url ?? null } : null;
}

/**
 * CIV-3146 (Ryan, "1"): Live shows the vehicles of every route it analyses, not only its polled ones: the TTC's analysed
 * routes (LIVE_TTC_ANALYSED_ROUTES) by short name, from the recorder, which keeps every TTC route. The one list the Worker's
 * answer (liveRouteIdNames) and the pages (liveFollowsRoute) both read.
 */
export const LIVE_ANALYSED_ROUTES_BY_SLUG: Readonly<Record<string, readonly string[]>> = { ttc: LIVE_TTC_ANALYSED_ROUTES };
export const liveShowsAnalysedRoute = (slug: string, routeShortName: string): boolean =>
  !!LIVE_ANALYSED_ROUTES_BY_SLUG[slug]?.includes(routeShortName);

/**
 * CIV-2056: Live reads every vehicle of this route: one of its polled routes, or an agency whose whole feed the Live map
 * shows (Kingston). A route of a filtered feed (the MBTA's) can't be told by its short name, so it isn't.
 */
export function liveFollowsRoute(slug: string, routeShortName: string): boolean {
  const polled = getPolledRoute(slug, routeShortName);
  if (polled) return isLiveEligibleRoute(polled);
  if (liveShowsAnalysedRoute(slug, routeShortName)) return true;
  if (liveMapArchiveFeed(slug)?.positions.routeFilterSource === '.+') return true;
  // CIV-4212: a recorder-only agency that keeps its whole feed (Spokane), where its Live analysis shows (the Mac only today).
  return LIVE_RECORDER_ONLY_FEEDS.some(f => f.slug === slug && f.routeFilterSource === '.+') && agencyShows(slug, 'liveAnalysis');
}

/** Every city on the Live map, the one list Studio's Live reads too (CIV-2046): polled routes plus the archiver's map feeds. */
export const LIVE_AGENCY_SLUGS: readonly string[] = [...new Set([
  ...LIVE_POLLING_ROUTES.filter(isLiveEligibleRoute).map(r => r.slug),
  ...LIVE_MAP_ARCHIVE_FEEDS.map(f => f.slug),
])];

/**
 * #1926 (Ryan, CIV-2193: "similar to history we oculd put 9 beside live"): the number beside the Live tab, on the main map
 * and in Studio alike: how many agencies Live covers, as History's number counts its agencies.
 */
export const LIVE_AGENCY_COUNT = LIVE_AGENCY_SLUGS.length;

/** True when an agency's live feeds are usable in the UI (no API key needed, or marked active). */
export function isLiveEligibleSlug(slug: string): boolean {
  return LIVE_POLLING_ROUTES.some(r => r.slug === slug && isLiveEligibleRoute(r));
}

/**
 * Server-only gate for live API routes: UI-eligible AND any required API keys
 * present in process.env. Never call upstream when this returns false.
 * (In-memory rate limits still apply separately — multi-instance gap is known.)
 */
export function isLiveApiServable(slug: string): boolean {
  if (liveMapArchiveFeed(slug) && !LIVE_POLLING_ROUTES.some(r => r.slug === slug)) return true;
  if (!isLiveEligibleSlug(slug)) return false;
  const cfg = LIVE_POLLING_ROUTES.find(r => r.slug === slug);
  if (!cfg) return false;
  if (cfg.apiKeyParamEnvVar && !process.env[cfg.apiKeyParamEnvVar]) return false;
  if (cfg.apiKeyHeaderEnvVar && !process.env[cfg.apiKeyHeaderEnvVar]) return false;
  return true;
}

export function getLiveRouteConfig(
  slug: string,
  routeShortName: string | null | undefined,
): LiveRouteConfig | undefined {
  if (!routeShortName) return undefined;
  // vehiclesOnly routes have no anchor stops — adherence surfaces must not see them
  return LIVE_POLLING_ROUTES.find(
    c => c.slug === slug && c.displayRouteShortName === routeShortName && !c.vehiclesOnly,
  );
}

/** Any polled route, including vehicles-only ones (archive-based views don't need anchor stops). */
export function getPolledRoute(slug: string, routeShortName: string | null | undefined): LiveRouteConfig | undefined {
  if (!routeShortName) return undefined;
  return LIVE_POLLING_ROUTES.find(c => c.slug === slug && c.displayRouteShortName === routeShortName);
}

export function isLivePollingRoute(agencySlug?: string, routeShortName?: string | null): boolean {
  if (!agencySlug || !routeShortName) return false;
  return !!getLiveRouteConfig(agencySlug, routeShortName);
}

/**
 * #1696: a Live route's route_ids: the ones listed, plus every id the agency's current route file gives its short name
 * (Hamilton renumbered King from 5677/5687 to 5828, Burlington its 1 from 311/351 to 371). `routeFile` maps route_id to
 * its short name; null (the file didn't load) leaves the listed ids.
 */
export function liveConfigRouteIds(cfg: Pick<LiveRouteConfig, 'routeIds' | 'displayRouteShortName'>, routeFile: ReadonlyMap<string, { shortName: string }> | null): string[] {
  const ids = new Set(cfg.routeIds);
  for (const [id, r] of routeFile ?? []) if (r.shortName === cfg.displayRouteShortName) ids.add(id);
  return [...ids];
}

export function matchesLiveRouteId(cfg: LiveRouteConfig, routeId: string | null | undefined): boolean {
  if (!routeId) return false;
  return cfg.routeIds.includes(routeId);
}

export function resolvePatternKey(
  cfg: LiveRouteConfig,
  directionId: string | number | null | undefined,
  stopId: string,
  vehicleOnLongPattern: boolean,
): string {
  if (cfg.longPatternKey && cfg.longPatternStops?.includes(stopId)) {
    return cfg.longPatternKey;
  }
  if (cfg.longPatternKey && vehicleOnLongPattern) {
    return cfg.longPatternKey;
  }
  return String(directionId ?? '0');
}

export function scheduleOffsetForPattern(
  cfg: LiveRouteConfig,
  patternKey: string,
): Record<string, number> | undefined {
  if (cfg.longPatternKey && patternKey === cfg.longPatternKey) {
    return cfg.longPatternScheduleOffsetMin;
  }
  return cfg.scheduleOffsetMin[patternKey];
}

/**
 * Live's route names by GTFS-RT route_id for an agency's polled routes (CIV-2073): what Live shows a vehicle as, and the
 * key its observed headways pool under, so the recorder and Live's own polling name routes the same way.
 */
export function liveRouteIdNames(
  slug: string,
  /** The agency's route file (route_id to short name), for the ids a Live route has now (#1696); null keeps the listed ids. */
  routeFile: ReadonlyMap<string, { shortName: string }> | null = null,
): Map<string, { shortName: string; displayName: string }> {
  const out = new Map<string, { shortName: string; displayName: string }>();
  for (const route of LIVE_POLLING_ROUTES) {
    if (route.slug !== slug) continue;
    for (const routeId of liveConfigRouteIds(route, routeFile)) out.set(routeId, { shortName: route.displayRouteShortName, displayName: route.displayName ?? '' });
  }
  // CIV-3146: the analysed routes the agency's route file names, whose short name Live shows without polling them.
  for (const [routeId, r] of routeFile ?? []) if (!out.has(routeId) && liveShowsAnalysedRoute(slug, r.shortName)) out.set(routeId, { shortName: r.shortName, displayName: '' });
  return out;
}

export const LIVE_TRIP_UPDATES_FEEDS: Record<string, string> = Object.fromEntries(
  [...new Set(LIVE_POLLING_ROUTES.map(c => c.slug))].map(slug => [
    slug,
    LIVE_POLLING_ROUTES.find(c => c.slug === slug)!.tripUpdatesUrl,
  ]),
);

/** Per-agency VehiclePositions PB URL (same slug set as LIVE_TRIP_UPDATES_FEEDS). */
export const LIVE_VEHICLE_POSITIONS_FEEDS: Record<string, string> = Object.fromEntries(
  [...new Set(LIVE_POLLING_ROUTES.map(c => c.slug))].map(slug => [
    slug,
    LIVE_POLLING_ROUTES.find(c => c.slug === slug)!.vehiclePositionsUrl,
  ]),
);

/**
 * Routes whose Live route analysis has been checked (local proof of concept). In Live mode only
 * these routes' lines are drawn, and only they get the route performance card.
 * 503 and 507 run entirely as replacement buses; the card says so (their close gaps are real
 * buses running together, not duplicates). 501 and 506 joined once the analysis could separate
 * what it can measure: the 501's runs under trip numbers missing from the timetable (unscheduled
 * buses) and the 506's replacement buses (506B) are left out and counted on the page, and the
 * remaining departures were hand-checked. 512 joined with CIV-2000: its hand-set hold became the quality check
 * (qualityHold) run on every build, which holds back its delays only while its trip numbers fail to match the timetable.
 */
export const LIVE_ANALYSIS_ROUTES: readonly string[] = ['ttc::501', 'ttc::503', 'ttc::504', 'ttc::505', 'ttc::506', 'ttc::507', 'ttc::509', 'ttc::510', 'ttc::511', 'ttc::512'];

export function hasLiveAnalysis(slug: string | null | undefined, routeShortName: string | null | undefined): boolean {
  return !!slug && !!routeShortName && LIVE_ANALYSIS_ROUTES.includes(`${slug}::${routeShortName}`);
}

/** True when any of an agency's routes has Live route analysis (the performance card), not just vehicle positions. */
export function agencyHasLiveAnalysis(slug: string): boolean {
  return LIVE_ANALYSIS_ROUTES.some(key => key.startsWith(`${slug}::`));
}
