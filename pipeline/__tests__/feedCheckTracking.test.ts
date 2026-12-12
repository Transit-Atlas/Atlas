import { describe, expect, it } from 'vitest';
import { FEED_CHECK_TRACKING_START, recordFeedCheck } from '../feedCheckTracking.js';

describe('recordFeedCheck', () => {
  it('counts each completed inspection of the same expired feed', () => {
    const agency: Record<string, unknown> = {};
    recordFeedCheck(agency, { feedExpiry: '20250830', todayYmd: '20260622' });
    recordFeedCheck(agency, { feedExpiry: '20250830', todayYmd: '20260629' });

    expect(agency).toMatchObject({
      lastFeedCheckAt: '20260629',
      expiredFeedCheckCount: 2,
      expiredFeedCheckSince: FEED_CHECK_TRACKING_START,
      expiredFeedCheckExpiry: '20250830',
    });
  });

  it('starts a new counter when a new expired schedule appears', () => {
    const agency: Record<string, unknown> = {
      expiredFeedCheckCount: 4,
      expiredFeedCheckSince: FEED_CHECK_TRACKING_START,
      expiredFeedCheckExpiry: '20250830',
    };
    recordFeedCheck(agency, { feedExpiry: '20260830', todayYmd: '20260901' });

    expect(agency.expiredFeedCheckCount).toBe(1);
    expect(agency.expiredFeedCheckExpiry).toBe('20260830');
    expect(agency.expiredFeedCheckSince).toBe('20260901');
  });

  it('a schedule that expires after tracking began counts from its first expired check (CIV-5012, Mountain Metro)', () => {
    const agency: Record<string, unknown> = { expiredFeedCheckCount: 0, expiredFeedCheckSince: null, expiredFeedCheckExpiry: '20261024' };
    recordFeedCheck(agency, { feedExpiry: '20261024', todayYmd: '20261020' });
    recordFeedCheck(agency, { feedExpiry: '20261024', todayYmd: '20261027' });
    recordFeedCheck(agency, { feedExpiry: '20261024', todayYmd: '20261103' });
    expect(agency).toMatchObject({ expiredFeedCheckCount: 2, expiredFeedCheckSince: '20261027' });
  });

  it('no stored counter starts before its schedule ended (CIV-5012 guard)', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../../config/agencies/', import.meta.url);
    const bad = readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'order.json').flatMap(f => {
      const a = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Record<string, string | null | undefined>;
      const since = a.expiredFeedCheckSince, expiry = a.expiredFeedCheckExpiry;
      return since && expiry && since < expiry ? [f] : [];
    });
    expect(bad).toEqual([]);
  });

  it('clears the expired counter for a current feed', () => {
    const agency: Record<string, unknown> = {
      expiredFeedCheckCount: 4,
      expiredFeedCheckSince: FEED_CHECK_TRACKING_START,
      expiredFeedCheckExpiry: '20250830',
    };
    recordFeedCheck(agency, { feedExpiry: '20270901', todayYmd: '20260823' });

    expect(agency.expiredFeedCheckCount).toBe(0);
    expect(agency.expiredFeedCheckExpiry).toBe('20270901');
  });
});
