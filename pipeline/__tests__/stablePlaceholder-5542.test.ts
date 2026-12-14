/**
 * CIV-5542 (#1687): a feed with no real end is recorded as today + 2 years, so each run moved it a day and every metadata
 * pull request carried 40-odd agencies' moved placeholders. A stored placeholder now stays while it is over a year out.
 */
import { describe, expect, it } from 'vitest';
import { stablePlaceholderExpiry, stampReprocessedFeedExpiry, type FeedMetaFields } from '../refreshMeta';

describe('a no-end placeholder stays put (CIV-5542)', () => {
  it('keeps a stored placeholder over a year out, and moves it once under a year or when a real date comes', () => {
    expect(stablePlaceholderExpiry('20281204', '20281212', true, true, '20261212')).toBe('20281204');
    expect(stablePlaceholderExpiry('20271201', '20281212', true, true, '20261212')).toBe('20281212');
    expect(stablePlaceholderExpiry('20281204', '20270301', true, false, '20261212')).toBe('20270301');
    expect(stablePlaceholderExpiry('20270301', '20281212', false, true, '20261212')).toBe('20281212');
  });
  it('a reprocess a day later leaves a placeholder agency unchanged', () => {
    // A feed with a far-future calendar and no feed_info end is a placeholder (today + 2 years).
    const agency = { lastFeedExpiry: '20281204', noFeedEnd: true, lastPeekedExpiry: '20991231' } as FeedMetaFields;
    const changed = stampReprocessedFeedExpiry(agency, { feedExpiry: null, calendarExpiry: '20991231', todayYmd: '20261212' });
    expect(agency.lastFeedExpiry).toBe('20281204');
    expect(changed).toBe(false);
  });
});
