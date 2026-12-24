import { describe, expect, it } from 'vitest';
import { filterGtfsByExcludedTripHeadsigns, nameTripsFromStopSigns } from '../filterGtfs';
import { destinationOnStopSigns, isNonPassengerHeadsign } from '../../shared/nonPassengerHeadsign';
import type { GtfsData } from '../../types/gtfs';

// CIV-4946..4952: every agency loses trips whose headsign says "not in service" or "out of service"; no agency list.
const feed = (rows: [route: string, headsign: string][]) => ({
  trips: rows.map(([route_id, trip_headsign], i) => ({ trip_id: `t${i}`, route_id, service_id: 's', shape_id: `sh${i}`, trip_headsign })),
  stopTimes: rows.map((_, i) => ({ trip_id: `t${i}`, stop_id: 'a', stop_sequence: 1 })),
  shapes: rows.map((_, i) => ({ id: `sh${i}` })),
  calendar: [{ service_id: 's' }],
}) as unknown as GtfsData;
const kept = (gtfs: GtfsData, excluded?: string[]) =>
  (filterGtfsByExcludedTripHeadsigns(gtfs, excluded).trips ?? []).map(t => `${t.route_id}:${t.trip_headsign}`);

describe('non-passenger trips are left out for every agency (CIV-4946)', () => {
  // Each issue's own headsigns, with no agency config.
  it.each([
    ['Brampton (Atlas-Internal#1385)', '50', 'Drop Off Only - Not in Service', 'Bramalea Terminal'],
    ['Brampton (Atlas-Internal#1385)', '18', 'Sorry...Not in Service', 'Downtown Brampton'],
    ['CATA (Atlas-Internal#1387)', 'BL Gameday', 'Out of Service', 'Blue Loop'],
    ['Edmonton (Atlas-Internal#1388)', 'Metro', 'Sorry Not In Service', 'NAIT'],
    ['Fairfax (Atlas-Internal#1389)', '9999A', 'Not In Service', 'Tysons'],
    ['NORTA (Atlas-Internal#1390)', '47', 'Not in Service', 'Canal Street'],
    ['Saskatoon (Atlas-Internal#1391)', '63', 'NOT IN SERVICE', 'Downtown'],
  ])('%s: route %s "%s" goes, "%s" stays', (_, route, empty, real) => {
    expect(kept(feed([[route, empty], [route, real]]))).toEqual([`${route}:${real}`]);
  });

  it('drops the removed trips\' stop times and shapes, keeps the rest', () => {
    const out = filterGtfsByExcludedTripHeadsigns(feed([['1', 'Out of Service'], ['1', 'Downtown']]));
    expect(out.stopTimes?.map(st => st.trip_id)).toEqual(['t1']);
    expect(out.shapes?.map(s => s.id)).toEqual(['sh1']);
  });

  it('keeps real trips whose headsign only nears the words: garage, deadhead, drop-off and "service" names', () => {
    const real = ['Garage/Hunter Creek', '159 FAIRVIEW NJT GARAGE', 'DROP OFF ONLY - EB', 'Deadhead', 'Service Centre',
      'Limited Service', 'Express Service to Airport', 'In-Service Road', 'Outer Loop'];
    for (const h of real) expect(isNonPassengerHeadsign(h)).toBe(false);
    expect(kept(feed(real.map(h => ['1', h])))).toHaveLength(real.length);
  });

  it('an agency\'s excludeTripHeadsigns still drops other headsigns (whole text, any case)', () => {
    expect(kept(feed([['1', 'Training Run'], ['1', 'Downtown']]), ['training run'])).toEqual(['1:Downtown']);
  });

  it('a feed with nothing to drop comes back unchanged', () => {
    const gtfs = feed([['1', 'Downtown']]);
    expect(filterGtfsByExcludedTripHeadsigns(gtfs)).toBe(gtfs);
  });
});

// CIV-6742 (Atlas-Internal#2016): each case is that agency's own trip, by what its stops are signed.
describe('a trip headed "not in service" is kept only when its stops name a real destination (CIV-6742)', () => {
  const signs = (n: number, sign: string, last = sign) => [...Array.from({ length: n - 1 }, () => sign), last];
  it.each([
    ['Kingston 2 to the VIA station, 62 of 63 stops', signs(63, 'Train Station', 'Not In Service'), 'Train Station'],
    ['Fairfax garage test runs', signs(5, 'Not In Service'), null],
    ['NORTA 47', signs(13, 'Not In Service'), null],
    ['Edmonton Metro', signs(8, 'Sorry Not In Service'), null],
    ['Brampton 50, stops with no sign of their own', signs(17, ''), null],
    ['one stop of many with a real sign', signs(12, '', 'Downtown'), null],
    ['no stops', [], null],
  ])('%s', (_, onStops, destination) => expect(destinationOnStopSigns(onStops)).toBe(destination));

  it('names the kept trip from its stops, so the rule leaves it in and still drops the rest', () => {
    const gtfs = feed([['2', 'Not In Service'], ['2', 'Not In Service'], ['2', 'Division Street']]);
    gtfs.stopTimes = [0, 1, 2].flatMap(i => signs(4, i === 0 ? 'Train Station' : '').map((stop_headsign, k) => ({ trip_id: `t${i}`, stop_id: `s${k}`, stop_sequence: `${k}`, stop_headsign }))) as unknown as GtfsData['stopTimes'];
    const { gtfs: named, named: count } = nameTripsFromStopSigns(gtfs);
    expect(count).toBe(1);
    expect(kept(named)).toEqual(['2:Train Station', '2:Division Street']);
    expect(gtfs.trips?.[0].trip_headsign).toBe('Not In Service');
  });

  it('a feed with no such trip comes back unchanged', () => {
    const gtfs = feed([['1', 'Downtown']]);
    expect(nameTripsFromStopSigns(gtfs).gtfs).toBe(gtfs);
  });
});
