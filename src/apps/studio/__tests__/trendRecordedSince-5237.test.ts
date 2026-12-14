/**
 * CIV-5237 (Editorial, CIV-4304): TTC's non-followed routes were first recorded on Nov 24, 2026, so their week-by-week
 * trend is short. Under the table: "Recorded since {date}, so earlier weeks have no figures.", from the route's first day.
 */
import { describe, expect, it } from 'vitest';
import { trendRecordedSince } from '../StudioWeekTrend';
import { STUDIO_WEEK_EXTRA_TEXT as T } from '../../../../shared/liveWording';
import { LIVE_TREND_MAX_WEEKS } from '../../../../shared/rules/live';

const week = (from: string, to: string) => ({ dates: [from, to], healthyDates: [to], bands: {} });

describe('the Week by week note says when recording started (CIV-5237)', () => {
  it('names the first recorded day of a short trend, in Editorial\'s words', () => {
    const since = trendRecordedSince([week('2026-12-06', '2026-12-12'), week('2026-11-24', '2026-11-30')]);
    expect(since).toBe('2026-11-24');
    expect(T.recordedSince(since!)).toBe('Recorded since Nov 24, 2026, so earlier weeks have no figures.');
  });
  it('says nothing for a trend as long as Live keeps, or none', () => {
    const full = Array.from({ length: LIVE_TREND_MAX_WEEKS }, (_, i) => week(`2026-01-${String((i % 28) + 1).padStart(2, '0')}`, '2026-12-12'));
    expect(trendRecordedSince(full)).toBeNull();
    expect(trendRecordedSince(undefined)).toBeNull();
  });
});
