import { describe, expect, it } from 'vitest';
import { DAY_TYPES, dayTypeOfDate } from '../days';

// CIV-6178: the weekly Live report splits its weeks with dayTypeOfDate (v3-weeks weekPairForDay); a Saturday or
// Sunday read as a weekday would blend weekend lateness into the weekday figures.
describe('dayTypeOfDate (CIV-6178)', () => {
  it('keeps the map\'s three kinds of day', () => {
    expect(DAY_TYPES).toEqual(['Weekday', 'Saturday', 'Sunday']);
  });

  it('puts Monday to Friday under Weekday and Saturday and Sunday apart', () => {
    // 2026-12-14 is a Monday.
    const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
    expect(week.map(dayTypeOfDate)).toEqual(['Weekday', 'Weekday', 'Weekday', 'Weekday', 'Weekday', 'Saturday', 'Sunday']);
  });
});
