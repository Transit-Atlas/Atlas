/**
 * CIV-4212 (Ryan picked 1 on CIV-4067, "Mac only"): Spokane's Live analysis and route_now answer on the Mac only. The Mac's
 * readers (local API, local dev MCP) read "mac"; everything public (the site, the Workers, the hosted MCP) refuses Spokane.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const config = JSON.parse(readFileSync(new URL('../../config/agencies/spokane.json', import.meta.url), 'utf8')) as { timezone: string };

/** The shared lists as a process running in `where` builds them (they are built at import). */
async function asRunning(where: 'public' | 'mac') {
  vi.resetModules();
  const shows = await import('../agencyShows');
  shows.setShowsWhere(where);
  return {
    polling: await import('../livePollingConfig'),
    feeds: await import('../liveAccess'),
    coverage: await import('../liveAccess'),
    cloud: await import('../liveAccess'),
  };
}

afterEach(() => { vi.resetModules(); });

describe('Spokane Live on the Mac only (CIV-4212)', () => {
  it("Live's time zone for Spokane is its config's", async () => {
    const { polling } = await asRunning('public');
    expect(polling.LIVE_AGENCY_TIMEZONES.spokane).toBe(config.timezone);
  });

  it('on the Mac: listed for analysis, its routes followed, built in the cloud for the Mac', async () => {
    const { polling, feeds, coverage } = await asRunning('mac');
    expect(coverage.LIVE_ARCHIVE_SLUGS).toContain('spokane');
    expect(feeds.RECORDING_SLUGS).toContain('spokane');
    expect(polling.liveFollowsRoute('spokane', '25')).toBe(true);
    expect(feeds.MAC_ONLY_ANALYSIS_SLUGS).toEqual(['spokane']);
  });

  it('in public (the site, the Workers, the hosted MCP, GitHub Actions): refused everywhere but the private build list', async () => {
    const { polling, feeds, coverage, cloud } = await asRunning('public');
    expect(coverage.LIVE_ARCHIVE_SLUGS).not.toContain('spokane');
    expect(feeds.RECORDING_SLUGS).not.toContain('spokane');
    expect(polling.liveFollowsRoute('spokane', '25')).toBe(false);
    expect(cloud.liveCloudServes('spokane')).toBe(false);
    // The cloud build (public process) still builds it, into the private bucket only.
    expect(feeds.MAC_ONLY_ANALYSIS_SLUGS).toEqual(['spokane']);
  });

  it('another recorder-only agency with a route filter follows only its Live routes (DRT, CIV-5308)', async () => {
    const { polling } = await asRunning('mac');
    expect(polling.liveFollowsRoute('drt', '900')).toBe(true);
    expect(polling.liveFollowsRoute('drt', '920')).toBe(false);
  });
});

describe('the Live pointer names Spokane files only where its analysis shows (CIV-4212)', () => {
  const pointer = { agencies: { spokane: { run: 'r1', files: ['spokane-25-speed.json'] }, ttc: { run: 'r1', files: ['ttc-504-speed.json'] } } };
  for (const [where, names] of [['public', ['ttc-504-speed.json']], ['mac', ['spokane-25-speed.json', 'ttc-504-speed.json']]] as const) {
    it(`as ${where}`, async () => {
      vi.resetModules();
      (await import('../agencyShows')).setShowsWhere(where);
      const { pointerFiles } = await import('../../local-api/liveFiles');
      expect([...pointerFiles(pointer as never).keys()].sort()).toEqual(names);
    });
  }
});

describe("route_now's vehicles for an agency the cloud reader refuses (CIV-4212)", () => {
  it('the hosted path (no local reader) asks the cloud reader, which refuses Spokane', async () => {
    vi.resetModules();
    const data = await import('../../mcp/liveStopData');
    const fetched: string[] = [];
    data.useLiveStopFetch(async url => { fetched.push(url); return new Response('{}', { status: 404 }); });
    expect(await data.readLiveVehicles('spokane')).toBeNull();
    expect(fetched).toHaveLength(1);
  });

  it("the Mac's reader answers for Spokane; an agency the cloud serves still reads the cloud", async () => {
    vi.resetModules();
    const data = await import('../../mcp/liveStopData');
    const fetched: string[] = [];
    data.useLiveStopFetch(async url => { fetched.push(url); return new Response(JSON.stringify({ vehicles: [{ id: 'cloud' }] }), { status: 200 }); });
    data.useLocalVehicles(async slug => [{ id: `local-${slug}` }]);
    expect(await data.readLiveVehicles('spokane')).toEqual([{ id: 'local-spokane' }]);
    expect(await data.readLiveVehicles('yrt')).toEqual([{ id: 'cloud' }]);
    expect(fetched).toHaveLength(1);
    data.useLocalVehicles(null);
  });
});

// CIV-4559 (#2301): Spokane's Live and Studio stay out of every public tool, so a public reader that starts reading a place
// later can't show them by default. CIV-5877 (Ryan, 2026-12-15: "The MCP is ok for scheduled data just not live"; Atlas-
// Internal DECISIONS 2026-12-15): its schedule answers are on the hosted MCP; everything from Live recordings stays Mac-only.
describe('Spokane: schedules on every MCP, Live and Studio Mac-only (CIV-4559, CIV-5877)', () => {
  it('shows Live analysis, the Live map and Studio on the Mac, and nowhere public', async () => {
    vi.resetModules();
    const { agencyShows } = await import('../agencyShows');
    for (const place of ['liveAnalysis', 'liveMap', 'studio'] as const) {
      expect(agencyShows('spokane', place, 'public'), place).toBe(false);
      expect(agencyShows('spokane', place, 'preview'), place).toBe(false);
      expect(agencyShows('spokane', place, 'mac'), place).toBe(true);
    }
  });
  it('answers its schedules on the hosted MCP and on the Mac', async () => {
    vi.resetModules();
    const { agencyShows } = await import('../agencyShows');
    expect(agencyShows('spokane', 'mcp', 'public')).toBe(true);
    expect(agencyShows('spokane', 'mcp', 'mac')).toBe(true);
  });
});
