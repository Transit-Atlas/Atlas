// CIV-7013 (Atlas-Internal#2182): PART 17 weekdays read "no service" from 7 to 11 PM, though its 6:50 PM trip still leaves stops then.
import { describe, expect, it, vi } from 'vitest';
import { periodFigure } from './atlasData/figures';
import { directionTripsIn } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { timetableOnlyRoutes } from './timetableOnly';

vi.mock('./tripData', async original => ({ ...await original<typeof import('./tripData')>(), routeTripStarts: async (_: string, [id]: string[]) => ({ '301': [1788, 1808], '17': [370, 1130] })[id] ?? null }));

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
  it('a list gives the trips route_frequency does: TTC 301\'s 6:08 AM, and none for PART 17\'s evening', async () => {
    const row = (id: string) => ({ name: id, routeIds: [id], figures: { amPeak: { shown: MCP_ANSWER_NOTES.stillRunning }, evening: { shown: MCP_ANSWER_NOTES.stillRunning } } });
    const list = [row('301'), row('17')] as unknown as Parameters<typeof timetableOnlyRoutes>[1];
    expect([...await timetableOnlyRoutes('x', list, 'Weekday', 'amPeak')].map(r => r.name)).toEqual(['301', '17']);
    expect([...await timetableOnlyRoutes('x', list, 'Weekday', 'evening')]).toEqual([]);
  });
  it('names each way\'s trips past 6 AM of the next day, never "none" both ways beside "2 trips leave" (TTC 301)', () => {
    const way = (directionId: number, headsign: string) => ({ routeId: '301', directionId, headsign, departuresInDay: 5 });
    // A night's trip written past midnight goes by the clock beside the morning's (NJ Transit 139 on Sunday; CIV-7752).
    expect(directionTripsIn(route([way(0, 'Long Branch'), way(1, 'Neville Park')]), undefined, new Map([[0, [240, 273, 1590]], [1, [1590]]]))('overnight')).toMatch(/Long Branch.*, 3, from 2:30 AM to 4:33 AM;.*, 1, at 2:30 AM \(after midnight\)/);
    const both = directionTripsIn(route([way(0, 'Long Branch'), way(1, 'Neville Park')]), undefined, new Map([[0, [1500, 1808]], [1, [1510, 1700]]]));
    expect(both('amPeak')).toMatch(/Long Branch, 1, .*6:08 AM.*Neville Park, none\. .*None means no trip starts that way then/);
    expect(both('evening')).toBeNull();
  });
});
