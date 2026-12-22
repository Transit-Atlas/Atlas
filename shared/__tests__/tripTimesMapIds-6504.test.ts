/**
 * CIV-6504: the TTC's trip-times files keep the Live timetable's stop ids (the vehicle feed reports them) and carry each stop's
 * map id (mapIds, from stop_code as shared/liveStopIds.ts reads it), so the Left row names the map's stop by its own id, not by
 * comparing names (Live's "Dundas Station" is the map's "TMU Station").
 */
import { describe, expect, it } from 'vitest';
import { addStopTime, buildRouteTripTimes, mergeRouteTripTimes, sameTimetableStopPlace, type TimesByTrip } from '../tripTimes';

const gtfs = (codes: Record<string, string>) => {
  const timesByTrip: TimesByTrip = new Map();
  ['9493', '14000'].forEach((id, i) => addStopTime(timesByTrip, { trip_id: 't1', stop_id: id, departure_time: `08:0${i * 2}:00`, stop_sequence: String(i + 1), timepoint: '1' }));
  return {
    routes: [{ route_id: 'r505', route_short_name: '505' }],
    trips: [{ trip_id: 't1', route_id: 'r505', shape_id: 's1', direction_id: '0' }],
    timesByTrip,
    stops: [
      { stop_id: '9493', stop_code: codes['9493'] ?? '', stop_name: 'Dundas St West at McCaul St', stop_lat: '43.65', stop_lon: '-79.40' },
      { stop_id: '14000', stop_code: codes['14000'] ?? '', stop_name: 'Dundas Station', stop_lat: '43.65', stop_lon: '-79.38' },
    ],
    shapes: [0, 1].map(i => ({ shape_id: 's1', shape_pt_sequence: String(i), shape_pt_lat: '43.65', shape_pt_lon: String(-79.41 + i * 0.04) })),
  };
};
const map = new Map([['2174', { name: 'Dundas St West at McCaul St', lonLat: [-79.4, 43.65] as [number, number] }], ['14478', { name: 'TMU Station', lonLat: [-79.38, 43.65] as [number, number] }]]);

describe('CIV-6504: trip-times files carry the map stop id', () => {
  it("TTC: stop_code becomes the stop's map id; the timetable's ids stay the keys", () => {
    const [f] = buildRouteTripTimes('ttc', gtfs({ '9493': '2174', '14000': '14478' }), true);
    expect(f.trips.t1.t.map(([id]) => id)).toEqual(['9493', '14000']);
    expect(f.mapIds).toEqual({ '9493': '2174', '14000': '14478' });
  });

  it('an agency whose timetable is the map feed carries no mapIds (Hamilton: stop_code is a sign number)', () => {
    const [f] = buildRouteTripTimes('hamilton', gtfs({ '9493': '2174' }));
    expect(f.mapIds).toBeUndefined();
  });

  it("names the map's stop by its map id, where the names differ", () => {
    const [f] = buildRouteTripTimes('ttc', gtfs({ '9493': '2174', '14000': '14478' }), true);
    expect(sameTimetableStopPlace('14000', f.stops, map, f.mapIds)).toEqual({ name: 'TMU Station', lonLat: [-79.38, 43.65] });
    // Without mapIds (an older file) the name test stands: the names differ, so no map place.
    expect(sameTimetableStopPlace('14000', f.stops, map)).toEqual({ name: 'Dundas Station', lonLat: null });
  });

  it('merging timetables keeps every folder\'s map ids', () => {
    const [a] = buildRouteTripTimes('ttc', gtfs({ '9493': '2174' }), true);
    const [b] = buildRouteTripTimes('ttc', gtfs({ '14000': '14478' }), true);
    expect(mergeRouteTripTimes([[a], [b]])[0].mapIds).toEqual({ '9493': '2174', '14000': '14478' });
  });
});
