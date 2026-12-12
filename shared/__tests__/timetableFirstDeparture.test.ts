import { describe, expect, it } from 'vitest';
import { dayFirstStartOf, firstDepartureOf, firstStartMayBeNightTail, splitTimetable, timetableTripStarts, TIMETABLE_VERSION, type Timetable } from '../timetable';
import { serviceClockMinutes, withTimetableFirst } from '../../mcp/atlasData';
import { clockTime } from '../timeText';

// CIV-3571 (#2044): Pittsburgh Regional Transit 1's first weekday trip leaves at 4:30 AM, before Atlas's 5 AM day start, so
// the route figures only knew "during the 5 AM hour". The published timetable keeps every trip's start.
const t: Timetable = {
  v: TIMETABLE_VERSION, referenceDate: '2026-11-30', days: { Weekday: '2026-11-30', Saturday: null, Sunday: null },
  places: ['a', 'b'], routes: [['1', 'Freeport Road'], ['2', 'Mount Royal']], headsigns: [],
  trips: [
    [0, -1, 1, [0, 330, 330, 1, 360, 360]], // 5:30 AM
    [0, -1, 1, [0, 270, 270, 1, 300, 300]], // 4:30 AM
    [0, -1, 2, [0, 200, 200, 1, 230, 230]], // Saturday only, 3:20 AM
    [1, -1, 1, [0, 230, 230, 1, 260, 260]], // another route, 3:50 AM
  ],
};

describe('first departure from the published timetable (CIV-3571)', () => {
  it('gives the route\'s earliest start that day, from the full timetable or its shard index', () => {
    expect(firstDepartureOf({ routes: t.routes, trips: timetableTripStarts(t) }, ['1'], 'Weekday')).toBe(270);
    expect(firstDepartureOf(splitTimetable(t).index, ['1'], 'Weekday')).toBe(270);
    expect(firstDepartureOf(splitTimetable(t).index, ['1'], 'Saturday')).toBe(200);
    expect(firstDepartureOf(splitTimetable(t).index, ['1'], 'Sunday')).toBeNull();
  });

  it('gives nothing from an index released before the starts were added', () => {
    const old = { routes: t.routes, trips: t.trips.map(([r, h, m, v]) => [r, h, m, v.length / 3] as [number, number, number, number]) };
    expect(firstDepartureOf(old, ['1'], 'Weekday')).toBeNull();
  });

  it('replaces an hour-only first trip, or a later one, with the timetable\'s time', () => {
    const span = { first: 'during the 5 AM hour', last: '12:17 AM (after midnight)', breaks: [] };
    expect(withTimetableFirst(span, 270)).toEqual({ ...span, first: '4:30 AM' });
    // CIV-3629 (#2050): an exact first that is later than the timetable's is replaced too (Mason Transit 21: 3:25 AM, not 4 PM).
    expect(withTimetableFirst({ ...span, first: '5:12 AM' }, 270)?.first).toBe('4:30 AM');
    expect(withTimetableFirst({ ...span, first: '4 PM', last: '4 PM' }, 205)).toEqual({ ...span, first: '3:25 AM', last: '4 PM' });
    expect(withTimetableFirst({ ...span, first: '5:51 AM' }, 330)?.first).toBe('5:51 AM'); // after 5 AM: the figures' own first stands
    expect(withTimetableFirst({ ...span, first: '5:12 AM' }, 312)?.first).toBe('5:12 AM');
    expect(withTimetableFirst({ ...span, first: '5:12 AM' }, 330)?.first).toBe('5:12 AM');
    expect(withTimetableFirst(span, null)).toBe(span);
  });

  it('reads back every time it writes (CIV-3629)', () => {
    for (let m = 0; m < 1800; m++) {
      const text = `${clockTime(m)}${m >= 1440 ? ' (after midnight)' : ''}`;
      expect(serviceClockMinutes(text)).toBe(m);
    }
    expect(serviceClockMinutes('during the 5 AM hour')).toBeNull();
  });

  it('tells a night before\'s 0:xx tail from a day\'s early start (CIV-3629, #718)', () => {
    const idx = (starts: number[]) => ({ routes: [['21', '']] as Array<[string, string]>, trips: starts.map(st => [0, 0, 1, 2, st] as [number, number, number, number, number]) });
    // Mason Transit 21: a lone 3:25 AM trip and a 4 PM one; 3:25 AM is the day's start.
    expect(firstStartMayBeNightTail(idx([960, 205]), ['21'], 'Weekday')).toBe(false);
    // A night written 0:xx on the same day type: 23:50 then 0:20.
    expect(firstStartMayBeNightTail(idx([330, 1430, 20]), ['21'], 'Weekday')).toBe(true);
    expect(withTimetableFirst({ first: '5:30 AM', last: '11:50 PM', breaks: [] }, 20, true)?.first).toBe('5:30 AM');
  });

  it('skips the night before\'s tail to the day\'s own first start (CIV-3935, #2145)', () => {
    const idx = (starts: number[]) => ({ routes: [['Brn', '']] as Array<[string, string]>, trips: starts.map(st => [0, 0, 1, 2, st] as [number, number, number, number, number]) });
    // CTA Brown weekday: 0:00 to 1:30 every 15 (the night before), then 4:00 AM on, the last start 23:45.
    const brown = idx([0, 15, 30, 45, 60, 75, 90, 240, 255, 270, 300, 1410, 1425]);
    expect(firstDepartureOf(brown, ['Brn'], 'Weekday')).toBe(0);
    expect(dayFirstStartOf(brown, ['Brn'], 'Weekday')).toBe(240);
    const span = { first: 'during the 5 AM hour', last: '1:30 AM (after midnight)', breaks: [] };
    expect(withTimetableFirst(span, 0, true, 240)?.first).toBe('4 AM');
    // A day start after the hour the figures start in doesn't replace it (no clear break before the day).
    expect(withTimetableFirst(span, 0, true, 14 * 60)?.first).toBe('12 AM');
    // A night route: the figures start "during the 12 AM hour after midnight", its own start 12:40 AM.
    expect(withTimetableFirst({ ...span, first: 'during the 12 AM hour after midnight' }, 248, true, 1480)?.first).toBe('12:40 AM (after midnight)');
    // Starts that never break for more than the tail gap: the tail can't be told from the day, so nothing stands in.
    expect(dayFirstStartOf(idx(Array.from({ length: 21 }, (_, i) => i * 70)), ['Brn'], 'Weekday')).toBeNull();
    // Not a tail (Mason Transit 21): nothing.
    expect(dayFirstStartOf(idx([960, 205]), ['Brn'], 'Weekday')).toBeNull();
  });
});
