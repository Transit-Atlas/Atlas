import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isPackFile, mcpPackOf, mcpReuseGroup, packAware, packFiles, packIndexPath, splitPaths, splitStore, urlReader, type SplitManifest } from '../mcpSplitStore';
import { folderReader } from '../../mcp/folderReader';
import { packHash } from '../../mcp/packFolder';

// CIV-6370 fix 3: a release's per-route files sit in one pack per agency, and every reader gives each file back as built.
const rows = (n: number) => ({ rows: [{ routeId: `r${n}`, headwayByPeriod: { midday: 10 + n }, label: 'Montréal → Côte-des-Neiges' }], names: { s1: 'Gare Saint-Lambert' } });
const logical: Array<[string, unknown]> = [
  [splitPaths.manifest, { releaseId: 'release-a', builtAt: 'x', agencies: ['stm', 'translink'] } satisfies SplitManifest],
  [splitPaths.summary('stm', 'Weekday'), [{ name: '51' }]],
  [splitPaths.rows('stm', 'Weekday', '51'), rows(1)],
  [splitPaths.rows('stm', 'Saturday', '51'), rows(2)],
  [splitPaths.rows('translink', 'Weekday', 'id:30053'), rows(3)],
  [splitPaths.timetableIndex('stm'), { shards: 2 }],
  [splitPaths.timetableShard('stm', 0), { places: { a: [1] } }],
  [splitPaths.timetableShard('stm', 1), { places: { b: [2] } }],
  [splitPaths.historyIndex('stm'), [['51', null]]],
  [splitPaths.historyRoute('stm', 0), { routeShortName: '51' }],
  [splitPaths.historyRoute('stm', 1), { routeShortName: '80' }],
  [splitPaths.historyNetwork('stm'), { years: [2024] }],
];
const texts = logical.map(([p, v]) => [p, JSON.stringify(v)] as const);
const packedRelease = (files: ReadonlyArray<readonly [string, string]> = texts) => new Map(packFiles(files, packHash).map(([p, t]) => [p, p === splitPaths.manifest ? JSON.stringify({ ...JSON.parse(t), packs: true }) : t]));

describe('pack layout', () => {
  it('packs every per-route file inside its agency\'s own folder, so reuse groups are unchanged', () => {
    expect(mcpPackOf(splitPaths.rows('stm', 'Weekday', '51'))).toEqual({ pack: 'agencies/stm/rows.pack', name: 'Weekday/51.json' });
    expect(mcpPackOf(splitPaths.timetableShard('stm', 1))).toEqual({ pack: 'agencies/stm/timetable.pack', name: '1.json' });
    expect(mcpPackOf(splitPaths.historyRoute('stm', 0))).toEqual({ pack: 'history/stm/routes.pack', name: '0.json' });
    for (const p of [splitPaths.timetableIndex('stm'), splitPaths.historyIndex('stm'), splitPaths.historyNetwork('stm'), splitPaths.summary('stm', 'Weekday'), splitPaths.manifest]) expect(mcpPackOf(p)).toBeNull();
    for (const [p] of logical) { const at = mcpPackOf(p); if (at) { expect(mcpReuseGroup(at.pack)).toBe(mcpReuseGroup(p)); expect(mcpReuseGroup(packIndexPath(at.pack))).toBe(mcpReuseGroup(p)); } }
  });

  it('turns 7 per-route files into 4 packs (rows for two agencies, one timetable, one History) and their 4 indexes, leaving every other file as it was', () => {
    const packed = packFiles(texts, packHash);
    expect(packed).toHaveLength(logical.length - 7 + 8);
    expect(packed.map(([p]) => p).filter(p => !p.includes('.pack')).sort()).toEqual(texts.map(([p]) => p).filter(p => !mcpPackOf(p)).sort());
  });
});

