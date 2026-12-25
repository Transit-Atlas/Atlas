import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HEAVY_SHARD_SLUGS, parseMergeShardsArg, parseShardArg, readShardResults, shardResultPath, shardTargets, type ShardResult } from '../reprocessShards';

// CIV-1110: the reprocess runs as separate processes, one per core; the merge gates and writes
// the whole batch once, and refuses unless every shard covered exactly its own agencies.

const slugs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
let dir = '';
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

function writeShard(index: number, count: number, override: Partial<ShardResult<{ slug: string; status: string }, string, string>> = {}): void {
  const mine = shardTargets(slugs, { index, count });
  const result: ShardResult<{ slug: string; status: string }, string, string> = {
    shard: { index, count },
    slugs: mine,
    rows: mine.map(slug => ({ slug, status: 'processed' })),
    gateInputs: mine.map(slug => [slug, `gate-${slug}`]),
    processedExpiries: mine.map(slug => [slug, `exp-${slug}`]),
    ...override,
  };
  writeFileSync(shardResultPath(dir, index), JSON.stringify(result));
}

describe('reprocess shards', () => {
  it('parses --shard and --merge-shards, and refuses bad values', () => {
    expect(parseShardArg(['--write'])).toBeNull();
    expect(parseShardArg(['--shard', '2/3'])).toEqual({ index: 2, count: 3 });
    expect(() => parseShardArg(['--shard', '4/3'])).toThrow();
    expect(() => parseShardArg(['--shard', '1/5'])).toThrow();
    expect(() => parseShardArg(['--shard'])).toThrow();
    expect(parseMergeShardsArg(['--merge-shards', '3'])).toBe(3);
    expect(parseMergeShardsArg([])).toBeNull();
    expect(() => parseMergeShardsArg(['--merge-shards', '0'])).toThrow();
  });

  it('splits the targets so every agency is in exactly one shard', () => {
    const parts = [1, 2, 3].map(index => shardTargets(slugs, { index, count: 3 }));
    expect(parts).toEqual([['a', 'd', 'g'], ['b', 'e'], ['c', 'f']]);
    expect(parts.flat().sort()).toEqual(slugs);
    expect(shardTargets(slugs, { index: 1, count: 1 })).toEqual(slugs);
  });

  // CIV-6650: CTA ran shard 2 out of heap twice; heavy agencies go first on shard 1, which gets the bigger heap.
  it('puts the heavy agencies first on shard 1 and splits the rest as before', () => {
    const withTtc = ['a', 'b', 'ttc', 'c', 'd'];
    const parts = [1, 2, 3].map(index => shardTargets(withTtc, { index, count: 3 }));
    expect(parts).toEqual([['ttc', 'a', 'd'], ['b'], ['c']]);
    expect(parts.flat().sort()).toEqual([...withTtc].sort());
    const agencies = withTtc.map(slug => ({ slug }));
    expect(shardTargets(agencies, { index: 1, count: 3 }, a => a.slug).map(a => a.slug)).toEqual(['ttc', 'a', 'd']);
    expect(HEAVY_SHARD_SLUGS).toEqual(['ttc', 'cta']);
    // CTA goes to shard 1 wherever it sits in the list, not only when its place happens to land there.
    for (const list of [['cta', 'a', 'b', 'c'], ['a', 'cta', 'b', 'c'], ['a', 'b', 'c', 'cta']]) {
      expect(shardTargets(list, { index: 1, count: 3 })[0]).toBe('cta');
    }
  });
  it('gives shard 1 the heavy heap in the sharded run', () => {
    const sh = readFileSync('pipeline/reprocess-sharded.sh', 'utf8');
    expect(sh).toMatch(/heavy_heap="\$\{REPROCESS_HEAVY_SHARD_HEAP_MB:-6144\}"/);
    expect(sh).toMatch(/\[ "\$i" -eq 1 \] && shard_heap=\$heavy_heap/);
  });

  // CIV-7106: three processes ran GitHub's 16 GB machine down to nothing; two at 6 GB each fit.
  it('starts two processes by default, whose heap caps fit a 16 GB machine together, and logs the free memory', () => {
    const sh = readFileSync('pipeline/reprocess-sharded.sh', 'utf8'), yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    const def = (name: string) => Number(new RegExp(`\\$\\{${name}:-(\\d+)\\}`).exec(sh)?.[1]);
    const shards = def('REPROCESS_SHARDS');
    expect(shards).toBe(2);
    expect(def('REPROCESS_HEAVY_SHARD_HEAP_MB') + (shards - 1) * def('REPROCESS_SHARD_HEAP_MB')).toBeLessThan(13_000);
    expect([...yml.matchAll(/^ {6}shards:\n(?: {8}.*\n)*? {8}default: '(\d)'/gm)].map(m => Number(m[1]))).toEqual([shards, shards]);
    expect(sh).toContain('MemAvailable');
  });

  it('merges every shard back in target order, with their gate inputs and expiries', () => {
    dir = mkdtempSync(join(tmpdir(), 'shards-'));
    for (const index of [1, 2, 3]) writeShard(index, 3);
    const merged = readShardResults<{ slug: string; status: string }, string, string>(dir, 3, slugs);
    expect(merged.rows.map(row => row.slug)).toEqual(slugs);
    expect(new Map(merged.gateInputs).get('e')).toBe('gate-e');
    expect(new Map(merged.processedExpiries).get('g')).toBe('exp-g');
  });

  it('fails closed when a shard is missing, covers other agencies, or repeats one', () => {
    dir = mkdtempSync(join(tmpdir(), 'shards-'));
    writeShard(1, 3);
    writeShard(3, 3);
    expect(() => readShardResults(dir, 3, slugs)).toThrow(/shard 2\/3 left no results/);
    writeShard(2, 3, { slugs: ['b'] });
    expect(() => readShardResults(dir, 3, slugs)).toThrow(/different agency list/);
    writeShard(2, 3, { rows: [{ slug: 'b', status: 'processed' }] });
    expect(() => readShardResults(dir, 3, slugs)).toThrow(/no result for 1 agencies \(e\)/);
    writeShard(2, 3, { rows: ['b', 'e', 'a'].map(slug => ({ slug, status: 'processed' })) });
    expect(() => readShardResults(dir, 3, slugs)).toThrow(/a appears in more than one shard/);
    writeShard(2, 2);
    expect(() => readShardResults(dir, 3, slugs)).toThrow(/is shard 2\/2, expected 2\/3/);
  });
});
