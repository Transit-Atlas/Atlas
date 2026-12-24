import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { isPackFile, packFiles, splitPaths, urlReader, type SplitManifest, type SplitRead } from '../shared/mcpSplitStore';
import { releaseMcpPrefix } from '../shared/rules/paths';
import { packHash } from './packFolder';
import { planReuse, servedFiles, servedProblems } from './releaseReuse';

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
  const folder = (id: string) => new Map([...bucket].filter(([k]) => k.startsWith(`${releaseMcpPrefix(id)}/`)).map(([k, t]) => [k.slice(releaseMcpPrefix(id).length + 1), { size: Buffer.byteLength(t), etag: `"${md5(t)}"` }]));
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
  async function run(id: string, files: Files, live: string | null, packs: boolean, reuse: boolean, after: () => Promise<void> = async () => {}) {
    const out = packs ? pack(files) : files;
    const built = new Map([...out].map(([p, t]) => [p, { size: Buffer.byteLength(t), md5: md5(t) }]));
    const earlier = live && reuse ? servedFiles(live, manifestOf(live)?.reuse, folder) : new Map();
    const plan = planReuse(id, built, earlier, folder(id));
    for (const p of [...plan.send.filter(isPackFile), ...plan.send.filter(f => !isPackFile(f))]) { bucket.set(`${releaseMcpPrefix(id)}/${p}`, out.get(p)!); await after(); }
    expect(servedProblems(id, built, plan.reuse, folder)).toEqual([]);
    bucket.set(`${releaseMcpPrefix(id)}/manifest.json`, JSON.stringify({ releaseId: id, builtAt: '', agencies: [], ...(packs ? { packs: true } : {}), reuse: plan.reuse } satisfies SplitManifest));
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
    expect(manifestOf('release-3')).toMatchObject({ reuse: {} });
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
});
