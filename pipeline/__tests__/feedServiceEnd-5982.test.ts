import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { feedServiceEnd, isFeedExpired, isPlaceholderFeedEnd, recordedFeedExpiry } from '../refreshMeta';
import { feedDateRefusal } from '../archiveSelection';

// CIV-5982: the daily check and the rebuild read one end date from a zip; where feed_info and the calendars disagree,
// the service the calendars' trips run wins (accuracy first).
const today = '20261220';

describe('one feed end reading (CIV-5982)', () => {
  it('reads Carson Circuit (calendar to 2032 with trips, feed_info Nov 26) as no end date, on both paths', () => {
    const dates = { feedInfoEnd: '20261126', feedExpiry: '20320103', calendarOnlyEnd: '20320103' };
    const end = feedServiceEnd(dates, today);
    expect(end).toBe('20281220');
    expect(isFeedExpired(end, today)).toBe(false);
    expect(feedDateRefusal(end, '20261126', today)).toBeNull();
    expect(isPlaceholderFeedEnd(dates.feedInfoEnd, dates.feedExpiry, today, dates.calendarOnlyEnd)).toBe(true);
  });

  it('still ends a feed whose real calendar ended, whatever feed_info claims (#1039, MAX)', () => {
    const end = feedServiceEnd({ feedInfoEnd: '20350201', feedExpiry: '20350201', calendarOnlyEnd: '20250531' }, today);
    expect(end).toBe('20250531');
    expect(feedDateRefusal(end, null, today)).toMatch(/ended 20250531/);
  });

  it('keeps a coming feed_info end over a placeholder calendar (#875, CIV-3115)', () => {
    expect(feedServiceEnd({ feedInfoEnd: '20271231', feedExpiry: '20360501', calendarOnlyEnd: '20360501' }, today)).toBe('20271231');
  });

  it('keeps a real calendar end within the cap, and a real feed_info end over an earlier calendar', () => {
    expect(feedServiceEnd({ feedInfoEnd: '20260930', feedExpiry: '20261231', calendarOnlyEnd: '20261231' }, today)).toBe('20261231');
    expect(feedServiceEnd({ feedInfoEnd: '20270115', feedExpiry: '20270115', calendarOnlyEnd: '20261231' }, today)).toBe('20261231');
  });

  it('is the reading the refresh uses for its expired check (no raw latest date there)', () => {
    const src = readFileSync(join(__dirname, '../refresh/refreshAgency.ts'), 'utf8');
    expect(src).toMatch(/feedServiceEnd\(peekedDates, expiryToday\)/);
    expect(src).not.toMatch(/isFeedExpired\(peekedExpiry,/);
    expect(src).not.toMatch(/shouldSkipAllExpiredFeeds\(\s*\[peekedExpiry,/);
    expect(recordedFeedExpiry('20261126', '20320103', today, '20320103')).toBe(feedServiceEnd({ feedInfoEnd: '20261126', feedExpiry: '20320103', calendarOnlyEnd: '20320103' }, today));
  });
});
