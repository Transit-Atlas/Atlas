// CIV-7013 (Atlas-Internal#2182): PART 17 weekdays read "no service" from 7 to 11 PM, though its 6:50 PM trip still leaves stops then.
import { describe, expect, it } from 'vitest';
import { periodFigure } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';

const route = (rows: unknown[]) => ({ key: 'x', name: '17', shortName: '17', longName: null, mode: 'bus', rows }) as unknown as RouteRows;
const part = (more = {}) => route([{
  day: 'Weekday', directionId: 0, departuresByHour: { '17': 2, '18': 1 }, tripStartFirst: 370, tripStartLast: 1130, departureSpan: { first: 430, last: 1130 },
  stopOwnDepartures: { a: { pmPeak: 4, evening: 1 }, b: { pmPeak: 4 } }, ...more,
}]);

describe('a last trip still running (CIV-7013)', () => {
  it('PART 17: says a bus still leaves some stops, and that no trip starts, from the timetable', () => {
    const f = periodFigure(part(), 'evening', null, undefined, [370, 1130]);
    expect(f.shown).toBe(MCP_ANSWER_NOTES.stillRunning);
    expect(f.waitMinutes).toBeNull();
    expect(f.meaning).toMatch(/^No trip starts in this part of the day.*1 departure at the busiest stop/);
  });
  it('without the timetable, never says no trip starts', () => {
    const f = periodFigure(part(), 'evening');
    expect(f.shown).toBe(MCP_ANSWER_NOTES.stillRunning);
    expect(f.meaning).not.toMatch(/No trip starts/);
  });
  it('a night route\'s trips written past 6 AM of the next day are counted as trips (Muni LOWL)', () => {
    const night = route([{ day: 'Weekday', directionId: 0, departuresByHour: { '27': 2 }, stopOwnDepartures: { a: { amPeak: 3 } } }]);
    const f = periodFigure(night, 'amPeak', null, undefined, [1620, 1795, 1820, 1845]);
    expect(f.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(f.meaning).toContain('2 trips leave in it, the first at 6:20 AM');
  });
  it('Overnight: the next morning\'s first trips are counted as trips', () => {
    const f = periodFigure(route([{ day: 'Saturday', directionId: 0, departuresByHour: { '20': 2 }, stopOwnDepartures: { a: { overnight: 2 } } }]), 'overnight', null, undefined, [277, 301, 1200]);
    expect(f.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(f.meaning).toContain('2 trips leave in it, the first at 4:37 AM');
  });
  it('stays "no service" where a bus only arrives or only lets people off, or leaves no stop', () => {
    expect(periodFigure(part({ arriveOnlyStops: ['a'] }), 'evening').shown).toBe('no service');
    expect(periodFigure(part({ dropOffOnlyStops: ['a'] }), 'evening').shown).toBe('no service');
    expect(periodFigure(part(), 'late').shown).toBe('no service');
  });
});
