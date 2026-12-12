import { describe, expect, it } from 'vitest';
import { stampWorstDirectionHeadways, type WorstDirectionFeature } from '../worstDirection';

// CIV-4408 (#2230), under the CIV-4247 rule Ryan OK'd 2026-12-07: "A branch counts in a period only if it runs steadily
// through it. Stray trips and bursts never set the value." SEPTA T5 weekday Overnight (Dec 6 data): both main stretches run
// with a 32-minute longest gap, but the Elmwood-Island branch, steady every 32, leaves a 139-minute hole in the window, and
// that hole set the whole route's coverage, so the map, lists and Atlas Studio read 139 / "Irregular".
const main = (gap: number, extra: Record<string, unknown> = {}) => ({ stops: 30, refStop: 'm', trips: 90, period: { overnight: gap }, maxGap: { overnight: gap }, ...extra });
const row = (directionId: number, headsign: string, overnight: number | null, coverage: number, stretch: ReturnType<typeof main>): WorstDirectionFeature => ({
  properties: {
    routeShortName: 'T5', day: 'Weekday', directionId, headsign, tier: 'frequent', headway: 12,
    headwayByPeriod: { overnight }, headwayByPeriodSustained: overnight == null ? {} : { overnight: true },
    periodCoverageHeadway: { overnight: coverage }, stretchMeta: { main: stretch, tails: [] },
  },
});
const t5 = (dir1Main = main(32)) => [
  row(0, '40th-Market', 32, 86, main(32)),
  row(0, '13th-Market', 30, 32, main(32)),
  row(1, 'Elmwood-Island', 32, 139, dir1Main),
  row(1, 'Eastwick', null, 32, dir1Main),
];
const coverage = (features: WorstDirectionFeature[]) => {
  stampWorstDirectionHeadways(features);
  return features[0].properties.worstDirectionPeriodCoverageHeadway?.overnight;
};

describe('coverage is read at the main stretch (CIV-4408)', () => {
  it('SEPTA T5 weekday Overnight: a branch\'s 139-minute hole no longer sets the route; the main stretches\' 32 does', () => {
    expect(coverage(t5())).toBe(32);
  });

  it('a main stretch with no steady figure in the period leaves today\'s reading (the branches\' worst coverage)', () => {
    expect(coverage(t5(main(32, { noRegular: ['overnight'] })))).toBe(139);
    expect(coverage(t5({ ...main(32), period: { overnight: null } } as never))).toBe(139);
  });

  it('a main stretch that itself leaves a hole still fails the route', () => {
    expect(coverage(t5(main(32, { maxGap: { overnight: 150 } })))).toBe(150);
  });
});
