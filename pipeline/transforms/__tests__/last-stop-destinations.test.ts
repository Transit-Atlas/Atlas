import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../../types/gtfs.js';
import { lastStopDestination } from '../../../shared/lastStopDestination.js';
import { headsignsFromLastStop } from '../last-stop-destinations.js';
import { TWO_ENDS_JOINER } from '../../../shared/cleanHeadsign.js';
import { buildStopsMeta } from '../../stopsMeta.js';

describe('lastStopDestination (CIV-2999)', () => {
  it('reads a stop-position name as a place', () => {
    expect(lastStopDestination('EB Wellness before Willow')).toBe('Wellness & Willow');
    expect(lastStopDestination('South Strip Transit Terminal Bay 6')).toBe('South Strip Transit Terminal');
    expect(lastStopDestination('EB Blue Diamond after Rainbow')).toBe('Blue Diamond & Rainbow');
    expect(lastStopDestination('Harry Reid Intl Airport Zero Level')).toBe('Harry Reid Intl Airport Zero Level');
    expect(lastStopDestination('SB LV Blvd at Fremont St Experience')).toBe('LV Blvd at Fremont St Experience');
  });

  it('drops a stop name’s rider notes: direction or arrival in brackets, a trailing Arrive, a bracketed stop code, a left-over dash (CIV-4020)', () => {
    expect(lastStopDestination('Patsaouras Transit Plaza - Bay 3')).toBe('Patsaouras Transit Plaza');
    expect(lastStopDestination('Chatsworth Metrolink Station (Arriving)')).toBe('Chatsworth Metrolink Station');
    expect(lastStopDestination('Western Ave & Park Western Plaza (Northbound)')).toBe('Western Ave & Park Western Plaza');
    expect(lastStopDestination('Huntington Dr & Lowell Ave (Westbound) (4244)')).toBe('Huntington Dr & Lowell Ave');
    expect(lastStopDestination('Argyle & Hollywood Arrive')).toBe('Argyle & Hollywood');
    // A real name keeps its brackets and words: only a bare number, a direction or an arrival note goes.
    expect(lastStopDestination('Union Station (Patsaouras Plaza)')).toBe('Union Station (Patsaouras Plaza)');
    // CIV-5134 (#1528): UTA 223's last stops name their bay in brackets, by letter.
    expect(lastStopDestination('North Temple Station (Bay B)')).toBe('North Temple Station');
    expect(lastStopDestination('Layton Station (Bay C)')).toBe('Layton Station');
    expect(lastStopDestination('Route 66 Plaza')).toBe('Route 66 Plaza');
  });
});

