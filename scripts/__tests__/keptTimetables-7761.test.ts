// CIV-7761: cloud jobs share public agencies' timetables and a release's list of agency files, and read a map tile file once.
// What must hold: a job is never given a timetable older than its last look at R2, nothing but public agencies' timetables is
// handed on, and whatever goes wrong with a copy, R2 answers.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_FILE_CACHE_SECONDS } from '../../mcp/uploadCheck';
import { releaseAgenciesPrefix, releasePrefixOf } from '../../shared/rules/paths';
import { CHAT_JOB_READS, jobReadsText, plainRange, publicName } from '../ops/cloudJobData';
import { publicTimetableSlugs } from '../ops/publicTimetables';
import { DRY_RUN_FILES, LIST_AFTER, type Part, releaseCopy, SHARED_FILES, SHARED_TIMETABLES, TIMETABLES, TIMETABLES_AFTER } from '../ops/releaseCopy';
import { isTileFile, tileFiles, TILES_AFTER } from '../ops/tileFiles';

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const slugs = Array.from({ length: 300 }, (_, i) => `agency-${i}`), key = (slug: string) => `${TIMETABLES}/${slug}-timetable.json`;
const names = slugs.map(key), LATER = MCP_FILE_CACHE_SECONDS * 1000;
const AGENCIES = releaseAgenciesPrefix('r1'), RELEASE_MANIFEST = `${releasePrefixOf({ releaseId: 'r1' })}/manifest.json`;
const routes = slugs.map(slug => `${AGENCIES}/${slug}.json`);

function bucket() {
  const files = new Map<string, { text: string; written: number }>();
  let clock = 0;
  const put = (k: string, text: string) => { files.set(k, { text, written: (clock += 1000) }); };
  for (const k of [...names, ...routes]) put(k, `text of ${k}`);
  put(key('hidden-one'), 'not public');
  put(RELEASE_MANIFEST, 'manifest');
  return { files, put, reads: 0, lists: 0 };
}
type Bucket = ReturnType<typeof bucket>;
type Source = Parameters<typeof releaseCopy>[0];

