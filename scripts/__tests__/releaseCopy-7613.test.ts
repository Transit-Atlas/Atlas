// CIV-7613: cloud jobs share one copy of a release's files. What must hold: a second job reads almost nothing from R2, and the
// copy never answers for another release, a file rewritten since, or with bytes R2 never served.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck';
import { splitPaths } from '../../shared/mcpSplitStore';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../../shared/rules/paths';
import { LIST_AFTER, type Part, releaseCopy, releaseFolderOf } from '../ops/releaseCopy';

const MCP = releaseMcpPrefix('r1'), MANIFEST = `${MCP}/${splitPaths.manifest}`;
const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const names = Array.from({ length: 300 }, (_, i) => `${MCP}/agencies/a/rows/${i}.json`);

/** A stand-in for the bucket that counts what R2 would bill. */
function bucket() {
  const files = new Map<string, { text: string; written: number; etag?: string }>();
  let clock = 0;
  const put = (key: string, text: string, etag?: string) => { files.set(key, { text, written: ++clock, etag }); };
  for (const key of names) put(key, `text of ${key}`);
  put(MANIFEST, 'manifest 1');
  return { files, put, reads: 0, lists: 0 };
}
type Bucket = ReturnType<typeof bucket>;

function job(b: Bucket, parts: Part[] = [], over: Partial<Parameters<typeof releaseCopy>[0]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-copy-')), warned: string[] = [];
  const copy = releaseCopy({
    dir,
    parts: async () => [...parts],
    warn: text => { warned.push(text); },
    async list(folder) { b.lists++; return new Map([...b.files].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, f]) => [k, f.etag ?? md5(f.text)])); },
    async written(key) { b.reads++; return String(b.files.get(key)?.written ?? null); },
    async download(key, to) {
      b.reads++;
      const f = b.files.get(key);
      if (!f) throw Object.assign(new Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
      writeFileSync(to, f.text);
      return { ContentLength: Buffer.byteLength(f.text), ETag: `"${f.etag ?? md5(f.text)}"`, ContentType: 'application/json' };
    },
    ...over,
  });
  const read = async (key: string) => readFileSync((await copy.file(key)).file, 'utf8');
  return { dir, copy, read, warned, all: async () => { const out: string[] = []; for (const key of names) out.push(await read(key)); return out; } };
}
/** What a job leaves for later ones, as cloud-job-share.sh packs it. */
const left = (dir: string, id = '1'): Part => ({
  async load(into) {
    for (const name of readdirSync(join(dir, 'new'))) cpSync(join(dir, 'new', name), join(into, name === 'index.jsonl' ? `index-${id}.jsonl` : name));
  },
});
const right = (b: Bucket) => names.map(key => b.files.get(key)!.text);
const spent = async (b: Bucket, run: () => Promise<unknown>) => { const before = b.reads; await run(); return b.reads - before; };