describe('headsignsFromLastStop (CIV-2999, RTC Red Line)', () => {
  const gtfs = {
    routes: [{ route_id: '4760', route_short_name: 'RED LINE', route_long_name: 'RED LINE Maryland Pkwy BRT', route_type: '3' }],
    trips: [
      { trip_id: 'n', route_id: '4760', service_id: 'wk', direction_id: '0', trip_headsign: 'RED LINE Maryland Pkwy Northbound' },
      { trip_id: 's', route_id: '4760', service_id: 'wk', direction_id: '1', trip_headsign: 'RED LINE Maryland Pkwy Southbound' },
      { trip_id: 'x', route_id: '4760', service_id: 'wk', direction_id: '1', trip_headsign: 'Downtown' },
    ],
    stops: [
      { stop_id: 'sst18', stop_name: 'South Strip Transit Terminal Bay 18', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'well', stop_name: 'EB Wellness before Willow', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'sst6', stop_name: 'South Strip Transit Terminal Bay 6', stop_lat: '0', stop_lon: '0' },
    ],
    stopTimes: [
      { trip_id: 'n', stop_id: 'sst18', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '08:00:00' },
      { trip_id: 'n', stop_id: 'well', stop_sequence: '2', arrival_time: '08:40:00', departure_time: '08:40:00' },
      { trip_id: 's', stop_id: 'well', stop_sequence: '1', arrival_time: '09:00:00', departure_time: '09:00:00' },
      { trip_id: 's', stop_id: 'sst6', stop_sequence: '2', arrival_time: '09:40:00', departure_time: '09:40:00' },
      { trip_id: 'x', stop_id: 'well', stop_sequence: '1', arrival_time: '10:00:00', departure_time: '10:00:00' },
      { trip_id: 'x', stop_id: 'sst6', stop_sequence: '2', arrival_time: '10:40:00', departure_time: '10:40:00' },
    ],
  } as unknown as GtfsData;

  it('names each direction by its last stop, and leaves a real destination as published', () => {
    const { gtfs: out, renamed } = headsignsFromLastStop(gtfs);
    const byTrip = Object.fromEntries((out.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));
    expect(byTrip).toEqual({ n: 'Wellness & Willow', s: 'South Strip Transit Terminal', x: 'Downtown' });
    expect(renamed).toBe(2);
  });

  it('renames a headsign as a whole: its trips stay one group, named by the stop most of them end at, route number kept', () => {
    const trip = (id: string, headsign: string) => ({ trip_id: id, route_id: 'r', service_id: 'wk', direction_id: '0', trip_headsign: headsign });
    const stopTime = (id: string, stop: string) => ({ trip_id: id, stop_id: stop, stop_sequence: '9', arrival_time: '08:00:00', departure_time: '08:00:00' });
    const grouped = {
      routes: [{ route_id: 'r', route_short_name: '104', route_long_name: '', route_type: '3' }],
      trips: [trip('a', '104 Valley View Northbound'), trip('b', '104 Valley View Northbound'), trip('c', '104 Valley View Northbound'),
        trip('d', '104 Valley View Northbound (ends at Sahara)'), trip('e', '104 Valley View Northbound (ends at Sahara)')],
      stops: [
        { stop_id: 'ct', stop_name: 'NB Tenaya before Cheyenne', stop_lat: '0', stop_lon: '0' },
        { stop_id: 'tc', stop_name: 'EB Cheyenne after Tenaya', stop_lat: '0', stop_lon: '0' },
      ],
      // Two short-turn trips end at the same corner as the main pattern: they keep their own headsign, not a merge.
      stopTimes: [stopTime('a', 'ct'), stopTime('b', 'ct'), stopTime('c', 'tc'), stopTime('d', 'ct'), stopTime('e', 'ct')],
    } as unknown as GtfsData;
    const byTrip = Object.fromEntries((headsignsFromLastStop(grouped).gtfs.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));
    expect(byTrip).toEqual({
      a: '104 Tenaya & Cheyenne', b: '104 Tenaya & Cheyenne', c: '104 Tenaya & Cheyenne',
      d: '104 Valley View Northbound (ends at Sahara)', e: '104 Valley View Northbound (ends at Sahara)',
    });
  });
});

describe('headsignsFromLastStop (CIV-3797, code headsigns)', () => {
  const trip = (id: string, route: string, dir: string, headsign: string) => ({ trip_id: id, route_id: route, service_id: 'wk', direction_id: dir, trip_headsign: headsign });
  const stopTime = (id: string, stop: string) => ({ trip_id: id, stop_id: stop, stop_sequence: '9', arrival_time: '08:00:00', departure_time: '08:00:00' });
  const gtfs = {
    routes: [
      { route_id: '2TC', route_short_name: '2TC', route_long_name: '', route_type: '3' },
      { route_id: 'GA', route_short_name: 'Green A', route_long_name: '', route_type: '3' },
    ],
    trips: [
      trip('a', '2TC', '0', '22'), trip('b', '2TC', '0', '22'), trip('c', '2TC', '1', '21'),
      trip('d', '2TC', '1', 'Downtown'),
      trip('e', 'GA', '0', '121'), trip('f', 'GA', '1', '120'),
    ],
    stops: [
      { stop_id: 'cs', stop_name: 'Central Station - Bay N', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'mg', stop_name: 'Meijer Getz Rd', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'dm', stop_name: 'Downtown Mall', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'c19', stop_name: '119', stop_lat: '0', stop_lon: '0' },
    ],
    stopTimes: [stopTime('a', 'cs'), stopTime('b', 'cs'), stopTime('c', 'mg'), stopTime('d', 'cs'), stopTime('e', 'dm'), stopTime('f', 'c19')],
  } as unknown as GtfsData;

  it('names a code headsign by its last stop, keeps a real one, and keeps the code when the last stop is a code too', () => {
    const { gtfs: out, renamed, keptCode } = headsignsFromLastStop(gtfs);
    const byTrip = Object.fromEntries((out.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));
    expect(byTrip).toEqual({
      a: 'Central Station - Bay N', b: 'Central Station - Bay N', c: 'Meijer Getz Rd', d: 'Downtown',
      e: 'Downtown Mall', f: '120',
    });
    expect(renamed).toBe(4);
    expect(keptCode).toBe(1);
  });
});

