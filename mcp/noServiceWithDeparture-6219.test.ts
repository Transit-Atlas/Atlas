/**
 * CIV-6219 (Atlas-Internal#1884), CIV-5428: a part of the day that holds a departure never reads "no service". NYC FX weekday
 * (4:26 and 4:58 PM, counted at a stop passed after 5) and Z (six from 4:57 to 5:48 PM) in the shapes of their published rows;
 * TTC 304 Saturday from its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodFigure, someTripsText } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';
import { departuresInPeriodClockHours } from '../shared/routeRuns';
import { MCP_ANSWER_NOTES } from './answerNotes';

const route = (rows: unknown[]) => ({ key: 'x', name: 'x', shortName: 'x', longName: null, mode: 'rail', rows }) as unknown as RouteRows;
const row = (directionId: number, first: number, last: number, departuresByHour: Record<string, number>, span: [number, number]) =>
  ({ day: 'Weekday', directionId, tripStartFirst: first, tripStartLast: last, departuresByHour, departureSpan: { first: span[0], last: span[1] } });

describe('a part of the day with a departure is never "no service" (CIV-6219)', () => {
  const fx = route([row(0, 427, 448, { '7': 2 }, [450, 470]), row(1, 16 * 60 + 26, 16 * 60 + 58, { '17': 2 }, [17 * 60 + 1, 17 * 60 + 33])]);
  it('FX: both afternoon trains count in PM peak', () => {
    expect(periodFigure(fx, 'pmPeak').shown).toBe(someTripsText(2));
    expect(periodFigure(fx, 'evening').shown).toBe('no service');
  });
  it('Z: the trains that pass the stop after the last one leaves still count', () => {
    expect(departuresInPeriodClockHours([{ departuresByHour: { '17': 2, '18': 4 } }], 'pmPeak', 17 * 60 + 48)).toBe(6);
    expect(departuresInPeriodClockHours([{ departuresByHour: { '18': 2, '19': 4 } }], 'pmPeak', 18 * 60 + 48)).toBe(6);
  });
  it('TTC 304 Saturday: Late has its 1:40 AM trip, though it is counted after 2 AM', () => {
    const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-304-saturday-1621.json'), 'utf8')).map((f: { properties: unknown }) => f.properties);
    const late = periodFigure(route(rows), 'late');
    expect(late.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(late.meaning).toContain('1:40 AM');
    expect(periodFigure(route(rows), 'evening').shown).toBe('no service');
  });
  it('trips in the middle of the day, from the timetable (Guelph ZehCha weekday PM peak)', () => {
    const r = route([row(0, 8 * 60, 20 * 60, { '8': 4 }, [480, 530])]);
    const starts = [480, 16 * 60, 16 * 60 + 30];
    expect(periodFigure(r, 'pmPeak').shown).toBe('no service');
    const figure = periodFigure(r, 'pmPeak', null, undefined, starts);
    expect(figure.shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
    expect(figure.meaning).toContain('2 trips leave in it, the first at 4 PM');
    expect(periodFigure(r, 'midday', null, undefined, starts).shown).toBe('no service');
  });
  it('a part-week route with no trips by hour runs where its flag says (CIV-6761, CyRide 992 on Friday nights)', () => {
    const flags = { amPeak: false, midday: false, pmPeak: false, evening: true, late: true, overnight: true };
    const r = route([{ day: 'Weekday', directionId: 1, partialWeekdayServiceByPeriod: flags, departuresByHour: {}, headwayByPeriod: {} }]);
    expect(periodFigure(r, 'evening').shown).toBe('Irregular');
    // CIV-6769: its 2:00 AM trip is Friday's service day, so weekday Overnight runs, as the route card says.
    expect(periodFigure(r, 'overnight').shown).toBe('Irregular');
    expect(periodFigure(r, 'midday').shown).toBe('no service');
    // The timetable's own words say more, so they stay.
    expect(periodFigure(r, 'evening', null, undefined, [22 * 60 + 30]).shown).toBe(MCP_ANSWER_NOTES.timetableOnlyTrips);
  });
  it("CIV-6822: a part-week route whose earlier trip still leaves stops reads as the card does, never no service", () => {
    const r = route([{ day: 'Weekday', directionId: 0, partialWeekdayServiceByPeriod: { midday: true, pmPeak: false, evening: false }, partialWeekdayLeavesInPeriods: ['pmPeak'], departuresByHour: {}, headwayByPeriod: {} }]);
    expect(periodFigure(r, 'pmPeak').shown).toBe('Irregular');
    expect(periodFigure(r, 'evening').shown).toBe('no service');
  });

  it('a part-week route whose trips are counted keeps the count (CIV-6761)', () => {
    const r = route([{ day: 'Weekday', directionId: 0, partialWeekdayServiceByPeriod: { midday: true }, departuresByHour: { '9': 1 }, headwayByPeriod: {} }]);
    expect(periodFigure(r, 'midday').shown).toBe(someTripsText(1));
  });
});