function job(b: Bucket, from: string[] = [], over: Partial<Source> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kept-timetables-')), asked: string[] = [];
  const copy = releaseCopy({
    dir,
    publicSlugs: new Set(slugs),
    async parts(name) { asked.push(name); return from.map((d): Part => ({ size: 1, async load(into) {
      const own = join(d, name === SHARED_TIMETABLES ? 'new-timetables' : 'new');
      for (const f of readdirSync(own)) cpSync(join(own, f), join(into, f === 'index.jsonl' ? 'index-1.jsonl' : f));
    } })); },
    kept: async name => { const at = from.map(d => join(d, 'lists', `${name}.json`)).find(f => existsSync(f)); return at ? readFileSync(at, 'utf8') : null; },
    async list(folder) { b.lists++; return new Map([...b.files].filter(([k]) => k.startsWith(`${folder}/`)).map(([k, f]) => [k, { etag: md5(f.text), written: f.written }])); },
    async written(k) { b.reads++; const f = b.files.get(k); return f ? String(f.written) : null; },
    async download(k, to) {
      b.reads++;
      const f = b.files.get(k);
      if (!f) throw Object.assign(new Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
      writeFileSync(to, f.text);
      return { ContentLength: Buffer.byteLength(f.text), ETag: `"${md5(f.text)}"` };
    },
    live: async () => 'none',
    room: () => 1e12,
    retryMs: 0,
    ...over,
  });
  const read = async (k: string) => readFileSync((await copy.file(k))!.file, 'utf8');
  return { dir, copy, read, asked, all: async (of = names) => { const out: string[] = []; for (const k of of) out.push(await read(k)); return out; } };
}
const right = (b: Bucket, of = names) => of.map(k => b.files.get(k)!.text);
const spent = async (b: Bucket, run: () => Promise<unknown>) => { const before = b.reads; await run(); return b.reads - before; };

describe('cloud jobs share the public timetables (CIV-7761)', () => {
  it('lets a second job read almost none from R2, from their own hand-over', async () => {
    const b = bucket(), first = job(b);
    expect(await first.all()).toEqual(right(b));
    expect(readdirSync(join(first.dir, 'new'))).toEqual([]);
    const second = job(b, [first.dir]);
    let got: string[] = [];
    expect(await spent(b, async () => { got = await second.all(); })).toBe(TIMETABLES_AFTER);
    expect(got).toEqual(right(b));
    expect(second.asked).toEqual([SHARED_TIMETABLES]);
    expect(b.lists).toBe(2);
  });

  it('gives the new timetable when a refresh rewrote one since the copy was made, and does not stop the job', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    b.put(names[200], 'refreshed');
    const second = job(b, [first.dir]), got = await second.all();
    expect(got[200]).toBe('refreshed');
    expect(got).toEqual(right(b));
    expect(second.copy.counts()).toMatchObject({ stopped: null, problems: [] });
  });

  it('looks at R2 again after five minutes, so a refresh while a job runs is seen', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    let time = 1;
    const second = job(b, [first.dir], { now: () => time });
    await second.all();
    b.put(names[200], 'refreshed'); b.put(names[5], 'refreshed too');
    time += LATER;
    expect(await second.read(names[200])).toBe('refreshed');
    expect(await second.read(names[5])).toBe('refreshed too');
    expect(second.copy.counts().stopped).toBeNull();
  });

  it('asks R2 itself once its last listing is five minutes old and another cannot be had, failed or hung', async () => {
    for (const later of [() => Promise.reject(new Error('503')), () => new Promise<never>(() => {})]) {
      const b = bucket(), first = job(b);
      await first.all();
      let time = 1, up = true;
      const listing = async () => new Map([...b.files].map(([k, f]) => [k, { etag: md5(f.text), written: f.written }]));
      const second = job(b, [first.dir], { now: () => time, waitMs: 5, list: async () => (up ? listing() : later()) });
      await second.all();
      up = false;
      b.put(names[200], 'refreshed');
      for (const minutes of [6, 30, 45]) {
        time = 1 + minutes * 60_000;
        expect(await second.read(names[200]), `${minutes} minutes`).toBe('refreshed');
        b.put(names[200], 'refreshed');
      }
      expect(await second.read(names[201])).toBe(`text of ${names[201]}`);
    }
  });

  it('never goes back to an older one after reading a newer one from R2 while the listing was on its way', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    let arrive = () => {};
    const second = job(b, [first.dir], { waitMs: 1, async list() {
      const old = new Map(names.map(k => [k, { etag: md5(b.files.get(k)!.text), written: 1 }]));
      await new Promise<void>(done => { arrive = done; });
      return old;
    } });
    await second.all(names.slice(0, TIMETABLES_AFTER + 1));
    b.put(names[200], 'refreshed');
    expect(await second.read(names[200])).toBe('refreshed');
    arrive();
    await new Promise(done => { setTimeout(done, 100); });
    expect(await second.read(names[200])).toBe('refreshed');
    expect(await second.read(names[201])).toBe(`text of ${names[201]}`);
    expect(second.copy.counts()).toMatchObject({ answered: 1, ownAgain: 1 });
  });

  it("doesn't wait for more of earlier jobs' files when it has the one asked for", async () => {
    const b = bucket(), first = job(b);
    await first.all(names.slice(0, 200));
    const second = job(b, [], { waitMs: 100, parts: async () => [
      { size: 1, async load(into) { for (const f of readdirSync(join(first.dir, 'new-timetables'))) cpSync(join(first.dir, 'new-timetables', f), join(into, f === 'index.jsonl' ? 'index-1.jsonl' : f)); } },
      { size: 1, load: () => new Promise(() => {}) },
    ] });
    await second.all(names.slice(0, TIMETABLES_AFTER + 1));
    const from = Date.now();
    expect(await second.all(names.slice(TIMETABLES_AFTER + 1, 200))).toEqual(right(b).slice(TIMETABLES_AFTER + 1, 200));
    expect(Date.now() - from).toBeLessThan(2000); // 139 reads at 100 ms each would be 14 s
  });

  it('answers from R2 when the copy is missing or damaged, or R2 cannot be listed, and says so', async () => {
    const b = bucket(), first = job(b);
    await first.all();
    writeFileSync(join(first.dir, 'new-timetables', md5(b.files.get(names[250])!.text)), 'damaged');
    expect(await job(b, [first.dir]).all()).toEqual(right(b));
    const gone = job(b, [], { parts: async () => { throw new Error('gone'); } });
    expect(await gone.all()).toEqual(right(b));
    expect(gone.copy.counts().problems).toEqual(["earlier jobs' files not found (Error)"]);
    const unlisted = job(b, [first.dir], { list: async () => { throw new Error('503'); } });
    expect(await unlisted.all()).toEqual(right(b));
    expect(unlisted.copy.counts()).toMatchObject({ answered: 0, problems: [expect.stringContaining('a folder not listed')] });
  });

  it("keeps nothing but public agencies' timetables", async () => {
    const b = bucket(), one = job(b);
    for (const k of names) expect(one.copy.keeps(k)).toBe(true);
    for (const k of [key('hidden-one'), 'atlas/agency-1.json', 'atlas/agency-1-stops.json', 'atlas/release.json', 'atlas/runs/1/agency-1-timetable.json', 'gtfs/archive/agency-1/a.zip', 'atlas/agency-1-timetable.json.zip', 'atlas/../agency-1-timetable.json']) expect(one.copy.keeps(k), k).toBe(false);
    await one.read(key('hidden-one'));
    await one.read(names[0]);
    expect(readFileSync(join(one.dir, 'new-timetables/index.jsonl'), 'utf8')).not.toContain('hidden');
    expect(readdirSync(join(one.dir, 'new-timetables')).length).toBe(2);
    // One handed over by a job that took the agency for public isn't used either.
    const open = job(b, [], { publicSlugs: new Set([...slugs, 'hidden-one']) });
    await open.all([...names, key('hidden-one')]);
    const next = job(b, [open.dir]);
    await next.all();
    expect(await spent(b, () => next.read(key('hidden-one')))).toBe(1);
  });

  it('takes the public agencies from the site list, and none for another bucket or without the list', () => {
    const index = join(mkdtempSync(join(tmpdir(), 'index-')), 'index.json');
    const agency = (slug: string, more = {}) => ({ slug, name: slug, center: [0, 0], ...more });
    writeFileSync(index, JSON.stringify({ agencies: [agency('open-one'), agency('hidden-one', { shows: 'hidden' })] }));
    expect([...publicTimetableSlugs('atlas', index)]).toEqual(['open-one']);
    expect(publicTimetableSlugs('atlas-archive', index).size).toBe(0);
    expect(publicTimetableSlugs('atlas', `${index}.none`).size).toBe(0);
  });
});

