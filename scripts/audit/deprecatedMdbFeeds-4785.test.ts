/** CIV-4785: TART's configured mdb-94 was deprecated by MobilityDatabase (moved to mdb-3727) and nothing flagged it. */
import { describe, expect, it } from 'vitest';
import { deprecatedMdbFeeds, mdbFeedId } from './audit-feed-urls';

describe('deprecated MDB feeds (CIV-4785)', () => {
  it('reads the feed id from a stable latest.zip URL', () => {
    expect(mdbFeedId('https://files.mobilitydatabase.org/mdb-94/latest.zip')).toBe('mdb-94');
    expect(mdbFeedId('https://feed.actionfigure.ai/tahoe-area-regional-transit.zip')).toBeNull();
  });

  it('lists an agency on a deprecated feed with its redirect, and skips active ones', () => {
    const agencies = [
      { slug: 'tart', name: 'TART', feedUrl: 'https://files.mobilitydatabase.org/mdb-94/latest.zip' },
      { slug: 'placer', name: 'Placer', feedUrl: 'https://files.mobilitydatabase.org/mdb-3663/latest.zip' },
    ];
    const feeds = [
      { id: 'mdb-94', provider: 'TART', status: 'deprecated', redirects: [{ target_id: 'mdb-3727' }] },
      { id: 'mdb-3663', provider: 'Placer', status: 'active' },
    ];
    expect(deprecatedMdbFeeds(agencies, feeds)).toEqual([{ slug: 'tart', id: 'mdb-94', redirects: ['mdb-3727'] }]);
  });
});
