import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCEPTED_RELEASE_VERSIONS, ROUTE_ARTIFACT_SCHEMA_VERSION, TILE_RULES_VERSION } from '../../shared/artifactSchema';
import { R2_PUBLIC_URL } from '../../shared/config';
import { MCP_PILOT_ORIGIN } from '../../shared/mcpTesters';
import { MCP_WORKERS_DEV_ORIGIN } from '../../shared/rules/paths';

// CIV-43: publish-data-release.ts is a top-level script, so these tests run it for real
// (dynamic import) against an in-memory bucket behind a fake fetch. Nothing touches R2:
// r2Put is a spy, and every refusal must leave it uncalled.

const r2Put = vi.hoisted(() => vi.fn(async () => undefined));
const spawnSync = vi.hoisted(() => vi.fn(() => ({ status: 0 })));
const pmtilesNames = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../loadEnv.js', () => ({}));
// Storage itself, over the same made-up bucket as the public address. r2Get and r2DeleteKeys are spies, so a test can refuse one.
const r2Get = vi.hoisted(() => vi.fn<(key: string) => Promise<string | null>>());
const r2DeleteKeys = vi.hoisted(() => vi.fn<(keys: string[]) => Promise<number>>());
vi.mock('../r2.js', () => ({
  r2Put, r2Get, r2DeleteKeys,
  r2ListObjects: async (at: string) => [...bucket.keys()].filter(k => k.startsWith(at)).map(key => ({ key, size: 1, lastModified: new Date(0) })),
  r2ListOneLevel: async (at: string) => {
    const under = [...bucket.keys()].filter(k => k.startsWith(at)).map(k => k.slice(at.length));
    return { folders: [...new Set(under.filter(k => k.includes('/')).map(k => k.split('/')[0]))], objects: under.filter(k => !k.includes('/')).map(key => ({ key: at + key, size: 1, lastModified: new Date(0) })) };
  },
}));
vi.mock('pmtiles', () => ({
  PMTiles: class {
    constructor(private url: string) {}
    async getMetadata() { return { name: pmtilesNames.get(this.url.split('?')[0].replace(/^.*\/(atlas\/)/, '$1')) }; }
  },
}));
vi.mock('child_process', async importOriginal => ({ ...(await importOriginal<typeof import('child_process')>()), spawnSync }));

const base = R2_PUBLIC_URL.replace(/\/$/, '');
const RELEASE = 'release-new1';
const prefix = `atlas/releases/${RELEASE}`;
const manifest = {
  releaseId: RELEASE,
  generatedAt: '2026-10-14T12:00:00.000Z',
  routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION,
  tileRulesVersion: TILE_RULES_VERSION,
  pmtilesKey: `${prefix}/atlas.pmtiles`,
  overviewPmtilesKey: `${prefix}/atlas-overview.pmtiles`,
  agencyPrefix: `${prefix}/agencies`,
};
const agency = (slug: string) => ({ slug, lastFeedExpiry: '20991231', lastRefreshedAt: '2026-10-13' });
const routeFile = (stamp: string, routeId = 'r1') => JSON.stringify({
  atlasReleaseId: stamp,
  type: 'FeatureCollection',
  features: [{
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.3, 43.7]] },
    properties: { routeId, routeShortName: routeId, routeType: 3, day: 'Weekday', directionId: 0, headway: 15, tier: '15' },
  }],
});

/** A release's search index that names no file. */
const NO_SEARCH = JSON.stringify({ v: 1, pages: {}, routes: {} });

let dir: string;
let cwd: string;
let bucket: Map<string, string>;
let writtenManifest: string;
/** The hosted MCP's /health answer (CIV-3988); null answers 503. */
let mcpHealth: unknown;

function stockBucket(overrides: { stamp?: string; skip?: string[]; agencySnapshot?: (slug: string) => string } = {}) {
  bucket = new Map();
  bucket.set(`${prefix}/manifest.json`, JSON.stringify(manifest));
  bucket.set(`${prefix}/search/index.json`, NO_SEARCH);
  bucket.set(`${prefix}/mcp/manifest.json`, JSON.stringify({ releaseId: RELEASE, agencies: ['alpha', 'beta'] }));
  for (const slug of ['alpha', 'beta']) {
    if (overrides.skip?.includes(slug)) continue;
    bucket.set(`${manifest.agencyPrefix}/${slug}.json`, overrides.agencySnapshot?.(slug) ?? routeFile(overrides.stamp ?? RELEASE, `${slug}-1`));
    // CIV-5881: every public agency's stretch lines are in the release too.
    bucket.set(`${manifest.agencyPrefix}/${slug}-stretches.json`, JSON.stringify({ atlasReleaseId: overrides.stamp ?? RELEASE, type: 'FeatureCollection', features: [] }));
  }
  pmtilesNames.set(manifest.pmtilesKey, RELEASE);
  pmtilesNames.set(manifest.overviewPmtilesKey, RELEASE);
}

async function runScript(argv: string[] = []): Promise<void> {
  process.argv = ['node', 'publish-data-release.ts', ...argv];
  vi.resetModules();
  await import('../publish-data-release');
}

