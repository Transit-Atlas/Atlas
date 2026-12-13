/**
 * CIV-5308 (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved"): the Live routes of agencies only the cloud recorder polls
 * (LIVE_RECORDER_ONLY_FEEDS), kept apart from shared/livePollingConfig.ts, which spreads them into LIVE_POLLING_ROUTES.
 * Feed URLs come from the recorder's entry and headways from the schedule (live-scheduled-headways.json), never retyped.
 */
import { LIVE_RECORDER_ONLY_FEEDS } from './liveArchiveFeeds.js';
import scheduledHeadways from './data/live-scheduled-headways.json' with { type: 'json' };
import type { LiveRouteConfig } from './livePollingConfig.js';

const scheduled = (slug: string, route: string): number =>
  (scheduledHeadways.headways as Record<string, Record<string, number>>)[slug]?.[route] ?? Number.NaN;
const recorderFeeds = (slug: string) => {
  const f = LIVE_RECORDER_ONLY_FEEDS.find(x => x.slug === slug);
  if (!f) throw new Error(`liveRecorderRouteConfigs: no recorder feed for ${slug}`);
  return { tripUpdatesUrl: f.tripsUrl, vehiclePositionsUrl: f.positionsUrl };
};
const BRAMPTON_FEEDS = recorderFeeds('brampton');
const DRT_FEEDS = recorderFeeds('drt');

export const RECORDER_AGENCY_ROUTES: LiveRouteConfig[] = [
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
];
