import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { liveCloudServes, liveCloudServesVehicles, RECORDER_SLUGS } from '../../../shared/liveAccess';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../../../shared/liveContract';
import { LIVE_POLLING_ROUTES } from '../../../shared/livePollingConfig';
import { agencyShows } from '../../../shared/agencyShows';
import { agencyNames } from '../../../shared/agencyName';
import { ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../../shared/artifactSchema';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../../shared/rules/paths';
import { LIVE_READ_ANALYSIS_ONLY, LIVE_READ_NOT_RECORDED } from '../../../shared/liveWording';

// CIV-2914 (manager's condition, CIV-1716): the public Live reader never serves an analysis-only agency, whatever its
// buckets hold: Kingston (the Studio demo) is on the recorder and has Live analysis files, and must still read as 404.
const env = { LIVE_ARCHIVE: { get: async () => { throw new Error('must not read'); } }, MCP_LIVE: { get: async () => { throw new Error('must not read'); } } } as never;

describe('atlas-live-read serves only agencies Live shows', () => {
  it('never serves Kingston, on any route', async () => {
    expect(liveCloudServes('kingston')).toBe(false);
    expect(liveCloudServesVehicles('kingston')).toBe(false);
    for (const path of ['/live/vehicles?agency=kingston', '/live/segments?agency=kingston&route=701', '/live/dashboard?agency=kingston&route=701', '/live/recent?agency=kingston&route=701', '/live/agency?agency=kingston', '/live/gaps?agency=kingston&route=701', '/live/stop?agency=kingston&stop=1']) {
      const res = await worker.fetch(new Request(`https://x.test${path}`), env);
      expect(res.status, path).toBe(404);
    }
  });
  // CIV-4089: the 404 says what is true: a recorder agency Live doesn't show is kept for analysis; any other has no recording.
  it('says an analysis-only agency is recorded for analysis, and any other has no recording', async () => {
    for (const agency of ['kingston', 'mbta']) {
      const res = await worker.fetch(new Request(`https://x.test/live/vehicles?agency=${agency}`), env);
      expect([agency, res.status, (await res.json() as { error: string }).error]).toEqual([agency, 404, LIVE_READ_ANALYSIS_ONLY]);
    }
    const none = await worker.fetch(new Request('https://x.test/live/vehicles?agency=not-an-agency'), env);
    expect((await none.json() as { error: string }).error).toBe(LIVE_READ_NOT_RECORDED);
  });
  it('serves the agencies Live shows', () => {
    expect(liveCloudServesVehicles('ttc')).toBe(true);
    expect(liveCloudServes('hamilton')).toBe(true);
  });
  // CIV-4076, CIV-4187: one list (the recorder's agencies whose `liveMap` setting is public). Guard: it serves exactly the
  // recorder agencies on Live's map, so a new recorder agency must either join Live or say "mac" or "nowhere" for liveMap.
  it('serves exactly the recorder agencies on Live\'s map', () => {
    const onLive = new Set(LIVE_POLLING_ROUTES.map(r => r.slug));
    for (const slug of RECORDER_SLUGS) {
      expect(liveCloudServes(slug), slug).toBe(onLive.has(slug) && agencyShows(slug, 'liveMap', 'public'));
      if (!agencyShows(slug, 'liveMap', 'public')) expect(onLive.has(slug), slug).toBe(false);
    }
    for (const slug of ['kingston', 'mbta', 'spokane']) expect(liveCloudServes(slug), slug).toBe(false);
  });
});

describe('the per-mode count (CIV-4421)', () => {
  it('passes the snapshot\'s per-mode split through with the count', async () => {
    const body = (key: string) => JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt: Number(key.split('/').at(-1)!.replace('.json', '')), sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, tripsOk: true, headways: {}, records: [], network: { onTrip: 1100, noTrip: 40, byMode: { '0': 150, '3': 900 } } });
    const env = { LIVE_ARCHIVE: { get: async (key: string) => (key.startsWith('live/ttc/') ? { arrayBuffer: async () => new TextEncoder().encode(body(key)).buffer } : null) }, MCP_LIVE: {} } as never;
    const res = await worker.fetch(new Request('https://x.test/live/network-count?agency=ttc'), env);
    expect(await res.json()).toMatchObject({ vehicles: 1100, byMode: { '0': 150, '3': 900 } });
  });
});

