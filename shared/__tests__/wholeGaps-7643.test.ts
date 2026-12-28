import { describe, expect, it } from 'vitest';
import { headwayPeriodShape, longGapAmount, periodShapeGap, withLongGaps, withOneGap } from '../headwayText';
import type { ShapeProperties } from '../cardTypes';
import { rowLongestWait } from '../rowLongestWait';
import { unevenServiceNotice } from '../noticeCopy/routeCardNotices';

// CIV-7643: Duke C1's weekday evening read "every 6 min, with one 17.2 min gap": its timetable has seconds, and the saved gap is 17.15.
describe('a long gap prints whole minutes, rounded up as every saved wait is', () => {
  it('beside a frequency, one gap or two', () => {
    expect(withOneGap('every 6 min', 17.15)).toBe('every 6 min, with one 18 min gap');
    expect(headwayPeriodShape({ every: 6, gap: 17.15 })).toBe('every 6 min, with one 18 min gap');
    expect(withLongGaps('every 6 min', [17.15, 14.3])).toBe('every 6 min, with gaps of 15 and 18 min');
    // Two that print the same number read as one kind of gap.
    expect(withLongGaps('every 6 min', [17.15, 17.9])).toBe('every 6 min, with two 18 min gaps');
  });
  it('in the slower part after a time', () => {
    expect(headwayPeriodShape({ every: 6, until: '9 PM', then: 15, thenGap: 37.4 })).toBe('every 6 min until 9 PM, then every 15 min, with one 38 min gap');
  });
  it('in the uneven gaps notice', () => {
    expect(unevenServiceNotice(17.15)).toBe('Gaps between trips can be up to 18 min.');
  });
  it('leaves whole gaps alone, and reads its own words back', () => {
    expect(withOneGap('every 30 min', 59)).toBe('every 30 min, with one 59 min gap');
    expect(periodShapeGap(withOneGap('every 6 min', 17.15))).toBe(18);
    expect(longGapAmount(40)).toBe('40 min');
  });
  it('never raises a whole number of minutes for a hair of float noise', () => {
    for (const gap of [17.0000001, 17 + 1e-12, 0.1 * 170, 16.9999999]) expect(longGapAmount(gap)).toBe('17 min');
    for (let gap = 1; gap <= 360; gap++) expect(longGapAmount((gap * 60 + 1e-7) / 60)).toBe(`${gap} min`);
    expect(longGapAmount(17.02)).toBe('18 min');
  });
  it('gives the MCP\'s longest wait the same number as the words beside it', () => {
    const row = { periodGapSpread: { evening: { low: 5.72, typical: 5.72, high: 17.15, buses: 40 } } } as unknown as ShapeProperties;
    expect(rowLongestWait(row, 'evening', { shownHeadway: 6, rowNoRegular: false })).toBe(18);
  });
});
