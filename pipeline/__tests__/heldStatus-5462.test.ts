/**
 * CIV-5462 (Strategy's CIV-5454 review): an agency whose newer feed the release gate refused said "current" even after its
 * kept timetable ended (MBTA, 12-13). Its status now says "held", or "held, expired" once the kept timetable has ended.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { heldRefreshStatus, markFeedHeld, type FeedMetaFields } from '../refreshMeta';

describe('held refresh statuses (CIV-5462)', () => {
  it('reads held from the refusal and expired from the kept timetable end', () => {
    expect(heldRefreshStatus({ refusedFeedSha256: null, lastFeedExpiry: '20261212' }, '20261213')).toBeNull();
    expect(heldRefreshStatus({ refusedFeedSha256: 'abc', lastFeedExpiry: '20261231' }, '20261213')).toBe('held');
    expect(heldRefreshStatus({ refusedFeedSha256: 'abc', lastFeedExpiry: '20261213' }, '20261213')).toBe('held');
    expect(heldRefreshStatus({ refusedFeedSha256: 'abc', lastFeedExpiry: '20261212' }, '20261213')).toBe('held, expired');
  });
  it('stamps the status on a refused agency and leaves others alone', () => {
    const held = { feedRefreshStatus: 'current', refusedFeedSha256: 'abc', lastFeedExpiry: '20261212' } as FeedMetaFields;
    markFeedHeld(held, '20261213');
    expect(held.feedRefreshStatus).toBe('held, expired');
    const fine = { feedRefreshStatus: 'current', refusedFeedSha256: null, lastFeedExpiry: '20261212' } as FeedMetaFields;
    markFeedHeld(fine, '20261213');
    expect(fine.feedRefreshStatus).toBe('current');
  });
  it('the release gate refusal in refresh stamps it right after recording the refused zips', () => {
    const src = readFileSync(join(process.cwd(), 'pipeline/refresh/refreshAgency.ts'), 'utf8');
    expect(src).toMatch(/agency\.refusedFeedSha256 = feedSetSha256\([^\n]*\n[^\n]*\n\s*markFeedHeld\(agency, expiryToday\);/);
  });
});
