import { describe, expect, it } from 'vitest';
import { buildStudioVehiclesFile } from '../studioVehiclesFile.js';
import { STUDIO_MINUTES, studioGroups, agencyFleet, agencyScheduledAtHour } from '../../shared/studioVehicles.js';
import type { DayName } from '../../types/gtfs.js';

// CIV-5234 (Ryan, 2026-12-12): the file prices every whole minute and carries Saturday and Sunday from that day's own service.
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

/** One route R between two stops, a trip each way every `gap` minutes from 08:00 to 16:00, 20 minutes end to end. */
function feed(services: Record<string, number>) {
  const trips: Array<Record<string, string>> = [];
  const stopTimes: Array<Record<string, string>> = [];
  for (const [service, gap] of Object.entries(services)) {
    for (let t = 8 * 60, n = 0; t < 16 * 60; t += gap, n++) {
      for (const dir of ['0', '1']) {
        const id = `${service}-${n}-${dir}`;
        trips.push({ trip_id: id, route_id: 'R', service_id: service, direction_id: dir });
        const [a, b] = dir === '0' ? ['A', 'B'] : ['B', 'A'];
        stopTimes.push({ trip_id: id, stop_id: a, stop_sequence: '1', arrival_time: hhmm(t), departure_time: hhmm(t) });
        stopTimes.push({ trip_id: id, stop_id: b, stop_sequence: '2', arrival_time: hhmm(t + 20), departure_time: hhmm(t + 20) });
      }
    }
  }
  const stops = [{ stop_id: 'A', stop_lat: '43.0', stop_lon: '-79.0' }, { stop_id: 'B', stop_lat: '43.1', stop_lon: '-79.0' }];
  return { routes: [{ route_id: 'R', route_short_name: 'R', route_long_name: 'R', route_type: 3 }], stops, trips, stopTimes, calendar: [], calendarDates: [] } as never;
}
const active = (map: Partial<Record<DayName, string[]>>) => new Map(Object.entries(map).map(([d, ids]) => [d as DayName, new Set(ids)]));

describe('Studio vehicles file: every minute and the weekend (CIV-5234)', () => {
  const file = buildStudioVehiclesFile({
    gtfs: feed({ wk: 15, sa: 30 }), referenceDate: '20261202',
    activeServiceIdsByCalendarDay: active({ Monday: ['wk'], Tuesday: ['wk'], Wednesday: ['wk'], Thursday: ['wk'], Friday: ['wk'], Saturday: ['sa'] }),
  }, 'x', 'f.zip');

  it('prices every whole minute, every 9 included, on every day', () => {
    for (const day of ['Weekday', 'Saturday'] as const) {
      const [g] = studioGroups(file, day, 'midday')!;
      expect(Object.keys(g.atTarget).map(Number)).toEqual([...STUDIO_MINUTES]);
      expect(g.atTarget[9]).toBeGreaterThanOrEqual(g.atTarget[10]!);
    }
  });

  it('builds Saturday from Saturday\'s own service, not the weekday\'s', () => {
    expect(studioGroups(file, 'Weekday', 'midday')![0].implied).toBeGreaterThan(studioGroups(file, 'Saturday', 'midday')![0].implied);
    expect(agencyFleet(file, 'midday', 'Saturday')!.scheduled).toBe(studioGroups(file, 'Saturday', 'midday')![0].scheduled);
  });

  it('writes the buses out at half past each hour of each day type, from that day\'s own service', () => {
    // Weekday trips every 15 minutes (20-minute runs, both ways): at 9:30 the 9:15 and 9:30 departures
    // are out each way, 4 buses. Saturday every 30: only the 9:30 departure each way, 2 buses.
    expect(studioGroups(file, 'Weekday', 'midday')![0].scheduledByHour).toMatchObject({ 9: 4, 10: 4 });
    expect(studioGroups(file, 'Saturday', 'midday')![0].scheduledByHour).toMatchObject({ 9: 2, 10: 2 });
    expect(agencyScheduledAtHour(file, 'Weekday', 9)).toBe(4);
    expect(agencyScheduledAtHour(file, 'Saturday', 9)).toBe(2);
    expect(agencyScheduledAtHour(file, 'Sunday', 9)).toBeNull();
    // The period figure is unchanged: still read at midday's midpoint (noon).
    expect(studioGroups(file, 'Weekday', 'midday')![0].scheduled).toBe(4);
    expect(studioGroups(file, 'Saturday', 'midday')![0].scheduled).toBe(2);
  });

  it('a day with no service is built with empty rows, not left out (so "no service" differs from "not built")', () => {
    expect(file.days?.Sunday?.midday).toEqual([]);
    expect(agencyFleet(file, 'midday', 'Sunday')).toBeNull();
  });
});
