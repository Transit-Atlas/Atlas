/**
 * CIV-5308 (Ryan, 2026-12-12: "YRT, Brampton, DRT are approved"): the Live routes of agencies only the cloud recorder polls
 * (LIVE_RECORDER_ONLY_FEEDS), kept apart from shared/livePollingConfig.ts, which spreads them into LIVE_POLLING_ROUTES.
 * Feed URLs come from the recorder's entry and headways from the schedule (live-scheduled-headways.json), never retyped.
 */
import { LIVE_RECORDER_ONLY_FEEDS } from './liveArchiveFeeds.js';
import { scheduledHeadway } from './liveScheduleHeadways.js';
import type { LiveRouteConfig } from './livePollingConfig.js';

const scheduled = scheduledHeadway;
const recorderFeeds = (slug: string) => {
  const f = LIVE_RECORDER_ONLY_FEEDS.find(x => x.slug === slug);
  if (!f) throw new Error(`liveRecorderRouteConfigs: no recorder feed for ${slug}`);
  return { tripUpdatesUrl: f.tripsUrl, vehiclePositionsUrl: f.positionsUrl };
};
const BRAMPTON_FEEDS = recorderFeeds('brampton');
const DRT_FEEDS = recorderFeeds('drt');
const MIWAY_FEEDS = recorderFeeds('miway');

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
  // CIV-5307 (Ryan, 2026-12-14, picked 1: "Show them on the Live map"): MiWay's 1XX Express routes the recorder keeps
  // (LIVE_RECORDER_ONLY_FEEDS' 1XX filter). Target stops and minutes from MiWay's GTFS (2026-12-15 weekday, each
  // direction's longest pattern: first, middle and last stop) by scripts/live/live-route-setup.ts stops; headways from the
  // schedule; feeds from the recorder's entry, never retyped.
  {
    slug: 'miway',
    displayRouteShortName: '101',
    routeIds: ['101'],
    scheduledHeadwayMin: scheduled('miway', '101'),
    targetStops: { '1661': 'Laird Rd West Of Ridgeway Dr', '0748': 'Dundas St At Confederation Pky', '9057': 'Kipling Terminal Platform 4', '1190': 'Dundas St At Confederation Pky' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '1661': 0, '0748': 36, '9057': 58 },
      '1': { '9057': 0, '1190': 29, '1661': 58 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '103',
    routeIds: ['103'],
    scheduledHeadwayMin: scheduled('miway', '103'),
    targetStops: { '2622': 'Queensway At Trillium Hospital', '1960': 'Hurontario St At Matheson Blvd', '9021': 'Brampton Gateway Terminal Drop Off', '2616': 'Brampton Gateway Terminal', '1919': 'Hurontario St At Eglinton Ave' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '2622': 0, '1960': 30, '9021': 53 },
      '1': { '2616': 0, '1919': 27, '2622': 50 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '107',
    routeIds: ['107'],
    scheduledHeadwayMin: scheduled('miway', '107'),
    targetStops: { '1406': 'City Centre Transit Terminal Platform A', '0575': 'Viscount Station Toronto Airport', '7201': 'Humber College North Campus Platform 1', '6000': 'City Centre Transit Terminal Drop Off' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '1406': 0, '0575': 31, '7201': 57 },
      '1': { '7201': 0, '0575': 30, '6000': 56 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '108',
    routeIds: ['108'],
    scheduledHeadwayMin: scheduled('miway', '108'),
    targetStops: { '9062': 'Kipling Terminal Platform 11', '3083': 'Mississauga Rd At Derry Rd', '2496': 'Argentia Rd At Creditview Rd', '1443': 'Argentia Rd At Campobello Rd', '9001': 'Dundas St At East Mall Cres', '9061': 'Kipling Terminal Platform 6 Drop Off' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '9062': 0, '3083': 23, '2496': 43 },
      '1': { '1443': 0, '9001': 55, '9061': 58 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '109',
    routeIds: ['109'],
    scheduledHeadwayMin: scheduled('miway', '109'),
    targetStops: { '9117': 'Kipling Terminal Platform 15', '1408': 'City Centre Transit Terminal Platform O', '6002': 'Meadowvale Town Centre Drop Off', '2266': 'Meadowvale Town Centre Bus Terminal Platform J', '1714': 'Central Parkway Station East Platform A' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '9117': 0, '1408': 28, '6002': 55 },
      '1': { '2266': 0, '1714': 33, '9117': 59 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '110',
    routeIds: ['110'],
    scheduledHeadwayMin: scheduled('miway', '110'),
    targetStops: { '0100': 'Clarkson Go Station Platform 9', '1073': 'South Common Centre Bus Terminal Platform F', '0085': 'City Centre Transit Terminal Platform L', '0991': 'University Of Toronto At Mississauga Campus' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '0100': 0, '1073': 23, '0085': 40 },
      '1': { '0085': 0, '0991': 24, '0100': 40 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '126',
    routeIds: ['126'],
    scheduledHeadwayMin: scheduled('miway', '126'),
    targetStops: { '0490': 'University Of Toronto At Mississauga Campus', '1277': 'Burnhamthorpe Rd At Cawthra Rd', '9061': 'Kipling Terminal Platform 6 Drop Off', '9105': 'Kipling Terminal Platform 13', '1566': 'Burnhamthorpe Rd At Central Pky' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '0490': 0, '1277': 24, '9061': 42 },
      '1': { '9105': 0, '1566': 27, '0490': 47 },
    },
  },
  {
    slug: 'miway',
    displayRouteShortName: '135',
    routeIds: ['135'],
    scheduledHeadwayMin: scheduled('miway', '135'),
    targetStops: { '4553': 'Winston Churchill Station East Platform 6', '2048': 'Eglinton Ave At Tomken Rd', '9059': 'Kipling Terminal Platform 5', '1068': 'Eglinton Ave At Tomken Rd', '4552': 'Winston Churchill Station West Platform 4' },
    ...MIWAY_FEEDS,
    scheduleOffsetMin: {
      '0': { '4553': 0, '2048': 30, '9059': 54 },
      '1': { '9059': 0, '1068': 29, '4552': 58 },
    },
  },
];
