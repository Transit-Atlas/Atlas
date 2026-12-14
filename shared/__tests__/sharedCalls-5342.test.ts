import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../config';
import * as liveCore from '../liveCore';
import * as periodEligibility from '../periodEligibility';
import {
  BURLINGTON_TRIP_UPDATES_URL, BURLINGTON_VEHICLE_POSITIONS_URL, HALIFAX_TRIP_UPDATES_URL, HALIFAX_VEHICLE_POSITIONS_URL,
  HAMILTON_TRIP_UPDATES_URL, HAMILTON_VEHICLE_POSITIONS_URL, LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_TRIP_FEEDS,
  STM_TRIP_UPDATES_URL, STM_VEHICLE_POSITIONS_URL, TTC_TRIP_UPDATES_URL, TTC_VEHICLE_POSITIONS_URL,
} from '../liveArchiveFeeds';
import {
  LIVE_POLLING_ROUTES, LIVE_TRIP_UPDATES_FEEDS, LIVE_VEHICLE_POSITIONS_FEEDS, YORK_TRIP_UPDATES_URL, YORK_VEHICLE_POSITIONS_URL,
} from '../livePollingConfig';

// CIV-5342: every expected value below was computed from the code as it stood before the feed URLs were named once, the
// test-only exports were deleted and the mode-transitions flag was retired. This test reads source as text, so it is a guard
// (scripts/ops/guard-tests.txt).

const read = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8');

/** Each Live route in file order, as slug:route. */
const ROUTE_ORDER = [
    'burlington:1', 'burlington:10', 'ttc:503', 'ttc:504', 'ttc:501', 'ttc:505',
    'ttc:506', 'ttc:507', 'ttc:509', 'ttc:510', 'ttc:511', 'ttc:512',
    'translink:099', 'stm:55', 'sfmta:J', 'sfmta:K', 'sfmta:L', 'sfmta:M',
    'sfmta:N', 'sfmta:T', 'lacmta:801', 'lacmta:802', 'lacmta:803', 'lacmta:804',
    'lacmta:805', 'lacmta:807', 'hamilton:01', 'edmonton:004', 'yrt:blue', 'yrt:purple',
    'yrt:orange', 'yrt:yellow', 'brampton:501', 'brampton:502', 'brampton:505', 'brampton:511',
    'brampton:561', 'drt:900', 'drt:901', 'drt:902', 'drt:905', 'drt:915',
    'drt:916', 'drt:917', 'miway:101', 'miway:103', 'miway:107', 'miway:108', 'miway:109', 'miway:110',
    'miway:126', 'miway:135', 'halifax:1', 'halifax:2', 'halifax:4', 'halifax:5',
    'halifax:7A', 'halifax:7B', 'halifax:FerD', 'hamilton:10', 'hamilton:02', 'hamilton:20',
    'hamilton:51',
];

/** Each Live agency's TripUpdates and VehiclePositions URL, byte for byte. */
const TRIP_BY_SLUG = {
    burlington: 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb',
    ttc: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
    translink: 'https://gtfsapi.translink.ca/v3/gtfsrealtime',
    stm: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates',
    sfmta: 'https://api.511.org/Transit/TripUpdates?agency=SF',
    lacmta: 'https://api.goswift.ly/real-time/lametro-rail/gtfs-rt-trip-updates',
    hamilton: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
    edmonton: 'https://gtfs.edmonton.ca/TMGTFSRealTimeWebService/TripUpdate/TripUpdates.pb',
    yrt: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
    brampton: 'https://gtfs-rt-merge.prod.bt-cadavl.com/BramptonTransit/GTFS/merged_TripUpdate.pb',
    drt: 'https://drtonline.durhamregiontransit.com/gtfsrealtime/TripUpdates',
    miway: 'https://www.miapp.ca/GTFS_RT/TripUpdate/TripUpdates.pb',
    halifax: 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb',
};
const VEHICLE_BY_SLUG = {
    burlington: 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb',
    ttc: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
    translink: 'https://gtfsapi.translink.ca/v3/gtfsposition',
    stm: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions',
    sfmta: 'https://api.511.org/Transit/VehiclePositions?agency=SF',
    lacmta: 'https://api.goswift.ly/real-time/lametro-rail/gtfs-rt-vehicle-positions',
    hamilton: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
    edmonton: 'https://gtfs.edmonton.ca/TMGTFSRealTimeWebService/Vehicle/VehiclePositions.pb',
    yrt: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    brampton: 'https://gtfs-rt-merge.prod.bt-cadavl.com/BramptonTransit/GTFS/merged_VehiclePosition.pb',
    drt: 'https://drtonline.durhamregiontransit.com/gtfsrealtime/VehiclePositions',
    miway: 'https://www.miapp.ca/GTFS_RT/Vehicle/VehiclePositions.pb',
    halifax: 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb',
};

