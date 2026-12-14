/**
 * CIV-5419 (Ryan, 2026-12-13): the covered hours of a period a clock span only partly covers are graded against the same
 * standard. Synthetic times: a route steady every 8 in Midday but every 13 in 7-9 AM.
 */
import { describe, expect, it } from 'vitest';
import { partialPeriodMisses, coveredWindow, type DirectionTimes } from './atlasData/partialPeriods';
import { PERIOD_MINUTES } from '../shared/config';

const run = (from: number, to: number, step: number) => { const out: number[] = []; for (let t = from; t <= to; t += step) out.push(t); return out; };
const H = 60;
// 6-7 AM every 13, then 7-9 AM every 13, then every 8 from 9 AM to 7 PM.
const slowAm: DirectionTimes = { label: 'towards X', source: 'measuring stop', times: [...run(6 * H, 9 * H - 1, 13), ...run(9 * H, 19 * H, 8)] };
const steady: DirectionTimes = { label: 'towards X', source: 'measuring stop', times: run(5 * H, 23 * H, 8) };

describe('partly covered periods (CIV-5419)', () => {
  it('covers the span inside a period, never a whole or missed one', () => {
    expect(coveredWindow('amPeak', { start: 7 * H, end: 19 * H })).toEqual({ start: 7 * H, end: PERIOD_MINUTES.amPeak.end });
    expect(coveredWindow('amPeak', { start: 5 * H, end: 19 * H })).toBeNull();
    expect(coveredWindow('amPeak', { start: 10 * H, end: 19 * H })).toBeNull();
  });
  it('fails a 7 AM-7 PM every-10 standard for a route every 13 in 7-9 AM', () => {
    const misses = partialPeriodMisses([slowAm], ['amPeak'], { start: 7 * H, end: 19 * H }, 10, 'Weekday', 'Bus');
    expect(misses).toHaveLength(1);
    expect(misses[0]).toMatchObject({ period: 'amPeak', window: { start: 7 * H, end: 9 * H }, typical: 13 });
  });
  it('passes the same route from 9 AM, where the AM peak is not covered', () => {
    expect(partialPeriodMisses([slowAm], ['amPeak'], { start: 9 * H, end: 19 * H }, 10, 'Weekday', 'Bus')).toEqual([]);
  });
  it('passes a route steady every 8 all day', () => {
    expect(partialPeriodMisses([steady], ['amPeak', 'pmPeak'], { start: 7 * H, end: 19 * H }, 10, 'Weekday', 'Bus')).toEqual([]);
  });
  it('grades each direction alone: the slow one fails though both pooled would read under every 10', () => {
    const slow: DirectionTimes = { label: 'towards Y', source: 'measuring stop', times: run(5 * H + 6, 23 * H, 13) };
    const misses = partialPeriodMisses([steady, slow], ['amPeak'], { start: 7 * H, end: 19 * H }, 10, 'Weekday', 'Bus');
    expect(misses.map(m => m.direction)).toEqual(['towards Y']);
  });
  it('does not fail a direction with no trips in the covered hours', () => {
    const late: DirectionTimes = { label: 'towards X', source: 'trip starts', times: run(9 * H, 19 * H, 8) };
    expect(partialPeriodMisses([late], ['amPeak'], { start: 7 * H, end: 19 * H }, 10, 'Weekday', 'Bus')).toEqual([]);
  });
});
