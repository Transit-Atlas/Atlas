/**
 * CIV-6210: a Live route card left open across a period boundary kept the period it opened on (its headway lines and period
 * label), while its "Right now" rows moved on: at 6 AM it could show AM-peak rows under a Late headway. The card now follows
 * the shared Now clock (useNowPeriod), as the rest of Live does, until a period is picked on the card.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { periodKeyForHour } from '../../../../../shared/config';
import { LIVE_AGENCY_TIMEZONES } from '../../../../../shared/livePollingConfig';
import { NOW_PERIOD_CHECK_MS } from '../../../../../shared/nowPeriod';
import { useLiveRouteCard } from '../useLiveRouteCard';

vi.mock('../useLiveRouteSchedule', () => ({ useLiveRouteSchedule: () => ({ scheduledRowsFor: () => [], noTripsAt: () => null }) }));

const SLUG = 'ttc';
/** The UTC instant that is hh:mm on 2026-12-15 in the agency's own zone. */
function agencyTime(hh: number, mm: number): Date {
  const guess = Date.UTC(2026, 11, 15, hh, mm);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: LIVE_AGENCY_TIMEZONES[SLUG], hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(guess));
  const h = Number(parts.find(p => p.type === 'hour')!.value), m = Number(parts.find(p => p.type === 'minute')!.value);
  return new Date(guess - ((h - hh) * 60 + (m - mm)) * 60_000);
}
const render = () => renderHook(() => useLiveRouteCard({ agencySlug: SLUG, routeShortName: '505' }, `${SLUG}::505`, () => undefined, []));
afterEach(() => vi.useRealTimers());

describe('a Live route card left open follows the period clock (CIV-6210)', () => {
  it('moves on to the next period when the clock crosses 6 AM', () => {
    expect(periodKeyForHour(5)).not.toBe(periodKeyForHour(6));
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(agencyTime(5, 59));
    const { result } = render();
    expect(result.current.cardPeriod).toBe(periodKeyForHour(5));
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS * 3); });
    expect(result.current.cardPeriod).toBe(periodKeyForHour(6));
  });

  it('keeps a period picked on the card as the clock moves', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(agencyTime(5, 59));
    const { result } = render();
    act(() => { result.current.setCardPeriod('midday'); });
    act(() => { vi.advanceTimersByTime(NOW_PERIOD_CHECK_MS * 3); });
    expect(result.current.cardPeriod).toBe('midday');
  });
});