describe("a release's agency files (CIV-7761)", () => {
  it('are listed by one job, and later jobs use its list', async () => {
    const b = bucket(), first = job(b);
    await first.all(routes);
    // A dry run's whole copy first, then what cloud jobs left (CIV-7773).
    expect(first.asked).toEqual([DRY_RUN_FILES, SHARED_FILES]);
    const second = job(b, [first.dir]), before = b.lists;
    expect(await second.all(routes)).toEqual(right(b, routes));
    expect(b.lists).toBe(before);
    expect(second.copy.counts().answered).toBe(routes.length - LIST_AFTER);
  });

  it('that a whole release never had are answered without asking R2, but not while it is being sent', async () => {
    const b = bucket(), one = job(b), none = `${AGENCIES}/no-such.json`;
    expect(await spent(b, () => expect(one.read(none)).rejects.toThrow('NoSuchKey'))).toBe(1);
    await one.all(routes);
    expect(await spent(b, () => expect(one.read(none)).rejects.toMatchObject({ $metadata: { httpStatusCode: 404 } }))).toBe(0);
    b.put(routes[3], 'sent after the manifest');
    const during = job(b);
    await during.all(routes);
    b.put(none, 'sent late');
    expect(await during.read(none).catch((e: Error) => e.message)).not.toContain('NoSuchKey');
  });

  it('keep no list while the release is still being sent', async () => {
    const b = bucket();
    b.put(routes[3], 'sent after the manifest');
    const one = job(b);
    await one.all(routes);
    expect(readdirSync(join(one.dir, 'lists'))).toEqual([]);
    b.files.delete(RELEASE_MANIFEST);
    const two = job(b);
    await two.all(routes);
    expect(readdirSync(join(two.dir, 'lists'))).toEqual([]);
  });

  it('are read once by a job that opens the same few again and again, until five minutes have passed', async () => {
    const b = bucket();
    let time = 1;
    const one = job(b, [], { now: () => time }), few = routes.slice(0, 5);
    expect(await spent(b, async () => { for (let i = 0; i < 4; i++) await one.all(few); })).toBe(5);
    time += LATER;
    expect(await spent(b, () => one.read(few[0]))).toBe(1);
  });
});

