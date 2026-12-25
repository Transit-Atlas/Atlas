import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { buildOnDemandRelease, releaseFiles } from '../../shared/onDemand/onDemandExport';
import { ON_DEMAND_PREFIX, type OnDemandGeometry } from '../../shared/onDemandData';
import { zoneChangeLines, type OnDemandSnapshot } from '../onDemandGate';

/**
 * CIV-7509: the hand-started publish (--stop-if-held) writes nothing while anything is held that --allow doesn't name, and a
 * check that can't read the live release stops instead of reporting that nothing is held. Runs the real script against a
 * stand-in bucket.
 */
const bucket = vi.hoisted(() => ({ files: new Map<string, string>(), puts: [] as string[], unreadable: false }));
vi.mock('../r2.js', () => ({
  r2Get: async (key: string) => {
    if (bucket.unreadable) throw new Error('access denied');
    return bucket.files.get(key) ?? null;
  },
  r2Put: async (key: string) => { bucket.puts.push(key); },
}));
vi.mock('../loadEnv.js', () => ({ isProductionPublicR2Bucket: () => false, LOADED_ENV_FILE: '.env.staging' }));

/** The live release: today's, with one more zone at `slug`. */
function liveWithExtraZone(slug: string) {
  const release = buildOnDemandRelease('beta');
  const geometries = release.geometries.map((g): OnDemandGeometry => g.slug !== slug ? g : {
    ...g, features: [...g.features, { ...g.features[0], id: 'old-hub', properties: { ...g.features[0].properties, areaName: 'Old Hub' } }],
  });
  const index = { ...release.index, version: 'live0' };
  const manifest = { ...release.manifest, version: 'live0', indexKey: 'v/live0/index.json' };
  const files = new Map<string, string>([['manifest.json', JSON.stringify(manifest)], ['v/live0/index.json', JSON.stringify(index)]]);
  for (const g of geometries) files.set(`v/live0/${index.services.find(s => s.slug === g.slug)!.geometryKey}`, JSON.stringify(g));
  return new Map([...files].map(([key, body]) => [`${ON_DEMAND_PREFIX}/${key}`, body]));
}
const SLUG = buildOnDemandRelease('beta').geometries.find(g => g.features.length > 1)!.slug;

async function publish(...args: string[]) {
  const out: string[] = [];
  const say = (...words: unknown[]) => { out.push(words.join(' ')); };
  vi.spyOn(console, 'log').mockImplementation(say);
  vi.spyOn(console, 'warn').mockImplementation(say);
  vi.spyOn(console, 'error').mockImplementation(say);
  const ended = new Promise<number>(resolve => {
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { resolve(code ?? 0); }) as never);
  });
  vi.stubGlobal('process', Object.assign(process, { argv: ['node', 'publish-on-demand.ts', ...args] }));
  vi.resetModules();
  await import('../publish-on-demand');
  const done = async () => { await vi.waitFor(() => { if (!out.some(l => /^(Dry run|Published|Live release is already)/.test(l))) throw new Error('not yet'); }, 20_000); return 0; };
  const code = await Promise.race([ended, done()]);
  return { code, out: out.join('\n') };
}

const argv = process.argv;
const atlasEnv = process.env.ATLAS_ENV;
beforeEach(() => {
  process.env.ATLAS_ENV = 'staging';
  bucket.files = liveWithExtraZone(SLUG);
  bucket.puts = [];
  bucket.unreadable = false;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  process.argv = argv;
  if (atlasEnv === undefined) delete process.env.ATLAS_ENV; else process.env.ATLAS_ENV = atlasEnv;
  if (existsSync('tmp/on-demand/beta')) rmSync('tmp/on-demand/beta', { recursive: true });
});

describe('publishing on-demand zones by hand (CIV-7509)', () => {
  it('stops before any write while a zone drop is held, and names it with the zones before and after', async () => {
    const r = await publish('--stop-if-held', '--write');
    expect(r.code).toBe(1);
    expect(bucket.puts).toEqual([]);
    expect(r.out).toContain(`Held back by the gate (live version kept where there is one): ${SLUG}`);
    expect(r.out).toMatch(new RegExp(`${SLUG}: zones \\d+ → \\d+; gone: Old Hub`));
  });

  it('an approval for another agency lets nothing through', async () => {
    const r = await publish('--stop-if-held', '--write', '--allow', 'nowhere:zone-drop');
    expect(r.code).toBe(1);
    expect(bucket.puts).toEqual([]);
  });

  it('publishes the approved drop, the pointer last', async () => {
    const r = await publish('--stop-if-held', '--write', '--allow', `${SLUG}:zone-drop`);
    expect(r.code).toBe(0);
    expect(bucket.puts.at(-1)).toBe(`${ON_DEMAND_PREFIX}/manifest.json`);
    expect(bucket.puts).toHaveLength(releaseFiles(buildOnDemandRelease('beta')).size);
  });

  it('a dry run with the approval passes and writes nothing', async () => {
    const r = await publish('--stop-if-held', '--allow', `${SLUG}:zone-drop`);
    expect(r.code).toBe(0);
    expect(bucket.puts).toEqual([]);
  });

  it("the daily deploy's own run still holds only that service and publishes the rest", async () => {
    const r = await publish('--write');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`Held back by the gate (live version kept where there is one): ${SLUG}`);
    expect(bucket.puts.at(-1)).toBe(`${ON_DEMAND_PREFIX}/manifest.json`);
  });

  it('a dry run that cannot read the live release stops and says so', async () => {
    bucket.unreadable = true;
    const r = await publish();
    expect(r.code).toBe(1);
    expect(r.out).toContain("Couldn't read the live release, so nothing was compared, checked or published: access denied");
  });

  it('with no live release at all, the hand-started run stops', async () => {
    bucket.files = new Map();
    expect((await publish('--stop-if-held', '--write')).code).toBe(1);
    expect(bucket.puts).toEqual([]);
  });
});

describe('zoneChangeLines', () => {
  const snapshot = (zones: Record<string, string[]>) => ({
    index: { services: Object.keys(zones).map(slug => ({ slug })) },
    geometries: new Map(Object.entries(zones).map(([slug, names]) => [slug, { slug, features: names.map(areaName => ({ properties: { areaName } })) }])),
  }) as unknown as OnDemandSnapshot;

  it('gives the totals and only the services whose zones change', () => {
    expect(zoneChangeLines(snapshot({ a: ['North'], b: ['East', 'New'] }), snapshot({ a: ['North'], b: ['East', 'West', 'Hub'], c: ['Gone'] }))).toEqual([
      'Zones: 5 live now, 3 in this release.',
      '  b: zones 3 → 2; gone: West, Hub; new: New',
      '  c: zones 1 → 0; gone: Gone',
    ]);
  });

  it('counts a name used twice', () => {
    expect(zoneChangeLines(snapshot({ a: ['Loop'] }), snapshot({ a: ['Loop', 'Loop'] }))[1]).toBe('  a: zones 2 → 1; gone: Loop');
  });
});
