import { describe, expect, it } from 'vitest';
import { busiestDayTrips, livePeriodShown, livePeriodsShown, periodTripsByDay } from '../livePeriods';
import { DAYTIME_PERIOD_KEYS, LIVE_PERIOD_KEYS } from '../rules/periods';
import { MIN_SCHEDULE_DEPARTURES } from '../rules/frequency';
import { routeReliability } from '../liveReliability';
import type { LiveV3 } from '../liveDashboard';

// CIV-5478 (DECISIONS 2026-12, Atlas-Internal c5ec589): Live measures Late and Overnight, and a period shows only where
// there are at least MIN_SCHEDULE_DEPARTURES trips in it.
describe('Live periods (CIV-5478)', () => {
  it('measures all six periods, Overnight included', () => {
    expect(LIVE_PERIOD_KEYS).toContain('late');
    expect(LIVE_PERIOD_KEYS).toContain('overnight');
  });

  it('counts Overnight trips by service date (a 3 AM and a 5 AM start are Overnight)', () => {
    const trips = periodTripsByDay([
      { date: '2026-12-12', startHour: 3 }, { date: '2026-12-12', startHour: 5 }, { date: '2026-12-12', startHour: 4 },
      { date: '2026-12-12', startHour: 8 }, { date: '2026-12-12', startHour: 23 },
    ]);
    expect(trips.overnight).toEqual({ '2026-12-12': 3 });
    expect(trips.amPeak).toEqual({ '2026-12-12': 1 });
    expect(trips.late).toEqual({ '2026-12-12': 1 });
    expect(livePeriodShown(busiestDayTrips([trips]), 'overnight')).toBe(true);
  });

  it('hides a period with 2 trips, shows one with the minimum', () => {
    expect(MIN_SCHEDULE_DEPARTURES).toBeGreaterThan(2);
    const counts = busiestDayTrips([{ late: { '2026-12-12': 2 }, overnight: { '2026-12-12': MIN_SCHEDULE_DEPARTURES } }])!;
    expect(livePeriodShown(counts, 'late')).toBe(false);
    expect(livePeriodShown(counts, 'overnight')).toBe(true);
    expect(livePeriodsShown(counts)).toEqual(['overnight']);
  });

  it('adds routes date by date: two routes with 2 trips on different nights stay hidden', () => {
    const a = { overnight: { '2026-12-12': 2 } }, b = { overnight: { '2026-12-13': 2 } }, c = { overnight: { '2026-12-12': 1 } };
    expect(busiestDayTrips([a, b])!.overnight).toBe(2);
    expect(busiestDayTrips([a, b, c])!.overnight).toBe(3);
  });

  it('keeps the daytime four for a file from before the counts', () => {
    expect(busiestDayTrips([{ late: {} }, undefined])).toBeNull();
    expect(livePeriodsShown(null)).toEqual([...DAYTIME_PERIOD_KEYS]);
  });

  it('leaves a thin period out of route_reliability, and says so', () => {
    const v3 = { window: { days: 0, dates: [], requestedDays: 0, goodDates: [] }, directionLabels: {}, bands: {}, weekly: undefined, periodTrips: { amPeak: { '2026-12-12': 40 }, overnight: { '2026-12-12': 2 } } } as unknown as LiveV3;
    const r = routeReliability(v3);
    expect(r.fewTrips).toContain('overnight');
    expect(r.fewTrips).not.toContain('amPeak');
  });
});
