import { describe, expect, it } from 'vitest';
import { nearNormalSpacingLateLine, type LiveV3, type WeekMetrics } from '../liveDashboard';
import { routeReliability } from '../liveReliability';
import { NEAR_NORMAL_SPACING_LATE } from '../rules/live';

// CIV-5991: spacing near normal yet many trips count as late (Spokane 1, San Francisco's J, TTC 941).
// The line leads with the gap a person at a stop found, then the late share; its second sentence (falling
// behind as the day goes on) shows only where the day's hours show lateness growing.
const counts = (share: number, n: number) => ({ n, early: 0, onTime: n, late: Math.round(share * n), earlyShare: 0, onTimeShare: 1 - share, lateShare: share, notLateShare: 1 - share });
const hours = (shares: number[]) => shares.map((lateShare, i) => ({ hour: 6 + i, ...counts(lateShare, 100) }));
const week = (o: Partial<WeekMetrics> = {}): WeekMetrics => ({
  days: 7, dates: ['2026-12-08'], healthyDates: ['2026-12-08'],
  late: { share: 0.62, n: 500 }, tripTime: null, extraWait: null,
  bunching: { share: 0.1, gaps: 400, typicalGapMin: 11, scheduledGapMin: 10 },
  delivered: null, ...o,
});
const v3With = (midday: WeekMetrics, byHour = hours([0.2, 0.3, 0.4, 0.5, 0.6, 0.7])) => ({
  window: { days: 7, dates: ['2026-12-08'], requestedDays: 7, goodDates: ['2026-12-08'] },
  directionLabels: { 0: 'Northbound' },
  weekly: {
    minHealthyDays: 4, health: [], comparable: true,
    thisWeek: week({ late: { share: 0.1, n: 500 } }), lastWeek: week(),
    bands: { midday: { thisWeek: week({ late: { share: 0.1, n: 500 } }), lastWeek: week() } },
    weekdays: { thisWeek: week({ late: { share: 0.1, n: 500 } }), lastWeek: week(), bands: { midday: { thisWeek: midday, lastWeek: week() } } },
  },
  adherence: { timepoints: { weekday: { overall: counts(0.5, 500), byHour, byDate: [], byDirection: {} } } },
  bands: {
    all: { stops: [], buildup: [], adherence: { timepoints: { all: { overall: counts(0.5, 500), byHour, byDate: [], byDirection: {} } } } },
    midday: { stops: [], buildup: [], adherence: { timepoints: {} } },
  },
} as unknown as LiveV3);

describe('near-normal spacing, high late share line (CIV-5991)', () => {
  it('reads the weekday figures and leads with the found gap, then the late share', () => {
    expect(nearNormalSpacingLateLine(v3With(week()), 'midday'))
      .toBe('On weekday middays trips came about every 11 min, against 10 scheduled. They fall behind the timetable as the day goes on, so most count as late.');
    expect(nearNormalSpacingLateLine(v3With(week({ late: { share: 0.41, n: 500 } })), 'midday')).toMatch(/so many count as late\.$/);
  });
  it('a day that recovers by evening still fell behind by midday (Spokane 1)', () => {
    expect(nearNormalSpacingLateLine(v3With(week(), hours([0, 0.2, 0.5, 0.6, 0.6, 0.6, 0.6, 0.5, 0.4, 0.3, 0.1, 0, 0])), 'midday')).toContain('fall behind');
  });
  it('keeps the late share but claims no falling behind where the hours before were as late, or unmeasured', () => {
    for (const byHour of [hours([0.5, 0.5, 0.5, 0.5]), hours([0.2, 0.3])]) {
      expect(nearNormalSpacingLateLine(v3With(week(), byHour), 'midday')).toBe('On weekday middays trips came about every 11 min, against 10 scheduled. Most still count as late.');
    }
  });
  it('passes at each limit and fails just past it, one case per limit', () => {
    const atLimits = week({
      late: { share: NEAR_NORMAL_SPACING_LATE.lateShareMin, n: NEAR_NORMAL_SPACING_LATE.minDepartures },
      bunching: { share: NEAR_NORMAL_SPACING_LATE.bunchedOrGappedShareMax, gaps: 400, typicalGapMin: 18.75, scheduledGapMin: NEAR_NORMAL_SPACING_LATE.scheduledGapMaxMin },
    });
    expect(nearNormalSpacingLateLine(v3With(atLimits), 'midday')).toContain('against 15 scheduled');
    const past = (o: Partial<WeekMetrics>) => nearNormalSpacingLateLine(v3With(week(o)), 'midday');
    expect(past({ bunching: { share: 0.1, gaps: 400, typicalGapMin: 11, scheduledGapMin: 15.1 } })).toBeNull();
    expect(past({ late: { share: 0.62, n: 39 } })).toBeNull();
    expect(past({ late: { share: 0.39, n: 500 } })).toBeNull();
    expect(past({ bunching: { share: 0.1, gaps: 400, typicalGapMin: 12.6, scheduledGapMin: 10 } })).toBeNull();
    expect(past({ bunching: { share: 0.16, gaps: 400, typicalGapMin: 11, scheduledGapMin: 10 } })).toBeNull();
    expect(past({ bunching: { share: 0.1, gaps: 400 } })).toBeNull();
  });
  it('gives route_reliability (the MCP) the same line from the same function', () => {
    const v3 = v3With(week());
    expect(routeReliability(v3).bands.midday?.nearNormalSpacingLate).toBe(nearNormalSpacingLateLine(v3, 'midday'));
    expect(routeReliability(v3).bands.all?.nearNormalSpacingLate).toBeUndefined();
  });
});
