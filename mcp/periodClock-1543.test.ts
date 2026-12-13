/**
 * Transit-Atlas/Atlas-Internal#1543 (CIV-5197): Kingston 2 at St. Lawrence College, thisRoute counted 31 trips while trip_time
 * counted 32: its 4:42 AM trip, which the stop card shows as Overnight ("1 trip from 4-5 AM"), fell before the day's first
 * period in the counts. Starts before 6 AM are read on the period clock (Overnight is 2-6 AM, 26-30 h) by both.
 */
import { describe, expect, it } from 'vitest';
import { allRoutesReading, onPeriodClock } from './tripData';
import { outsidePeriodsNote } from './tripTools';

describe('a start before 6 AM is Overnight in every count (#1543)', () => {
  it('reads on the period clock', () => {
    expect(onPeriodClock(282)).toBe(282 + 1440);
    expect(onPeriodClock(360)).toBe(360);
    expect(onPeriodClock(1500)).toBe(1500);
  });
  it("thisRoute counts it in Overnight, and trip_time doesn't call it outside the periods", () => {
    const r = allRoutesReading([{ towards: ['Bus Terminal'], starts: [282, 400, 430] } as never], true, true) as { stops: Array<{ periods: Record<string, { trips: number }> }> };
    expect(r.stops[0].periods['Overnight (2–6 AM)']?.trips).toBe(1);
    expect(outsidePeriodsNote([{ start: 282 }, { start: 400 }])).toEqual({});
  });
});
