import { describe, expect, it } from 'vitest';
import { decideRefreshSkipUnchanged, stampFeedMeta, type FeedMetaFields } from '../refreshMeta';
import { processConfigKey } from '../agencyFeeds';

// CIV-5468: TTC 63's split-trip join (joinSplitTripRoutes, 2026-12-09) never reached the map, because the refresh skips an
// unchanged feed and a settings change didn't count. A change to the agency's processing settings now reprocesses it.
describe('a processing-settings change reprocesses an unchanged feed (CIV-5468)', () => {
  const same = { forceRefresh: false, hasSupplementals: false, feedExpired: false, peekedExpiry: '20261221', peekedVersion: 'v1', contentKey: 'c1', lastFeedContentKey: 'c1' };
  it('an unchanged feed with the same settings is skipped, as before', () => {
    expect(decideRefreshSkipUnchanged({ ...same, configKey: 'k1', lastConfigKey: 'k1' }).skip).toBe(true);
  });
  it('an unchanged feed whose settings changed is reprocessed', () => {
    expect(decideRefreshSkipUnchanged({ ...same, configKey: 'k2', lastConfigKey: 'k1' }).skip).toBe(false);
  });
  it('meta written before the key keeps the old rule (no mass reprocess)', () => {
    expect(decideRefreshSkipUnchanged({ ...same, configKey: 'k2', lastConfigKey: undefined }).skip).toBe(true);
  });
  it('the key follows the settings processing reads, not their order', () => {
    const base = { slug: 'ttc', name: 'TTC', feedUrl: 'x' } as Parameters<typeof processConfigKey>[0];
    const joined = { ...base, joinSplitTripRoutes: ['63', '47'] } as typeof base;
    expect(processConfigKey(base)).not.toBe(processConfigKey(joined));
    expect(processConfigKey(joined)).toBe(processConfigKey({ joinSplitTripRoutes: ['63', '47'], ...base } as typeof base));
  });
  it('processing records the key for the next refresh', () => {
    const meta: FeedMetaFields = {};
    stampFeedMeta(meta as never, { feedExpiry: '20261221', peekedExpiry: '20261221', todayYmd: '20261213', configKey: 'k9' } as never);
    expect(meta.lastProcessConfigKey).toBe('k9');
  });
});
