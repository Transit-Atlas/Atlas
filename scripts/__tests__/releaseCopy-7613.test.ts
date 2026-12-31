// CIV-7613: cloud jobs share one copy of a release's files. What must hold: a second job reads almost nothing from R2, and the
// copy never answers for another release, a file rewritten since, or with bytes R2 never served, and no job mixes old and new.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck';
import { splitPaths } from '../../shared/mcpSplitStore';
import { releaseAgenciesPrefix, releaseMcpPrefix } from '../../shared/rules/paths';
import { jobReadsText } from '../ops/cloudJobData';
import { KEEP_FREE, LIST_AFTER, listName, type Part, RETRY_MS, releaseCopy, releaseFolderOf, TRIES } from '../ops/releaseCopy';

const MCP = releaseMcpPrefix('r1'), MANIFEST = `${MCP}/${splitPaths.manifest}`;
const DATES = `${MCP}/${splitPaths.serviceDates}`;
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
type Source = Parameters<typeof releaseCopy>[0];

function job(b: Bucket, parts: Part[] = [], over: Partial<Source> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'release-copy-'));
  const copy = releaseCopy({
    dir,
    parts: async () => [...parts],
    async list(folder) { b.lists++; return new Map([...b.files].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, f]) => [k, { etag: f.etag ?? md5(f.text), written: f.written }])); },
    async written(key) { b.reads++; return String(b.files.get(key)?.written ?? null); },
    async download(key, to) {
      b.reads++;
      const f = b.files.get(key);
      if (!f) throw Object.assign(new Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
      writeFileSync(to, f.text);
      return { ContentLength: Buffer.byteLength(f.text), ETag: `"${f.etag ?? md5(f.text)}"`, ContentType: 'application/json' };
    },
    live: async () => MCP,
    room: () => 1e12,
    retryMs: 0,
    ...over,
  });
  const read = async (key: string) => readFileSync((await copy.file(key))!.file, 'utf8');
  return { dir, copy, read, all: async (of = names) => { const out: string[] = []; for (const key of of) out.push(await read(key)); return out; } };
}
/** What a job leaves for later ones, as cloud-job-share.sh packs it. */
const left = (dir: string, over: Partial<Part> = {}): Part => ({
  size: 1,
  async load(into) {
    for (const name of readdirSync(join(dir, 'new'))) cpSync(join(dir, 'new', name), join(into, name === 'index.jsonl' ? 'index-1.jsonl' : name));
  },
  ...over,
});
const right = (b: Bucket) => names.map(key => b.files.get(key)!.text);
const spent = async (b: Bucket, run: () => Promise<unknown>) => { const before = b.reads; await run(); return b.reads - before; };
/** The morning rebuild: the changed files, then the manifest. */
const rebuild = (b: Bucket, changes: Record<string, string>) => { for (const [key, text] of Object.entries(changes)) b.put(key, text); b.put(MANIFEST, 'manifest 1'); };

