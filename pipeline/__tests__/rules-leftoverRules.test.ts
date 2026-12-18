import { describe, expect, it } from 'vitest';
import { NIGHT_SERVICE_CRITERIA } from '../nightServiceIndex';
import { NIGHT_ONLY_DAY_START_MIN } from '../stretchNight';
import { PREVIOUS_NIGHT_TAIL_LAST_DEPARTURE_BEFORE_MIN } from '../previousNightTail';
import { PERIOD_BANDS_ONLY } from '../../src/apps/live/components/sections/figures';
import { LIVE_DAY_HOURS } from '../../shared/sparklinePeriods';
import { TIME_LOSS_BANDS } from '../../shared/timeLossReport';
import { LIVE_BANDS } from '../../shared/rules/periods';

/**
 * CIV-1835: leftover hand-typed copies now read from shared/rules, each pinned to the literal it replaced so the swap is
 * proven to change nothing. The weekly Live report reads LIVE_BANDS itself (v3-core re-exports it as BANDS, and
 * TIME_LOSS_BANDS is the same list), so pinning LIVE_BANDS pins production. CIV-5478 added Late and Overnight.
 */
describe('leftover copies read from shared/rules (CIV-1835)', () => {
  it('keeps the Live bands', () => {
    const six = ['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'];
    expect(TIME_LOSS_BANDS).toEqual(['all', ...six]);
    expect(LIVE_BANDS).toEqual(['all', ...six]);
    expect(PERIOD_BANDS_ONLY).toEqual([['amPeak', 'AM peak'], ['midday', 'Midday'], ['pmPeak', 'PM peak'], ['evening', 'Evening'], ['late', 'Late'], ['overnight', 'Overnight']]);
  });

  it('keeps the Live chart axis, 5 AM to 4 AM next day', () => {
    expect(LIVE_DAY_HOURS).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);
  });

  it('keeps the pipeline minutes', () => {
    expect(PREVIOUS_NIGHT_TAIL_LAST_DEPARTURE_BEFORE_MIN).toBe(360);
    expect(NIGHT_ONLY_DAY_START_MIN).toBe(540);
  });

  it('keeps the night service criteria text', () => {
    expect(NIGHT_SERVICE_CRITERIA).toBe('At least one departure every 30, 60 or 90 minutes, 2–5 AM local time, with no gap at the start or end of the core overnight window.');
  });
});
