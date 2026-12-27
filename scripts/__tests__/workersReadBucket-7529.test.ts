import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importGraph } from '../importGraph';

/**
 * CIV-7529: a Worker reads our own data from the bucket, never at its public address. Cloudflare's bot check can refuse a
 * Worker that asks there, and three times one did, or could have: Live's route files (CIV-4013), shared map pictures
 * (CIV-7253) and the Live reader's agency names (CIV-7529).
 */
const ROOT = resolve(__dirname, '../..');
const WORKERS = readdirSync(resolve(ROOT, 'workers')).filter(w => existsSync(resolve(ROOT, 'workers', w, 'src/index.ts')));
const ADDRESS = /\b(?:DEFAULT_)?(?:BETA_)?R2_PUBLIC_URL\b|\bDATA_ORIGIN\b|\bgetAgencyDataUrl\(|data\.transitatlas\.fyi|\.r2\.dev\b/;
const codeLines = (file: string) => readFileSync(resolve(ROOT, file), 'utf8').split('\n')
  .map((line, i) => ({ at: `${file}:${i + 1}`, line: line.trim() }))
  .filter(({ line }) => !/^(?:\*|\/\*|\/\/|import\b)/.test(line));

/** Every file a Worker loads that names a public data address, and why the Worker is not refused there. */
const NAMES_AN_ADDRESS: Record<string, string> = {
  'shared/rules/paths.ts': 'the addresses themselves; asks for nothing',
  'shared/config.ts': 'the addresses themselves; asks for nothing',
  'local-api/publishedFiles.ts': 'the Live reader sets its bucket (setPublishedFileSource); the address is for the Mac',
  'mcp/liveData.ts': 'the hosted MCP sets its bucket (useLiveReader); the address is for the local server',
  'mcp/onDemandTools.ts': 'EXCEPTION: the beta bucket at its own r2.dev address, not behind our bot check; no Worker is bound to that bucket',
  'api/share-image.ts': 'the site Worker hands it a reader of its bucket (readData)',
  'src/lib/dataRelease.ts': 'share-image takes its release check and address builder, not its reader',
  'workers/atlas-live-read/src/index.ts': 'the address is only turned into a bucket key (bucketGet)',
  'workers/atlas-mcp/src/index.ts': 'the address is only turned into a bucket key (bucketGet)',
  'workers/atlas-site-test/src/index.ts': 'the address is only turned into a bucket key (readDataFrom)',
};

describe('Workers read our own data from the bucket, not at its public address (CIV-7529)', () => {
  const graphs = new Map(WORKERS.map(w => [w, importGraph(ROOT, [`workers/${w}/src/index.ts`], { types: false })]));

  it('finds the Workers and follows their imports', () => {
    expect(WORKERS).toEqual(expect.arrayContaining(['atlas-live-read', 'atlas-mcp', 'atlas-site-test', 'gtfs-rt-archiver']));
    expect(graphs.get('atlas-live-read')).toContain('local-api/publishedFiles.ts');
    expect(graphs.get('atlas-site-test')).toContain('api/share-image.ts');
  });

  it('every file a Worker loads that names a public data address is listed with its reason', () => {
    const naming = new Set([...graphs.values()].flat().filter(f => /\.(?:ts|js|mjs)$/.test(f) && codeLines(f).some(l => ADDRESS.test(l.line))));
    expect([...naming].sort()).toEqual(Object.keys(NAMES_AN_ADDRESS).sort());
  });

  it('a Worker hands its bucket to every release read it makes', () => {
    const calls = WORKERS.flatMap(w => graphs.get(w)!.filter(f => f.startsWith(`workers/${w}/`)).flatMap(codeLines))
      .filter(({ line }) => /\b(?:checkMcpRelease|urlReader)\(/.test(line));
    expect(calls.length).toBeGreaterThanOrEqual(5);
    // MCP_DATA_BASE is a folder on this computer, for local testing.
    expect(calls.filter(({ line }) => !/, get\)/.test(line) && !line.includes('urlReader(env.MCP_DATA_BASE)')).map(c => `${c.at}: ${c.line}`)).toEqual([]);
  });

  it('the Live reader, the hosted MCP and the site are bound to the data bucket wherever they serve', () => {
    for (const file of ['atlas-live-read/wrangler.jsonc', 'atlas-mcp/wrangler.jsonc', 'atlas-site-test/wrangler.live.jsonc', 'atlas-site-test/wrangler.beta.jsonc', 'atlas-site-test/wrangler.jsonc']) {
      expect(readFileSync(resolve(ROOT, 'workers', file), 'utf8'), file).toMatch(/"binding": "ATLAS_DATA",\s*"bucket_name": "atlas"/);
    }
  });
});
