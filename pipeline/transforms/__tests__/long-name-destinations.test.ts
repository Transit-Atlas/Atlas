import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../../types/gtfs.js';
import { headsignsFromLongName, longNamePlace } from '../long-name-destinations.js';
import { synthesizeTripHeadsigns } from '../../synthesize-directions.js';

// CIV-5143 (Ryan, 2026-12-11, "1 and next?"): Bangor's feed has no headsigns and code stop names, so cards read "to 300".
describe('longNamePlace (CIV-5143)', () => {
  it('reads the place after the route\'s own name', () => {
    expect(longNamePlace('Route A - Capehart', 'A')).toBe('Capehart');
    expect(longNamePlace('Route U - Hammond St', 'U')).toBe('Hammond St');
  });
  it('gives none where the full name holds no single place', () => {
    expect(longNamePlace('Route A', 'A')).toBeNull();
    expect(longNamePlace('Crosstown', 'X')).toBe('Crosstown');
    expect(longNamePlace('North - South', 'N')).toBeNull();
  });
});

describe('headsignsFromLongName (CIV-5143, Bangor)', () => {
  const st = (trip: string, stop: string, seq: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: seq, arrival_time: '08:00:00', departure_time: '08:00:00' });
  const gtfs = {
    routes: [
      { route_id: 'A', route_short_name: 'A', route_long_name: 'Route A - Capehart', route_type: '3' },
      { route_id: 'O', route_short_name: 'O', route_long_name: 'Route O - BBOE', route_type: '3' },
    ],
    trips: [
      { trip_id: 'out', route_id: 'A', service_id: 'wk', direction_id: '0' },
      { trip_id: 'in', route_id: 'A', service_id: 'wk', direction_id: '1' },
      { trip_id: 'loop1', route_id: 'O', service_id: 'wk', direction_id: '0' },
      { trip_id: 'loop2', route_id: 'O', service_id: 'wk', direction_id: '0' },
      { trip_id: 'oOut', route_id: 'O', service_id: 'wk', direction_id: '0' },
    ],
    stops: [
      { stop_id: 'hub', stop_name: '000 Transit Center', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'a300', stop_name: 'A - 300', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'o170', stop_name: 'O - 170', stop_lat: '0', stop_lon: '0' },
      { stop_id: 'o171', stop_name: 'O - 171', stop_lat: '0', stop_lon: '0' },
    ],
    stopTimes: [
      st('out', 'hub', '1'), st('out', 'a300', '2'),
      st('in', 'a300', '1'), st('in', 'hub', '2'),
      st('loop1', 'o170', '1'), st('loop1', 'o171', '2'), st('loop1', 'o170', '3'),
      st('loop2', 'o170', '1'), st('loop2', 'o171', '2'), st('loop2', 'o170', '3'),
      st('oOut', 'hub', '1'), st('oOut', 'o170', '2'),
    ],
  } as unknown as GtfsData;
  // As the pipeline runs it: headsigns filled from the last stop first.
  const run = () => headsignsFromLongName(synthesizeTripHeadsigns(structuredClone(gtfs)));

  it('names the outer end from the route\'s full name, drops the hub\'s stop number, and gives the loop no destination', () => {
    const { gtfs: out, renamed, loops, numbersDropped } = run();
    const byTrip = Object.fromEntries((out.trips ?? []).map(t => [t.trip_id, t.trip_headsign]));
    expect(byTrip).toEqual({ out: 'Capehart', in: 'Transit Center', loop1: 'Route O - BBOE', loop2: 'Route O - BBOE', oOut: 'Route O - BBOE' });
    expect([renamed, loops, numbersDropped]).toEqual([1, 3, 1]);
  });

  it('keeps the feed\'s name beside the new one', () => {
    expect(run().gtfs.trips.find(t => t.trip_id === 'out')?.feed_headsign).toBe('A - 300');
  });
});
