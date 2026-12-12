import { describe, expect, it } from 'vitest';
import { combinedReading } from './tripData';
import { pooledReadingInWindow } from '../pipeline/stopPools';
import { headwayAmount, headwayEvery, headwayEveryRange, headwayRangeShown } from '../shared/headwayText';

// #2009: uneven combined trips read as the stops read them (#1667, CIV-53): the typical wait to the longest gap.
const START = 9 * 60, END = 15 * 60;
const every = (step: number, from = START, to = END) => Array.from({ length: Math.floor((to - from) / step) }, (_, i) => from + i * step);

describe('combinedReading on uneven trips (#2009)', () => {
  it('gives the range where the one range rule shows one', () => {
    // Two every-20 routes 8 min apart (waits of 8 and 12), one 11:08 trip missing: a 20-minute wait.
    const starts = [...every(20), ...every(20, START + 8)].filter(t => t !== 11 * 60 + 8);
    const r = pooledReadingInWindow(starts, START, END);
    expect(r.value).toBeNull();
    expect(r.worstWait).not.toBeNull();
    const low = Math.round(r.typical!);
    expect(headwayRangeShown(low, r.worstWait)).toBe(true);
    expect(combinedReading(starts, START, END).every).toBe(headwayEveryRange(low, r.worstWait));
  });

  it('keeps "waits up to" where the range rule shows none', () => {
    // Every 3 min with one 20-minute hole: 3 is under the range's 5-minute floor.
    const starts = every(3).filter(t => t < 11 * 60 || t >= 11 * 60 + 18);
    const r = pooledReadingInWindow(starts, START, END);
    expect(r.value).toBeNull();
    expect(headwayRangeShown(r.typical != null ? Math.round(r.typical) : null, r.worstWait)).toBe(false);
    expect(combinedReading(starts, START, END).every).toBe(`uneven: waits up to ${headwayAmount(r.worstWait)}`);
  });

  it('leaves even trips as one number', () => {
    expect(combinedReading(every(10), START, END).every).toBe(headwayEvery(10));
  });
});