describe('the whole-network count (CIV-2939)', () => {
  const snap = (key: string) => {
    const capturedAt = Number(key.split('/').at(-1)!.replace('.json', ''));
    return JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt, sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, tripsOk: true, headways: {}, records: [], network: { onTrip: 1502, noTrip: 231 } });
  };
  const countEnv = { LIVE_ARCHIVE: { get: async (key: string) => (key.startsWith('live/ttc/') ? { arrayBuffer: async () => new TextEncoder().encode(snap(key)).buffer } : null) }, MCP_LIVE: {} } as never;
  it('serves the latest snapshot\'s count for an agency Live shows, in the same answer as before', async () => {
    const res = await worker.fetch(new Request('https://x.test/live/network-count?agency=ttc'), countEnv);
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, number | string>;
    expect(Object.keys(body).sort()).toEqual(['ageSec', 'agency', 'at', 'noTrip', 'vehicles']);
    expect(body).toMatchObject({ agency: 'ttc', vehicles: 1502, noTrip: 231 });
  });
  it('never serves Kingston or an agency the recorder does not record', async () => {
    for (const agency of ['kingston', 'stm', '']) {
      const res = await worker.fetch(new Request(`https://x.test/live/network-count?agency=${agency}`), env);
      expect(res.status, agency).toBe(404);
    }
  });
});

describe('the deploy parity check (CIV-3658)', () => {
  it('/health answers with the commit the deploy stamped, and null without one', async () => {
    const call = (env: object) => worker.fetch(new Request('https://x/health?check=1'), env as never);
    expect(await (await call({ BUILD_SHA: 'abc123' })).json()).toEqual({ ok: true, build: 'abc123' });
    expect(await (await call({})).json()).toEqual({ ok: true, build: null });
  });

  it("the daily deploy checks the address the app reads Live from", async () => {
    const { readFileSync } = await import('node:fs');
    const { LIVE_CLOUD_ORIGIN } = await import('../../../shared/liveCloud');
    const { DEPLOYED_ADDRESSES } = await import('../../../scripts/ops/deployed-commits');
    const workflow = readFileSync(new URL('../../../.github/workflows/vercel-daily-deploy.yml', import.meta.url), 'utf8');
    expect(DEPLOYED_ADDRESSES.find(a => a.name === 'atlas-live-read')?.origin).toBe(LIVE_CLOUD_ORIGIN);
    expect(workflow).toContain('scripts/ops/deployed-commits.ts');
    expect(workflow).toContain('--var "BUILD_SHA:$BUILD_SHA"');
  });
});

describe('agency names come from the bucket (CIV-7529)', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('names the agency when our public data address refuses the Worker, and never asks there', async () => {
    const outside = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('challenge', { status: 403 }));
    const mcp = releaseMcpPrefix('release-a');
    const files: Record<string, unknown> = {
      [RELEASE_POINTER_KEY]: { releaseId: 'release-a', pmtilesKey: 'a', overviewPmtilesKey: 'b', agencyPrefix: 'c', routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, tileRulesVersion: TILE_RULES_VERSION },
      [`${mcp}/manifest.json`]: { releaseId: 'release-a', builtAt: '2026-12-25T00:00:00Z', agencies: ['ttc'] },
      [`${mcp}/catalog.json`]: [{ slug: 'ttc', name: 'Toronto Transit Commission' }],
    };
    const ATLAS_DATA = { get: async (key: string) => (key in files ? { body: JSON.stringify(files[key]) } : null) };
    const none = { get: async () => null, list: async () => ({ objects: [] }) };
    const res = await worker.fetch(new Request('https://x.test/live/dashboard?agency=ttc&route=5_5'), { LIVE_ARCHIVE: none, MCP_LIVE: none, ATLAS_DATA } as never);
    const { name } = agencyNames('Toronto Transit Commission');
    expect(name).not.toBe('ttc');
    expect(await res.json()).toEqual({ status: 'unknown_route', reason: `Live has no analysis for ${name} route 5_5.` });
    expect(outside).not.toHaveBeenCalled();
  });
});
