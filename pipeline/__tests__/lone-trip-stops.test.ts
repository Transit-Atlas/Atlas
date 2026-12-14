import { describe, expect, it } from 'vitest';
import { applyLoneTripStops } from '../loneTripStops';
import { buildStopsIndex } from '../stopFeatures';
import type { GtfsData } from '../../types/gtfs';
import type { GeoJsonFeature } from '../geojson-types';
import { WEEKDAYS, type RawRouteDepartures } from '../../types/gtfs';

// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): a lone trip stays out of every route figure and lands in the stop field of its route's row.
const group = (departureTimes: number[], extra: Partial<RawRouteDepartures> = {}): RawRouteDepartures[] => WEEKDAYS.map(day => ({
  route: '2', dir: '0', day, routeType: '3', modeName: 'Bus', gaps: departureTimes.slice(1).map((t, i) => t - departureTimes[i]),
  serviceSpan: { start: departureTimes[0], end: departureTimes[departureTimes.length - 1] }, tripCount: departureTimes.length,
  serviceIds: ['1'], warnings: [], ...extra, departureTimes,
}));

// computeRawDepartures keeps a lone group out of its result (transit-phase1.test.ts), so no route figure can read it.
const lone = group([282], { shapeId: 'early', headsign: 'B - Bus Terminal', lone: true, loneTripIds: ['early'] });

describe('applyLoneTripStops', () => {
  const stopTimes = new Map([
    ['early', [
      { stop_id: 'S1', stop_sequence: '1', departure_time: '04:42:00' },
      { stop_id: 'S2', stop_sequence: '2', departure_time: '04:50:00' },
      { stop_id: 'S3', stop_sequence: '3', departure_time: '04:58:00', pickup_type: '1' },
      { stop_id: 'S4', stop_sequence: '4', departure_time: '05:10:00' },
    ]],
  ]);
  const row = (headsign: string) => ({ properties: { routeId: '2', directionId: 0, headsign } as Record<string, unknown> });
  const slot = { shortName: '2', dirId: '0', day: 'Weekday' };

  it('gives each boardable stop its departure on the row of the same route, direction, day and headsign', () => {
    const main = row('Bus Terminal');
    const same = row('B - Bus Terminal');
    applyLoneTripStops([[main, slot], [same, slot]], lone, stopTimes);
    expect(main.properties.stopLoneDepartures).toBeUndefined();
    // The last stop and the drop-off-only stop have nothing to board.
    expect(same.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  it('CIV-5483 (#1414): a raw "B - Bus Terminal" trip finds the row named by its display headsign, not the first row', () => {
    // Kingston 2 weekday: rows carry display names ("Division Street" first, "Bus Terminal"); the 04:42 lone trip carried the
    // feed's raw "B - Bus Terminal" and fell to Division Street, so the stop card filed it there and Bus Terminal had no row.
    const division = row('Division Street');
    const terminal = row('Bus Terminal');
    applyLoneTripStops([[division, slot], [terminal, slot]], lone, stopTimes);
    expect(division.properties.stopLoneDepartures).toBeUndefined();
    expect(terminal.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  it('CIV-5483: with inferred directions, the destination row in the other direction takes the trip before the first row', () => {
    // Kingston has no direction_id: the 04:42 lone trip was direction 0, its Bus Terminal row direction 1, so it fell to Division Street.
    const division = row('Division Street');
    const terminal = { properties: { routeId: '2', directionId: 1, headsign: 'Bus Terminal' } as Record<string, unknown> };
    applyLoneTripStops([[division, slot], [terminal, { ...slot, dirId: '1' }]], lone, stopTimes);
    expect(division.properties.stopLoneDepartures).toBeUndefined();
    expect(terminal.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  it('falls back to the first row of the direction and day, and never touches another day', () => {
    const main = row('Bus Terminal');
    const saturday = row('Bus Terminal');
    applyLoneTripStops([[main, slot], [saturday, { ...slot, day: 'Saturday' }]], lone, stopTimes);
    expect(main.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
    expect(saturday.properties.stopLoneDepartures).toBeUndefined();
  });
});

describe('a stop only lone trips serve is in the stops index (#2323)', () => {
  it('lists it, so it gets a dot on the map and a stop card', () => {
    const row = { type: 'Feature', geometry: null, properties: { stopOrder: ['S1', 'S2'], stopLoneDepartures: { S2: [282], LONE: [290] } } };
    const stop = (stop_id: string) => ({ stop_id, stop_name: `Stop ${stop_id}`, stop_lat: '44.2', stop_lon: '-76.5' });
    const gtfs = { stops: [stop('S1'), stop('S2'), stop('LONE'), stop('UNUSED')] } as unknown as GtfsData;
    expect(Object.keys(buildStopsIndex([row] as unknown as GeoJsonFeature[], gtfs)).sort()).toEqual(['LONE', 'S1', 'S2']);
  });
});
