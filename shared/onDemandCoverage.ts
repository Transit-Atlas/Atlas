/**
 * On-demand coverage the map can't draw yet (CIV-23). A missing zone must never read as "no
 * on-demand service here", so each agency is in one of three states:
 *   1. Mapped: its zone is drawn (agency.onDemandServiceArea).
 *   2. Has on-demand, not mapped yet: a note on the agency card, no zone (ON_DEMAND_NOT_MAPPED).
 *   3. No on-demand: nothing shown.
 * A mapped agency can also list the part of its service that isn't drawn yet (ON_DEMAND_PARTLY_MAPPED).
 *
 * Sourced from the on-demand outreach tracker (Notion "Atlas Data Issues", 2026-10-11). Keys are
 * Atlas agency slugs; only agencies Atlas already shows get a card note.
 */

export interface OnDemandNotMapped {
  /** Rider-facing name of the service, e.g. "Pickup" or "On-Request". */
  serviceName: string;
}

export const ON_DEMAND_NOT_MAPPED: Readonly<Record<string, OnDemandNotMapped>> = {
  // Confirmed 2026-10-27 (CIV-1063): https://www.rmwb.ca/programs-and-services/transit/transit-on-demand/
  'fort-mcmurray': { serviceName: 'On-demand service' },
  'sunline': { serviceName: 'SunRide' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.oakvilletransit.ca/schedules-maps/oakville-transit-on-demand/
  'oakville': { serviceName: 'Ride On-Demand' },
  'saskatoon': { serviceName: 'On-Demand Transit' },
  // Confirmed 2026-10-27 (CIV-1063): https://sctbus.org/On-Demand
  'sct': { serviceName: 'Suffolk On-Demand' },
  // Confirmed 2026-10-27 (CIV-1063): https://info.winnipegtransit.com/en/service/on-request
  'winnipeg': { serviceName: 'On-Request' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.fredericton.ca/node/457593
  'fredericton': { serviceName: 'On-demand service' },
  // Confirmed 2026-10-27 (CIV-1063): https://stlaval.ca/horaire/taxi/info
  'stl': { serviceName: 'Taxi collectif' },
  'calgary': { serviceName: 'Calgary Transit On Demand' },
  // Hidden again (Ryan's CIV-1479 rule, 2026-11-14): DART's file has 29 GoLink zones but not the four pilot zones
  // (North Dallas, Plano, Eastern, Rylie/Kleberg) that dart.org lists as running. Source in b889d1db2 (config/on-demand/dart.json).
  // Confirmed 2026-10-27 (CIV-1063): https://www.dart.org/guide/transit-and-use/golink
  'dart': { serviceName: 'GoLink' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.durhamregiontransit.com/routes-and-schedules/on-demand-and-specialized-services/
  'drt': { serviceName: 'DRT On Demand' },
  'gwinnett-transit': { serviceName: 'Ride Gwinnett Micro' },
  // Unclear (CIV-1063, 2026-10-27): No dedicated page and no current zone list; the zones were redrawn after 2021 (Lakeview went fixed-route in 2025). Missing: which demand zones run tod
  'lethbridge': { serviceName: 'cityLINK' },
  'mta-flint': { serviceName: 'Genesee Connect' },
  'max-transit': { serviceName: 'On-demand service' },
  // Unclear (CIV-1063, 2026-10-27): Missing: a working official page confirming current service and riders.
  'milton': { serviceName: 'On-demand service' },
  // Confirmed 2026-10-27 (CIV-1063): https://northbay.ca/services-payments/north-bay-transit/dynamic-dispatching/
  'north-bay': { serviceName: 'On-demand service' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.rtl-longueuil.qc.ca/rtl-demande
  'rtl': { serviceName: 'Transport à la demande' },
  'samtrans': { serviceName: 'Ride Plus' },
  'smart': { serviceName: 'SMART Flex' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.theride.org/services/flexride
  'theride': { serviceName: 'FlexRide East' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.metrolinkok.org/getting-around/other-services-programs/microlink/
  'tulsa-transit': { serviceName: 'Broken Arrow On-Demand' },
  'fast-ca': { serviceName: 'FAST Connect' },
  // Confirmed 2026-10-27 (CIV-1063): https://itsmarta.com/reach
  'marta': { serviceName: 'MARTA Reach' },
  // Unclear (CIV-1063, 2026-10-27): Mini MILE is a fixed route with on-demand stops (a deviated route). The page also lists Mini South Shore and Greater Syosset on-demand, but the page i
  'nice': { serviceName: 'NICE Mini' },
  // Unclear (CIV-1063, 2026-10-27): Missing: any readable current official page.
  'rtcsnv': { serviceName: 'RTC OnDemand' },
  // Confirmed 2026-10-27 (CIV-1063): https://www.sonomamarintrain.org/shuttleFAQs
  'smart-ca': { serviceName: 'SMART Connect' },
  'torrance-transit': { serviceName: 'Connect Torrance' },
  // CIV-1063 (checked 2026-10-27), general public and running, with no zone source:
  // https://www.dartfirststate.com/Programs/dartconnect/ (zone maps are PDFs only)
  'dart-first-state': { serviceName: 'DART Connect' },
  // https://www.bctransit.com/squamish/schedules-and-maps/ondemand/ (zone map is a JPG/PDF only)
  'squamish': { serviceName: 'OnDemand' },
  // https://www.bctransit.com/kelowna/schedules-and-maps/ondemand/ (zone map is a JPG only)
  'kelowna': { serviceName: 'OnDemand' },
  // CIV-4918 (2026-12-09): confirmed on each agency's own page; zone maps are PDF or image only (no official geometry yet).
  'ripta': { serviceName: 'Flex On Demand' },
  'communitytransit': { serviceName: 'Zip Shuttle' },
  'hrt': { serviceName: 'OnDemand' },
  'sto': { serviceName: 'STO on demand' },
  'exo-terrebonne': { serviceName: 'exo à la demande' },
  'miami-dade-transit': { serviceName: 'MetroConnect' },
};
// Mapped in CIV-1452 (agency-supplied zones): metrohouston (dart too, hidden again until every zone has a file). Mapped in CIV-4960: yolobus (Woodland, Knights Landing, Winters and Yolo, all four BeeLine zones). Mapped in CIV-1547: trinitymetro. Mapped in CIV-1750: portlandme. Mapped in CIV-1982 (agency-supplied zones): green-bay. Partly mapped in CIV-1979: vine (Yountville only).
// Removed in CIV-1063: rts (RTS Gainesville; Rochester's RTS On Demand is rgrta, not confirmed yet), dutchess (Flex
// needs a registration), cornwall (an on-request stop on a fixed route), sjsr (Taxibus picks up at fixed points on a schedule);
// then codiac (run by the City of Dieppe), mcts (FlexRide is run by MobiliSE), trimet (SPOT is run by Washington County) and
// lavta (Go Tri-Valley is an Uber/Lyft discount, not on-demand transit); sportran (its own FAQ says OnDemand is for
// riders certified for paratransit; it can come back once confirmed open to the public).

/** Mapped agencies whose drawn zones leave out part of the service, and what's missing. */
export const ON_DEMAND_PARTLY_MAPPED: Readonly<Record<string, string>> = {
  // CIV-1979: NVTA sent only the Yountville zone; American Canyon Transit's on-demand area
  // (https://vinetransit.com/?p=1180, checked 2026-12-02) has no zone source yet.
  'vine': 'American Canyon zone',
  // CIV-4918: Runner's map (piercetransit.org/runner) draws six zones; the JBLM zone has no polygon.
  'piercetransit': 'JBLM zone',
  // CIV-4918: METRO Connect's map draws four zones; the page also lists Sherwood, Conway and Connect Hensley (Limited Zone), which have no polygon.
  'rockregion': 'Sherwood, Conway and Hensley zones',
};

/**
 * On-demand services whose stops come only from the agency's official data, with no other source to check them against
 * (CIV-1978): their on-demand card ends with the N131 notice. Keys are Atlas agency slugs.
 */
export const ON_DEMAND_OFFICIAL_DATA_ONLY: ReadonlySet<string> = new Set([
  // The stop list the City of Barrie sent on 2026-11-17 (config/on-demand/barrie.json).
  'barrie',
]);

export type OnDemandCoverageNote =
  | { kind: 'not-mapped'; serviceName: string }
  | { kind: 'partly-mapped'; missing: string };

/** The coverage note for an agency card, or null when there's nothing to say (state 1 or 3). */
export function onDemandCoverageNote(
  agency: { slug: string; onDemandServiceArea?: unknown },
  partlyMapped: Readonly<Record<string, string>> = ON_DEMAND_PARTLY_MAPPED,
): OnDemandCoverageNote | null {
  if (agency.onDemandServiceArea) {
    const missing = partlyMapped[agency.slug];
    return missing ? { kind: 'partly-mapped', missing } : null;
  }
  const entry = ON_DEMAND_NOT_MAPPED[agency.slug];
  return entry ? { kind: 'not-mapped', ...entry } : null;
}
