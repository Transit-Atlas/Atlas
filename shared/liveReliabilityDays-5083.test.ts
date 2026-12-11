import { describe, expect, it } from 'vitest';
import type { LiveV3, WeekMetrics } from './liveDashboard';
import { routeReliability } from './liveReliability';

// #1557 (CIV-5083): the 504's Sundays were left out of "this week" without a word, and the 501's trip time (a 12-stop
// stretch) read as the whole route. The answer now names the days left out and the stretch trip time is timed over.
const week = (dates: string[], healthyDates: string[]): WeekMetrics => ({
  days: healthyDates.length, dates, healthyDates, late: { share: 0.1, n: 300 }, tripTime: { n: 200, scheduledMin: 19, typicalMin: 19.7, overMin: 0.7 },
  extraWait: null, bunching: null, delivered: null,
} as unknown as WeekMetrics);
const stretch = (fromName: string, toName: string, fullRoute: boolean) => ({ fromStopId: 'a', toStopId: 'b', fromName, toName, stops: 12, routeStops: 93, fullRoute, mainPatternTrips: 500, trips: 3000 });
const v3 = (withStretch: boolean) => ({
  window: { days: 7, dates: ['2026-12-05', '2026-12-06', '2026-12-07'], requestedDays: 7, goodDates: ['2026-12-05', '2026-12-07'] },
  directionLabels: { 0: 'Westbound', 1: 'Eastbound' },
  weekly: { minHealthyDays: 2, health: [], comparable: true, thisWeek: week(['2026-12-05', '2026-12-06', '2026-12-07'], ['2026-12-05', '2026-12-07']), lastWeek: week(['2026-11-28'], ['2026-11-28']), bands: {} },
  bands: {},
  ...(withStretch ? { runningTime: { stretch: { 0: stretch('Queen St East at Kingston Rd', 'Richmond St West at York St', false) } } } : {}),
}) as unknown as LiveV3;

describe('route reliability names its left-out days and trip-time stretch (CIV-5083)', () => {
  it('lists the days a week leaves out, and nothing when every day counts', () => {
    const r = routeReliability(v3(true));
    expect(r.bands.all?.thisWeek).toMatchObject({ dates: ['2026-12-05', '2026-12-07'], leftOutDates: ['2026-12-06'] });
    expect(r.bands.all?.lastWeek && 'leftOutDates' in r.bands.all.lastWeek).toBe(false);
  });
  it('carries the stretch trip time is timed over, and nothing for an older file', () => {
    expect(routeReliability(v3(true)).tripTimeStretches?.['0']).toMatchObject({ fromName: 'Queen St East at Kingston Rd', stops: 12, fullRoute: false });
    expect(routeReliability(v3(false)).tripTimeStretches).toBeUndefined();
  });
});