describe('headsignsFromLastStop (CIV-4020, LADOT DASH D)', () => {
  const trip = (id: string, dir: string, headsign: string) => ({ trip_id: id, route_id: 'D', service_id: 'wk', direction_id: dir, trip_headsign: headsign });
  const stopTime = (id: string, stop: string, seq: string) => ({ trip_id: id, stop_id: stop, stop_sequence: seq, arrival_time: '08:00:00', departure_time: '08:00:00' });
  const gtfs = {
    routes: [{ route_id: 'D', route_short_name: 'D', route_long_name: 'DASH D', route_type: '3' }],
    trips: [trip('s1', '1', 'Southbound'), trip('s2', '1', 'Southbound'), trip('n1', '0', 'Union Station')],
    // Real-ish coordinates (CIV-4357): a stop's direction tag stays only where its buses head that way, so Broadway / 1st sits north of 23rd St.
    stops: [
      { stop_id: 'bw1', stop_name: 'Broadway / 1st', stop_lat: '34.052', stop_lon: '-118.243' },
      { stop_id: 'g23', stop_name: '23rd St & Grand Ave', stop_lat: '34.031', stop_lon: '-118.266' },
      { stop_id: 'us', stop_name: 'Union Station', stop_lat: '34.056', stop_lon: '-118.236' },
    ],
    stopTimes: [
      stopTime('s1', 'bw1', '1'), stopTime('s1', 'g23', '2'),
      stopTime('s2', 'bw1', '1'), stopTime('s2', 'g23', '2'),
      stopTime('n1', 'g23', '1'), stopTime('n1', 'us', '2'),
    ],
  } as unknown as GtfsData;

  it('a headsign that is only a direction reads the stop the trips end at ("to 23rd St & Grand Ave", not "to Southbound")', () => {
    const { gtfs: out, renamed } = headsignsFromLastStop(gtfs);
    const byTrip = Object.fromEntries((out.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));
    expect(byTrip).toEqual({ s1: '23rd St & Grand Ave', s2: '23rd St & Grand Ave', n1: 'Union Station' });
    expect(renamed).toBe(2);
  });

  it('the stops keep their direction tag: the feed headsign stays beside the new name (Ryan picked Keep, 2026-12-06)', () => {
    const { gtfs: out } = headsignsFromLastStop(gtfs);
    expect(Object.fromEntries((out.trips ?? []).map(t => [t.trip_id, t.feed_headsign]))).toEqual({ s1: 'Southbound', s2: 'Southbound', n1: undefined });
    const dirOf = (g: GtfsData) => buildStopsMeta(g).stops.find(st => st.id === 'bw1')?.direction;
    expect(dirOf(gtfs)).toBe('Southbound');
    expect(dirOf(out)).toBe('Southbound');
  });
});