describe("a list of a release's agency files that lost some (CIV-7771)", () => {
  const kinds = ['', '-stops', '-day-weekday'], all = slugs.flatMap(slug => kinds.map(kind => `${AGENCIES}/${slug}${kind}.json`));
  const lost = slugs.at(-1)!, lostFiles = all.filter(k => k.includes(`/${lost}`));
  function whole() {
    const b = bucket();
    b.files.delete(RELEASE_MANIFEST);
    for (const k of all) b.put(k, `text of ${k}`);
    b.put(RELEASE_MANIFEST, 'manifest');
    return b;
  }
  /** A listing without some files; `once`: only the first one. */
  const without = (b: Bucket, gone: string[], once = false): Partial<Source>['list'] => async folder => {
    b.lists++;
    const short = !once || b.lists === 1;
    return new Map([...b.files].filter(([k]) => k.startsWith(`${folder}/`) && !(short && gone.includes(k))).map(([k, f]) => [k, { etag: md5(f.text), written: f.written }]));
  };
  const status404 = { $metadata: { httpStatusCode: 404 } };

  it('gives the file from storage when the list lost a whole public agency, lists again, and says so', async () => {
    const b = whole(), one = job(b, [], { list: without(b, lostFiles, true) });
    await one.all(all.slice(0, LIST_AFTER + 1));
    expect(await one.read(lostFiles[0])).toBe(`text of ${lostFiles[0]}`);
    expect(b.lists).toBe(2);
    expect(one.copy.counts()).toMatchObject({ stopped: null, problems: [expect.stringContaining('the list was made again')] });
    // The list it leaves is the whole one.
    const second = job(b, [one.dir]);
    await second.all(all);
    expect([b.lists, second.copy.counts().problems]).toEqual([2, []]);
  });

  it('gives the file from storage when the list lost one line of an agency, and says the list is uneven', async () => {
    const b = whole(), one = job(b, [], { list: without(b, [lostFiles[1]], true) });
    await one.all(all.slice(0, LIST_AFTER + 1));
    expect(await one.read(lostFiles[1])).toBe(`text of ${lostFiles[1]}`);
    expect(one.copy.counts().problems).toEqual([expect.stringContaining('more files for some agencies'), expect.stringContaining('the list was made again')]);
  });

  it('asks storage once for an agency this release never had, public or not by this branch, and never for a kind of file it never had', async () => {
    const b = whole();
    for (const k of lostFiles) b.files.delete(k);
    const one = job(b);
    await one.all(all.slice(0, LIST_AFTER + 1));
    expect(await spent(b, async () => { for (let i = 0; i < 3; i++) await expect(one.read(lostFiles[0])).rejects.toMatchObject(status404); })).toBe(1);
    expect(await spent(b, async () => { for (let i = 0; i < 3; i++) await expect(one.read(`${AGENCIES}/hidden-one.json`)).rejects.toMatchObject(status404); })).toBe(1);
    expect(await spent(b, () => expect(one.read(`${AGENCIES}/${slugs[0]}-corridors.json`)).rejects.toMatchObject(status404))).toBe(0);
    expect(one.copy.counts().problems).toEqual([]);
  });

  it('goes on when a kept list lost a file the job read before finding the list', async () => {
    const b = whole(), first = job(b, [], { list: without(b, lostFiles, true) });
    await first.all(all.slice(0, LIST_AFTER + 1)); // it leaves the short list
    const second = job(b, [first.dir]);
    expect(await second.all([...lostFiles, ...all])).toEqual(right(b, [...lostFiles, ...all]));
    expect([b.lists, second.copy.counts().stopped]).toEqual([2, null]);
    expect(second.copy.counts().problems).toEqual([expect.stringContaining('the list was made again')]);
  });

  it('goes on when the list cannot be made again', async () => {
    const b = whole(), short = without(b, lostFiles)!;
    const one = job(b, [], { list: async folder => { if (b.lists) throw new Error('dropped'); return short(folder); } });
    await one.all(all.slice(0, LIST_AFTER + 1));
    expect(await one.all(lostFiles)).toEqual(right(b, lostFiles));
    expect(one.copy.counts().stopped).toBeNull();
    expect(one.copy.counts().problems.join()).toContain('a folder not listed');
  });

  it('is not one where only some agencies have a timetable', async () => {
    const b = whole(), timetable = `${AGENCIES}/${slugs[0]}-timetable.json`, none = `${AGENCIES}/${slugs[1]}-timetable.json`;
    b.put(timetable, 'one');
    b.put(RELEASE_MANIFEST, 'manifest');
    const one = job(b);
    await one.all([...all.slice(0, LIST_AFTER + 1), timetable]);
    expect(await spent(b, async () => { for (let i = 0; i < 2; i++) await expect(one.read(none)).rejects.toMatchObject(status404); })).toBe(1);
    expect(one.copy.counts().problems).toEqual([]);
  });

  it("names no agency in the public log that isn't on the public list", () => {
    const known = new Set(['ttc']);
    for (const k of [`${AGENCIES}/ttc-stops.json`, 'atlas/ttc-timetable.json', 'atlas/release.json', 'atlas/releases/release-a1/mcp/manifest.json', 'atlas/releases/release-a1/atlas-overview.pmtiles']) expect(publicName(k, known)).toBe(k);
    for (const k of [`${AGENCIES}/hidden-one-stops.json`, 'atlas/hidden-one-timetable.json', `${AGENCIES.replace('agencies', 'mcp')}/agencies/hidden-one/rows/1.json`, 'gtfs/archive/hidden-one/2026.zip', 'atlas/releases/release-a1/mcp/history/hidden-one/index.json', 'atlas/live/hidden-one/manifest.json', 'atlas/hidden-one.pmtiles']) expect(publicName(k, known)).not.toContain('hidden');
  });
});