describe('cloud jobs share one copy of a release (CIV-7613)', () => {
  it('lets a second job read almost nothing from R2', async () => {
    const b = bucket(), first = job(b);
    expect(await first.all()).toEqual(right(b));
    expect(b.reads).toBe(names.length + 1);
    const second = job(b, [left(first.dir)]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(LIST_AFTER + 1);
    expect(got).toEqual(right(b));
    expect(second.copy.counts().answered).toBe(names.length - LIST_AFTER);
  });

  it('reads a file rewritten since the copy was made from R2, and only that one', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    rebuild(b, { [names[200]]: 'rebuilt this morning' });
    const second = job(b, [left(first.dir)]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(LIST_AFTER + 2);
    expect(got[200]).toBe('rebuilt this morning');
    expect(got).toEqual(right(b));
    expect(second.copy.counts().stopped).toBeNull();
  });

  describe('never mixes old and new files in one job', () => {
    const later = MCP_FILE_CACHE_SECONDS * 1000;
    it('stops when a file it was given is rewritten while it runs, even with every file in the copy', async () => {
      const b = bucket(), first = job(b);
      await first.all();
      let time = 1;
      const second = job(b, [left(first.dir)], { now: () => time });
      await second.all(names.slice(0, 100));
      rebuild(b, { [names[50]]: 'new' });
      time += later;
      await expect(second.read(names[150])).rejects.toThrow('rewritten while this job ran');
      await expect(second.read(names[151])).rejects.toThrow('rewritten');
      expect(jobReadsText(1, 1, second.copy.counts())).toContain('STOPPED: ');
    });
    it('stops at the first new file it meets, before it is given one', async () => {
      const b = bucket(), one = job(b);
      await one.all(names.slice(0, 100));
      rebuild(b, { [names[50]]: 'new', [names[100]]: 'new' });
      await expect(one.read(names[100])).rejects.toThrow('rewritten while this job ran');
    });
    it('stops when a file it read before the first listing was rewritten since', async () => {
      const b = bucket(), one = job(b);
      await one.all(names.slice(0, LIST_AFTER));
      rebuild(b, { [names[3]]: 'new' });
      await expect(one.read(names[100])).rejects.toThrow('rewritten while this job ran');
    });
    it('stops while a rebuild is under way, and when one stopped before its end', async () => {
      const b = bucket();
      b.put(names[200], 'sent, but the manifest is not');
      await expect(job(b).all()).rejects.toThrow('under way or stopped before its end');
      // An older release is not rebuilt: what a rebuild left there on its last day must not stop every job that reads it.
      expect(await job(b, [], { live: async () => releaseMcpPrefix('r2') }).all()).toEqual(right(b));
    });
    // CIV-7961: the daily deploy writes the table of dates a second after the manifest, so from then on every job was refused.
    it('goes on when only the table of dates is newer than the manifest, and still stops when another file is too', async () => {
      const b = bucket();
      b.put(DATES, 'dates 1');
      const first = job(b);
      expect(await first.all()).toEqual(right(b));
      expect(await first.read(DATES)).toBe('dates 1');
      expect(readdirSync(join(first.dir, 'lists'))).toHaveLength(1);
      b.put(names[200], 'sent, but the manifest is not');
      await expect(job(b).all()).rejects.toThrow('under way or stopped before its end');
    });
    it('gives the table of dates as storage has it now, when it was made again while the job ran or since an earlier job', async () => {
      const b = bucket();
      b.put(DATES, 'dates 1');
      const first = job(b);
      await first.all();
      expect(await first.read(DATES)).toBe('dates 1');
      b.put(DATES, 'dates 2');
      expect(await first.read(DATES)).toBe('dates 2');
      const list = readdirSync(join(first.dir, 'lists'))[0], second = job(b, [left(first.dir)], { kept: async name => (list === `${name}.json` ? readFileSync(join(first.dir, 'lists', list), 'utf8') : null) });
      const lists = b.lists;
      expect(await second.all()).toEqual(right(b));
      expect(b.lists).toBe(lists);
      expect(await second.read(DATES)).toBe('dates 2');
    });
    it('stops after any rebuild if it was given the manifest, which says where the other files are', async () => {
      const b = bucket(), one = job(b);
      await one.all([MANIFEST, ...names.slice(0, 100)]);
      b.put(names[200], 'new');
      b.put(MANIFEST, 'manifest 2');
      await expect(one.read(names[200])).rejects.toThrow('rewritten while this job ran');
    });
    it('checks again soon when a listing or the live pointer could not be read, and says so', async () => {
      const b = bucket();
      let time = 1, down = true;
      b.put(names[200], 'sent, but the manifest is not');
      const one = job(b, [], { now: () => time, live: async () => { if (down) throw new Error('503'); return MCP; } });
      await one.all(names.slice(0, 100));
      expect(one.copy.counts()).toMatchObject({ stopped: null, problems: ['a folder not listed (Error), so files rewritten meanwhile would not be noticed'] });
      down = false;
      time += RETRY_MS;
      await expect(one.read(names[150])).rejects.toThrow('Run it again once a rebuild has finished');
    });
    it('goes on after a rebuild that changed nothing it was given', async () => {
      const b = bucket(), one = job(b);
      await one.all(names.slice(0, 100));
      rebuild(b, { [names[200]]: 'new' });
      expect(await one.all()).toEqual(right(b));
      expect(one.copy.counts().stopped).toBeNull();
    });
  });

  it("never answers for another release's file, nor with bytes that aren't the ones R2 lists", async () => {
    const b = bucket(), first = job(b);
    await first.all();
    const other = names.map(key => key.replace(MCP, releaseMcpPrefix('r2')));
    for (const key of other) b.put(key, `r2's ${key}`);
    writeFileSync(join(first.dir, 'new', md5(b.files.get(names[250])!.text)), 'not what R2 served');
    const second = job(b, [left(first.dir)]);
    for (const key of other) expect(await second.read(key)).toBe(`r2's ${key}`);
    expect(second.copy.counts().answered).toBe(0);
    expect(await second.all()).toEqual(right(b));
  });

  it('never serves a download whose bytes are wrong or cut short: it is asked for once more, then refused', async () => {
    const b = bucket();
    let bad = 1;
    const wrong = { download: async (key: string, to: string) => { b.reads++; const { text } = b.files.get(key)!; writeFileSync(to, bad-- > 0 ? text.slice(0, 4) : text); return { ETag: `"${md5(text)}"` }; } };
    const one = job(b, [], wrong);
    expect(await one.read(names[0])).toBe(b.files.get(names[0])!.text);
    expect(b.reads).toBe(2);
    bad = 2;
    await expect(one.read(names[1])).rejects.toThrow('other bytes than its ETag');
    expect(readdirSync(join(one.dir, 'new')).filter(n => n.endsWith('.part'))).toEqual([]);
  });

  it("answers from R2 when earlier jobs' files take too long, and uses them once they are there", async () => {
    const b = bucket(), first = job(b);
    await first.all();
    let arrive = () => {};
    const slow = left(first.dir, { load: into => new Promise(done => { arrive = () => { void left(first.dir).load(into).then(done); }; }) });
    const second = job(b, [slow], { waitMs: 5 });
    expect(await second.all(names.slice(0, 40))).toEqual(right(b).slice(0, 40));
    expect(second.copy.counts().answered).toBe(0);
    arrive();
    await new Promise(done => { setTimeout(done, 200); });
    expect(await spent(b, () => second.all(names.slice(40)))).toBe(0);
    // One that never comes leaves every read to R2.
    const hung = job(b, [left(first.dir, { load: () => new Promise(() => {}) })], { waitMs: 1 });
    expect(await hung.all()).toEqual(right(b));
  });

  it('waits for a hung fetch once in a job, not at every read, and never for the manifest', async () => {
    const b = bucket(), hung: Part = { size: 1, load: () => new Promise(() => {}) }, timed = async (run: () => Promise<unknown>) => { const from = Date.now(); await run(); return Date.now() - from; };
    const one = job(b, [hung], { waitMs: 200, waitAllMs: 500 });
    await one.all(names.slice(0, LIST_AFTER));
    expect(await timed(() => one.read(MANIFEST))).toBeLessThan(100);
    const took = await timed(() => one.all()); // 300 reads one at a time: 60 s at 200 ms each
    expect(took).toBeGreaterThan(400);
    expect(took).toBeLessThan(2000);
  });

  it('leaves room on the disk: a copy that may not fit is not fetched, and with little left nothing is kept', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    const big = job(b, [left(first.dir, { size: 1e9 })], { room: () => KEEP_FREE + 5e9 });
    expect(await big.all()).toEqual(right(b));
    expect(big.copy.counts()).toMatchObject({ answered: 0, problems: ["no room for an earlier job's files"] });
    const full = job(b, [], { room: () => KEEP_FREE - 1 });
    expect(await full.copy.file(names[0])).toBeNull(); // the server streams it from R2
    expect(readdirSync(join(full.dir, 'new'))).toEqual([]);
  });

  it('tries a read that breaks off again, and says why, but never one R2 refuses', async () => {
    const b = bucket();
    let breaks = 2;
    const cut = { download: async (key: string, to: string) => {
      b.reads++;
      const { text } = b.files.get(key)!;
      writeFileSync(to, text.slice(0, 4)); // the body stops halfway, after R2 has answered
      if (breaks-- > 0) throw Object.assign(new Error('Premature close'), { code: 'ERR_STREAM_PREMATURE_CLOSE' });
      writeFileSync(to, text);
      return { ETag: `"${md5(text)}"` };
    } };
    const one = job(b, [], cut);
    expect(await one.read(names[0])).toBe(b.files.get(names[0])!.text);
    expect(b.reads).toBe(TRIES);
    expect(jobReadsText(3, 0, one.copy.counts())).toContain('Reads tried again: 2 (ERR_STREAM_PREMATURE_CLOSE).');
    breaks = TRIES;
    await expect(one.read(names[1])).rejects.toThrow('Premature close');
    expect(readdirSync(join(one.dir, 'new')).filter(n => n.endsWith('.part'))).toEqual([]);
    const gone = job(b);
    expect(await spent(b, async () => { await expect(gone.read(`${MCP}/agencies/a/none.json`)).rejects.toThrow('NoSuchKey'); })).toBe(1);
  });

  // The first real copy came from a job that stopped after 8,882 of 14,893 files.
  it('never takes the copy of a job that stopped partway for a whole one', async () => {
    const b = bucket(), stopped = job(b), had = 200;
    await stopped.all(names.slice(0, had));
    // Cut off while it wrote: half a file, and half a line that names a file it never got.
    writeFileSync(join(stopped.dir, 'new', '999.part'), 'half');
    appendFileSync(join(stopped.dir, 'new', 'index.jsonl'), `${JSON.stringify({ key: names[had], md5: md5(b.files.get(names[had])!.text) })}\n{"key":"${names[had + 1]}","md`);
    const partly = left(stopped.dir), second = job(b, [partly]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(names.length - had + LIST_AFTER + 1);
    expect(got).toEqual(right(b));
    // What the second job read fills the gap for the third, whichever copy comes first.
    for (const parts of [[left(second.dir), partly], [partly, left(second.dir)]]) {
      const third = job(b, parts);
      expect(await spent(b, async () => { got = await third.all(); })).toBe(LIST_AFTER + 1);
      expect(got).toEqual(right(b));
    }
  });

  it('still answers from R2 when the listing or the copy fails, and says so', async () => {
    const b = bucket();
    const unlisted = job(b, [], { list: async () => { throw Object.assign(new Error('https://secret.example/'), { code: 'ECONNRESET' }); } });
    expect(await unlisted.all()).toEqual(right(b));
    expect(unlisted.copy.counts().problems).toEqual(['a folder not listed (ECONNRESET), so files rewritten meanwhile would not be noticed']);
    const broken = job(b, [{ size: 1, load: async () => { throw new Error('gone'); } }]);
    expect(await broken.all()).toEqual(right(b));
    expect(broken.copy.counts().problems).toEqual(["an earlier job's files not read (Error)"]);
    const none = job(b, [], { parts: async () => { throw new Error('no token'); } });
    expect(await none.all()).toEqual(right(b));
  });

  it('lists nothing and fetches no copy for a job after a few files', async () => {
    const b = bucket(), small = job(b, [{ size: 1, load: async () => { throw new Error('not wanted'); } }]);
    for (const key of names.slice(0, LIST_AFTER)) await small.read(key);
    expect([b.reads, b.lists, small.copy.counts().problems.length]).toEqual([LIST_AFTER, 0, 0]);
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
    const part: Part = { size: 1, async load(into) { execFileSync('tar', ['-xf', join(work, 'a.tar.zst'), '-C', into]); } };
    const second = job(b, [part]);
    expect(await spent(b, async () => { expect(await second.all()).toEqual(right(b)); })).toBe(LIST_AFTER + 1);
    expect(readdirSync(join(second.dir, 'shared/0')).filter(n => n.endsWith('.part') || n === 'files')).toEqual([]);
    const small = job(b);
    await small.read(names[0]);
    share(small.dir, 'b.tar.zst');
    expect(existsSync(join(work, 'b.tar.zst'))).toBe(false);
    mkdirSync(join(work, 'none/new'), { recursive: true });
    expect(() => share(join(work, 'none'), 'c.tar.zst')).not.toThrow();
  });

  // CIV-7745: 45 jobs a day each listed the same MCP folder, about 46 billed requests a time.
  describe('one job lists a build of the release, and later jobs use its list', () => {
    /** The lists the jobs in these folders kept, found by name as the workflow's artifacts are. */
    const lists = (...dirs: string[]): Partial<Source> => ({
      kept: async name => { const at = dirs.map(d => join(d, 'lists', `${name}.json`)).find(f => existsSync(f)); return at ? readFileSync(at, 'utf8') : null; },
    });
    const keptBy = (dir: string) => readdirSync(join(dir, 'lists'));
    const listed = async (b: Bucket, run: () => Promise<unknown>) => { const before = b.lists; await run(); return b.lists - before; };

    it('lists nothing in a second job, which gets the same files', async () => {
      const b = bucket(), first = job(b);
      await first.all();
      const second = job(b, [left(first.dir)], lists(first.dir));
      let got: string[] = [];
      expect(await listed(b, async () => { got = await second.all(); })).toBe(0);
      expect(got).toEqual(right(b));
      expect(second.copy.counts()).toMatchObject({ answered: names.length - LIST_AFTER, stopped: null, problems: [] });
      expect(keptBy(second.dir)).toEqual([]);
    });

    it("lists again after the morning deploy rebuilds the release's files, gives the new one, and keeps the new list", async () => {
      const b = bucket(), first = job(b);
      await first.all();
      rebuild(b, { [names[200]]: 'rebuilt this morning' });
      const second = job(b, [left(first.dir)], lists(first.dir));
      let got: string[] = [];
      expect(await listed(b, async () => { got = await second.all(); })).toBe(1);
      expect(got[200]).toBe('rebuilt this morning');
      expect(got).toEqual(right(b));
      const third = job(b, [left(second.dir), left(first.dir)], lists(first.dir, second.dir));
      expect(await listed(b, async () => { got = await third.all(); })).toBe(0);
      expect(got).toEqual(right(b));
    });

    it('stops, and never mixes, when the files are being rewritten under a kept list', async () => {
      const b = bucket(), first = job(b);
      await first.all(names.slice(0, 100));
      // Under way: the manifest is still the old one, so the old list is found.
      b.put(names[50], 'new'); b.put(names[150], 'new');
      const second = job(b, [left(first.dir)], lists(first.dir));
      expect(await second.all(names.slice(60, 100))).toEqual(right(b).slice(60, 100));
      await expect(second.read(names[150])).rejects.toThrow('a rebuild of the release');
      await expect(second.read(names[61])).rejects.toThrow('a rebuild of the release');
      expect(keptBy(second.dir)).toEqual([]);
    });

    it('stops when the rebuild ends while it runs on a kept list', async () => {
      const b = bucket(), first = job(b);
      await first.all();
      let time = 1;
      const second = job(b, [left(first.dir)], { ...lists(first.dir), now: () => time });
      await second.all(names.slice(0, 100));
      rebuild(b, { [names[50]]: 'new' });
      time += MCP_FILE_CACHE_SECONDS * 1000;
      await expect(second.read(names[150])).rejects.toThrow('rewritten while this job ran');
    });

    it('stops when a file it read before finding the list is not the one listed', async () => {
      const b = bucket(), first = job(b);
      await first.all();
      b.put(names[3], 'new');
      const second = job(b, [left(first.dir)], lists(first.dir));
      await expect(second.all()).rejects.toThrow('rewritten while this job ran');
    });

    it('keeps no list of a build that is not finished, or that ended while it was listing', async () => {
      const b = bucket();
      b.put(names[200], 'new');
      const old = job(b, [], { live: async () => releaseMcpPrefix('r2') });
      await old.all();
      expect(keptBy(old.dir)).toEqual([]);
      const c = bucket();
      for (const f of c.files.values()) f.written *= 1000;
      const during = job(c, [], { async list(folder) {
        for (const [key, f] of c.files) if (key === names[200] || key === MANIFEST) f.written += 5_000_000;
        return new Map([...c.files].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, f]) => [k, { etag: md5(f.text), written: f.written }]));
      } });
      await during.all();
      expect(during.copy.counts().stopped).toBeNull();
      expect(keptBy(during.dir)).toEqual([]);
    });

    it('lists for itself when the kept list cannot be read or is not the one its name says, and says so', async () => {
      const b = bucket(), first = job(b);
      await first.all();
      const text = readFileSync(join(first.dir, 'lists', keptBy(first.dir)[0]), 'utf8');
      const other = JSON.stringify({ ...JSON.parse(text) as object, folder: releaseMcpPrefix('r2') }), older = JSON.stringify({ ...JSON.parse(text) as object, stamp: '1' });
      const all = JSON.parse(text) as { etags: Array<[string, string]> }, bare = JSON.stringify({ ...all, etags: all.etags.filter(([name]) => name !== splitPaths.manifest) });
      for (const kept of [async () => older, async () => { throw new Error('no answer'); }, async () => bare, async () => text.slice(0, 500), async () => other, async () => '{}']) {
        const second = job(b, [left(first.dir)], { kept });
        let got: string[] = [];
        expect(await listed(b, async () => { got = await second.all(); })).toBe(1);
        expect(got).toEqual(right(b));
        expect(second.copy.counts().problems.join()).toContain("an earlier job's list not read");
      }
    });

    it('keeps no list when R2 gives no time for the manifest, and shares none between jobs whose code differs', async () => {
      const b = bucket(), one = job(b, [], { written: async () => 'undefined' });
      await one.all();
      expect(keptBy(one.dir)).toEqual([]);
      expect(listName(MCP, '1')).toBe(listName(MCP, '1'));
      expect(new Set([listName(MCP, '1'), listName(MCP, '2'), listName(releaseMcpPrefix('r2'), '1'), listName(MCP, '1', 'other code')]).size).toBe(4);
    });

    it("still refuses a copy's wrong bytes, and reads the file from R2", async () => {
      const b = bucket(), first = job(b);
      await first.all();
      writeFileSync(join(first.dir, 'new', md5(b.files.get(names[100])!.text)), 'damaged');
      const second = job(b, [left(first.dir)], lists(first.dir));
      expect(await second.all()).toEqual(right(b));
    });

    it("never uses a list for the agencies' files, which have no manifest to date them by", async () => {
      const b = bucket(), folder = releaseAgenciesPrefix('r1'), keys = names.slice(0, 40).map((_, i) => `${folder}/${i}.json`);
      for (const key of keys) b.put(key, `text of ${key}`);
      const one = job(b);
      await one.all(keys);
      expect([b.lists, keptBy(one.dir)]).toEqual([1, []]);
    });
  });
});
