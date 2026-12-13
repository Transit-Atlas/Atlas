import { describe, expect, it } from 'vitest';
import { slowestPartWords } from './atlasData/figures';

// CIV-4938 (#2342): TransLink 99 weekday AM peak gave waitMinutes 23 beside "every 3 min, with one 19 min gap" without
// saying the 23 is the Boundary Loop short turns' own figure.
const row = (headsign: string, amPeak: number | null) => ({ headsign, headwayByPeriod: { amPeak } }) as never;

describe('the slower figure names its part of the route (CIV-4938)', () => {
  it('names the one destination that runs at the graded figure', () => {
    expect(slowestPartWords([row('Boundary Loop', 23), row('Commercial-Broadway', 4), row('UBC Exchange', 5)], 'amPeak', 23)).toBe(' (the trips to Boundary Loop)');
  });
  it('names nothing when no destination, or more than one, has it', () => {
    expect(slowestPartWords([row('A', 4), row('B', 5)], 'amPeak', 23)).toBe('');
    expect(slowestPartWords([row('A', 23), row('B', 23)], 'amPeak', 23)).toBe('');
    expect(slowestPartWords([row('A', 23)], 'amPeak', null)).toBe('');
  });
});