describe('cloud jobs share one copy of a release (CIV-7613)', () => {
  it('lets a second job read almost nothing from R2', async () => {
    const b = bucket(), first = job(b);
    expect(await first.all()).toEqual(right(b));
    expect(b.reads).toBe(names.length + 1);
    const second = job(b, [left(first.dir)]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(LIST_AFTER + 1);
    expect(got).toEqual(right(b));
    expect(second.copy.answered()).toBe(names.length - LIST_AFTER);
  });

  it('reads a file rewritten since the copy was made from R2, and only that one', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    b.put(names[200], 'rebuilt this morning');
    const second = job(b, [left(first.dir)]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(LIST_AFTER + 2);
    expect(got[200]).toBe('rebuilt this morning');
    expect(got).toEqual(right(b));
  });

  it('sees a rebuild that finishes while a job runs, as soon as the public address would', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    let time = 0;
    const second = job(b, [left(first.dir)], { now: () => time });
    await second.all();
    b.put(names[200], 'rebuilt while the job ran');
    b.put(MANIFEST, 'manifest 1'); // the same text sent again: when it was written is what counts
    time = MCP_FILE_CACHE_SECONDS * 1000;
    expect(await second.read(names[200])).toBe('rebuilt while the job ran');
    const lists = b.lists;
    time *= 2;
    await second.read(names[201]);
    expect(b.lists).toBe(lists); // no rebuild since: the manifest is asked for, the folder isn't listed again
  });

  it("never answers for another release's file, nor with bytes that aren't the ones R2 lists", async () => {
    const b = bucket(), first = job(b);
    await first.all();
    const other = names.map(key => key.replace(MCP, releaseMcpPrefix('r2')));
    for (const key of other) b.put(key, `r2's ${key}`);
    writeFileSync(join(first.dir, 'new', md5(b.files.get(names[250])!.text)), 'not what R2 served');
    const second = job(b, [left(first.dir)]);
    for (const key of other) expect(await second.read(key)).toBe(`r2's ${key}`);
    expect(second.copy.answered()).toBe(0);
    expect(await second.all()).toEqual(right(b));
  });

  it('still answers from R2 when the listing or the copy fails', async () => {
    const b = bucket();
    const unlisted = job(b, [], { list: async () => { throw new Error('no list'); } });
    expect(await unlisted.all()).toEqual(right(b));
    expect(unlisted.warned).toHaveLength(1);
    const broken = job(b, [{ load: async () => { throw new Error('gone'); } }]);
    expect(await broken.all()).toEqual(right(b));
    const none = job(b, [], { parts: async () => { throw new Error('no token'); } });
    expect(await none.all()).toEqual(right(b));
  });

  it('lists nothing and fetches no copy for a job after a few files', async () => {
    const b = bucket(), small = job(b, [{ load: async () => { throw new Error('not wanted'); } }]);
    for (const key of names.slice(0, LIST_AFTER)) await small.read(key);
    expect([b.reads, b.lists, small.warned.length]).toEqual([LIST_AFTER, 0, 0]);
  });

  it('downloads a pack once for reads made together and later, and tries again after a failure (CIV-7608)', async () => {
    const b = bucket(), pack = `${MCP}/agencies/a/rows-1a.pack`;
    b.put(pack, 'packed');
    let fail = true;
    const one = job(b, [], { download: async (key, to) => { b.reads++; if (key.includes('b.pack') && fail) throw new Error('503'); writeFileSync(to, 'packed'); return { ETag: `"${md5('packed')}"` }; } });
    await Promise.all([one.read(pack), one.read(pack), one.read(pack)]);
    await one.read(pack);
    expect(b.reads).toBe(1);
    await expect(one.read('x/b.pack')).rejects.toThrow('503');
    fail = false;
    expect(await one.read('x/b.pack')).toBe('packed');
  });

  it('keeps only the files of a release, and none sent to R2 in several pieces', async () => {
    expect(releaseFolderOf(names[0])).toBe(MCP);
    expect(releaseFolderOf(`${releaseAgenciesPrefix('r1')}/stm.json`)).toBe(releaseAgenciesPrefix('r1'));
    for (const key of ['atlas/release.json', 'atlas/releases/r1/atlas.pmtiles', 'atlas/releases/r1/mcp', 'gtfs/raw/a.zip', `x/${names[0]}`]) expect(releaseFolderOf(key), key).toBeNull();
    const b = bucket(), one = job(b);
    b.put(names[0], 'a big one', `${md5('a')}-4`);
    b.put('x/rows-1.pack', 'not a release file');
    expect(await one.read(names[0])).toBe('a big one');
    expect(await one.read('x/rows-1.pack')).toBe('not a release file');
    expect(existsSync(join(one.dir, 'new/index.jsonl'))).toBe(false);
  });

  // The real script and tar: what one job packs is what the next one reads.
  it('packs what a job read, and nothing for a job that read a few files', async () => {
    const b = bucket(), first = job(b), work = mkdtempSync(join(tmpdir(), 'release-share-'));
    await first.all();
    writeFileSync(join(first.dir, 'new/9.part'), 'half a download');
    const share = (dir: string, archive: string) => execFileSync('bash', [resolve('scripts/ops/cloud-job-share.sh'), join(dir, 'new'), join(work, archive)], { env: { ...process.env, GITHUB_OUTPUT: join(work, `${archive}.out`), GITHUB_RUN_ID: '77' }, encoding: 'utf8' });
    share(first.dir, 'a.tar.zst');
    expect(readFileSync(join(work, 'a.tar.zst.out'), 'utf8')).toBe('share=1\n');
    const part: Part = { async load(into) { execFileSync('tar', ['-xf', join(work, 'a.tar.zst'), '-C', into]); } };
    const second = job(b, [part]);
    expect(await spent(b, async () => { expect(await second.all()).toEqual(right(b)); })).toBe(LIST_AFTER + 1);
    expect(readdirSync(join(second.dir, 'shared')).filter(n => n.endsWith('.part') || n === 'files')).toEqual([]);
    const small = job(b);
    await small.read(names[0]);
    share(small.dir, 'b.tar.zst');
    expect(existsSync(join(work, 'b.tar.zst'))).toBe(false);
    mkdirSync(join(work, 'none/new'), { recursive: true });
    expect(() => share(join(work, 'none'), 'c.tar.zst')).not.toThrow();
  });
});
