import { describe, expect, it } from 'vitest';
import { routeReliability } from '../liveReliability';
import type { LiveV3, WeekMetrics } from '../liveDashboard';

// #1557 (CIV-5083): the MCP gave the 501 Queen a 19-minute scheduled trip, the average of every trip including short and
// partial ones, while the Live page shows each direction's main pattern (29 min that week).
const week = (all: number, main: number | undefined): WeekMetrics => ({
  days: 7, dates: ['2026-12-04'], healthyDates: ['2026-12-04'], late: null, extraWait: null, bunching: null, delivered: null,
  tripTime: { n: 2775, scheduledMin: all, typicalMin: all - 1, overMin: 0 },
  ...(main === undefined ? {} : { mainPatternTrip: { n: 1167, scheduledMin: main, typicalMin: main - 6, overMin: 0 } }),
});
const v3 = (main: number | undefined) => ({
  directionLabels: {}, window: { dates: ['2026-12-04'] }, bands: {},
  weekly: { thisWeek: week(20, main), lastWeek: week(20, main), comparable: true, minHealthyDays: 4,
    bands: { midday: { thisWeek: week(19, main && main + 1), lastWeek: week(19, main && main + 1) } } },
}) as unknown as LiveV3;

describe('route_reliability trip time is the main pattern\'s, as on the Live page (#1557)', () => {
  it('reads each direction\'s main pattern for the day and each part of it', () => {
    const r = routeReliability(v3(29));
    expect(r.bands.all?.thisWeek?.tripTime).toEqual({ scheduledMin: 29, typicalMin: 23, trips: 1167 });
    expect(r.bands.midday?.thisWeek?.tripTime?.scheduledMin).toBe(30);
  });
  it('keeps the every-trip figure for an older file with no main pattern', () => {
    expect(routeReliability(v3(undefined)).bands.all?.thisWeek?.tripTime?.scheduledMin).toBe(20);
  });
});