describe('what a job says about its reads (CIV-7771)', () => {
  it("counts earlier jobs' files apart from its own read again, and the timetables asked for", async () => {
    const b = bucket(), one = job(b);
    await one.all(routes);
    await one.all(routes);
    expect(one.copy.counts()).toMatchObject({ answered: 0, ownAgain: routes.length });
    await one.all(names.slice(0, 7));
    const said = jobReadsText(1, 0, one.copy.counts());
    expect(said).toContain(`copy instead: 0 files. From what it had already read itself: ${routes.length} files. Timetables asked for: 7.`);
    expect(CHAT_JOB_READS.exec(said)?.[1]).toBe('1');
    expect(said).not.toContain('disk');
    const second = job(b, [one.dir], { room: () => 41.9e9 });
    await second.all(routes);
    expect(jobReadsText(1, 0, second.copy.counts())).toContain("Earlier jobs' copies fetched: 1, with 41 GB of disk left.");
  });

  it('says once that a listing took too long, however many reads it held up', async () => {
    const b = bucket(), one = job(b, [], { list: () => new Promise(() => undefined), waitMs: 5, waitAllMs: 20 });
    expect(await one.all(routes)).toEqual(right(b, routes));
    expect(one.copy.counts().problems).toEqual(["the list or earlier jobs' files took too long, so storage was asked meanwhile"]);
  });
});

describe('a map tile file (CIV-7761)', () => {
  const TILES = 'atlas/releases/r1/atlas.pmtiles', soon = () => new Promise(done => { setTimeout(done, 20); });
  const open = (over: Partial<Parameters<typeof tileFiles>[0]> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'tiles-')), did = { downloads: 0 };
    const tiles = tileFiles({ dir, room: () => 1e12, size: async () => ({ ContentLength: 5, ETag: '"a-2"' }), async download(_k, to) { did.downloads++; writeFileSync(to, 'tiles'); return { ContentLength: 5, ETag: '"a-2"' }; }, ...over });
    return { tiles, did };
  };
  it('is downloaded once, after a number of parts, and answers from then on', async () => {
    const { tiles, did } = open();
    for (let i = 1; i < TILES_AFTER; i++) expect(tiles.file(TILES)).toBeNull();
    await soon();
    expect(did.downloads).toBe(0);
    expect(tiles.file(TILES)).toBeNull();
    await soon();
    expect(readFileSync(tiles.file(TILES)!.file, 'utf8')).toBe('tiles');
    for (let i = 0; i < 50; i++) tiles.file(TILES);
    expect(did.downloads).toBe(1);
    expect(jobReadsText(1, 0, undefined, [], tiles.counts())).toContain('From its own map tile files: 51 parts.');
  });
  it('is left to R2 when it came cut short, changed, or would not fit, and that is said', async () => {
    const cut = async (_k: string, to: string) => { writeFileSync(to, 'til'); return { ContentLength: 5, ETag: '"a-2"' }; };
    const other = async (_k: string, to: string) => { writeFileSync(to, 'tiles'); return { ContentLength: 5, ETag: '"b-2"' }; };
    for (const over of [{ download: cut }, { download: other }, { download: async () => { throw new Error('503'); } }, { size: async () => ({}) }, { room: () => 1 }]) {
      const { tiles } = open(over);
      for (let i = 0; i < TILES_AFTER; i++) tiles.file(TILES);
      await soon();
      expect(tiles.file(TILES)).toBeNull();
      expect(tiles.counts().problems.length).toBe(1);
    }
  });
  it('is only a tile file of a release, and only a plain part of it', () => {
    expect(isTileFile(TILES)).toBe(true);
    for (const k of ['atlas/atlas.pmtiles', 'atlas/releases/r1/agencies/a.json', 'x/atlas/releases/r1/a.pmtiles']) expect(isTileFile(k)).toBe(false);
    expect(plainRange('bytes=0-9')).toEqual({ from: 0, to: 9 });
    for (const r of [undefined, 'bytes=5-', 'bytes=-5', 'bytes=9-0', 'bytes=0-1,3-4']) expect(plainRange(r)).toBeNull();
  });
});
