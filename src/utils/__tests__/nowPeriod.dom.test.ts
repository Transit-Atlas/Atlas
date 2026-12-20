import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getNowDayForTimezone, NOW_PERIOD, NOW_PERIOD_CHECK_MS, resolvePeriodSetting, useNowDay, useNowPeriod, type PeriodSetting } from '../nowPeriod';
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
    // An unrecognized zone reads the viewer's clock instead of failing.
    const at = new Date('2026-12-08T05:30:00Z');
    expect(resolvePeriodSetting(NOW_PERIOD, 'Mars/Olympus', at)).toBe(resolvePeriodSetting(NOW_PERIOD, undefined, at));
    // And across midnight on the viewer's own clock.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 23, 59, 50));
    const { result } = renderHook(() => useNowPeriod(NOW_PERIOD));
    expect(result.current).toBe('late');
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); });
    expect(result.current).toBe('late');
  });

  it('the Now day reads the agency clock, paired with the Now period', () => {
    // Monday 8 AM in Auckland (NZDT, UTC+13) is Sunday 2 PM in Toronto (EST, UTC-5): the pair there is
    // Sunday at Midday, never the viewer's Monday.
    const at = new Date('2026-01-04T19:00:00Z');
    expect(getNowDayForTimezone('Pacific/Auckland', at)).toBe('Weekday');
    expect(getNowDayForTimezone('America/Toronto', at)).toBe('Sunday');
    expect(resolvePeriodSetting(NOW_PERIOD, 'America/Toronto', at)).toBe('midday');
  });

  it('at 1 AM in Toronto the Now day is still the previous service day', () => {
    expect(getNowDayForTimezone('America/Toronto', new Date('2026-11-14T06:00:00Z'))).toBe('Weekday');
    expect(resolvePeriodSetting(NOW_PERIOD, 'America/Toronto', new Date('2026-11-14T06:00:00Z'))).toBe('late');
    expect(getNowDayForTimezone('America/Toronto', new Date('2026-11-15T10:59:00Z'))).toBe('Saturday');
    expect(getNowDayForTimezone('America/Toronto', new Date('2026-11-15T11:00:00Z'))).toBe('Sunday');
  });

  it('a followed Now day rolls at the 6 AM service-day change; an unfollowed one stays put', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-14T10:59:50Z')); // Saturday 5:59:50 AM in Toronto: still Friday's service
    const followed = renderHook(() => useNowDay(true, 'America/Toronto'));
    const held = renderHook(() => useNowDay(false, 'America/Toronto'));
    expect(followed.result.current).toBe('Weekday');
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); });
    expect(followed.result.current).toBe('Saturday');
    expect(held.result.current).toBe('Weekday');
  });

  it('a followed Now day re-reads at once when the zone changes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-04T19:00:00Z'));
    const { result, rerender } = renderHook(({ tz }: { tz: string }) => useNowDay(true, tz), { initialProps: { tz: 'Pacific/Auckland' } });
    expect(result.current).toBe('Weekday');
    rerender({ tz: 'America/Toronto' });
    expect(result.current).toBe('Sunday');
  });

  it('uses Editorial\'s words', () => {
    expect(NOW_PERIOD_LABEL).toBe('Now');
    expect(NOW_PERIOD_HINT).toBe('Follows the clock and updates the map’s time of day on its own.');
    expect(nowPeriodChipLabel(PERIOD_LABELS.midday)).toBe('Now · Midday');
  });
});
