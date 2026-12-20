// CIV-6205: Studio's Fleet page left open past midnight, or into the next part of the day, kept the count it opened with.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NOW_PERIOD_CHECK_MS } from '../../../../shared/nowPeriod';
import { useAgencyNow } from '../useAgencyNow';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const at = (iso: string) => { vi.setSystemTime(new Date(iso)); act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS); }); };

it('moves to the next part of the day, then to the weekend, with the page left open', () => {
  vi.setSystemTime(new Date('2026-12-18T19:30:00Z')); // Friday 2:30 PM in Toronto
  const { result } = renderHook(() => useAgencyNow('ttc', 'America/Toronto'));
  expect(result.current).toEqual({ day: 'Weekday', period: 'midday', serviceDate: '2026-12-18', hour: 14 });
  at('2026-12-18T21:00:00Z'); // 4 PM
  expect(result.current).toEqual({ day: 'Weekday', period: 'pmPeak', serviceDate: '2026-12-18', hour: 16 });
  at('2026-12-19T06:30:00Z'); // Saturday 1:30 AM, still Friday's service
  expect(result.current).toMatchObject({ day: 'Weekday', serviceDate: '2026-12-18' });
  at('2026-12-19T15:00:00Z'); // Saturday 10 AM
  expect(result.current).toEqual({ day: 'Saturday', period: 'midday', serviceDate: '2026-12-19', hour: 10 });
});
