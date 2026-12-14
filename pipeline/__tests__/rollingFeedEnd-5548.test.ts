import { describe, expect, it } from 'vitest';
import { calendarBlanketYearEnd } from '../feedFreshness';
import { isPlaceholderFeedEnd, isRollingFeedEnd, stampNoFeedEnd } from '../refreshMeta';

// CIV-5548 (Ryan, 2026-12-14, picked 1): Passio-hosted feeds publish a blanket-year calendar (Jan 1 to Dec 31 of next
// year) while feed_info's end rolls about a month ahead. Neither is a real end, so the agency reads as no end date.
// Dates as published on 2026-12-14 by NCSU Wolfline and UGA (both Passio): calendar 20250101-20271231, feed_info 20270112.
const today = '20261214';
const passio = { calendar: [{ start_date: '20251103' }, { start_date: '20250101' }], calendarOnlyEnd: '20271231', feedInfoEnd: '20270112' };

describe('rolling feed ends (CIV-5548)', () => {
  for (const agency of ['ncsu-wolfline', 'uga']) {
    it(`${agency}: a blanket-year calendar with an earlier feed_info end reads as no end date, of the rolling kind`, () => {
      const blanket = calendarBlanketYearEnd(passio.calendar, passio.calendarOnlyEnd);
      expect(blanket).toBe(true);
      expect(isRollingFeedEnd(passio.feedInfoEnd, passio.calendarOnlyEnd, blanket)).toBe(true);
      expect(isPlaceholderFeedEnd(passio.feedInfoEnd, passio.calendarOnlyEnd, today, passio.calendarOnlyEnd, blanket)).toBe(true);
      const a: Parameters<typeof stampNoFeedEnd>[0] = { lastFeedExpiry: '20271231' };
      expect(stampNoFeedEnd(a, true, a.lastFeedExpiry, '2026-12-14', true)).toBe(true);
      expect(a).toMatchObject({ noFeedEnd: true, noFeedEndRolling: true });
    });
  }

  it('a real end date stays one', () => {
    // A calendar ending Dec 31 with no January 1 start is a season, not a blanket year.
    expect(calendarBlanketYearEnd([{ start_date: '20260901' }], '20261231')).toBe(false);
    expect(isRollingFeedEnd('20261215', '20261231', false)).toBe(false);
    // feed_info at or after the calendar's end: the calendar's end is real.
    expect(isRollingFeedEnd('20271231', '20271231', true)).toBe(false);
    expect(isPlaceholderFeedEnd('20270301', '20270301', today, '20270301', false)).toBe(false);
  });

  it('a flag that stops applying clears the rolling kind with it', () => {
    const a: Parameters<typeof stampNoFeedEnd>[0] = { lastFeedExpiry: '20271231', noFeedEnd: true, noFeedEndRolling: true };
    expect(stampNoFeedEnd(a, false, a.lastFeedExpiry, '2026-12-14', false)).toBe(true);
    expect(a.noFeedEnd).toBeUndefined();
    expect(a.noFeedEndRolling).toBeUndefined();
  });
});
