// CIV-7221 (Atlas-Internal#2267): 38 routes read "no service" from 2 to 6 AM though the timetable has a bus starting then.
import { describe, expect, it } from 'vitest';
import { periodFigure } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';

const route = (row: object) => ({ key: 'x', name: 'x', shortName: 'x', longName: null, mode: 'bus', rows: [{ day: 'Weekday', directionId: 0, ...row }] }) as unknown as RouteRows;

describe('a trip starting from 2 to 6 AM that the route rows never count (CIV-7221)', () => {
  it('AC Transit 701: two early trips and no departures by hour in its rows', () => {
    const f = periodFigure(route({}), 'overnight', null, undefined, [235, 245]);
    expect(f.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(f.waitMinutes).toBeNull();
    expect(f.meaning).toContain('2 trips leave in it, the first at 3:55 AM');
    expect(f.meaning).not.toContain('because');
    expect(periodFigure(route({}), 'midday', null, undefined, [235, 245]).shown).toBe('no service');
  });
  it('Springfield 02: a 5:55 AM trip counted after 6, where the first trip handed over is a later one', () => {
    const f = periodFigure(route({ departuresByHour: { 6: 2, 7: 2 }, tripStartFirst: 383 }), 'overnight', 383, undefined, [355, 383, 413]);
    expect(f.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(f.meaning).toContain('a trip leaves at 5:55 AM');
  });
  it('a Saturday trip written 30:00 is Sunday at 6 AM: never a trip in Saturday\'s 6-9 AM (DeKalb 11)', () => {
    expect(periodFigure(route({}), 'amPeak', null, undefined, [1500, 1800]).shown).toBe('no service');
    expect(periodFigure(route({}), 'overnight', null, undefined, [1500, 1590]).meaning).toContain('a trip leaves at 2:30 AM');
  });
  it('stays "no service" where no trip starts then', () => {
    expect(periodFigure(route({}), 'overnight', null, undefined, [365, 1380]).shown).toBe('no service');
    expect(periodFigure(route({}), 'overnight', null, undefined, null).shown).toBe('no service');
  });
});
