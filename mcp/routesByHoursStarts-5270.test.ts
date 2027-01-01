import { describe, expect, it } from 'vitest';
import { startsAfterClock } from './atlasData/routesByHours';
import { MINUTES_PER_DAY } from '../shared/rules/periods';

// #1629 (CIV-5270): starts_after "05:00" listed TTC 301, 305, 304 and 316, whose first trips are after midnight.
describe('startsAfterClock (#1629)', () => {
  const night301 = MINUTES_PER_DAY + 55; // 12:55 AM (after midnight)
  it('a night route is not "starting after 5 AM"', () => {
    expect(startsAfterClock(night301, 5 * 60) > 5 * 60).toBe(false);
  });
  it('a night route still starts after 10 PM', () => {
    expect(startsAfterClock(night301, 22 * 60) > 22 * 60).toBe(true);
  });
  it('a day route reads as before', () => {
    expect(startsAfterClock(7 * 60, 5 * 60)).toBe(7 * 60);
  });
});
