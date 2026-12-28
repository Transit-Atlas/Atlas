import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BUCKET_OF, COUNTED, STORAGE_COUNTS_DATASET, withStorageCounts } from '../../workers/storageCounts';

const bucket = () => ({ held: new Map([['a', 'x']]), async get(key: string) { return this.held.get(key) ?? null; }, async head() { return null; }, async put() {}, async list() { return []; }, async delete() {} });
const store = () => { const points: Array<{ blobs: string[]; doubles: number[] }> = []; return { points, writeDataPoint: (p: { indexes: string[]; blobs: string[]; doubles: number[] }) => { points.push(p); } }; };

describe('each Worker counts its own storage reads (CIV-7876)', () => {
  it('saves one record a run: reads by bucket, listings and writes; a missing file counts, a delete is free', async () => {
    const STORAGE_COUNTS = store(), env = { STORAGE_COUNTS, ATLAS_DATA: bucket(), BUCKET: bucket(), MCP_LIVE: bucket(), OTHER: 'kept' };
    const got = await withStorageCounts(env, 'made-up', async own => {
      await Promise.all([own.ATLAS_DATA.get('missing'), own.ATLAS_DATA.head(), own.BUCKET.put(), own.BUCKET.list(), own.BUCKET.delete(), own.MCP_LIVE.get('a')]);
      return [await own.ATLAS_DATA.get('a'), own.OTHER];
    });
    expect(got).toEqual(['x', 'kept']);
    expect(COUNTED).toEqual(['atlas', 'atlas-live', 'atlas-mcp-live', 'list', 'write']);
    expect(STORAGE_COUNTS.points).toEqual([{ indexes: ['made-up'], blobs: ['made-up'], doubles: [3, 0, 1, 1, 1] }]);
    await withStorageCounts(env, 'made-up', async () => 'nothing read');
    expect(STORAGE_COUNTS.points).toHaveLength(1);
  });

  it('gives the same bucket on every run, so a cache kept for as long as the bucket is the same one is never dropped', async () => {
    const env = { STORAGE_COUNTS: store(), ATLAS_DATA: bucket() };
    const one = await withStorageCounts(env, 'made-up', async own => own.ATLAS_DATA);
    expect(await withStorageCounts({ ...env }, 'made-up', async own => own.ATLAS_DATA)).toBe(one);
  });

  it('never costs anyone their answer: a failed run fails as before and is still counted, a failed save is only logged', async () => {
    const STORAGE_COUNTS = store(), ATLAS_DATA = bucket();
    await expect(withStorageCounts({ STORAGE_COUNTS, ATLAS_DATA }, 'made-up', async own => { await own.ATLAS_DATA.get('a'); throw new Error('its own'); })).rejects.toThrow('its own');
    expect(STORAGE_COUNTS.points).toHaveLength(1);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await withStorageCounts({ STORAGE_COUNTS: { writeDataPoint() { throw new Error('off'); } }, ATLAS_DATA }, 'made-up', own => own.ATLAS_DATA.get('a'))).toBe('x');
    expect(said).toHaveBeenCalledOnce();
    said.mockRestore();
    // Without the binding the Worker gets its own buckets, untouched.
    expect(await withStorageCounts({ ATLAS_DATA, STORAGE_COUNTS: undefined }, 'made-up', async own => own.ATLAS_DATA)).toBe(ATLAS_DATA);
  });

  it('is on in the test copy of the site alone until Cloudflare has taken it there, with each bucket and name as the settings give them', () => {
    const uncounted: string[] = [];
    const names = readdirSync('workers').flatMap(dir => existsSync(`workers/${dir}/src/index.ts`) ? readdirSync(`workers/${dir}`).filter(f => /^wrangler.*\.(jsonc|toml)$/.test(f)).map(f => ({ dir, f })) : []).flatMap(({ dir, f }) => {
      const text = readFileSync(`workers/${dir}/${f}`, 'utf8'), name = /^\s*"?name"?\s*[:=]\s*"([^"]+)"/m.exec(text)![1];
      const buckets = [...text.matchAll(/"?binding"?\s*[:=]\s*"(\w+)",?\s*"?bucket_name"?\s*[:=]\s*"([^"]+)"/g)];
      if (!buckets.length) return [];
      for (const [, binding, held] of buckets) expect(BUCKET_OF[binding], `${f}: ${binding}`).toBe(held);
      if (!new RegExp(`"?binding"?\\s*[:=]\\s*"STORAGE_COUNTS",?\\s*"?dataset"?\\s*[:=]\\s*"${STORAGE_COUNTS_DATASET}"`).test(text)) { uncounted.push(f); return []; }
      const code = readFileSync(`workers/${dir}/src/index.ts`, 'utf8');
      expect(code.includes(`'${name}'`) || (code.includes('env.WORKER_NAME') && text.includes(`"WORKER_NAME": "${name}"`)), `${f}: ${name}`).toBe(true);
      return [name];
    });
    expect(names.sort()).toEqual(['atlas-site-test']);
    // Next: the five real Workers. For good: the first recorder Workers, whose timers are gone, and a hand-made test of the MCP.
    expect(uncounted.sort()).toEqual(['wrangler.beta.jsonc', 'wrangler.burlington-halifax.toml', 'wrangler.hamilton.toml', 'wrangler.jsonc', 'wrangler.jsonc', 'wrangler.kingston.toml', 'wrangler.live.jsonc', 'wrangler.mbta.toml', 'wrangler.pilot-test.jsonc', 'wrangler.recorder.toml', 'wrangler.stm.toml', 'wrangler.toml', 'wrangler.ttc-trips.toml']);
  });
});
