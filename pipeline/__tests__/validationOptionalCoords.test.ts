import { describe, expect, it } from 'vitest';
import { validateGtfs } from '../validation.js';
import type { GtfsData } from '../../types/gtfs.js';

// GTFS stops.txt: stop_lat/stop_lon are required for location_type 0, 1 and 2, optional for 3 (generic node) and
// 4 (boarding area). TTC's feed ending 2027-01-02 has generic node 104027 with stop_lat -2E-06 and no stop_lon,
// which failed the whole feed (dry run 50584474577).
function feed(extra: Record<string, string>[]): GtfsData {
  return {
    agencies: [{ agency_name: 'Test Transit', agency_timezone: 'America/Toronto' }],
    routes: [{ route_id: 'R1', route_type: '3', route_short_name: '1' }],
    trips: [{ route_id: 'R1', service_id: 'WK', trip_id: 'T1' }],
    stops: [{ stop_id: 'S1', stop_name: 'Main', stop_lat: '43.0', stop_lon: '-79.0', location_type: '1' }, ...extra],
    stopTimes: [{ trip_id: 'T1', stop_id: 'S1', stop_sequence: '1', arrival_time: '08:00:00', departure_time: '08:00:00' }],
    calendar: [{ service_id: 'WK', monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20240101', end_date: '20241231' }],
    calendarDates: [],
    shapes: [],
  } as GtfsData;
}
const coordErrors = (g: GtfsData) => validateGtfs(g, 't').issues.filter(i => i.severity === 'error' && /^E0(20|40_stop_l)/.test(i.code)).map(i => i.code);
const florago = { stop_id: '104027', stop_name: 'Retail_6YCV1_Florago', stop_lat: '-2E-06', stop_lon: '', parent_station: 'S1' };

describe('stop coordinates are optional for generic nodes and boarding areas', () => {
  it('a generic node or boarding area with a partial or blank point is no error (TTC 104027)', () => {
    expect(coordErrors(feed([{ ...florago, location_type: '3' }]))).toEqual([]);
    expect(coordErrors(feed([{ ...florago, location_type: '4' }]))).toEqual([]);
    expect(coordErrors(feed([{ ...florago, location_type: '3', stop_lat: '', stop_lon: '' }]))).toEqual([]);
  });

  it('a stop, station or entrance with the same point is still an error', () => {
    for (const t of ['0', '1', '2', '']) expect(coordErrors(feed([{ ...florago, location_type: t }])), `location_type ${t}`).toContain('E020');
    for (const t of ['0', '1', '2']) {
      expect(coordErrors(feed([{ ...florago, location_type: t, stop_lat: '', stop_lon: '' }])), `location_type ${t}`).toEqual(expect.arrayContaining(['E040_stop_lat', 'E040_stop_lon']));
    }
  });
});
