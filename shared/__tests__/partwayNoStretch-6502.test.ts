/**
 * CIV-6502: a route with no stretch data (Sudbury 4, Yakima 3, Las Cruces MVITT) reads CIV-5966's partway words from its rows'
 * own fields, so its list says "every 30 min until 6:11 PM" where it said "Irregular" though every row runs evenly until then.
 */
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { routePartwayEdge } from '../partwayEdge';

/** Sudbury 4 weekday PM peak (3 to 7 PM), as the release has it: every 30 until 6:11 PM one way and 5:52 PM the other. */
function row(directionId: number, coverage: number, last: number, edge?: { until: number; every: number }): ShapeProperties {
  return {
    routeId: '4', routeShortName: '4', directionId, day: 'Weekday', tier: 'infrequent',
    headwayByPeriod: { pmPeak: 30 }, periodCoverageHeadway: { pmPeak: coverage }, headwayByPeriodSustained: { pmPeak: true },
    departureSpan: { first: 461, last }, ...(edge ? { rowPeriodEdge: { pmPeak: edge } } : {}),
  } as unknown as ShapeProperties;
}

describe('CIV-6502: partway words for a route with no stretch data', () => {
  it('Sudbury 4: every 30 until the later of its two ends', () => {
    expect(routePartwayEdge([row(0, 49, 1091), row(1, 68, 1072, { until: 1072, every: 30 })], 'pmPeak')).toEqual({ until: 1091, every: 30 });
  });

  it('no words where another row of the route runs slower all along, in another tier', () => {
    const slow = { ...row(0, 75, 1130), headwayByPeriod: { pmPeak: 75 } } as unknown as ShapeProperties;
    expect(routePartwayEdge([slow, row(1, 68, 1072, { until: 1072, every: 30 })], 'pmPeak')).toBeUndefined();
  });

  it("a route with stretch data ignores a row that has none (Bangor 6113: a two-trip pattern doesn't set the words)", () => {
    const stretched = {
      ...row(1, 82, 1045), stretchRole: 'main', stretchPeriodEdge: { pmPeak: { until: 1045, every: 30, stretch: 'main' } },
      stretchMeta: { main: { stops: ['a', 'b', 'c'], period: { pmPeak: 82 }, span: { first: 398, last: 1045 } }, tails: [] },
      directionFilterHeadwayByPeriod: { pmPeak: 82 },
    } as unknown as ShapeProperties;
    const twoTrips = { ...row(0, 158, 1086), headwayByPeriod: { pmPeak: null } } as unknown as ShapeProperties;
    expect(routePartwayEdge([stretched, twoTrips], 'pmPeak')).toEqual(routePartwayEdge([stretched], 'pmPeak'));
    expect(routePartwayEdge([stretched], 'pmPeak')?.until).toBe(1045);
  });

  it('a route with stretch data reads only its stretches, as before', () => {
    const withTails = { ...row(1, 68, 1072, { until: 1072, every: 30 }), stretchMeta: { main: null, tails: [{ stops: ['a', 'b'] }] } } as unknown as ShapeProperties;
    expect(routePartwayEdge([withTails], 'pmPeak')).toBeUndefined();
  });
});
