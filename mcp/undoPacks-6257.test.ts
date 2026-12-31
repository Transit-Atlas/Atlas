import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { isPackFile, packFiles, splitPaths, urlReader, type SplitManifest, type SplitRead } from '../shared/mcpSplitStore';
import { releaseMcpPrefix } from '../shared/rules/paths';
import { packHash } from './packFolder';
import { planReuse, servedFiles, servedManifest, servedProblems, uploadBatches } from './releaseReuse';
import { keysStillServed, releaseIdOfKey } from '../pipeline/releasePrune';

/**
 * CIV-6257: packing and reuse, and undoing both, rehearsed on a made-up bucket with the release step's own plan and the hosted
 * MCP's own reader. The live release is rewritten in place, so every route is read after every single write.
 */
type Files = Map<string, string>;
const row = (slug: string, day: string, v: string): [string, string] => [splitPaths.rows(slug, day as 'Weekday', '1'), JSON.stringify({ rows: [{ v }], names: {} })];
const build = (yrt: string): Files => new Map([
  [splitPaths.catalog, '[]'],
  row('ttc', 'Weekday', 'ttc wd'), row('ttc', 'Sunday', 'ttc su'), [splitPaths.stops('ttc'), '["ttc"]'],
  row('yrt', 'Weekday', yrt), row('yrt', 'Sunday', 'yrt su'), [splitPaths.stops('yrt'), '["yrt"]'],
]);
const pack = (files: Files): Files => new Map(packFiles([...files], packHash));
const md5 = (t: string) => createHash('md5').update(t).digest('hex');