beforeEach(() => {
  cwd = process.cwd();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-release-'));
  fs.mkdirSync(path.join(dir, 'public/data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'public/data/index.json'), JSON.stringify({ agencies: [agency('alpha'), agency('beta')] }));
  writtenManifest = path.join(dir, 'tmp/atlas-release-manifest.json');
  fs.writeFileSync(writtenManifest, JSON.stringify(manifest));
  process.chdir(dir);
  r2Put.mockClear();
  r2Get.mockReset().mockImplementation(async key => bucket.get(key) ?? null);
  r2DeleteKeys.mockReset().mockImplementation(async keys => { for (const k of keys) bucket.delete(k); return keys.length; });
  spawnSync.mockClear();
  pmtilesNames.clear();
  stockBucket();
  mcpHealth = { ok: true, build: 'abc1234', accepts: ACCEPTED_RELEASE_VERSIONS };
  vi.stubEnv('ATLAS_MCP_HEALTH_RETRY_MS', '0');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: { method?: string }) => {
    if (String(input).startsWith(`${MCP_PILOT_ORIGIN}/health`) || String(input).startsWith(`${MCP_WORKERS_DEV_ORIGIN}/health`)) return mcpHealth === null ? new Response(null, { status: 503 }) : new Response(JSON.stringify(mcpHealth), { status: 200 });
    const key = String(input).replace(`${base}/`, '').split('?')[0];
    const body = bucket.get(key);
    if (body === undefined) return new Response(null, { status: 404 });
    return new Response(init?.method === 'HEAD' ? null : body, { status: 200 });
  }));
});

