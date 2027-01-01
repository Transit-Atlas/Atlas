import { describe, expect, it } from 'vitest';
import { rowHasNoOwnTrips, rowStopCounts } from '../ownDepartures';
import { departuresInPeriodClockHours, tripsInPeriod } from '../routeRuns';

const row = () => ({
  stopOrder: ['a', 'b', 'c', 'd', 'last'],
  stopOwnDepartures: { a: { amPeak: 4 }, b: { amPeak: 2, midday: 1 }, d: { amPeak: 9 }, last: { amPeak: 5 }, elsewhere: { midday: 7 } } as Record<string, { amPeak?: number; midday?: number; evening?: number }>,
  dropOffOnlyStops: ['d'],
});

describe("CIV-7748: a row's own trips at its stops are counted once and give what each question counted for itself", () => {
  it('counts the stops in its order, those people can board at before the last, and the most at any stop', () => {
    const c = rowStopCounts(row());
    expect(c.counted).toBe(4); // a, b, d, last: c has no count, elsewhere is not in its order
    expect(c.leaving).toBe(2); // a, b: d only lets people off, last is the last stop
    expect(c.at.amPeak).toEqual({ most: 9, mostInOrder: 9, leaves: { fewest: 2, most: 4 } });
    expect(c.at.midday).toEqual({ most: 7, mostInOrder: 1, leaves: { fewest: 0, most: 1 } }); // a stop with no figure for the period counts 0
  });

  it('keeps the counts with the row, for a copy of it too', () => {
    const d = row();
    expect(rowStopCounts({ ...d })).toBe(rowStopCounts(d));
  });

  it.each([
    ['another order', { stopOrder: ['a', 'last'] }, 1],
    ['stops where its trips only arrive', { arriveOnlyStops: ['a'] }, 1],
    ['no stop that only lets people off', { dropOffOnlyStops: undefined }, 3],
  ])('counts again for a copy with %s', (_what, other, leaving) => {
    const d = row();
    rowStopCounts(d);
    expect(rowStopCounts({ ...d, ...other }).leaving).toBe(leaving);
  });

  it('a row with no counts has none, and is not said to run nowhere', () => {
    expect(rowStopCounts({ stopOrder: ['a', 'b'] })).toMatchObject({ counted: 0, leaving: 0 });
    expect(rowHasNoOwnTrips({ stopOrder: ['a', 'b'] }, 'amPeak')).toBe(false);
    expect(rowHasNoOwnTrips(row(), 'evening')).toBe(true);
    expect(rowHasNoOwnTrips(row(), 'midday')).toBe(false);
  });
});

describe("CIV-7748: a row's trips in a part of the day are counted once", () => {
  it.each(['amPeak', 'midday', 'late', 'overnight', 'no such period'])('the same count as before in %s, asked once or twice', period => {
    const byHour = { 5: 4, 7: 3, 12: 2, 23: 1, 24: 2, 26: 1, 28: 2 };
    const before = departuresInPeriodClockHours([{ departuresByHour: byHour }], period);
    expect([tripsInPeriod(byHour, period), tripsInPeriod(byHour, period)]).toEqual([before, before]);
  });

  it('keeps each part of the day to itself when one list is asked about several, twice', () => {
    const byHour = { 7: 3, 12: 2, 26: 1 };
    const ask = () => ['midday', 'amPeak', 'overnight', 'midday'].map(period => tripsInPeriod(byHour, period));
    expect([ask(), ask()]).toEqual([[2, 3, 1, 2], [2, 3, 1, 2]]);
  });

  it('keeps each list to itself, and counts none for a row without one', () => {
    expect(tripsInPeriod({ 7: 3 }, 'amPeak')).toBe(3);
    expect(tripsInPeriod({ 7: 5 }, 'amPeak')).toBe(5);
    expect(tripsInPeriod(null, 'amPeak')).toBe(0);
  });
});
