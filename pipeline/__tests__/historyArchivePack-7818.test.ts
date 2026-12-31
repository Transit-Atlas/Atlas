import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { packedHistoryArchive, readPack, type PackDeps } from '../historyArchivePack';
import { reprocessArchivePick } from '../archivePick';

vi.mock('../feedDates.js', () => ({ peekFeedDates: async () => ({ feedStart: '20260101', feedExpiry: '20270101', feedVersion: null, feedInfoEnd: null }) }));

const md5 = (s: string) => createHash('md5').update(s).digest('hex');

function storage(files: Record<string, string>) {
  const s = { files, pack: null as Buffer | null, gets: [] as string[], puts: 0, log: [] as string[], etags: {} as Record<string, string> };
  const deps: PackDeps = {
    list: async prefix => Object.keys(s.files).filter(k => k.startsWith(prefix)).map(key => ({ key, etag: s.etags[key] ?? md5(s.files[key]) })),
    get: async key => { s.gets.push(key); return s.files[key] ?? null; },
    getPack: async () => s.pack,
    putPack: async body => { s.puts++; s.pack = body; },
  };
  /** One build: lists both folders, reads every file, saves. */
  const build = async () => {
    s.gets = [];
    const archive = await packedHistoryArchive(deps, line => s.log.push(line));
    const out: Record<string, string | null> = {};
    for (const key of [...await archive.list('history/'), ...await archive.list('history-v2/')]) out[key] = await archive.get(key);
    await archive.save();
    return out;
  };
  return { s, deps, build };
}
const FILES = { 'history/a/1/20250101.json': '{"headway":10}', 'history/a/2/20250101.json': '{\n  "routeLongName": "Côte"\n}', 'history-v2/a/20250101.json': '{"version":2}' };

describe('the packed copy of the History files (CIV-7818)', () => {
  it('the first build reads and packs every file; the next reads none and writes nothing', async () => {
    const { s, build } = storage({ ...FILES });
    expect(await build()).toEqual(FILES);
    expect([s.gets.length, s.puts]).toEqual([3, 1]);
    expect(await build()).toEqual(FILES);
    expect([s.gets.length, s.puts]).toEqual([0, 1]);
  });

  it('a changed file and a new one are read from storage, a removed one leaves the copy', async () => {
    const { s, build } = storage({ ...FILES });
    await build();
    s.files = { 'history/a/1/20250101.json': '{"headway":15}', 'history-v2/a/20250101.json': '{"version":2}', 'history/b/9/20260101.json': '{}' };
    expect(await build()).toEqual(s.files);
    expect(s.gets.sort()).toEqual(['history/a/1/20250101.json', 'history/b/9/20260101.json']);
    expect([...readPack(s.pack!).keys()].sort()).toEqual(Object.keys(s.files).sort());
  });

  it('a copy whose bytes are not what storage lists is not used', async () => {
    const { s, build } = storage({ ...FILES });
    const key = 'history/a/1/20250101.json';
    s.pack = gzipSync(`${JSON.stringify([key, md5(FILES[key]), '{"headway":99}'])}\n`);
    expect(await build()).toEqual(FILES);
    expect(s.gets).toContain(key);
  });

  it('a file storage has no plain hash for is read every time, never packed', async () => {
    const { s, build } = storage({ ...FILES });
    s.etags['history-v2/a/20250101.json'] = 'abc-2';
    await build();
    expect(await build()).toEqual(FILES);
    expect(s.gets).toEqual(['history-v2/a/20250101.json']);
  });

  it.each([['damaged', () => Buffer.from('not gzip')], ['cut short', () => gzipSync('["history/a/1/20250101.json","x","{}"]')]])('a %s copy leaves every read to storage, and says so', async (_, pack) => {
    const { s, build } = storage({ ...FILES });
    s.pack = pack();
    expect(await build()).toEqual(FILES);
    expect(s.gets).toHaveLength(3);
    expect(s.log.join()).toContain("can't be used");
  });

  it('a build that only listed one folder leaves the other folders in the copy', async () => {
    const { s, deps, build } = storage({ ...FILES });
    await build();
    s.files['history/c/1/20260101.json'] = '{}';
    const archive = await packedHistoryArchive(deps, () => {});
    for (const key of await archive.list('history/')) await archive.get(key);
    await archive.save();
    expect(readPack(s.pack!).has('history-v2/a/20250101.json')).toBe(true);
  });

  it('a copy that can\'t be written does not fail the build; a storage read that fails still does', async () => {
    const { s, deps, build } = storage({ ...FILES });
    deps.putPack = async () => { throw new Error('refused'); };
    expect(await build()).toEqual(FILES);
    expect(s.log.join()).toContain('was not written (refused)');
    deps.get = async () => { throw new Error('storage is down'); };
    await expect(build()).rejects.toThrow('storage is down');
  });
});

describe('a rebuild downloads the zip it picks once (CIV-7818)', () => {
  it('the pick hands over the zip it read', async () => {
    const at = (d: string) => new Date(`${d}T12:00:00Z`), reads: string[] = [];
    const pick = await reprocessArchivePick(
      [{ key: 'gtfs/archive/x/20260601-a.zip', lastModified: at('2026-05-01') }, { key: 'gtfs/archive/x/20270101-b.zip', lastModified: at('2026-12-01') }],
      {}, '20261209', async key => { reads.push(key); return Buffer.from(key); });
    expect(pick).toMatchObject({ key: 'gtfs/archive/x/20270101-b.zip', body: Buffer.from('gtfs/archive/x/20270101-b.zip') });
    expect(reads).toEqual(['gtfs/archive/x/20270101-b.zip']);
  });
});
