import { describe, expect, it } from 'vitest';
import type { Timetable } from '../../shared/timetable';
import { timetableKey, timetableProblems, type RouteFile } from './addTimetables';

// CIV-7521: a timetable goes up only beside the live route file it matches.
const row = (over: Record<string, unknown> = {}) => ({ properties: { routeId: '10', directionId: 0, day: 'Weekday', headsign: 'Mall', stopOrder: ['a', 'b'], departuresByHour: { 7: 1, 8: 2 }, ...over } });
const file = (...rows: Array<{ properties: Record<string, unknown> }>): RouteFile => ({ features: rows });
const timetable = (days = 1): Timetable => ({ v: 1, referenceDate: '20261116', days: { Weekday: '20261116', Saturday: null, Sunday: null }, places: ['a', 'b'], routes: [['10', '10']], headsigns: ['Mall'], trips: [[0, 0, days, [0, 420, 420, 1, 430, 430]]] });

describe('add-timetables (CIV-7521)', () => {
  it('matches a build with the same destinations, stops and departures, whatever else the newer code added', () => {
    expect(timetableProblems(file(row()), file(row({ rowOwnArrivalsByPeriod: { amPeak: 3 } })), timetable())).toEqual([]);
  });
  it('refuses a different stop, hour, destination or day', () => {
    expect(timetableProblems(file(row()), file(row({ stopOrder: ['a', 'c'] })), timetable())).toHaveLength(1);
    expect(timetableProblems(file(row()), file(row({ departuresByHour: { 7: 1, 8: 1 } })), timetable())).toHaveLength(1);
    expect(timetableProblems(file(row()), file(row({ headsign: 'Airport' })), timetable())).toHaveLength(2);
    expect(timetableProblems(file(row()), file(row(), row({ day: 'Saturday' })), timetable())).toHaveLength(1);
  });
  it('refuses a timetable with no trips on a day the live file shows', () => {
    expect(timetableProblems(file(row()), file(row()), timetable(2))).toEqual(['no trips in the timetable: 10 | Weekday']);
  });
  it('refuses a live file with nothing to compare', () => {
    expect(timetableProblems(file(), file(row()), timetable())).toHaveLength(1);
  });
  it('writes only an agency timetable', () => {
    expect(timetableKey('high-valley')).toBe('atlas/high-valley-timetable.json');
    expect(() => timetableKey('../release')).toThrow();
  });
});
