import { describe, expect, it } from 'vitest';
import { givesNoEndDate } from '../feedAvailability';
import { validThrough } from '../../mcp/toolHelpers';

// CIV-5281 (Atlas-Internal#1640): Petaluma's feed_info end 2099-12-31 won over its calendar (#875) and was shown as real.
describe('a placeholder end date reads as no end date (CIV-5281)', () => {
  it('an end past today + 2 years is no real end, whether or not the refresh flagged it', () => {
    expect(givesNoEndDate({ end: '20991231' }, '20261213')).toBe(true);
    expect(givesNoEndDate({ end: '2099-12-31' }, '20261213')).toBe(true);
    expect(givesNoEndDate({ noFeedEnd: true, end: '20281204' }, '20261213')).toBe(true);
    expect(validThrough({ lastFeedExpiry: '20991231' }, '2026-12-13')).toMatch(/^no end date/);
  });
  it('real end dates, year-end ones included, stay dates', () => {
    expect(givesNoEndDate({ end: '20271231' }, '20261213')).toBe(false);
    expect(givesNoEndDate({ end: '20281213' }, '20261213')).toBe(false);
    expect(givesNoEndDate({ end: null }, '20261213')).toBe(false);
    expect(validThrough({ lastFeedExpiry: '20271231' }, '2026-12-13')).toBe('2027-12-31');
  });
});