describe('packing, reusing and undoing it on a live release (CIV-6257)', () => {
  const bucket: Files = new Map();
  const folder = (id: string) => new Map([...bucket].filter(([k]) => k.startsWith(`${releaseMcpPrefix(id)}/`)).map(([k, t]) => [k.slice(releaseMcpPrefix(id).length + 1), { size: Buffer.byteLength(t), etag: md5(t) }]));
  const server = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const text = bucket.get(new URL(String(input)).pathname.slice(1).split('/').map(decodeURIComponent).join('/'));
    if (text == null) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('Range') ?? '');
    return range ? new Response(new TextEncoder().encode(text).subarray(+range[1], +range[2] + 1), { status: 206 }) : new Response(text);
  }) as typeof fetch;
  const open = (id: string) => urlReader(`https://data.invalid/${releaseMcpPrefix(id)}`, undefined, server);
  const reads = async (read: SplitRead, files: Files) => { for (const [p, t] of files) expect(await read(p), p).toEqual(JSON.parse(t)); };
  const manifestOf = (id: string) => JSON.parse(bucket.get(`${releaseMcpPrefix(id)}/manifest.json`) ?? 'null') as SplitManifest | null;

  /** One run of the release step: plan, packs, the other files, the check, then the manifest. `after` runs after each write. */
  async function run(id: string, files: Files, live: string | null, packs: boolean, reuse: boolean, after: () => Promise<void> = async () => {}, share = false, beforeLast: (last: string[]) => Promise<void> = async () => {}) {
    const out = packs ? pack(files) : files;
    const built = new Map([...out].map(([p, t]) => [p, { size: Buffer.byteLength(t), md5: md5(t) }]));
    const earlier = live && reuse ? servedFiles(live, manifestOf(live), folder) : new Map();
    const plan = planReuse(id, built, earlier, folder(id), folder, share);
    const { first, last } = uploadBatches(id, plan.send, live ? manifestOf(live) : null);
    for (const p of [...first.flat(), 'last', ...last]) {
      if (p === 'last') { await beforeLast(last); continue; }
      bucket.set(`${releaseMcpPrefix(id)}/${p}`, out.get(p)!); await after();
    }
    expect(servedProblems(id, built, plan, folder)).toEqual([]);
    bucket.set(`${releaseMcpPrefix(id)}/manifest.json`, JSON.stringify(servedManifest({ releaseId: id, builtAt: '', agencies: [], ...(packs ? { packs: true } : {}) }, plan, 300)));
    await after();
    return plan;
  }

  it('answers every route as built at every step, and leaves the earlier release whole', async () => {
    const a = build('yrt a'), b = build('yrt b'), c = build('yrt c, longer than it was');
    await run('release-1', a, null, false, false);
    const first = new Map(bucket);
    // The first packed release can reuse no agency folder; the next one reuses the unchanged agency.
    expect((await run('release-2', b, 'release-1', true, true)).reuse).toEqual({});
    await reads(open('release-2'), b);
    expect((await run('release-3', c, 'release-2', true, true)).reuse).toEqual({ 'agencies/ttc': 'release-2' });
    await reads(open('release-3'), c);

    // The undo: the live release rewritten in place as separate files, while a server that has read it all goes on answering.
    const early = open('release-3');
    await reads(early, c);
    const undo = await run('release-3', c, 'release-3', false, false, async () => { await reads(early, c); await reads(open('release-3'), c); });
    expect(undo.reuse).toEqual({});
    expect(manifestOf('release-3')!.reuse).toBeUndefined();
    expect(manifestOf('release-3')!.packs).toBeUndefined();
    const own = new Map([...bucket].filter(([k]) => k.startsWith(releaseMcpPrefix('release-3')) && !isPackFile(k) && !k.endsWith('.pack.json')));
    bucket.clear(); for (const [k, t] of own) bucket.set(k, t); // nothing it serves is a pack or another release's
    await reads(open('release-3'), c);
    for (const [k, t] of first) bucket.set(k, t);
    await reads(open('release-1'), a);
  });

  it('a release packed in place by the morning rebuild is still reused by the next one, old separate files and packs beside it', async () => {
    bucket.clear();
    const a = build('yrt a');
    await run('release-1', a, null, false, false);
    await run('release-1', a, 'release-1', true, true);
    await run('release-1', build('yrt a2'), 'release-1', true, true);
    expect((await run('release-2', build('yrt a2'), 'release-1', true, true)).reuse).toEqual({ 'agencies/ttc': 'release-1', 'agencies/yrt': 'release-1' });
    await reads(open('release-2'), build('yrt a2'));
  });

  it('CIV-7923: one changed file an agency is the only one written, and a file no longer built reads as missing', async () => {
    bucket.clear();
    const files = (edges: string | null, rows = 'yrt a') => { const f = build(rows); if (edges) f.set(splitPaths.stopEdges('yrt'), JSON.stringify(edges)); return f; };
    const share = (id: string, f: Files, live: string, after?: () => Promise<void>) => run(id, f, live, true, true, after, true);
    const agencyFiles = (send: string[]) => send.filter(p => p.startsWith('agencies/'));
    await run('release-1', files('one'), null, true, true);

    // A new release, then the same one rewritten in place while a server that read it before goes on answering as it did.
    const two = await share('release-2', files('two'), 'release-1');
    expect(agencyFiles(two.send)).toEqual([splitPaths.stopEdges('yrt')]);
    expect(two.ownFiles).toEqual({ 'agencies/yrt': ['stop-edges.json'] });
    await reads(open('release-2'), files('two'));
    const early = open('release-2');
    await reads(early, files('two'));
    const three = await share('release-2', files('three'), 'release-2', async () => { await reads(early, new Map([...files('two')].filter(([p]) => p !== splitPaths.stopEdges('yrt')))); });
    expect(agencyFiles(three.send)).toEqual([splitPaths.stopEdges('yrt')]);
    await reads(open('release-2'), files('three'));

    // Later releases that change nothing write nothing: the file is read from the release that wrote it, the rest from the first.
    for (const [id, live] of [['release-2b', 'release-2'], ['release-2c', 'release-2b']]) {
      const still = await share(id, files('three'), live);
      expect(agencyFiles(still.send)).toEqual([]);
      expect(still.reuse).toMatchObject({ 'agencies/yrt': 'release-1', [splitPaths.stopEdges('yrt')]: 'release-2' });
      expect(still.ownFiles).toEqual({});
      await reads(open(id), files('three'));
    }
    expect(agencyFiles((await share('release-2d', files('four'), 'release-2c')).send)).toEqual([splitPaths.stopEdges('yrt')]);
    await reads(open('release-2d'), files('four'));

    // The file goes away: the release that holds the rest still has its own, which must not be served, now or two releases on.
    for (const [id, live] of [['release-3', 'release-2c'], ['release-4', 'release-3']]) {
      const gone = await share(id, files(null), live);
      expect(agencyFiles(gone.send)).toEqual([]);
      expect(gone.reuse['agencies/yrt']).toBe('release-1');
      await reads(open(id), files(null));
      expect(await open(id)(splitPaths.stopEdges('yrt'))).toBeNull();
    }
    // Two releases that serve the same files read as built from either, and the check sees one that would not be.
    expect(servedProblems('release-3', new Map(), { reuse: { 'agencies/yrt': 'release-1' } }, folder)).toContain(`${splitPaths.stopEdges('yrt')}: read from release-1, not built`);
    // A hosted MCP rolled back to one that can't read ownFiles: the agency is sent whole, so nothing is left for ownFiles to hide.
    const back = await run('release-4b', files(null), 'release-4', true, true);
    expect(back.ownFiles).toEqual({});
    expect(Object.keys(back.reuse)).toEqual(['agencies/ttc']);
    await reads(open('release-4b'), files(null));
    // Changed rows change the pack: only what doesn't change is taken from the earlier release, file by file, so its old pack isn't kept (CIV-7932).
    const rows = await share('release-5', files(null, 'yrt new'), 'release-4');
    expect(rows.reuse).toEqual({ 'agencies/ttc': 'release-1', [splitPaths.stops('yrt')]: 'release-1' });
    await reads(open('release-5'), files(null, 'yrt new'));
  });

  it("CIV-7932: when an agency's joined file changes, its unchanged files aren't written again, and the old joined file can still be deleted", async () => {
    bucket.clear();
    const files = (rows: string, edges: string) => new Map([...build(rows), [splitPaths.stopEdges('yrt'), JSON.stringify(edges)]]);
    const share = (id: string, f: Files, live: string | null) => run(id, f, live, true, true, undefined, true);
    const yrt = (send: string[]) => send.filter(p => p.startsWith('agencies/yrt/')).map(p => p.replace(/-[0-9a-f]+\.pack$/, '.pack')).sort();
    /** Deletes the releases before `keep` as the clean-up does, but for what those kept still name. */
    const prune = (...keep: string[]) => {
      const old = [...bucket.keys()].filter(k => !keep.includes(releaseIdOfKey(k)!));
      const served = keysStillServed(old, keep.map(id => manifestOf(id)!.reuse));
      for (const k of old) if (!served.has(k)) bucket.delete(k);
    };
    await share('release-1', files('yrt a', 'one'), null);
    const oldPack = [...bucket.keys()].filter(k => k.includes('/agencies/yrt/') && isPackFile(k));
    expect(oldPack).toHaveLength(1);

    const two = await share('release-2', files('yrt b', 'one'), 'release-1');
    expect(yrt(two.send)).toEqual(['agencies/yrt/rows.pack', 'agencies/yrt/rows.pack.json']);
    expect(two.reuse).toEqual({ 'agencies/ttc': 'release-1', [splitPaths.stops('yrt')]: 'release-1', [splitPaths.stopEdges('yrt')]: 'release-1' });
    expect(two.ownFiles).toEqual({});
    await reads(open('release-2'), files('yrt b', 'one'));

    // The next release that changes nothing writes nothing, and reads the pack from the release that wrote it.
    const three = await share('release-3', files('yrt b', 'one'), 'release-2');
    expect(yrt(three.send)).toEqual([]);
    expect(three.reuse).toEqual({ 'agencies/ttc': 'release-1', 'agencies/yrt': 'release-2', [splitPaths.stops('yrt')]: 'release-1', [splitPaths.stopEdges('yrt')]: 'release-1' });
    await reads(open('release-3'), files('yrt b', 'one'));

    // The clean-up takes the old pack and leaves the rest, for this release and the one after it.
    prune('release-2', 'release-3');
    expect(bucket.has(oldPack[0])).toBe(false);
    await reads(open('release-2'), files('yrt b', 'one'));
    await reads(open('release-3'), files('yrt b', 'one'));
    const four = await share('release-4', files('yrt b', 'two'), 'release-3');
    expect(yrt(four.send)).toEqual([splitPaths.stopEdges('yrt')]);
    prune('release-4');
    await reads(open('release-4'), files('yrt b', 'two'));
    const five = await share('release-5', files('yrt c', 'two'), 'release-4');
    expect(yrt(five.send)).toEqual(['agencies/yrt/rows.pack', 'agencies/yrt/rows.pack.json']);
    prune('release-5');
    await reads(open('release-5'), files('yrt c', 'two'));
  });

  it('CIV-7932: with two joined files, a rewrite that changes one never leaves its index naming a file the reader looks for elsewhere', async () => {
    bucket.clear();
    const files = (rows: string, times: string) => new Map([...build(rows), ['agencies/yrt/timetable/1.json', JSON.stringify([times])]]);
    const share = (id: string, f: Files, live: string | null, after?: () => Promise<void>) => run(id, f, live, true, true, after, true);
    await share('release-1', files('yrt a', 'one'), null);
    await share('release-2', files('yrt b', 'one'), 'release-1'); // holds the rows, not the times
    const three = await share('release-3', files('yrt b', 'two'), 'release-2');
    expect(three.reuse['agencies/yrt']).toBeUndefined();
    await reads(open('release-3'), files('yrt b', 'two'));
    // While the third is rewritten in place, the times can be read after every write: the old ones or the new.
    await share('release-3', files('yrt b', 'three'), 'release-3', async () => {
      expect([['two'], ['three']]).toContainEqual(await open('release-3')('agencies/yrt/timetable/1.json'));
    });
    await reads(open('release-3'), files('yrt b', 'three'));
    const four = await share('release-4', files('yrt b', 'three'), 'release-3');
    expect(four.send.filter(p => p.startsWith('agencies/'))).toEqual([]);
    await reads(open('release-4'), files('yrt b', 'three'));
  });

  it('CIV-7932: a rewrite of a folder that names files alone shows nothing of the new build in it until its last few files', async () => {
    bucket.clear();
    const files = (rows: string, edges: string) => new Map([...build(rows), [splitPaths.stopEdges('yrt'), JSON.stringify(edges)]]);
    await run('release-1', files('yrt a', 'one'), null, true, true);
    await run('release-2', files('yrt b', 'one'), 'release-1', true, true, undefined, true);
    await run('release-2', files('yrt c', 'two'), 'release-2', true, true, undefined, true, async () => { await reads(open('release-2'), files('yrt b', 'one')); });
    await reads(open('release-2'), files('yrt c', 'two'));
  });

  it('CIV-7923: a rewrite of a partly shared folder shows nothing of the new build until its last few files, so one that stops before them leaves it whole', async () => {
    bucket.clear();
    const files = (edges: string, rows: string) => new Map([...build(rows), [splitPaths.stopEdges('yrt'), JSON.stringify(edges)]]);
    await run('release-1', files('one', 'yrt a'), null, true, true);
    await run('release-2', files('two', 'yrt a'), 'release-1', true, true, undefined, true);
    let seen: string[] | null = null;
    // The morning rewrite changes both the rows, read from release-1 until the new manifest, and the file release-2 holds itself.
    await run('release-2', files('three', 'yrt b'), 'release-2', true, true, undefined, true, async last => { seen = last; await reads(open('release-2'), files('two', 'yrt a')); });
    expect(seen).toEqual([splitPaths.stopEdges('yrt')]);
    await reads(open('release-2'), files('three', 'yrt b'));
  });

  it('CIV-7923: without a hosted MCP that reads own files, a changed agency is sent whole', async () => {
    bucket.clear();
    await run('release-1', new Map([...build('a'), [splitPaths.stopEdges('yrt'), '"one"']]), null, true, true);
    const plan = await run('release-2', new Map([...build('a'), [splitPaths.stopEdges('yrt'), '"two"']]), 'release-1', true, true);
    expect(plan.ownFiles).toEqual({});
    expect(plan.reuse).toEqual({ 'agencies/ttc': 'release-1' });
  });

  it("PLA-1303: the TTC's folder is shared whole or not at all, so TransitStats, which reads it all from one release, never mixes two builds", async () => {
    bucket.clear();
    const files = (ttc: string, yrt: string) => new Map([...build('a'), [splitPaths.stopEdges('ttc'), JSON.stringify(ttc)], [splitPaths.stopEdges('yrt'), JSON.stringify(yrt)]]);
    const share = (id: string, f: Files, live: string | null) => run(id, f, live, true, true, undefined, true);
    await share('release-1', files('one', 'one'), null);
    const changed = await share('release-2', files('two', 'two'), 'release-1');
    expect(changed.reuse).toEqual({ 'agencies/yrt': 'release-1' });
    expect(changed.ownFiles).toEqual({ 'agencies/yrt': ['stop-edges.json'] });
    const ttc = (paths: Iterable<string>) => [...paths].filter(p => p.startsWith('agencies/ttc/')).sort();
    expect(ttc(changed.send)).toEqual(ttc(pack(files('two', 'two')).keys()));
    const same = await share('release-3', files('two', 'three'), 'release-2');
    expect(same.reuse).toMatchObject({ 'agencies/ttc': 'release-2' });
    expect(ttc(same.send)).toEqual([]);
    await reads(open('release-3'), files('two', 'three'));
  });
});
