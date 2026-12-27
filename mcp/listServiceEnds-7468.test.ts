/** CIV-7468: STM 361, Saturday night: the lists said "Every 30 min from 2 AM to 6 AM", though its last buses leave at 4:29 and 4:52 AM. */
import { describe, expect, it } from 'vitest';
import fixture from '../src/utils/__tests__/fixtures/go-lw-weekday-1513.json';
import type { RouteRows } from './atlasData/routes';
import { serviceEndsIn } from './atlasData/cardLines';
import { scheduleToItsEnds } from './atlasData/figures';
import { timeRange } from '../shared/timeText';
import { PERIOD_MINUTES } from '../shared/config';

type Row = { directionId: number; stretchMeta: { main: { span: { last: number } }; tails: Array<{ span: { last: number } }> } };
const rows = (fixture as unknown as Array<Row | { properties: Row }>).map(r => ('properties' in r ? r.properties : r)).filter(r => r.directionId === 0);
const as = (list: Row[]) => ({ rows: list }) as unknown as RouteRows;
const night = PERIOD_MINUTES.overnight;

describe('a list says when service starts and ends inside a part of the day (CIV-7468)', () => {
  it('reads the directions\' own first and last trips', () => {
    expect(serviceEndsIn(as(rows), 'midday')).toBeNull();
    expect(serviceEndsIn(as(rows), 'amPeak')).toEqual({ start: [404, 404], end: [PERIOD_MINUTES.amPeak.end, PERIOD_MINUTES.amPeak.end] });
    const early = structuredClone(rows);
    for (const r of early) for (const s of [r.stretchMeta.main, ...r.stretchMeta.tails]) if (s?.span) s.span.last = Math.min(s.span.last, 1300);
    expect(serviceEndsIn(as(early), 'evening')?.end).toEqual([1300, 1300]);
  });
  it('writes them in the list\'s words', () => {
    expect(scheduleToItsEnds('every 30 min', { start: [night.start, night.start], end: [1709, 1732] })).toBe(`Every 30 min from 2 AM until ${timeRange(1709, 1732)}`);
    expect(scheduleToItsEnds('every 30 min', { start: [night.start, night.start], end: [1732, 1732] })).toBe('Every 30 min from 2 AM to 4:52 AM');
    expect(scheduleToItsEnds('every 10–15 min', { start: [365, 372], end: [540, 540] })).toBe(`Every 10–15 min from ${timeRange(365, 372)} to 9 AM`);
    expect(scheduleToItsEnds('every 30 min', null)).toBeNull();
  });
});
