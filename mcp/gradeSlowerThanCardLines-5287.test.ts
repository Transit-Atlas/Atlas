/**
 * CIV-5287 (Atlas-Internal#1646): TTC 504 weekday AM peak was graded every 13 beside the card's "every 4" (westbound Shared stretch)
 * and "every 10, then every 4 from 7:17 AM" (eastbound), with no note. The grade comes from the 504C to Roncesvalles line; the
 * meaning now names it. Where the grade is on some direction's first line, nothing is added.
 */
import { describe, expect, it } from 'vitest';
import { gradeSlowerThanCardLines } from './atlasData/figures';

const ttc504am = [
  { direction: 'Eastbound', lines: [{ label: 'Shared stretch', value: 'every 10 min, then every 4 from 7:17 AM' }, { label: '504 · to Broadview', value: 'every 10 min' }] },
  { direction: 'Westbound', lines: [{ label: 'Shared stretch', value: 'every 4 min' }, { label: '504C · to Roncesvalles', value: 'every 13 min, then every 5 from 8 AM' }] },
];

describe('a grade slower than every direction\'s first card line names its line (CIV-5287)', () => {
  it('TTC 504 AM peak: every 13, from 504C to Roncesvalles', () => {
    const m = gradeSlowerThanCardLines(13, ttc504am);
    expect(m).toMatch(/^Atlas colours and filters this route by every 13 min/);
    expect(m).toContain('"504C · to Roncesvalles" (Westbound, "every 13 min, then every 5 from 8 AM")');
  });

  it('adds nothing where a direction\'s first line carries the grade (RTD 15 Late: westbound Shared stretch every 89)', () => {
    expect(gradeSlowerThanCardLines(89, [{ direction: 'Westbound', lines: [{ label: 'Shared stretch', value: 'every 89 min' }] }, { direction: 'Eastbound', lines: [{ label: 'Shared stretch', value: 'every 15 min until 12:43 AM, then every 30 min' }] }])).toBeNull();
  });

  it('adds nothing where no line holds the grade, or there is no wait', () => {
    expect(gradeSlowerThanCardLines(20, ttc504am)).toBeNull();
    expect(gradeSlowerThanCardLines(null, ttc504am)).toBeNull();
  });
});
