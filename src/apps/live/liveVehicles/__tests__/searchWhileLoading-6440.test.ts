import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { anyFeedUnanswered, feedAnswered } from '../useLiveFeedStatus';

// CIV-6440: Live's list read "No routes match your search." while an agency in view was still waiting for its first poll,
// so its routes weren't in the list yet. Until every agency in view has answered, the list shows the shared loading state.
describe('Live search waits for every agency in view (CIV-6440)', () => {
  const vehicles = { ttc: [], yrt: [{ id: 'v1' }] } as never;
  const errors = { miway: 'timeout' } as never;
  // Every poll above has ended; drt's hasn't started.
  const loading = { ttc: false, yrt: false, miway: false } as never;

  it('an agency has answered with vehicles (even none) or a failed poll, not before', () => {
    expect(feedAnswered('ttc', vehicles, errors)).toBe(true);
    expect(feedAnswered('yrt', vehicles, errors)).toBe(true);
    expect(feedAnswered('miway', vehicles, errors)).toBe(true);
    expect(feedAnswered('drt', vehicles, errors)).toBe(false);
  });

  it('the list is still loading while any agency in view has not answered', () => {
    expect(anyFeedUnanswered(['ttc', 'yrt', 'miway'], vehicles, errors, loading)).toBe(false);
    expect(anyFeedUnanswered(['ttc', 'drt'], vehicles, errors, loading)).toBe(true);
    expect(anyFeedUnanswered(['drt'], vehicles, errors, { drt: true } as never)).toBe(true);
    expect(anyFeedUnanswered([], vehicles, errors, loading)).toBe(false);
  });

  it('an agency the cloud reader does not record (404) counts as answered once its poll ends', () => {
    // A 404 poll sets no vehicles and no error; only its ended poll says it has answered.
    expect(feedAnswered('kingston', vehicles, errors)).toBe(false);
    expect(anyFeedUnanswered(['kingston'], vehicles, errors, { kingston: true } as never)).toBe(true);
    expect(anyFeedUnanswered(['kingston', 'ttc'], vehicles, errors, { kingston: false, ttc: false } as never)).toBe(false);
  });

  it('the list checks loading before it says no routes match', () => {
    const src = readFileSync(new URL('../../LiveVehicles.tsx', import.meta.url), 'utf8');
    expect(src).toContain('anyFeedUnanswered(visibleSlugs, vehiclesBySlug, errorBySlug, loadingBySlug)');
    const loading = src.indexOf("routesLoading ? (\n                <PanelEmpty kind=\"loading\">{loadingText('live vehicles')}</PanelEmpty>");
    expect(loading).toBeGreaterThan(-1);
    expect(loading).toBeLessThan(src.indexOf('<PanelEmpty>{LIVE_NO_ROUTE_MATCHES}</PanelEmpty>'));
  });
});
