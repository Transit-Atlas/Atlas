import { describe, expect, it } from 'vitest';
import { computePeriodHeadwayRanges } from '../headway/periods';
import { PERIOD_MINUTES } from '../../shared/config';
import { RANGE_HOLE_MIN_EXTRA_MINUTES, RANGE_HOLE_MIN_GAPS, RANGE_HOLE_MIN_RATIO } from '../../shared/rules/frequency';

// CIV-2976 F6 (the one-hole rule, shared/rules/frequency.ts) and CIV-3680 (at least
// RANGE_HOLE_MIN_GAPS gaps before a hole can be left out): pin what
// computePeriodHeadwayRanges publishes today, stamped as headwayRangeByPeriod at
// pipeline/featureDedupe.ts. Midday only, so the Overnight start-up rule (CIV-1764)
// stays out of these readings.
const { start, end } = PERIOD_MINUTES.midday;
const timesFromGaps = (gaps: readonly number[]): number[] => {
  const times = [start];
  for (const gap of gaps) times.push(times[times.length - 1] + gap);
  return times;
};
const rangeFor = (gaps: readonly number[]) => computePeriodHeadwayRanges(timesFromGaps(gaps)).midday;

describe('CIV-2976/CIV-3680: a period range and its one hole', () => {
  it('keeps the ordinary spread when there is no hole', () => {
    expect(rangeFor([30, 30, 35])).toEqual({ min: 30, max: 35 });
    expect(rangeFor([35, 30, 30])).toEqual({ min: 30, max: 35 });
  });

  it('leaves out one exceptional hole, wherever it falls in the period', () => {
    expect(rangeFor([30, 30, 35, 180])).toEqual({ min: 30, max: 35 });
    expect(rangeFor([180, 30, 30, 35])).toEqual({ min: 30, max: 35 });
  });

  it('leaves out only one hole: the next largest gap stays as the top end', () => {
    // Both long gaps fit inside midday (9 AM to 3 PM); the 180 is left out, the 100 stays though it is a hole beside 30.
    expect(rangeFor([30, 30, 100, 180])).toEqual({ min: 30, max: 100 });
  });

  it('a two-gap period keeps its largest gap, even when it looks like a hole', () => {
    // One gap short of RANGE_HOLE_MIN_GAPS, so no hole is left out (CIV-3680).
    expect([30, 180]).toHaveLength(RANGE_HOLE_MIN_GAPS - 1);
    expect(rangeFor([30, 180])).toEqual({ min: 30, max: 180 });
    // At RANGE_HOLE_MIN_GAPS gaps the same shape does leave the hole out.
    expect(rangeFor([30, 35, 180])).toEqual({ min: 30, max: 35 });
  });

  it('reads null under three departures in the period', () => {
    expect(rangeFor([])).toBeNull();
    expect(rangeFor([30])).toBeNull();
  });

  it('a largest gap one minute short of the extra-minutes bar stays', () => {
    const justShort = 5 + RANGE_HOLE_MIN_EXTRA_MINUTES - 1;
    expect(rangeFor([5, 5, justShort])).toEqual({ min: 5, max: justShort });
  });

  it('a largest gap just short of the ratio bar stays', () => {
    const justShort = Math.ceil(25 * RANGE_HOLE_MIN_RATIO) - 1;
    expect(rangeFor([25, 25, justShort])).toEqual({ min: 25, max: justShort });
  });

  it('a largest gap exactly at either bar is left out', () => {
    const exactlyExtra = 10 + RANGE_HOLE_MIN_EXTRA_MINUTES;
    expect(rangeFor([10, 10, exactlyExtra])).toEqual({ min: 10, max: 10 });
    const exactlyRatio = 25 * RANGE_HOLE_MIN_RATIO;
    expect(rangeFor([20, 25, exactlyRatio])).toEqual({ min: 20, max: 25 });
  });

  it('a departure exactly at the period end counts in that period', () => {
    const toEnd = end - start - (30 + 30 + 35 + 180);
    expect(rangeFor([30, 30, 35, 180, toEnd])).toEqual({ min: 30, max: toEnd });
  });
});
