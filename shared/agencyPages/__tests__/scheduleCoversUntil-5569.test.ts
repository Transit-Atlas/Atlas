import { describe, expect, it } from 'vitest';
import { scheduleCoversUntilText, NO_END_DATE_SHORT } from '../dates';

// CIV-5569: the cards' reports sent "Schedule covers until 2099-12-31" for Petaluma, whose feed gives no real end date.
describe('scheduleCoversUntilText (CIV-5569)', () => {
  const today = '20261214';
  it('a placeholder end past today + 2 years reads as no end date', () => {
    expect(scheduleCoversUntilText({ lastFeedExpiry: '20991231' }, today)).toBe(NO_END_DATE_SHORT);
  });
  it('the refresh flag reads as no end date whatever the stored cap', () => {
    expect(scheduleCoversUntilText({ lastFeedExpiry: '20281214', noFeedEnd: true }, today)).toBe(NO_END_DATE_SHORT);
  });
  it('a real end, and the earliest of several feeds, read as the date', () => {
    expect(scheduleCoversUntilText({ lastFeedExpiry: '20270301' }, today)).toBe('2027-03-01');
    expect(scheduleCoversUntilText({ lastFeedExpiry: '20991231', lastSupplementalFeeds: [{ feedExpiry: '20270115' }] } as never, today)).toBe('2027-01-15');
    expect(scheduleCoversUntilText({ lastFeedExpiry: null }, today)).toBe('unknown');
  });
});