describe('CIV-5342: each Live feed URL is named once', () => {
  it('the twelve named constants are the same strings the routes and archive lists had', () => {
    expect({
      TTC_TRIP_UPDATES_URL, TTC_VEHICLE_POSITIONS_URL, BURLINGTON_TRIP_UPDATES_URL, BURLINGTON_VEHICLE_POSITIONS_URL,
      HAMILTON_TRIP_UPDATES_URL, HAMILTON_VEHICLE_POSITIONS_URL, HALIFAX_TRIP_UPDATES_URL, HALIFAX_VEHICLE_POSITIONS_URL,
      STM_TRIP_UPDATES_URL, STM_VEHICLE_POSITIONS_URL, YORK_TRIP_UPDATES_URL, YORK_VEHICLE_POSITIONS_URL,
    }).toEqual({
      TTC_TRIP_UPDATES_URL: 'https://gtfsrt.ttc.ca/trips/update?format=binary',
      TTC_VEHICLE_POSITIONS_URL: 'https://gtfsrt.ttc.ca/vehicles/position?format=binary',
      BURLINGTON_TRIP_UPDATES_URL: 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb',
      BURLINGTON_VEHICLE_POSITIONS_URL: 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb',
      HAMILTON_TRIP_UPDATES_URL: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb',
      HAMILTON_VEHICLE_POSITIONS_URL: 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb',
      HALIFAX_TRIP_UPDATES_URL: 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb',
      HALIFAX_VEHICLE_POSITIONS_URL: 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb',
      STM_TRIP_UPDATES_URL: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates',
      STM_VEHICLE_POSITIONS_URL: 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions',
      YORK_TRIP_UPDATES_URL: 'https://rtu.york.ca/gtfsrealtime/TripUpdates',
      YORK_VEHICLE_POSITIONS_URL: 'https://rtu.york.ca/gtfsrealtime/VehiclePositions',
    });
  });

  it('every Live route keeps its slug, order and both URLs', () => {
    expect(LIVE_POLLING_ROUTES.map(r => `${r.slug}:${r.displayRouteShortName}`)).toEqual(ROUTE_ORDER);
    for (const r of LIVE_POLLING_ROUTES) {
      expect(r.tripUpdatesUrl, `${r.slug}:${r.displayRouteShortName}`).toBe((TRIP_BY_SLUG as Record<string, string>)[r.slug]);
      expect(r.vehiclePositionsUrl, `${r.slug}:${r.displayRouteShortName}`).toBe((VEHICLE_BY_SLUG as Record<string, string>)[r.slug]);
    }
    expect(LIVE_TRIP_UPDATES_FEEDS).toEqual(TRIP_BY_SLUG);
    expect(LIVE_VEHICLE_POSITIONS_FEEDS).toEqual(VEHICLE_BY_SLUG);
    expect(Object.keys(LIVE_TRIP_UPDATES_FEEDS)).toEqual(Object.keys(TRIP_BY_SLUG));
  });

  it('the recorder\'s archive lists keep their slugs, order and URLs', () => {
    expect(LIVE_ARCHIVE_TRIP_FEEDS.map(f => [f.slug, f.url])).toEqual([
    ['ttc', 'https://gtfsrt.ttc.ca/trips/update?format=binary'],
    ['burlington', 'https://opendata.burlington.ca/gtfs-rt/GTFS_TripUpdates.pb'],
    ['hamilton', 'https://opendata.hamilton.ca/GTFS-RT/GTFS_TripUpdates.pb'],
    ['halifax', 'https://gtfs.halifax.ca/realtime/TripUpdate/TripUpdates.pb'],
    ['stm', 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/tripUpdates'],
    ['kingston', 'https://api.cityofkingston.ca/gtfs-realtime/tripupdates.pb'],
    ]);
    expect(LIVE_ARCHIVE_POSITION_FEEDS.map(f => [f.slug, f.url])).toEqual([
    ['ttc', 'https://gtfsrt.ttc.ca/vehicles/position?format=binary'],
    ['burlington', 'https://opendata.burlington.ca/gtfs-rt/GTFS_VehiclePositions.pb'],
    ['hamilton', 'https://opendata.hamilton.ca/GTFS-RT/GTFS_VehiclePositions.pb'],
    ['halifax', 'https://gtfs.halifax.ca/realtime/Vehicle/VehiclePositions.pb'],
    ['stm', 'https://api.stm.info/pub/od/gtfs-rt/ic/v2/vehiclePositions'],
    ['kingston', 'https://api.cityofkingston.ca/gtfs-realtime/vehicleupdates.pb'],
    ['mbta', 'https://cdn.mbta.com/realtime/VehiclePositions.pb'],
    ]);
  });

  it('each of the twelve URLs is typed once in the two feed modules, in its constant', () => {
    const text = read('../liveArchiveFeeds.ts') + read('../livePollingConfig.ts');
    for (const url of [
      TTC_TRIP_UPDATES_URL, TTC_VEHICLE_POSITIONS_URL, BURLINGTON_TRIP_UPDATES_URL, BURLINGTON_VEHICLE_POSITIONS_URL,
      HAMILTON_TRIP_UPDATES_URL, HAMILTON_VEHICLE_POSITIONS_URL, HALIFAX_TRIP_UPDATES_URL, HALIFAX_VEHICLE_POSITIONS_URL,
      STM_TRIP_UPDATES_URL, STM_VEHICLE_POSITIONS_URL, YORK_TRIP_UPDATES_URL, YORK_VEHICLE_POSITIONS_URL,
    ]) expect(text.split(`'${url}'`).length - 1, url).toBe(1);
  });
});

describe('CIV-5342: test-only exports deleted, the mode-transitions flag retired', () => {
  it('the eight test-only helpers are gone and their neighbours stay', () => {
    for (const name of ['stripStops', 'sharedSummary', 'runningTimeTally', 'stretchBetween']) expect(liveCore, name).not.toHaveProperty(name);
    for (const name of ['periodCoverageValue', 'hasAnyPeriodCoverage', 'hasPeriodSummary', 'isUnsustainedWithoutCoverage']) expect(periodEligibility, name).not.toHaveProperty(name);
    for (const name of ['stopGapStat', 'withStats', 'placeOnLine', 'lineModel', 'liveGaps']) expect(liveCore, name).toHaveProperty(name);
    for (const name of ['periodFilterValue', 'hasNoPeriodService', 'hasPeriodCoverageValue']) expect(periodEligibility, name).toHaveProperty(name);
  });

  it('FEATURES has no modeTransitions switch and the constant is gone', () => {
    expect(FEATURES).not.toHaveProperty('modeTransitions');
    expect(read('../rules/flags.ts')).not.toContain('MODE_TRANSITIONS_ENABLED');
  });
});
