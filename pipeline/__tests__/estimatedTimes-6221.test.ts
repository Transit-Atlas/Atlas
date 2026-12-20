/**
 * CIV-6221: where a feed leaves stop times blank between timed stops (Amarillo, Eugene, Evansville, Lynx), Atlas works them
 * out by distance (interpolateUntimedStops). The published files now say which times those are, so the stop card and the
 * MCP can call them Atlas's estimates: the timetable's `estimated` visits and the stop-edges file's `estimated` stops.
 * Nothing on screen reads them yet.
 */
import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { interpolateUntimedStops } from '../transforms/interpolate-untimed-stops';
import { buildTimetable } from '../timetable';
import { estimatedStopCounts } from '../resultAssembly';
import { mergeTimetables, splitTimetable } from '../../shared/timetable';

const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
const feed = {
  routes: [{ route_id: '1', route_short_name: '1' }],
  trips: [{ trip_id: 'a', route_id: '1', service_id: 's' }, { trip_id: 'b', route_id: '1', service_id: 's' }],
  stops: ['T1', 'MID', 'T2'].map(stop_id => ({ stop_id, stop_name: stop_id })),
  // Trip a leaves MID blank, so Atlas works it out; trip b's feed times MID itself.
  stopTimes: [st('a', 'T1', 1, '08:00:00'), st('a', 'MID', 2, ''), st('a', 'T2', 3, '08:10:00'), st('b', 'T1', 1, '09:00:00'), st('b', 'MID', 2, '09:04:00'), st('b', 'T2', 3, '09:10:00')],
  calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }],
  calendarDates: [],
  shapes: [],
} as unknown as GtfsData;

describe('times Atlas worked out are marked in the published files (CIV-6221)', () => {
  const { gtfs, filled } = interpolateUntimedStops(feed);

  it('marks only the stop times it filled', () => {
    expect(filled).toBe(1);
    expect(gtfs.stopTimes.filter(s => s.atlasEstimated).map(s => [s.trip_id, s.stop_id, s.departure_time])).toEqual([['a', 'MID', '08:05:00']]);
  });

  it('the timetable lists the estimated visit, and its index and a merged timetable keep it', () => {
    const t = buildTimetable(gtfs);
    expect(t.estimated).toEqual([0, 1]);
    expect(splitTimetable(t).index.estimated).toEqual([0, 1]);
    expect(mergeTimetables(t, t).estimated).toEqual([0, 1, 2, 1]);
  });

  it('the stop-edges count says how many of a stop\'s times are estimates', () => {
    expect(estimatedStopCounts(gtfs)).toEqual({ MID: [1, 2] });
  });

  it('a feed with every time given marks nothing', () => {
    const timed = interpolateUntimedStops({ ...feed, stopTimes: feed.stopTimes.map(s => (s.departure_time ? s : { ...s, arrival_time: '08:05:00', departure_time: '08:05:00' })) }).gtfs;
    expect(buildTimetable(timed).estimated).toBeUndefined();
    expect(estimatedStopCounts(timed)).toBeNull();
  });
});
