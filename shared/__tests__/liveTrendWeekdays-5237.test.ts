import { describe, expect, it } from 'vitest';
import { trendWeekSplit, weekSplit } from '../routeMetrics';
import { mergeTrend, type LiveTrendWeek } from '../liveDashboard';
import { stopBunching } from '../bunching';
import { LIVE_PERIOD_KEYS, DAYTIME_PERIOD_KEYS } from '../rules/periods';
import { RELIABILITY_BANDS } from '../liveReliability';
import { LIVE_TREND_MAX_WEEKS } from '../rules/live';

// CIV-5237 (Ryan, "1"): the scheduled gap beside the recorded one, weekdays only, a week-by-week trend and Late.
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T12:00:00Z`) + i * 864e5).toISOString().slice(0, 10));
const healthy = (ds: string[]) => ds.map(date => ({ date, snapshots: 1000, healthy: true }));

describe('CIV-5237: Live trend, weekdays, scheduled gap and Late', () => {
  it('cuts the trend into the same weeks as this week and last, newest first, over every reached date', () => {
    const ds = days('2026-10-20', 53);
    const trend = trendWeekSplit(ds, healthy(ds));
    const w = weekSplit(ds, healthy(ds));
    expect(trend[0].dates).toEqual(w.thisWeek);
    expect(trend[1].dates).toEqual(w.lastWeek);
    expect(trend.flatMap(t => t.dates).sort()).toEqual(ds);
  });
  it('keeps published weeks, replaces a week this run reached again, newest first, capped', () => {
    const wk = (end: string, late: number): LiveTrendWeek => ({ dates: [end], healthyDates: [end], bands: { all: { late: { share: late, n: 100 }, bunching: null, extraWait: null, delivered: null } } });
    const merged = mergeTrend([wk('2026-11-30', 0.1), wk('2026-12-07', 0.2)], [wk('2026-12-07', 0.3), wk('2026-12-14', 0.4)])!;
    expect(merged.map(w => w.dates[0])).toEqual(['2026-12-14', '2026-12-07', '2026-11-30']);
    expect(merged[1].bands.all?.late?.share).toBe(0.3);
    const many = Array.from({ length: LIVE_TREND_MAX_WEEKS + 5 }, (_, i) => wk(days('2025-01-05', 7 * (i + 1)).at(-1)!, 0.1));
    expect(mergeTrend(many, [wk('2027-01-01', 0.1)])).toHaveLength(LIVE_TREND_MAX_WEEKS);
    expect(mergeTrend(undefined, undefined)).toBeUndefined();
  });
  it('gives the timetable\'s typical gap beside the recorded one', () => {
    const s = stopBunching('s', [{ actualGaps: [240, 300, 600], scheduledGaps: [300, 300, 360] }, { actualGaps: [], scheduledGaps: [900] }]);
    expect(s.medianGapSec).toBe(300);
    expect(s.scheduledMedianGapSec).toBe(300);
  });
  it('adds Late and Overnight to the periods the weekly figures and the MCP cover, after the daytime four (CIV-5478)', () => {
    expect(LIVE_PERIOD_KEYS).toEqual([...DAYTIME_PERIOD_KEYS, 'late', 'overnight']);
    expect(RELIABILITY_BANDS).toEqual(['all', ...LIVE_PERIOD_KEYS]);
  });
});
