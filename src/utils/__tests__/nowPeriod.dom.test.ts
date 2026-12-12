import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { NOW_PERIOD, NOW_PERIOD_CHECK_MS, resolvePeriodSetting, useNowPeriod, type PeriodSetting } from '../nowPeriod';
import { HISTORY_VIEW_URL, MAP_URL, readUrlParam, urlParamUpdate } from '../../../shared/urlSchema';
import { NOW_PERIOD_HINT, NOW_PERIOD_LABEL, nowPeriodChipLabel } from '../../../shared/noticeCopy';
import { PERIOD_LABELS } from '../../../shared/rules/periods';

// CIV-4422 (Ryan, 2026-12-07: "default opens on now ... then in the url it says now as a property ... then if u change it
// then the url shared link reflects that").
describe('the Time pickers\' Now (CIV-4422)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('round-trips through the link: p=now, and a picked period', () => {
    expect(urlParamUpdate(MAP_URL.period, NOW_PERIOD)).toEqual({ p: 'now' });
    expect(readUrlParam('?p=now', MAP_URL.period)).toBe(NOW_PERIOD);
    for (const period of ['amPeak', 'midday', 'late'] as const) {
      expect(readUrlParam(`?${new URLSearchParams(urlParamUpdate(MAP_URL.period, period) as Record<string, string>)}`, MAP_URL.period)).toBe(period);
    }
  });

  it('an old link with no period, or p=all, opens on Now', () => {
    for (const link of ['', '?route=ttc::504', '?p=all']) expect(readUrlParam(link, MAP_URL.period) ?? NOW_PERIOD).toBe(NOW_PERIOD);
  });

  it('a shared link with a picked period opens on it, whatever the clock says', () => {
    const shared = readUrlParam('?route=ttc::504&p=pmPeak', MAP_URL.period)!;
    for (const at of ['2026-12-07T13:00:00Z', '2026-12-08T03:30:00Z', '2026-12-08T09:00:00Z']) {
      expect(resolvePeriodSetting(shared, 'America/Toronto', new Date(at))).toBe('pmPeak');
    }
  });

  it('History reads p=now as its Now, as the map does', () => {
    expect(readUrlParam('?p=now', HISTORY_VIEW_URL.period)).toBe(NOW_PERIOD);
    expect(readUrlParam('?p=midday', HISTORY_VIEW_URL.period)).toBe('midday');
  });

  it('Now moves to the next period when the clock crosses into it; a picked period stays put', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 14, 59, 50));
    const now = renderHook(({ setting }: { setting: PeriodSetting }) => useNowPeriod(setting), { initialProps: { setting: NOW_PERIOD as PeriodSetting } });
    const held = renderHook(() => useNowPeriod('midday'));
    expect(now.result.current).toBe('midday');
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); });
    expect(now.result.current).toBe('pmPeak');
    expect(held.result.current).toBe('midday');
    now.rerender({ setting: 'evening' });
    expect(now.result.current).toBe('evening');
  });

  it('after midnight and before 6 AM, Now is the previous service day\'s Late or Overnight', () => {
    // Toronto (UTC-5 in December): 12:30 AM is Late, 2:30 AM Overnight, 6:30 AM the new day's AM peak.
    expect(resolvePeriodSetting(NOW_PERIOD, 'America/Toronto', new Date('2026-12-08T05:30:00Z'))).toBe('late');
    expect(resolvePeriodSetting(NOW_PERIOD, 'America/Toronto', new Date('2026-12-08T07:30:00Z'))).toBe('overnight');
    expect(resolvePeriodSetting(NOW_PERIOD, 'America/Toronto', new Date('2026-12-08T11:30:00Z'))).toBe('amPeak');
    // And across midnight on the viewer's own clock.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 23, 59, 50));
    const { result } = renderHook(() => useNowPeriod(NOW_PERIOD));
    expect(result.current).toBe('late');
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); });
    expect(result.current).toBe('late');
  });

  it('uses Editorial\'s words', () => {
    expect(NOW_PERIOD_LABEL).toBe('Now');
    expect(NOW_PERIOD_HINT).toBe('Follows the clock and updates the map’s time of day on its own.');
    expect(nowPeriodChipLabel(PERIOD_LABELS.midday)).toBe('Now · Midday');
  });
});
