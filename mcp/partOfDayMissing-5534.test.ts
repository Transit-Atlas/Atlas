import { describe, expect, it } from 'vitest';
import { partOfDayMissing } from './liveTools';

// CIV-5534 (Atlas-Internal#1719): route_bunching for TTC 510 and 310 with period "Late" returned byPartOfDay {} with no
// reason. A part of the day with no figure on the route says so and names the parts that have one.
describe('a missing part of the day says why (CIV-5534)', () => {
  const bands = { all: { x: 1 }, amPeak: { x: 1 }, midday: { x: 1 }, late: null };
  it('names the parts with figures when the one asked has none', () => {
    const n = partOfDayMissing('late', bands).partOfDayNote!;
    expect(n).toMatch(/^Atlas has no Late .* figure for this route/);
    expect(n).toMatch(/It has figures for: .*AM peak.*Midday/);
  });
  it('says nothing when the part asked has a figure, or none was asked', () => {
    expect(partOfDayMissing('midday', bands)).toEqual({});
    expect(partOfDayMissing(null, bands)).toEqual({});
    expect(partOfDayMissing('late', bands, ['late'])).toEqual({}); // CIV-5478's fewTrips note gives that reason
  });
});
