import { describe, it, expect } from 'vitest';
import { buildStopsMeta, departureDirection, headsignDirection, nameSuffixDirection } from '../stopsMeta.js';
import { STOP_DIRECTION_BEARING_SHARE } from '../../shared/rules/limits.js';
import type { GtfsData } from '../../types/gtfs.js';
import { compareStopSnapshots, formatStopAuditLog } from '../stopAudit.js';

function feed(partial: Partial<GtfsData>): GtfsData {
  return {
    agencies: [], routes: [], trips: [], stops: [], stopTimes: [],
    calendar: [], calendarDates: [], shapes: [],
    ...partial,
  } as GtfsData;
}

const stop = (id: string, name: string, code = id) => ({
  stop_id: id, stop_code: code, stop_name: name, stop_lat: '43.65', stop_lon: '-79.38',
});
const st = (trip_id: string, stop_id: string, stop_sequence = '1') => ({
  trip_id, stop_id, arrival_time: '08:00:00', departure_time: '08:00:00', stop_sequence,
});
// CIV-4357: a stop a trip goes on to, about 1 km from the fixtures' point in each compass way, so a tag's bearing check has a
// departure to read.
const COMPASS = [
  { stop_id: 'toN', stop_code: 'toN', stop_name: 'North of here', stop_lat: '43.659', stop_lon: '-79.38' },
  { stop_id: 'toS', stop_code: 'toS', stop_name: 'South of here', stop_lat: '43.641', stop_lon: '-79.38' },
  { stop_id: 'toE', stop_code: 'toE', stop_name: 'East of here', stop_lat: '43.65', stop_lon: '-79.368' },
  { stop_id: 'toW', stop_code: 'toW', stop_name: 'West of here', stop_lat: '43.65', stop_lon: '-79.392' },
];
const next = (trip_id: string, way: 'N' | 'S' | 'E' | 'W') => st(trip_id, `to${way}`, '2');

describe('headsignDirection', () => {
  it('parses TTC-style prefixes', () => {
    expect(headsignDirection('East - 10 Van Horne towards Victoria Park')).toBe('Eastbound');
    expect(headsignDirection('North - 510 Spadina')).toBe('Northbound');
  });
  it('parses Xbound and NB/SB/EB/WB forms', () => {
    expect(headsignDirection('Northbound to Finch Station')).toBe('Northbound');
    expect(headsignDirection('WB via King')).toBe('Westbound');
  });
  it('returns null for destination-only headsigns', () => {
    expect(headsignDirection('Finch Station')).toBeNull();
    expect(headsignDirection(undefined)).toBeNull();
  });
  it('reads a compass word that starts a headsign; the bearing check decides whether its tag stays (CIV-4357)', () => {
    expect(headsignDirection('Northgate Mall')).toBeNull();
    expect(headsignDirection('North 510')).toBe('Northbound');
    expect(headsignDirection('South: Union Station')).toBe('Southbound');
    expect(headsignDirection('West to Kipling Station')).toBe('Westbound');
    expect(headsignDirection('East')).toBe('Eastbound');
    expect(headsignDirection('Southbound')).toBe('Southbound');
    expect(headsignDirection('SB')).toBe('Southbound');
  });
});

describe('departureDirection (CIV-4357)', () => {
  const here = { lat: 43.65, lon: -79.38 };
  it('reads the compass quarter of the bearing to the next stop', () => {
    expect(departureDirection(here, { lat: 43.66, lon: -79.38 })).toBe('Northbound');
    expect(departureDirection(here, { lat: 43.64, lon: -79.38 })).toBe('Southbound');
    expect(departureDirection(here, { lat: 43.65, lon: -79.37 })).toBe('Eastbound');
    expect(departureDirection(here, { lat: 43.65, lon: -79.39 })).toBe('Westbound');
  });
  it('reads nothing between two stops at one point', () => {
    expect(departureDirection(here, here)).toBeNull();
  });
});

describe('nameSuffixDirection', () => {
  it('parses side-of-street suffixes', () => {
    expect(nameSuffixDirection('Spadina Ave at Dundas St West South Side')).toBe('Southbound');
    expect(nameSuffixDirection('Spadina Ave at Nassau St')).toBeNull();
  });
});

