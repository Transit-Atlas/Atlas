import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bucketGet } from '../../bucketReaders';
import { splitPaths, splitUrl } from '../../../shared/mcpSplitStore';

// CIV-3165: the hosted MCP reads the published release through its R2 binding (ATLAS_DATA), and the Live files through
// MCP_LIVE and MCP_LIVE_ARCHIVE. It only ever reads them: no write, delete or upload call may appear in its code.
const SRC = 'workers/atlas-mcp/src';
const FILES = [
  ...readdirSync(SRC).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts')).map(f => `${SRC}/${f}`),
  'workers/bucketReaders.ts',
  'mcp/liveNowData.ts',
  'mcp/liveData.ts',
  'shared/mcpSplitStore.ts',
  'shared/mcpRelease.ts',
];
const WRITE = /\.(put|createMultipartUpload|resumeMultipartUpload)\(|(ATLAS_DATA|MCP_LIVE\w*|[bB]ucket)!?\??\.delete\(/;

describe('hosted MCP buckets are read only (CIV-3165)', () => {
  it('no R2 write, delete or upload call in the Worker or the readers it bundles', () => {
    const hits = FILES.flatMap(f => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, n: i + 1, line })))
      .filter(({ line }) => WRITE.test(line))
      .map(({ f, n, line }) => `${f}:${n}: ${line.trim()}`);
    expect(hits).toEqual([]);
  });

  it('wrangler.jsonc binds the data bucket the release pointer lives in', () => {
    expect(readFileSync('workers/atlas-mcp/wrangler.jsonc', 'utf8')).toMatch(/"binding": "ATLAS_DATA", "bucket_name": "atlas"/);
  });

  it('bucketGet reads the key of the URL path, and answers 404 for a missing one', async () => {
    const asked: string[] = [];
    const bucket = { get: async (key: string) => { asked.push(key); return key === 'atlas/release.json' ? { body: JSON.stringify({ releaseId: 'r1' }) } : null; } } as unknown as R2Bucket;
    const get = bucketGet(bucket);
    const ok = await get('https://data.transitatlas.fyi/atlas/release.json', { cf: { cacheTtl: 60 } } as RequestInit);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ releaseId: 'r1' });
    expect((await get(new URL('https://data.transitatlas.fyi/atlas/releases/r1/mcp/manifest.json'))).status).toBe(404);
    expect(asked).toEqual(['atlas/release.json', 'atlas/releases/r1/mcp/manifest.json']);
  });

  it('bucketGet reads the key a file was uploaded under, for a path splitUrl encoded (CIV-3310, #1999)', async () => {
    const path = splitPaths.rows('translink', 'Weekday', 'id:30053');
    const uploaded = `atlas/releases/r1/mcp/${path}`; // releaseMcpFiles.ts uploads each file under its path as written
    const bucket = { get: async (key: string) => (key === uploaded ? { body: '{"rows":[]}' } : null) } as unknown as R2Bucket;
    expect((await bucketGet(bucket)(splitUrl('https://data.transitatlas.fyi/atlas/releases/r1/mcp', path))).status).toBe(200);
  });
  it('bucketGet reads one byte range of a pack for a Range header (CIV-6370 fix 3)', async () => {
    const asked: unknown[] = [];
    const bucket = { get: async (key: string, opts?: { range?: { offset: number; length: number } }) => { asked.push([key, opts?.range]); return { body: '{"rows":[1]}' }; } } as unknown as R2Bucket;
    const res = await bucketGet(bucket)('https://data.transitatlas.fyi/atlas/releases/r1/mcp/agencies/stm/rows.pack', { headers: { Range: 'bytes=10-21' } });
    expect(res.status).toBe(206);
    expect(asked).toEqual([['atlas/releases/r1/mcp/agencies/stm/rows.pack', { offset: 10, length: 12 }]]);
  });
});