describe('readers give each packed file back as built', () => {
  const memory = (files: Map<string, string>) => packAware(
    async p => (files.has(p) ? JSON.parse(files.get(p)!) : null),
    async (p, offset, length) => { const t = files.get(p); return t == null ? null : new TextDecoder().decode(new TextEncoder().encode(t).subarray(offset, offset + length)); },
  );

  it('in memory, with non-ASCII text in the packed files', async () => {
    const read = memory(packedRelease());
    for (const [p, v] of logical) if (p !== splitPaths.manifest) expect(await read(p)).toEqual(v);
    expect(await read(splitPaths.rows('stm', 'Sunday', '51'))).toBeNull();
  });

  it('reads a release without packs as before', async () => {
    const read = memory(new Map(texts));
    for (const [p, v] of logical) expect(await read(p)).toEqual(v);
  });

  // CIV-6257: the morning rebuild rewrites a live release's folder while the hosted MCP reads it, with its indexes already loaded.
  it('while a live release is rewritten: an index already read, a new index and a store opened midway all read whole files', async () => {
    const changed = texts.map(([p, t]) => [p, p === splitPaths.rows('stm', 'Saturday', '51') ? JSON.stringify({ ...rows(2), more: 'a longer row, so every later file in the pack moves' }) : t] as const);
    const next = packedRelease(changed), live = packedRelease();
    const early = memory(live);
    expect(await early(splitPaths.rows('stm', 'Weekday', '51'))).toEqual(rows(1));
    const steps = [...next].filter(([p]) => p !== splitPaths.manifest).sort(([a], [b]) => Number(isPackFile(b)) - Number(isPackFile(a)));
    for (const [p, t] of steps) {
      live.set(p, t);
      expect(await early(splitPaths.rows('stm', 'Weekday', '51'))).toEqual(rows(1));
      expect(await early(splitPaths.rows('stm', 'Saturday', '51'))).toEqual(rows(2));
      const midway = memory(live);
      expect(await midway(splitPaths.rows('stm', 'Weekday', '51'))).toEqual(rows(1));
      expect(await midway(splitPaths.rows('stm', 'Saturday', '51'))).toMatchObject(rows(2));
    }
    expect(await memory(live)(splitPaths.rows('stm', 'Saturday', '51'))).toHaveProperty('more');
  });

  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });
  it('from a folder (the local server and the gate)', async () => {
    dir = mkdtempSync(join(tmpdir(), 'mcp-packs-'));
    for (const [p, t] of packedRelease()) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); }
    const store = splitStore(folderReader(dir));
    expect(await store.routeRows!('stm', 'Saturday', '51')).toEqual(rows(2).rows);
    expect(await store.stopNames!('translink', 'Weekday', 'id:30053')).toEqual(rows(3).names);
    expect(await store.timetableShard!('stm', 1)).toEqual({ b: [2] });
    expect(await store.historyRoute('stm', 1)).toEqual({ routeShortName: '80' });
  });

  const server = (files: Map<string, string>, honourRange: boolean, seen: string[] = []) => (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const key = url.pathname.replace(/^\/+/, '').split('/').map(decodeURIComponent).join('/');
    seen.push(key);
    const t = files.get(key.replace(/^.*?releases\/[^/]+\/mcp\//, ''));
    if (t == null) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '');
    const bytes = new TextEncoder().encode(t);
    if (range && honourRange) return new Response(bytes.subarray(Number(range[1]), Number(range[2]) + 1), { status: 206 });
    return new Response(bytes, { status: 200 });
  }) as typeof fetch;

  it('over HTTP with a Range header, and from a server that ignores it', async () => {
    for (const honour of [true, false]) {
      const store = splitStore(urlReader('https://data.invalid/atlas/releases/release-a/mcp', undefined, server(packedRelease(), honour)));
      expect(await store.routeRows!('translink', 'Weekday', 'id:30053')).toEqual(rows(3).rows);
      expect(await store.historyRoute('stm', 0)).toEqual({ routeShortName: '51' });
    }
  });

  it('follows a reused group to the release that holds its pack', async () => {
    const files = packedRelease();
    files.set(splitPaths.manifest, JSON.stringify({ ...JSON.parse(files.get(splitPaths.manifest)!), reuse: { 'agencies/stm': 'release-old' } }));
    const seen: string[] = [];
    const store = splitStore(urlReader('https://data.invalid/atlas/releases/release-a/mcp', undefined, server(files, true, seen)));
    expect(await store.routeRows!('stm', 'Weekday', '51')).toEqual(rows(1).rows);
    expect(seen.some(k => /^atlas\/releases\/release-old\/mcp\/agencies\/stm\/rows-[0-9a-f]{32}\.pack$/.test(k))).toBe(true);
    expect(seen).toContain('atlas/releases/release-old/mcp/agencies/stm/rows.pack.json');
  });
});