describe('buildStopsMeta', () => {
  it('derives routes and direction per stop from stop_times joins', () => {
    const gtfs = feed({
      routes: [
        { route_id: 'r510', route_short_name: '510', route_type: '0' },
        { route_id: 'r505', route_short_name: '505', route_type: '0' },
      ],
      trips: [
        { route_id: 'r510', service_id: 's', trip_id: 't1', trip_headsign: 'North - 510 Spadina' },
        { route_id: 'r510', service_id: 's', trip_id: 't2', trip_headsign: 'North - 510 Spadina' },
        { route_id: 'r505', service_id: 's', trip_id: 't3', trip_headsign: 'West - 505 Dundas' },
      ],
      stops: [stop('A', 'Spadina Ave at Dundas St West North Side'), stop('B', 'Dundas St West at Spadina Ave'), ...COMPASS],
      stopTimes: [st('t1', 'A'), next('t1', 'N'), st('t2', 'A'), next('t2', 'N'), st('t3', 'B'), next('t3', 'W')],
    });
    const meta = buildStopsMeta(gtfs);
    const a = meta.stops.find(s => s.id === 'A')!;
    expect(a.routes).toEqual(['510']);
    expect(a.direction).toBe('Northbound');
    const b = meta.stops.find(s => s.id === 'B')!;
    expect(b.routes).toEqual(['505']);
    expect(b.direction).toBe('Westbound');
  });

  it('omits direction below 90% agreement', () => {
    const gtfs = feed({
      routes: [{ route_id: 'r', route_short_name: '29', route_type: '3' }],
      trips: [
        { route_id: 'r', service_id: 's', trip_id: 'n1', trip_headsign: 'North - 29' },
        { route_id: 'r', service_id: 's', trip_id: 'n2', trip_headsign: 'North - 29' },
        { route_id: 'r', service_id: 's', trip_id: 'e1', trip_headsign: 'East - 29' },
      ],
      stops: [stop('C', 'Dufferin Gate Loop')],
      stopTimes: [st('n1', 'C'), st('n2', 'C'), st('e1', 'C')],
    });
    const c = buildStopsMeta(gtfs).stops.find(s => s.id === 'C')!;
    expect(c.direction).toBeUndefined();
    expect(c.routes).toEqual(['29']);
  });

  it('name suffix vetoes a contradicting headsign majority', () => {
    const gtfs = feed({
      routes: [{ route_id: 'r', route_short_name: '6', route_type: '3' }],
      trips: [{ route_id: 'r', service_id: 's', trip_id: 't', trip_headsign: 'South - 6 Bay' }],
      stops: [stop('D', 'Bay St at Queens Quay North Side')],
      stopTimes: [st('t', 'D')],
    });
    expect(buildStopsMeta(gtfs).stops.find(s => s.id === 'D')!.direction).toBeUndefined();
  });

  it('falls back to name suffix when headsigns carry no direction', () => {
    const gtfs = feed({
      routes: [{ route_id: 'r', route_short_name: '7', route_type: '3' }],
      trips: [{ route_id: 'r', service_id: 's', trip_id: 't', trip_headsign: 'Finch Station' }],
      stops: [stop('E', 'Bathurst St at Steeles Ave East Side'), ...COMPASS],
      stopTimes: [st('t', 'E'), next('t', 'E')],
    });
    expect(buildStopsMeta(gtfs).stops.find(s => s.id === 'E')!.direction).toBe('Eastbound');
  });

  it('reads a renamed trip\'s direction from the feed\'s headsign, not a last stop that starts with a compass word (CIV-4020)', () => {
    // RTC "Deuce on The Strip Southbound" renamed "South Strip Transit Terminal"; Citilink "91" renamed "West Wind Apartments (SB)".
    const gtfs = feed({
      routes: [{ route_id: 'r', route_short_name: '91', route_type: '3' }],
      trips: [
        { route_id: 'r', service_id: 's', trip_id: 't1', trip_headsign: 'West Wind Apartments (SB)', feed_headsign: '91' },
        { route_id: 'r', service_id: 's', trip_id: 't2', trip_headsign: 'South Strip Transit Terminal', feed_headsign: 'Southbound' },
      ],
      stops: [stop('H', 'Leesburg after tracks (NB)'), stop('I', 'Las Vegas at Caesars Palace'), ...COMPASS],
      stopTimes: [st('t1', 'H'), st('t2', 'I'), next('t2', 'S')],
    });
    const meta = buildStopsMeta(gtfs);
    expect(meta.stops.find(s => s.id === 'H')!.direction).toBeUndefined();
    expect(meta.stops.find(s => s.id === 'I')!.direction).toBe('Southbound');
  });

  // CIV-4357 (#2226; Ryan 2026-12-07, picked "keep it only if at least half go that way"): a stop's tag stays only where at
  // least STOP_DIRECTION_BEARING_SHARE of its departures head that way, by the bearing to each trip's next stop.
  describe('bearing check (CIV-4357)', () => {
    const tagOf = (headsign: string, name: string, ways: ('N' | 'S' | 'E' | 'W')[]) => {
      const trips = ways.map((_, i) => ({ route_id: 'r', service_id: 's', trip_id: `t${i}`, trip_headsign: headsign }));
      const gtfs = feed({
        routes: [{ route_id: 'r', route_short_name: '1', route_type: '3' }],
        trips,
        stops: [stop('X', name), ...COMPASS],
        stopTimes: ways.flatMap((w, i) => [st(`t${i}`, 'X'), next(`t${i}`, w)]),
      });
      return buildStopsMeta(gtfs).stops.find(s => s.id === 'X')!.direction;
    };
    it('drops a wrong tag: AC Transit 7th St & Anthony St read Westbound, its buses head south', () => {
      expect(tagOf('West Oakland BART', '7th St & Anthony St', ['S', 'S', 'S'])).toBeUndefined();
    });
    it('keeps a right tag: AC Transit Bancroft Way & Dana St (Westbound) and Clawiter Rd + Breakwater Av (Southbound)', () => {
      expect(tagOf('West Oakland BART', 'Bancroft Way & Dana St', ['W', 'W'])).toBe('Westbound');
      expect(tagOf('South Hayward BART', 'Clawiter Rd + Breakwater Av', ['S', 'S'])).toBe('Southbound');
    });
    it('Spokane Plaza Bay 13: "West Central" read Westbound, its buses head north-northwest, so it gets no tag (not Northbound)', () => {
      const gtfs = feed({
        routes: [{ route_id: 'r21', route_short_name: '21', route_type: '3' }],
        trips: [{ route_id: 'r21', service_id: 's', trip_id: 't', trip_headsign: 'West Central Community Center' }],
        stops: [
          { stop_id: 'PLZBAY13', stop_code: 'PLZBAY13', stop_name: 'Plaza Bay 13', stop_lat: '47.6570', stop_lon: '-117.4240' },
          { stop_id: 'next', stop_code: 'next', stop_name: 'Next stop', stop_lat: '47.6590', stop_lon: '-117.4251' },
        ],
        stopTimes: [st('t', 'PLZBAY13'), st('t', 'next', '2')],
      });
      expect(buildStopsMeta(gtfs).stops.find(s => s.id === 'PLZBAY13')!.direction).toBeUndefined();
    });
    it('keeps a tag at exactly the share, drops it below', () => {
      expect(STOP_DIRECTION_BEARING_SHARE).toBe(0.5);
      expect(tagOf('North - 1', 'Half', ['N', 'N', 'E', 'W'])).toBe('Northbound');
      expect(tagOf('North - 1', 'Third', ['N', 'E', 'W'])).toBeUndefined();
    });
    it('drops a tag at a stop no trip leaves (a last stop)', () => {
      const gtfs = feed({
        routes: [{ route_id: 'r', route_short_name: '1', route_type: '3' }],
        trips: [{ route_id: 'r', service_id: 's', trip_id: 't', trip_headsign: 'North - 1' }],
        stops: [stop('X', 'End of the line'), ...COMPASS],
        stopTimes: [st('t', 'toS'), st('t', 'X', '2')],
      });
      expect(buildStopsMeta(gtfs).stops.find(s => s.id === 'X')!.direction).toBeUndefined();
    });
  });

  it('exports official names verbatim and skips unserved stops', () => {
    const gtfs = feed({
      routes: [{ route_id: 'r', route_short_name: '1', route_type: '1' }],
      trips: [{ route_id: 'r', service_id: 's', trip_id: 't' }],
      stops: [stop('F', '  Weird   Official-Name (Platform 2)'), stop('G', 'Never Served')],
      stopTimes: [st('t', 'F')],
    });
    const meta = buildStopsMeta(gtfs);
    expect(meta.stops.map(s => s.id)).toEqual(['F']);
    expect(meta.stops[0].name).toBe('  Weird   Official-Name (Platform 2)');
    expect(meta.stopCount).toBe(1);
  });
});

describe('compareStopSnapshots', () => {
  it('counts stop churn without treating small GPS noise as a move', () => {
    const previous = [
      { id: 'a', name: 'Old Name', lat: 43.65, lon: -79.38, routes: ['1'] },
      { id: 'b', name: 'B', lat: 43.66, lon: -79.38, routes: ['2'] },
    ];
    const current = [
      { id: 'a', name: 'New Name', lat: 43.6501, lon: -79.38, routes: ['1', '3'] },
      { id: 'c', name: 'C', lat: 43.67, lon: -79.38, routes: ['4'] },
    ];
    expect(compareStopSnapshots(previous, current)).toEqual({
      added: 1, removed: 1, renamed: 1, moved: 0, routeChanges: 1,
      totalPrevious: 2, totalCurrent: 2,
    });
  });

  it('formats a compact refresh log line', () => {
    expect(formatStopAuditLog('demo', { added: 1, removed: 2, renamed: 3, moved: 4, routeChanges: 5, totalPrevious: 10, totalCurrent: 9 }))
      .toContain('[stops] demo: 9 current vs 10 previous');
  });
});
