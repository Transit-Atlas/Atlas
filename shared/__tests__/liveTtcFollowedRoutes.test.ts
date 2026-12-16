import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { LIVE_POLLING_ROUTES, liveFollowsRoute, livePublishedRoutes, liveRouteIdNames, liveShowsFollowedRoute } from '../livePollingConfig';
import { LIVE_ANALYSE_ALL_ROUTES } from '../rules/live';

/**
 * CIV-6088 (CIV-3146, Ryan: "1"): Live shows the vehicles of every route it analyses. Guard: an agency in
 * LIVE_ANALYSE_ALL_ROUTES (the TTC since CIV-5248) is followed on every route its timetable names, served from the
 * recorder's route file, and never from a hand list in livePollingConfig, so map and analysis cannot drift again.
 * Routes used here include ones outside the old hand list (86, 12); a route with no weekly figures is still followed.
 */
describe('Live follows every analysed TTC route (CIV-6088)', () => {
  const timetable = ['501', '7', '86', '12', '9999'];
  const routeFile = new Map(timetable.map(r => [`id-${r}`, { shortName: r }] as const));
  const polled = LIVE_POLLING_ROUTES.filter(r => r.slug === 'ttc').map(r => r.displayRouteShortName);

  it('is the analysis source: every analyse-all agency follows every timetable route', () => {
    expect(LIVE_ANALYSE_ALL_ROUTES).toContain('ttc');
    for (const slug of LIVE_ANALYSE_ALL_ROUTES) {
      expect(liveShowsFollowedRoute(slug, '86')).toBe(true);
      for (const r of timetable) expect(liveFollowsRoute(slug, r)).toBe(true);
    }
    expect(liveShowsFollowedRoute('ttc', '')).toBe(false);
    expect(liveShowsFollowedRoute('ttc', '../../etc/passwd')).toBe(false);
    // Not an analyse-all agency: only its polled routes are followed.
    expect(liveFollowsRoute('hamilton', '86')).toBe(false);
  });

  it('the routes the Worker answers for are every timetable route plus the polled routes', () => {
    const served = new Set([...liveRouteIdNames('ttc', routeFile).values()].map(r => r.shortName));
    expect(served).toEqual(new Set([...timetable, ...polled]));
  });

  it('a route outside the timetable is served none, though the name-only predicate follows the agency', () => {
    // liveFollowsRoute has no route file; the vehicles answer names only routes the file has, so 8888 serves no gap,
    // lateness or vehicle rows (those readers then answer no data / measured null).
    expect(liveRouteIdNames('ttc', routeFile).has('id-8888')).toBe(false);
    expect([...liveRouteIdNames('ttc', routeFile).values()].map(r => r.shortName)).not.toContain('8888');
  });

  it('without a route file only the polled routes are named (the archiver is unchanged)', () => {
    expect(new Set([...liveRouteIdNames('ttc').values()].map(r => r.shortName)).has('7')).toBe(false);
    expect(new Set([...liveRouteIdNames('ttc').values()].map(r => r.shortName)).has('503')).toBe(true);
  });

  it('the map no longer reads the old hand list', () => {
    const src = readFileSync(resolve(__dirname, '../livePollingConfig.ts'), 'utf8');
    expect(src).not.toMatch(/LIVE_TTC_FOLLOWED_ROUTES/);
    expect(src).toMatch(/LIVE_ANALYSE_ALL_ROUTES/);
  });
});

/** CIV-5246, CIV-6088: Live publishes a route file for every analysed TTC route, so the MCP answers for them. */
describe('Live publishes every analysed TTC route', () => {
  it('livePublishedRoutes is the polled routes; the summary adds every analysed route', () => {
    const polled = LIVE_POLLING_ROUTES.filter(r => r.slug === 'ttc').map(r => r.displayRouteShortName);
    expect(new Set(livePublishedRoutes('ttc'))).toEqual(new Set(polled));
  });

  it('live-publish.ts reads the shared lists, not its own copy', () => {
    const src = readFileSync(resolve(__dirname, '../../scripts/live/live-publish.ts'), 'utf8');
    expect(src).toMatch(/livePublishedRoutes\(agency\)/);
    expect(src).toMatch(/LIVE_ANALYSE_ALL_ROUTES/);
    expect(src).not.toMatch(/LIVE_POLLING_ROUTES/);
  });
});
