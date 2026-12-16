import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_POLLING_ROUTES, isLiveEligibleRoute, liveFollowsRoute } from '../../../shared/livePollingConfig';
import { liveCloudUrl } from '../../../shared/liveCloud';
import { useSegmentDelayStatus } from '../useSegmentDelay';

// CIV-3815 (#2116, Ryan 2026-12-02: "is there no live info available right now for this route the 7 bathurst"): the Live
// card's live range comes from the route's reading. Every route Live shows vehicles for must ask for it, or its rows fall
// back to "5 buses · schedule 10 min" with no live range while route_now has one. Since CIV-3146 Live shows every analysed
// TTC route, but the reading was asked only for the polled ones. CIV-6088: TTC follows every analysed route, so the
// non-polled samples include 7 (in the old hand list) and 86 (outside it).
const shown: [string, string][] = [
  ...LIVE_POLLING_ROUTES.filter(isLiveEligibleRoute).map(r => [r.slug, r.displayRouteShortName] as [string, string]),
  ['ttc', '7'],
  ['ttc', '86'],
];

describe('every route Live shows vehicles for asks for its live reading (CIV-3815)', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ noData: true }) }))); });
  afterEach(() => vi.unstubAllGlobals());

  it('covers TTC 7, the route Ryan found, and 86 outside the old hand list', () => {
    expect(shown).toContainEqual(['ttc', '7']);
    expect(liveFollowsRoute('ttc', '7')).toBe(true);
    expect(liveFollowsRoute('ttc', '86')).toBe(true);
  });

  it.each(shown)('%s %s', async (slug, route) => {
    renderHook(() => useSegmentDelayStatus(slug, route, true));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toContain(liveCloudUrl('segments', { agency: slug, route })));
  });
});
