import { describe, expect, it } from 'vitest';
import { historyHeadlineWins, weekdayHeadlines } from '../historyHeadlinePick';
import { historyRouteKey } from '../historyRouteKey';

const NONE = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };

describe('historyHeadlineWins (CIV-1081)', () => {
  // Brampton 1, 2026-06-29 feed: the Downtown Terminal short-turn (27, no period value) beat Queen East (29).
  const shortTurn = { headway: 27, headwayByPeriod: NONE };
  const main = { headway: 29, headwayByPeriod: { ...NONE, amPeak: 25, midday: 29, pmPeak: 31 } };

  it('prefers a pattern with period values over a lower headline with none, in either order', () => {
    expect(historyHeadlineWins(main, shortTurn)).toBe(true);
    expect(historyHeadlineWins(shortTurn, main)).toBe(false);
  });

  it('keeps the smallest headway between two patterns that both have, or both lack, period values', () => {
    expect(historyHeadlineWins({ ...main, headway: 20 }, main)).toBe(true);
    expect(historyHeadlineWins({ ...main, headway: 29 }, main)).toBe(false);
    expect(historyHeadlineWins({ headway: 20, headwayByPeriod: NONE }, shortTurn)).toBe(true);
    expect(historyHeadlineWins({ headway: 20 }, shortTurn)).toBe(true);
  });

  it('takes the first pattern for a route', () => {
    expect(historyHeadlineWins(shortTurn, undefined)).toBe(true);
  });
});

// CIV-5600: the NFTA backfill's own loop, replaced by weekdayHeadlines keyed by historyRouteKey: Weekday direction 0 only,
// keyed by short name then route id, period values win, the long name carries over, null periods stay absent.
describe('weekdayHeadlines with historyRouteKey (the NFTA backfill pick)', () => {
  it('keeps the old pick', () => {
    const f = (properties: Record<string, unknown>) => ({ properties: { day: 'Weekday', directionId: 0, ...properties } });
    const out = weekdayHeadlines([
      f({ routeShortName: '1', headway: 27, tier: 't1', routeLongName: 'Main', headwayByPeriod: NONE }),
      f({ routeShortName: '1', headway: 29, tier: 't2', headwayByPeriod: { ...NONE, midday: 29 } }),
      f({ routeId: 'R9', headway: 15, tier: null, headwayByPeriod: null }),
      f({ routeShortName: '2', headway: null }),
      f({ routeShortName: '3', headway: 10, directionId: 1 }),
      f({ routeShortName: '4', headway: 10, day: 'Saturday' }),
    ], p => historyRouteKey(p, { longNameFallback: false }));
    expect(out).toEqual({
      '1': { headway: 29, tier: 't2', routeLongName: 'Main', headwayByPeriod: { ...NONE, midday: 29 } },
      R9: { headway: 15, tier: null, routeLongName: undefined, headwayByPeriod: undefined },
    });
  });
});
