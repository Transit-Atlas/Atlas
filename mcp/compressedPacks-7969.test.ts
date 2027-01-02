import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compressed, compressPacks } from '../pipeline/compressedFiles';
import { isPackFile, packAware, packFiles, packIndexPath, splitPaths, urlReader } from '../shared/mcpSplitStore';
import { bucketGet } from '../workers/bucketReaders';
import { folderReader } from './folderReader';
import { packHash } from './packFolder';

/** CIV-7969: each file in a pack can be compressed on its own, and every reader gives it back as built. */
type Files = Map<string, string | Uint8Array>;
const rows = (n: number) => ({ rows: [{ routeId: `r${n}`, label: 'Montréal → Côte-des-Neiges' }], names: { s1: 'Gare Saint-Lambert' } });
const logical: Array<[string, unknown]> = [
  [splitPaths.manifest, { releaseId: 'release-a', builtAt: 'x', agencies: ['stm', 'translink'] }],
  [splitPaths.summary('stm', 'Weekday'), [{ name: '51' }]],
  [splitPaths.rows('stm', 'Weekday', '51'), rows(1)],
  [splitPaths.rows('stm', 'Saturday', '51'), rows(2)],
  [splitPaths.rows('translink', 'Weekday', 'id:30053'), rows(3)],
  [splitPaths.timetableShard('stm', 0), { places: { a: [1] } }],
  [splitPaths.historyRoute('stm', 0), { routeShortName: '51' }],
];
const texts = logical.map(([p, v]) => [p, JSON.stringify(v)] as const);
const withPacks = (files: ReadonlyArray<readonly [string, string | Uint8Array]>): Files => new Map(files.map(([p, c]) => [p, p === splitPaths.manifest ? JSON.stringify({ ...JSON.parse(c as string), packs: true }) : c]));
const plain = () => withPacks(packFiles(texts, packHash)), squeezed = () => withPacks(packFiles(texts, packHash, compressed));

const bytesOf = (content: string | Uint8Array) => (typeof content === 'string' ? new TextEncoder().encode(content) : content);
const memory = (files: Files) => packAware(
  async p => (files.has(p) ? JSON.parse(files.get(p) as string) : null),
  async (p, offset, length) => (files.has(p) ? bytesOf(files.get(p)!).subarray(offset, offset + length) : null),
);
const at = (key: string) => key.replace(/^.*?releases\/[^/]+\/mcp\//, '');
const server = (files: Files, honourRange: boolean) => (async (input: RequestInfo | URL, init?: RequestInit) => {
  const content = files.get(at(new URL(String(input)).pathname.split('/').map(decodeURIComponent).join('/')));
  if (content == null) return new Response(null, { status: 404 });
  const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '');
  return range && honourRange ? new Response(bytesOf(content).slice(Number(range[1]), Number(range[2]) + 1), { status: 206 }) : new Response(bytesOf(content).slice());
}) as typeof fetch;

describe('a pack with its files compressed', () => {
  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });
  it('is made only with the switch on, and for a hosted MCP that reads it; a dry run makes it whatever that one reads', () => {
    const on = { ATLAS_COMPRESS_PACKS: '1' };
    expect([compressPacks(null, false, on), compressPacks('too old', false, on), compressPacks('too old', true, on)]).toEqual([true, false, true]);
    expect([compressPacks(null, false, {}), compressPacks(null, true, { ATLAS_COMPRESS_PACKS: '' })]).toEqual([false, false]);
  });

  const BASE = 'https://data.invalid/atlas/releases/release-a/mcp';

  it('reads back from memory, a folder, over HTTP with and without ranges, and from the bucket', async () => {
    const files = squeezed();
    expect(JSON.parse(files.get(packIndexPath('agencies/stm/rows.pack')) as string)).toMatchObject({ encoding: 'br' });
    dir = mkdtempSync(join(tmpdir(), 'mcp-packs-'));
    for (const [p, c] of files) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), c); }
    const bucket = { get: async (key: string, options?: { range?: { offset: number; length: number } }) => {
      const c = files.get(at(key));
      return c == null ? null : { body: options?.range ? bytesOf(c).slice(options.range.offset, options.range.offset + options.range.length) : bytesOf(c).slice() };
    } };
    const readers = { memory: memory(files), folder: folderReader(dir), ranges: urlReader(BASE, undefined, server(files, true)), 'no ranges': urlReader(BASE, undefined, server(files, false)), bucket: urlReader(BASE, undefined, bucketGet(bucket)) };
    for (const [name, read] of Object.entries(readers)) {
      for (const [p, v] of logical) if (p !== splitPaths.manifest) expect(await read(p), `${name}: ${p}`).toEqual(v);
      expect(await read(splitPaths.rows('stm', 'Sunday', '51')), name).toBeNull();
    }
  });

  it('while compression goes on or off in a live release: an index already read keeps its own pack', async () => {
    for (const [from, to] of [[plain(), squeezed()], [squeezed(), plain()]]) {
      const live = new Map(from), early = memory(live);
      expect(await early(splitPaths.rows('stm', 'Weekday', '51'))).toEqual(rows(1));
      const steps = [...to].filter(([p]) => p !== splitPaths.manifest).sort(([a], [b]) => Number(isPackFile(b)) - Number(isPackFile(a)));
      for (const [p, c] of steps) {
        live.set(p, c);
        for (const read of [early, memory(live)]) expect(await read(splitPaths.rows('stm', 'Saturday', '51'))).toEqual(rows(2));
      }
    }
  });

  it('a pack compressed in a way this code does not know is an error, never a wrong answer', async () => {
    const files = squeezed(), index = packIndexPath('agencies/stm/rows.pack');
    files.set(index, JSON.stringify({ ...JSON.parse(files.get(index) as string), encoding: 'zstd' }));
    await expect(memory(files)(splitPaths.rows('stm', 'Weekday', '51'))).rejects.toThrow('cannot unpack: zstd');
  });
});