describe('headsignsFromLastStop: the no-join guard compares only headsigns sharing a day (CIV-5142, Ulster KS-SB)', () => {
  const cal = (id: string, days: string) => ({ service_id: id, monday: days[0], tuesday: days[1], wednesday: days[2], thursday: days[3], friday: days[4], saturday: days[5], sunday: days[6], start_date: '20260101', end_date: '20271231' });
  const st = (trip: string, stop: string, seq: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: seq, arrival_time: '08:00:00', departure_time: '08:00:00' });
  // Weekday trips headed "KS_2025" and Saturday trips headed "Kingston Plaza", both ending at Kingston Plaza.
  const make = (codeService: string) => ({
    routes: [{ route_id: 'KS-SB', route_short_name: 'KS-SB', route_long_name: 'Kingston Saugerties', route_type: '3' }],
    trips: [
      { trip_id: 'w1', route_id: 'KS-SB', service_id: codeService, direction_id: '1', trip_headsign: 'KS_2025' },
      { trip_id: 'w2', route_id: 'KS-SB', service_id: codeService, direction_id: '1', trip_headsign: 'KS_2025' },
      { trip_id: 's1', route_id: 'KS-SB', service_id: 'sat', direction_id: '1', trip_headsign: 'Kingston Plaza' },
    ],
    stops: [
      { stop_id: 'sau', stop_name: 'Saugerties Post Office', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'kp', stop_name: 'Kingston Plaza', stop_lat: '0', stop_lon: '0' },
    ],
    stopTimes: ['w1', 'w2', 's1'].flatMap(t => [st(t, 'sau', '1'), st(t, 'kp', '2')]),
    calendar: [cal('wk', '1111100'), cal('sat', '0000010')],
    // 'extra' runs only by date (a Saturday); 'sat' also runs on one Wednesday, a holiday swap (Ulster's 964).
    calendarDates: [{ service_id: 'extra', date: '20261212', exception_type: '1' }, { service_id: 'sat', date: '20261223', exception_type: '1' }],
  } as unknown as GtfsData);
  const names = (g: GtfsData) => Object.fromEntries((headsignsFromLastStop(g).gtfs.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));

  it('renames a weekday code headsign to a name only a Saturday headsign has, a holiday-swap date aside: the two never share a day', () => {
    expect(names(make('wk'))).toEqual({ w1: 'Kingston Plaza', w2: 'Kingston Plaza', s1: 'Kingston Plaza' });
  });

  it('still keeps the code where the named headsign runs on the same day, read from calendar_dates too', () => {
    expect(names(make('sat'))).toMatchObject({ w1: 'KS_2025', w2: 'KS_2025' });
    expect(names(make('extra'))).toMatchObject({ w1: 'KS_2025', w2: 'KS_2025' });
  });

  // CIV-5142 (Ryan, 2026-12-11, "1"): Ulster KPL-NB Saturday "Weekend_K/UPL_2025", two trips, one ending at each of two
  // stops whose Saturday rows exist, names both ends; no row is joined.
  const kplNb = (codeEnds: string[], namedEnds: string[]) => ({
    routes: [{ route_id: 'KPL-NB', route_short_name: 'KPL-NB', route_long_name: 'Kingston Poughkeepsie', route_type: '3' }],
    trips: [
      ...codeEnds.map((_, i) => ({ trip_id: `c${i}`, route_id: 'KPL-NB', service_id: 'sat', direction_id: '0', trip_headsign: 'Weekend_K/UPL_2025' })),
      ...namedEnds.map((n, i) => ({ trip_id: `n${i}`, route_id: 'KPL-NB', service_id: 'sat', direction_id: '0', trip_headsign: n })),
    ],
    stops: [
      { stop_id: 'ptn', stop_name: 'Poughkeepsie Train Station', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'kp', stop_name: 'Kingston Plaza', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'gh', stop_name: 'UCAT Golden Hill', stop_lat: '0', stop_lon: '0' },
    ],
    stopTimes: [
      ...codeEnds.flatMap((end, i) => [st(`c${i}`, 'ptn', '1'), st(`c${i}`, end, '2')]),
      ...namedEnds.flatMap((n, i) => [st(`n${i}`, 'ptn', '1'), st(`n${i}`, n === 'Kingston Plaza' ? 'kp' : 'gh', '2')]),
    ],
    calendar: [cal('sat', '0000010')],
  } as unknown as GtfsData);

  it('names both ends of a code headsign whose trips end at two stops that each have their own same-day row', () => {
    expect(names(kplNb(['kp', 'gh'], ['Kingston Plaza', 'UCAT Golden Hill']))).toMatchObject({ c0: `Kingston Plaza${TWO_ENDS_JOINER}UCAT Golden Hill`, c1: `Kingston Plaza${TWO_ENDS_JOINER}UCAT Golden Hill` });
  });

  it('keeps the code where only one of the two ends has its own row, or the trips all end at one taken stop', () => {
    expect(names(kplNb(['kp', 'gh'], ['Kingston Plaza']))).toMatchObject({ c0: 'Weekend_K/UPL_2025', c1: 'Weekend_K/UPL_2025' });
    expect(names(kplNb(['kp', 'kp'], ['Kingston Plaza']))).toMatchObject({ c0: 'Weekend_K/UPL_2025', c1: 'Weekend_K/UPL_2025' });
  });
});