afterEach(() => {
  process.chdir(cwd);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

const putKeys = () => r2Put.mock.calls.map(call => (call as unknown as [string])[0]);

describe('publish-data-release', () => {
  it('publishes a consistent release: pointer, data version, history, then removes the manifest', async () => {
    await runScript();

    expect(putKeys()).toEqual(['atlas/release.json', 'atlas/data-version.json', 'atlas/release-history.json']);
    const pointer = JSON.parse((r2Put.mock.calls[0] as unknown as [string, string])[1]);
    expect(pointer.releaseId).toBe(RELEASE);
    const history = JSON.parse((r2Put.mock.calls[2] as unknown as [string, string])[1]);
    expect(history).toEqual([{ releaseId: RELEASE, generatedAt: manifest.generatedAt }]);
    expect(fs.existsSync(writtenManifest)).toBe(false);
    expect(spawnSync).toHaveBeenCalledTimes(1);
  });

  // CIV-7851: the public address answers 429 after the burst of file checks; the read of the live release's file comes right after it.
  const refuseLiveRelease = (times: number) => {
    const real = globalThis.fetch as unknown as (input: string, init?: object) => Promise<Response>;
    let asked = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: object) =>
      String(input).includes('/atlas/release.json?') && asked++ < times ? new Response(null, { status: 429 }) : real(input, init)));
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { queueMicrotask(fn); return 0; }) as unknown as typeof setTimeout);
  };
  it('publishes when the live release is read after a 429', async () => {
    refuseLiveRelease(1);
    await runScript();
    expect(putKeys()[0]).toBe('atlas/release.json');
  });
  it('publishes nothing when every try at the live release is refused', async () => {
    refuseLiveRelease(Infinity);
    await expect(runScript()).rejects.toThrow(/Could not read .*\/atlas\/release\.json.* after 5 attempts: HTTP 429/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  // CIV-7370: codeVersion names the code that put the release together; the count says which code built each agency's file.
  it('counts the agencies by the code that built each file, and leaves codeVersion alone', async () => {
    const [older, together] = ['a'.repeat(40), 'b'.repeat(40)];
    const files: Record<string, string | null> = { alpha: older, beta: null, gamma: together, delta: together };
    // Service carried over from another week is written ahead of the stamp: 18 KB of it at Calgary, more than one read's worth here at delta.
    const carried: Record<string, number> = { gamma: 18_000, delta: 100_000 };
    vi.stubEnv('GITHUB_SHA', together);
    const summary = path.join(dir, 'summary.md');
    vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
    fs.writeFileSync(path.join(dir, 'public/data/index.json'), JSON.stringify({ agencies: Object.keys(files).map(agency) }));
    fs.writeFileSync(writtenManifest, JSON.stringify({ ...manifest, codeVersion: together }));
    bucket.set(`${prefix}/manifest.json`, JSON.stringify({ ...manifest, codeVersion: together }));
    for (const [slug, commit] of Object.entries(files)) {
      const file = { ...(carried[slug] ? { carriedService: { out: { '697': 'x'.repeat(carried[slug]) } } } : {}), ...(commit ? { builtFrom: { commit, runId: '1' } } : {}), ...JSON.parse(routeFile(RELEASE, `${slug}-1`)) };
      bucket.set(`${manifest.agencyPrefix}/${slug}.json`, JSON.stringify(file));
      bucket.set(`${manifest.agencyPrefix}/${slug}-stretches.json`, JSON.stringify({ atlasReleaseId: RELEASE, type: 'FeatureCollection', features: [] }));
    }
    await runScript();

    const pointer = JSON.parse((r2Put.mock.calls[0] as unknown as [string, string])[1]);
    expect(pointer.codeVersion).toBe(together);
    expect(pointer.agenciesByCode).toEqual([
      { commit: together, date: null, agencies: 2 },
      { commit: older, date: null, agencies: 1 },
      { commit: null, date: null, agencies: 1 },
    ]);
    expect(fs.readFileSync(summary, 'utf8')).toContain('- 1 agency built by unknown (the file names no version)');
  });

  it('says which agency has no file, and leaves the count out when a read is refused (CIV-7838)', async () => {
    const summary = path.join(dir, 'summary.md');
    vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
    // Every file is checked before this count, so only one that goes missing in between can be absent here.
    const alpha = `${manifest.agencyPrefix}/alpha.json`;
    r2Get.mockImplementation(async key => (key === alpha ? null : bucket.get(key) ?? null));
    await runScript();
    const pointer = () => JSON.parse((r2Put.mock.calls[0] as unknown as [string, string])[1]);
    expect(pointer().agenciesByCode).toEqual([{ commit: null, date: null, agencies: 1 }]);
    expect(fs.readFileSync(summary, 'utf8')).toContain('- 1 agency has no route file in the release, so not counted: alpha');

    r2Put.mockClear();
    fs.writeFileSync(writtenManifest, JSON.stringify(manifest));
    bucket.delete('atlas/release.json');
    r2Get.mockImplementation(async key => { if (key === alpha) throw new Error('Access Denied'); return bucket.get(key) ?? null; });
    await runScript();
    expect(pointer().agenciesByCode).toBeUndefined();
    expect(vi.mocked(console.warn).mock.calls.flat().join('\n')).toContain('left out: Access Denied');
  });

  it("counts from the files the release check kept, without reading storage again (CIV-7838)", async () => {
    vi.stubEnv('ATLAS_RELEASE_READS', path.join(dir, 'reads'));
    await runScript();
    const pointer = JSON.parse((r2Put.mock.calls[0] as unknown as [string, string])[1]);
    expect(pointer.agenciesByCode).toEqual([{ commit: null, date: null, agencies: 2 }]);
    expect(r2Get.mock.calls.filter(([key]) => /agencies\/(alpha|beta)\.json$/.test(key))).toEqual([]);
  });

  // CIV-7193: Ryan, "now and from here on".
  describe('unused search files', () => {
    const used = `atlas/search/pages/${'a'.repeat(16)}.json`, older = `atlas/search/pages/${'c'.repeat(16)}.json`, unused = `atlas/search/pages/${'b'.repeat(16)}.json`;
    beforeEach(() => {
      const index = (hash: string) => JSON.stringify({ v: 1, pages: { a: hash.repeat(16) }, routes: {} });
      bucket.set(`${prefix}/search/index.json`, index('a'));
      // Two earlier releases, kept to go back to, and the file only they name.
      const past = [1, 2].map(n => ({ ...manifest, releaseId: `release-aaa${n}`, generatedAt: `2026-10-0${n}T12:00:00.000Z` }));
      for (const m of past) {
        bucket.set(`atlas/releases/${m.releaseId}/manifest.json`, JSON.stringify(m));
        bucket.set(`atlas/releases/${m.releaseId}/search/index.json`, index('c'));
      }
      bucket.set('atlas/release.json', JSON.stringify(past[1]));
      bucket.set('atlas/release-history.json', JSON.stringify(past.map(({ releaseId, generatedAt }) => ({ releaseId, generatedAt }))));
      for (const file of [used, older, unused]) bucket.set(file, '{}');
      r2Put.mockImplementation((async (key: string, body: string) => { bucket.set(key, body); }) as never);
    });
    afterEach(() => { r2Put.mockReset().mockImplementation(async () => undefined); });
    const left = () => [used, older, unused].filter(k => bucket.has(k));

    it('go once a release is live, and those a kept release names stay', async () => {
      await runScript();
      expect(left()).toEqual([used, older]);
    });
    it('stay when the old releases could not be cleaned up, or in a dry run', async () => {
      r2Put.mockImplementation((async (key: string, body: string) => { if (key === 'atlas/release-history.json') throw new Error('refused'); bucket.set(key, body); }) as never);
      await runScript();
      expect(left()).toEqual([used, older, unused]);
      fs.writeFileSync(writtenManifest, JSON.stringify(manifest));
      bucket.set('atlas/release.json', bucket.get('atlas/releases/release-aaa2/manifest.json')!);
      r2Put.mockImplementation((async (key: string, body: string) => { bucket.set(key, body); }) as never);
      await runScript(['--prune-dry-run']);
      expect(left()).toEqual([used, older, unused]);
    });
    it('never undo a release when their clean-up fails', async () => {
      bucket.delete(used); // named, but gone
      await runScript();
      expect(bucket.has(unused)).toBe(true);
      expect(fs.existsSync(writtenManifest)).toBe(false);
    });
    it('are an error to look at, on the run\'s own page too, when one a release needs is gone afterwards', async () => {
      const summary = path.join(dir, 'summary.md');
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
      r2DeleteKeys.mockImplementation(async keys => { for (const k of [...keys, used]) bucket.delete(k); return keys.length; });
      await runScript();
      expect(fs.existsSync(writtenManifest)).toBe(false);
      expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toMatch(/^::error title=Release published, clean-up needs a look::Cleaning up unused search files failed: After the prune/m);
      expect(fs.readFileSync(summary, 'utf8')).toContain('Cleaning up unused search files failed');
    });
  });

  it('refuses without a local manifest', async () => {
    fs.rmSync(writtenManifest);
    await expect(runScript()).rejects.toThrow(/Missing .*atlas-release-manifest\.json/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses a manifest built under other tile rules', async () => {
    fs.writeFileSync(writtenManifest, JSON.stringify({ ...manifest, tileRulesVersion: TILE_RULES_VERSION + 1 }));
    await expect(runScript()).rejects.toThrow(/Refusing to publish: .*tile rules/);
    expect(r2Put).not.toHaveBeenCalled();
    expect(fs.existsSync(writtenManifest)).toBe(true);
  });

  it('refuses when the uploaded manifest is missing (upload unfinished)', async () => {
    bucket.delete(`${prefix}/manifest.json`);
    await expect(runScript()).rejects.toThrow(/Uploaded manifest .* missing or differs/);
    expect(r2Put).not.toHaveBeenCalled();
    expect(fs.existsSync(writtenManifest)).toBe(true);
  });

  it('refuses when the map tiles carry another release stamp', async () => {
    pmtilesNames.set(manifest.pmtilesKey, 'release-old0');
    await expect(runScript()).rejects.toThrow(/Map tiles are not stamped with release-new1/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses when an agency snapshot carries another release stamp', async () => {
    stockBucket({ stamp: 'release-old0' });
    await expect(runScript()).rejects.toThrow(/Agency snapshots not stamped with release-new1/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses to roll back to a release as old as the public one', async () => {
    bucket.set('atlas/release.json', JSON.stringify({ ...manifest, releaseId: 'release-live1', generatedAt: '2026-10-14T12:00:00.000Z' }));
    await expect(runScript()).rejects.toThrow(/same age or newer/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  // CIV-3988 (#2163): a tile-rules-6 release went live while the deployed map and MCP read only 4 and 5.
  it('refuses a release the live code does not read, and says to deploy first', async () => {
    mcpHealth = { ok: true, build: 'old1234', accepts: { routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, tileRulesVersions: [TILE_RULES_VERSION - 1] } };
    await expect(runScript()).rejects.toThrow(/live code \(old1234\) reads .* tile rules .*Run the daily deploy/);
    expect(r2Put).not.toHaveBeenCalled();
    expect(fs.existsSync(writtenManifest)).toBe(true);
  });

  it('refuses when the hosted MCP does not say what it reads (older code) or does not answer', async () => {
    mcpHealth = { ok: true };
    await expect(runScript()).rejects.toThrow(/did not say which releases it reads/);
    // CIV-4641: no answer from either address is named as unreachable, with each status, not as an old build.
    mcpHealth = null;
    await expect(runScript()).rejects.toThrow(/\/health was unreachable \(mcp\.transitatlas\.fyi: HTTP 503; atlas-studio-mcp\.rhanna-334\.workers\.dev: HTTP 503\)/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses when the release has no Atlas Studio MCP files', async () => {
    bucket.delete(`${prefix}/mcp/manifest.json`);
    await expect(runScript()).rejects.toThrow(/MCP files for release-new1 are not up \(mcp\/manifest.json is missing\)/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses when a public agency has no route file in the release', async () => {
    // The sampled stamp check reads alpha and beta, so remove one only after sampling:
    // answer HEAD (existence) with 404 for beta while GET still serves it.
    const real = globalThis.fetch as unknown as (input: string, init?: { method?: string }) => Promise<Response>;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: { method?: string }) => (
      init?.method === 'HEAD' && String(input).includes('/beta.json') ? new Response(null, { status: 404 }) : real(input, init)
    )));
    await expect(runScript()).rejects.toThrow(/1 public agencies have no route file .*: beta/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('refuses when a public agency has no stretches file in the release (CIV-5881)', async () => {
    bucket.delete(`${manifest.agencyPrefix}/beta-stretches.json`);
    await expect(runScript()).rejects.toThrow(/1 public agencies have no stretches file .*: beta/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('blocks on a release diff red flag, and publishes once the flag is allowed after review', async () => {
    // beta ships with no routes while the public release still has some.
    stockBucket();
    bucket.set(`${manifest.agencyPrefix}/beta.json`, JSON.stringify({ atlasReleaseId: RELEASE, type: 'FeatureCollection', features: [] }));
    bucket.set('atlas/beta.json', routeFile('release-old0', 'beta-1'));

    await expect(runScript()).rejects.toThrow(/release diff gate blocked beta/);
    expect(r2Put).not.toHaveBeenCalled();
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'tmp/release-diff', `${RELEASE}.json`), 'utf8'));
    expect(report.blocked).toEqual(['beta']);
    expect(fs.existsSync(writtenManifest)).toBe(true);

    const flags = report.flags.filter((f: any) => f.slug === 'beta' && f.level === 'red').map((f: any) => f.flag);
    expect(flags.length).toBeGreaterThan(0);
    await runScript(flags.flatMap((flag: string) => ['--allow', `beta:${flag}`]));
    expect(putKeys()[0]).toBe('atlas/release.json');
  });

  it('a route moved to the other agency (CIV-7883) passes only when that agency\'s files in this release have it', async () => {
    const linesOf = (slug: string) => Array.from({ length: 12 }, (_, i) => `${slug}-${i + 1}`);
    const [ALPHA, BETA] = [linesOf('alpha'), linesOf('beta')];
    const file = (stamp: string, lines: string[]) => JSON.stringify({ atlasReleaseId: stamp, type: 'FeatureCollection', features: lines.flatMap(l => JSON.parse(routeFile(stamp, l)).features) });
    fs.writeFileSync(path.join(dir, 'public/data/index.json'), JSON.stringify({ agencies: [agency('alpha'), { ...agency('beta'), shownUnder: { 138: 'alpha' }, excludeRouteShortNames: ['138'] }] }));
    const publish = async (alphaLive: string[], alphaNext: string[]) => {
      stockBucket();
      bucket.set('atlas/alpha.json', file('release-old0', alphaLive));
      bucket.set('atlas/beta.json', file('release-old0', [...BETA, '138']));
      bucket.set(`${manifest.agencyPrefix}/beta.json`, file(RELEASE, BETA));
      bucket.set(`${manifest.agencyPrefix}/alpha.json`, file(RELEASE, alphaNext));
      await runScript();
    };
    // Alpha was held, or its build failed, so this release has its older files, from before it was given the 138.
    await expect(publish(ALPHA, ALPHA)).rejects.toThrow(/release diff gate blocked beta/);
    const report = JSON.parse(fs.readFileSync(path.join(dir, 'tmp/release-diff', `${RELEASE}.json`), 'utf8'));
    expect(report.flags.filter((f: any) => f.level === 'red').map((f: any) => [f.slug, f.flag])).toEqual([['beta', 'line-lost']]);
    expect(r2Put).not.toHaveBeenCalled();
    // Alpha's new file lost it as well: both are held.
    await expect(publish([...ALPHA, '138'], ALPHA)).rejects.toThrow(/release diff gate blocked alpha, beta/);
    expect(r2Put).not.toHaveBeenCalled();
    await publish([...ALPHA, '138'], [...ALPHA, '138']);
    expect(putKeys()[0]).toBe('atlas/release.json');
  });

  it('matches a blank route number at one agency to a filled one at the other, whichever of them leaves the route out (CIV-7517)', async () => {
    const lines = (slug: string) => Array.from({ length: 12 }, (_, i) => ({ routeId: `${slug}-${i + 1}`, routeShortName: `${slug}-${i + 1}` }));
    const filled = { routeId: 'rt-1', routeShortName: '1' };
    const blank = { routeId: '6049', routeShortName: '', routeLongName: 'Route 1' };
    type Route = { routeId: string; routeShortName: string; routeLongName?: string };
    const file = (stamp: string, routes: Route[]) => JSON.stringify({ atlasReleaseId: stamp, type: 'FeatureCollection', features: routes.map(r => {
      const [feature] = JSON.parse(routeFile(stamp, r.routeId)).features;
      return { ...feature, properties: { ...feature.properties, ...r } };
    }) });
    /** Beta leaves its route 1 out for alpha; `there` is what alpha's files in this release have. */
    const publish = async (here: Route, there: Route[]) => {
      stockBucket();
      fs.writeFileSync(writtenManifest, JSON.stringify(manifest)); // A publish that goes out removes it.
      fs.writeFileSync(path.join(dir, 'public/data/index.json'), JSON.stringify({ agencies: [agency('alpha'), { ...agency('beta'), shownUnder: { 1: 'alpha' }, excludeRouteShortNames: ['1'] }] }));
      bucket.set('atlas/alpha.json', file('release-old0', [...lines('alpha'), ...there]));
      bucket.set('atlas/beta.json', file('release-old0', [...lines('beta'), here]));
      bucket.set(`${manifest.agencyPrefix}/alpha.json`, file(RELEASE, [...lines('alpha'), ...there]));
      bucket.set(`${manifest.agencyPrefix}/beta.json`, file(RELEASE, lines('beta')));
      await runScript();
    };
    await expect(publish(filled, [])).rejects.toThrow(/release diff gate blocked beta/);
    await expect(publish(filled, [{ ...blank, routeLongName: 'Route 2' }])).rejects.toThrow(/release diff gate blocked beta/);
    expect(r2Put).not.toHaveBeenCalled();
    await publish(filled, [blank]);
    expect(putKeys()[0]).toBe('atlas/release.json');
    r2Put.mockClear();
    await publish(blank, [filled]);
    expect(putKeys()[0]).toBe('atlas/release.json');
  });

  it('rejects an --allow for an agency the registry does not know before reading R2', async () => {
    await expect(runScript(['--allow', 'nowhere:drop'])).rejects.toThrow(/nowhere:drop: unknown agency/);
    expect(fetch).not.toHaveBeenCalled();
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('still counts the release as published when the history file cannot be written', async () => {
    r2Put.mockImplementation(async (...args: unknown[]) => {
      if (args[0] === 'atlas/release-history.json') throw new Error('R2 down');
    });
    await runScript();
    expect(putKeys()[0]).toBe('atlas/release.json');
    expect(fs.existsSync(writtenManifest)).toBe(false);
    r2Put.mockImplementation(async () => undefined);
  });

  it('does not touch an unreadable history file', async () => {
    bucket.set('atlas/release-history.json', 'not json');
    await runScript();
    expect(putKeys()).not.toContain('atlas/release-history.json');
    expect(fs.existsSync(writtenManifest)).toBe(false);
  });

  // CIV-7815: on 2026-12-28 the public address refused the list twice (429), the publish only warned, and the clean-up then
  // deleted the map files of the release live until that minute, which the list didn't name.
  describe('the list of past releases and the clean-up', () => {
    const HISTORY = 'atlas/release-history.json';
    const at = (day: number) => `2026-10-0${day}T12:00:00.000Z`;
    const past = (id: string) => [...bucket.keys()].filter(k => k.startsWith(`atlas/releases/release-${id}/`) && !k.includes('/search/'));
    let summary: string;
    /** Four past releases, the last one live; the list names the ones given. */
    function pastReleases(listed: number[]) {
      for (const n of [1, 2, 3, 4]) {
        const m = { ...manifest, releaseId: `release-aaa${n}`, generatedAt: at(n) };
        bucket.set(`atlas/releases/release-aaa${n}/manifest.json`, JSON.stringify(m));
        bucket.set(`atlas/releases/release-aaa${n}/atlas.pmtiles`, 'tiles');
        bucket.set(`atlas/releases/release-aaa${n}/search/index.json`, NO_SEARCH);
        if (n === 4) bucket.set('atlas/release.json', JSON.stringify(m));
      }
      bucket.set(HISTORY, JSON.stringify(listed.map(n => ({ releaseId: `release-aaa${n}`, generatedAt: at(n) }))));
    }
    const listedNow = () => (JSON.parse(bucket.get(HISTORY)!) as Array<{ releaseId: string }>).map(r => r.releaseId);

    beforeEach(() => {
      summary = path.join(dir, 'summary.md');
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
      r2Put.mockImplementation(async (...args: unknown[]) => { bucket.set(args[0] as string, args[1] as string); });
    });
    afterEach(() => { r2Put.mockImplementation(async () => undefined); });

    it('reads the list from storage, not the public address, adds the live release it lacked, and keeps that one', async () => {
      pastReleases([1, 2, 3]);
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => String(input).includes(HISTORY) ? new Response(null, { status: 429 }) : real(input, init)));
      await runScript();
      expect(listedNow()).toEqual(['release-aaa1', 'release-aaa2', 'release-aaa3', 'release-aaa4', RELEASE]);
      expect(['aaa1', 'aaa2', 'aaa3', 'aaa4'].map(id => past(id).length)).toEqual([0, 0, 2, 2]);
      expect(fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : '').not.toContain('needs a look');
    });

    // CIV-7822: 4 was bad, so Atlas went back to 2; the clean-up counted by date alone, kept 3 and 4 and deleted 2.
    it('keeps the good release Atlas went back to, at this publish and the next', async () => {
      pastReleases([1, 2, 3, 4]);
      bucket.set('atlas/release.json', bucket.get('atlas/releases/release-aaa2/manifest.json')!);
      for (const k of [...bucket.keys()]) if (k.startsWith('atlas/releases/release-aaa1/')) bucket.delete(k); // only three are ever kept
      await runScript();
      expect(['aaa2', 'aaa3', 'aaa4'].map(id => past(id).length)).toEqual([2, 0, 2]);
      expect((JSON.parse(bucket.get(HISTORY)!) as Array<{ releaseId: string; wentBackPast?: true }>).filter(r => r.wentBackPast).map(r => r.releaseId)).toEqual(['release-aaa3', 'release-aaa4']);

      const next = { ...manifest, releaseId: 'release-new2', generatedAt: '2026-10-15T12:00:00.000Z' };
      const again = JSON.parse(JSON.stringify(next).replaceAll(`${prefix}/`, 'atlas/releases/release-new2/')) as typeof manifest;
      for (const [key, body] of [...bucket]) if (key.startsWith(`${prefix}/`)) bucket.set(key.replace(RELEASE, 'release-new2'), body.replaceAll(RELEASE, 'release-new2'));
      bucket.set('atlas/releases/release-new2/manifest.json', JSON.stringify(again));
      pmtilesNames.set(again.pmtilesKey, 'release-new2');
      pmtilesNames.set(again.overviewPmtilesKey, 'release-new2');
      fs.writeFileSync(writtenManifest, JSON.stringify(again));
      await runScript();
      expect(JSON.parse(bucket.get('atlas/release.json')!).releaseId).toBe('release-new2');
      expect(['aaa2', 'aaa4', 'new1'].map(id => past(id).length > 0)).toEqual([true, false, true]);
    });

    const nothingDeleted = async (why: string) => {
      await runScript();
      expect(JSON.parse(bucket.get('atlas/release.json')!).releaseId).toBe(RELEASE);
      expect(r2DeleteKeys).not.toHaveBeenCalled();
      expect(fs.readFileSync(summary, 'utf8')).toContain(why);
      expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toMatch(/^::error title=Release published, clean-up needs a look::/m);
    };

    it('deletes nothing, and says so on the run, when the list cannot be read', async () => {
      pastReleases([1, 2, 3, 4]);
      // A list that already names the new release, so only the refused read can stop the clean-up.
      bucket.set(HISTORY, JSON.stringify([...JSON.parse(bucket.get(HISTORY)!), { releaseId: RELEASE, generatedAt: manifest.generatedAt }]));
      let refused = 0;
      // Only the publish's own read is refused: the clean-up's read right after would have worked, as it did that morning.
      r2Get.mockImplementation(async key => { if (key === HISTORY && refused++ === 0) throw new Error('Too many requests'); return bucket.get(key) ?? null; });
      await nothingDeleted('Too many requests');
    });

    it('deletes nothing, and says so on the run, when the list cannot be written', async () => {
      pastReleases([1, 2, 3, 4]);
      r2Put.mockImplementation(async (...args: unknown[]) => { if (args[0] === HISTORY) throw new Error('R2 down'); bucket.set(args[0] as string, args[1] as string); });
      await nothingDeleted('R2 down');
    });

    it.each([['not a list', '{"releases":[]}'], ['an entry with no date', '[{"releaseId":"release-aaa1"}]']])('neither overwrites nor deletes by a damaged list: %s', async (_name, text) => {
      pastReleases([]);
      bucket.set(HISTORY, text);
      await nothingDeleted('holds something other than releases');
      expect(bucket.get(HISTORY)).toBe(text);
    });
  });

  it('does not fail the publish when the agency summaries refresh fails', async () => {
    spawnSync.mockReturnValueOnce({ status: 1 });
    await runScript();
    expect(putKeys()[0]).toBe('atlas/release.json');
    expect(fs.existsSync(writtenManifest)).toBe(false);
  });
});

// CIV-7610: the same checks before the first upload, on the build's own folder. Every case asks both, so the early check can't
// refuse a release that publishes, or pass one publish would refuse for its files.
describe('releasePreflight, before the upload', () => {
  /** Runs the early check on the new release's files as a folder, with none of them (nor its manifest) in the bucket. */
  async function preflight(argv: string[] = []): Promise<void> {
    const agencyDir = path.join(dir, 'built');
    fs.rmSync(agencyDir, { recursive: true, force: true });
    fs.mkdirSync(agencyDir);
    const uploaded = new Map([...bucket].filter(([key]) => key.startsWith(`${prefix}/`)));
    for (const [key, body] of uploaded) {
      bucket.delete(key);
      if (key.startsWith(`${manifest.agencyPrefix}/`)) fs.writeFileSync(path.join(agencyDir, path.basename(key)), body);
    }
    vi.resetModules();
    const { releasePreflight } = await import('../releasePreflight');
    const { agencies: indexAgencies } = JSON.parse(fs.readFileSync(path.join(dir, 'public/data/index.json'), 'utf8'));
    try {
      await releasePreflight({ manifest, agencyDir, argv, indexAgencies });
    } finally {
      for (const [key, body] of uploaded) bucket.set(key, body);
    }
  }
  const loseBeta = () => {
    bucket.set(`${manifest.agencyPrefix}/beta.json`, JSON.stringify({ atlasReleaseId: RELEASE, type: 'FeatureCollection', features: [] }));
    bucket.set('atlas/beta.json', routeFile('release-old0', 'beta-1'));
  };
  const redFlags = (): string[] => JSON.parse(fs.readFileSync(path.join(dir, 'tmp/release-diff', `${RELEASE}.json`), 'utf8'))
    .flags.filter((f: { slug: string; level: string }) => f.slug === 'beta' && f.level === 'red').map((f: { flag: string }) => f.flag);

  it('passes a release that publishes', async () => {
    await preflight();
    await runScript();
    expect(putKeys()[0]).toBe('atlas/release.json');
  });

  it('refuses what the release check refuses, with nothing uploaded', async () => {
    loseBeta();
    await expect(preflight()).rejects.toThrow(/Nothing uploaded: .*release diff gate blocked beta/);
    await expect(runScript()).rejects.toThrow(/release diff gate blocked beta/);
    expect(r2Put).not.toHaveBeenCalled();
  });

  it('takes the holds passed with --allow, as publish does', async () => {
    loseBeta();
    await expect(preflight()).rejects.toThrow(/blocked beta/);
    const allow = redFlags().flatMap(flag => ['--allow', `beta:${flag}`]);
    await preflight(allow);
    await runScript(allow);
    expect(putKeys()[0]).toBe('atlas/release.json');
  });

  it('takes the approved holds in config/gate-approvals.json, and drops them once they expire', async () => {
    loseBeta();
    await expect(preflight()).rejects.toThrow(/blocked beta/);
    // The file's address is fixed in the code, so the read is answered here.
    const approve = (expires: string) => {
      const approvals = redFlags().map(flag => ({ slug: 'beta', flag, quote: 'ok', linear: 'CIV-1', approved: '2026-12-01', expires }));
      vi.doMock('node:fs', async importOriginal => {
        const real = await importOriginal<typeof import('node:fs')>();
        const readFileSync = (file: string, ...rest: unknown[]) => (String(file).endsWith('config/gate-approvals.json') ? JSON.stringify({ approvals }) : (real.readFileSync as (...a: unknown[]) => unknown)(file, ...rest));
        return { ...real, readFileSync, default: { ...real, readFileSync } };
      });
    };
    approve('2099-12-31');
    await preflight();
    await runScript();
    expect(putKeys()[0]).toBe('atlas/release.json');
    approve('2020-01-01');
    await expect(preflight()).rejects.toThrow(/blocked beta/);
    vi.doUnmock('node:fs');
  });

  it('lets a release through whose agency only starts later: publish keeps its live files', async () => {
    fs.writeFileSync(path.join(dir, 'public/data/index.json'), JSON.stringify({ agencies: [agency('alpha'), { ...agency('beta'), lastServiceStart: '20991201' }] }));
    fs.mkdirSync(path.join(dir, 'config/agencies'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'config/agencies/beta.json'), JSON.stringify({ lastServiceStart: '20991201', lastFeedExpiry: '20991231' }));
    // The live timetable's end is read from the configs as committed.
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'ignore' });
    git('init'); git('add', 'config'); git('commit', '--no-verify', '-m', 'configs');
    const live = `atlas/releases/release-live1`;
    bucket.set('atlas/release.json', JSON.stringify({ ...manifest, releaseId: 'release-live1', agencyPrefix: `${live}/agencies`, generatedAt: '2026-10-01T12:00:00.000Z' }));
    for (const slug of ['alpha', 'beta']) bucket.set(`${live}/agencies/${slug}.json`, routeFile('release-live1', `${slug}-1`));
    const said = vi.spyOn(console, 'log');
    await preflight();
    expect(said.mock.calls.flat().join('\n')).toContain('Publish will keep these on their live files (future-start): beta');
    await runScript();
    expect(JSON.parse((r2Put.mock.calls[0] as unknown as [string, string])[1]).agencyReuse).toEqual({ beta: 'release-live1' });
  });

  it('refuses a public agency with no route or stretches file, and an --allow for an unknown agency', async () => {
    bucket.delete(`${manifest.agencyPrefix}/beta-stretches.json`);
    await expect(preflight()).rejects.toThrow(/1 public agencies have no stretches file in it: beta/);
    bucket.delete(`${manifest.agencyPrefix}/beta.json`);
    await expect(preflight()).rejects.toThrow(/1 public agencies have no route file in it: beta/);
    await expect(preflight(['--allow', 'nowhere:drop'])).rejects.toThrow(/nowhere:drop: unknown agency/);
  });

  it('refuses when the live release is as new', async () => {
    bucket.set('atlas/release.json', JSON.stringify({ ...manifest, releaseId: 'release-live1' }));
    await expect(preflight()).rejects.toThrow(/Nothing uploaded: .*same age or newer/);
  });

  it('warns and goes on when the hosted MCP gives no answer, and still refuses a blocked release', async () => {
    mcpHealth = null;
    const said = vi.spyOn(console, 'log');
    await preflight();
    expect(said.mock.calls.flat().join('\n')).toMatch(/::warning::Uploading anyway, publish asks again: .*\/health was unreachable/);
    loseBeta();
    await expect(preflight()).rejects.toThrow(/blocked beta/);
  });

  it.each(['atlas/release.json', 'atlas/beta.json'])('warns and goes on when %s cannot be read', async key => {
    const real = globalThis.fetch as unknown as (input: string, init?: object) => Promise<Response>;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: object) => {
      if (String(input).includes(`/${key}`)) throw new TypeError('fetch failed');
      return real(input, init);
    }));
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => { queueMicrotask(fn); return 0; }) as unknown as typeof setTimeout);
    const said = vi.spyOn(console, 'log');
    await preflight();
    expect(said.mock.calls.flat().join('\n')).toMatch(/::warning::The release check before the upload couldn't finish \(Could not read .*fetch failed/);
  });

  it('still uploads a release that only waits for the daily deploy, which publishes it (CIV-4641)', async () => {
    mcpHealth = { ok: true, build: 'old1234', accepts: { routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, tileRulesVersions: [TILE_RULES_VERSION - 1] } };
    await preflight();
    const { WAITS_FOR_DEPLOY } = await import('../releasePreflight');
    expect(fs.readFileSync(path.join(cwd, '.github/workflows/refresh-feeds.yml'), 'utf8')).toContain(`grep -q '${WAITS_FOR_DEPLOY}'`);
  });
});
