/**
 * CIV-5878 (Ryan, 2026-12-15: "we can send him a link with MCP for Live for Spokane but also static enabled anywhere"):
 * Spokane's Live answers reach the hosted MCP for one tester link only, the one whose own rows open it. Every other link,
 * the public MCP and every other reader keep it out, and nothing else can open it.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LIVE_ARCHIVE_SLUGS, MAC_ONLY_ANALYSIS_SLUGS, linkLiveSlugs, liveAnalysisReadable, liveArchiveSlugsNow, recordingSlugsNow,
  requestLiveExtra, useRequestLiveSlugs,
} from '../shared/liveAccess';
import { routeIsRecorded } from '../shared/liveCoverage';
import { splitLiveReader } from './liveData';
import worker, { MacLiveRead } from '../workers/atlas-live-read/src/index';
import { LIVE_READ_ANALYSIS_ONLY } from '../shared/liveWording';
import { rowsOfLink } from '../workers/atlas-mcp/src/index';

afterEach(() => useRequestLiveSlugs(() => []));

describe('Spokane Live opens for one tester link only (CIV-5878)', () => {
  it('Spokane is the Mac-only Live agency, and the public lists leave it out', () => {
    expect(MAC_ONLY_ANALYSIS_SLUGS).toContain('spokane');
    expect(LIVE_ARCHIVE_SLUGS).not.toContain('spokane');
    expect(liveArchiveSlugsNow()).not.toContain('spokane');
    expect(liveAnalysisReadable('spokane')).toBe(false);
  });

  it('a link opens it only through a row naming Spokane with a Live kind', () => {
    expect(linkLiveSlugs([{ city: 'Spokane', kinds: ['schedules', 'live-now'] }])).toEqual(['spokane']);
    expect(linkLiveSlugs([{ city: ' spokane ', kinds: ['live-past'] }])).toEqual(['spokane']);
    expect(linkLiveSlugs([{ city: 'Spokane', kinds: ['schedules', 'history'] }])).toEqual([]);
    expect(linkLiveSlugs([{ city: 'Seattle', kinds: ['live-now'] }])).toEqual([]);
    expect(linkLiveSlugs([])).toEqual([]);
    expect(linkLiveSlugs(rowsOfLink('[{"city":"Spokane","kinds":"[\\"live-now\\"]"}]'))).toEqual(['spokane']);
    expect(rowsOfLink(null)).toEqual([]);
    expect(rowsOfLink('not json')).toEqual([]);
  });

  it('only Mac-only agencies can be opened, and only for the request that opens them', async () => {
    useRequestLiveSlugs(() => ['ttc', 'nyc-ferry', 'not-an-agency']);
    expect(requestLiveExtra()).toEqual([]);
    useRequestLiveSlugs(() => ['spokane']);
    expect(liveArchiveSlugsNow()).toContain('spokane');
    expect(recordingSlugsNow()).toContain('spokane');
    expect(liveAnalysisReadable('spokane')).toBe(true);
    expect(routeIsRecorded('spokane', ['1'])).toBe(true);
    useRequestLiveSlugs(() => []);
    expect(routeIsRecorded('spokane', ['1'])).toBe(false);
  });

  it('the private bucket\'s Spokane files are read only for the request that opens it', async () => {
    const read = splitLiveReader(async key => (key.includes('index') ? { agencies: { spokane: { figures: true } } } : { key }));
    expect(await read.coverage('spokane')).toBeNull();
    expect(await read.manifest('spokane')).toBeNull();
    expect(await read.route('spokane', '1')).toBeNull();
    useRequestLiveSlugs(() => ['spokane']);
    expect(await read.coverage('spokane')).not.toBeNull();
    expect(await read.manifest('spokane')).not.toBeNull();
  });

  it('the Live reader refuses Spokane on the web and serves it only through the MacLiveRead entrypoint', async () => {
    const env = { LIVE_ARCHIVE: { get: async () => null }, MCP_LIVE: { get: async () => null } } as never;
    const url = 'https://x.test/live/stop?agency=spokane&stop=PLZBAY8';
    const web = await worker.fetch(new Request(url), env);
    expect([web.status, ((await web.json()) as { error: string }).error]).toEqual([404, LIVE_READ_ANALYSIS_ONLY]);
    const mac = await new MacLiveRead({} as never, env).fetch(new Request(url)).catch(() => null);
    const body = mac ? await mac.clone().json().catch(() => ({})) as { error?: string } : {};
    expect(body.error).not.toBe(LIVE_READ_ANALYSIS_ONLY);
  });

  it('nothing but the hosted MCP sets a request\'s Live agencies or calls the Mac entrypoint', () => {
    const files = execSync('git ls-files src shared mcp local-api api workers scripts pipeline', { encoding: 'utf8' }).split('\n')
      .filter(f => /\.(ts|tsx|mts|mjs|jsonc)$/.test(f) && !/\.test\.|__tests__\//.test(f));
    const using = (re: RegExp) => files.filter(f => re.test(readFileSync(f, 'utf8'))).sort();
    expect(using(/useRequestLiveSlugs\(/)).toEqual(['workers/atlas-mcp/src/index.ts']);
    expect(using(/LIVE_READ_MAC/)).toEqual(['workers/atlas-live-read/src/index.ts', 'workers/atlas-mcp/src/index.ts', 'workers/atlas-mcp/wrangler.jsonc']);
    expect(using(/MacLiveRead/)).toEqual(['workers/atlas-live-read/src/index.ts', 'workers/atlas-mcp/src/index.ts', 'workers/atlas-mcp/wrangler.jsonc']);
  });
});
