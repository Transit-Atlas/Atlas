import { describe, expect, it } from 'vitest';
import { ownTripsInPeriod } from '../routeRuns';

describe("a row's own trips in a part of the day (CIV-6987)", () => {
  it("reads the row's own hours, not its stretch's, once the card reads the row at the map's stop", () => {
    expect(ownTripsInPeriod({ departuresByHour: { 9: 6, 10: 6 }, ownDeparturesByHour: { 9: 1, 10: 2 } }, 'midday')).toBe(3);
  });
  it('reads the published hours where the row was not moved, after midnight written either way', () => {
    expect(ownTripsInPeriod({ departuresByHour: { 1: 1, 23: 2, 25: 1, 28: 4 } }, 'late')).toBe(4);
  });
  it('is 0 where the data has no trips by hour, or for the whole day', () => {
    expect(ownTripsInPeriod({}, 'midday')).toBe(0);
    expect(ownTripsInPeriod({ departuresByHour: { 9: 1 } }, 'all')).toBe(0);
  });
});
