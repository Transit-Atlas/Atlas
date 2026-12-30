import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCP_FILE_CACHE_SECONDS, MCP_UPLOAD_CONCURRENCY, type BuiltFile, type ListedFile } from './uploadCheck';
import { planReuse, reuseHolders, servedFiles, servedManifest, servedProblems, type FolderListing } from './releaseReuse';

const file = (text: string): BuiltFile => ({ size: text.length, md5: createHash('md5').update(text).digest('hex') });
const listed = (text: string): ListedFile => ({ size: text.length, etag: file(text).md5 });
const src = readFileSync(new URL('./releaseMcpFiles.ts', import.meta.url), 'utf8');
const folders = (byId: Record<string, Record<string, ListedFile>>) => (id: string): FolderListing => new Map(Object.entries(byId[id] ?? {}));

describe('MCP files upload check (CIV-5857)', () => {
  const built = new Map([['meta.json', file('aaa')], ['places.json', file('bbbb')], ['catalog.json', file('ccccc')]]);

  it('names every missing, short or different file, and nothing when the listing matches', () => {
    const ok = folders({ r2: { 'meta.json': listed('aaa'), 'places.json': listed('bbbb'), 'catalog.json': listed('ccccc'), 'old.json': listed('x') } });
    expect(servedProblems('r2', built, {}, ok)).toEqual([]);
    const bad = folders({ r2: { 'meta.json': listed('aaX'), 'catalog.json': listed('cccc') } });
    expect(servedProblems('r2', built, {}, bad)).toEqual(['catalog.json: 4 bytes in r2, 5 built', 'meta.json: other content in r2 than built', 'places.json: not in r2 or a release it reuses']);
    expect(servedProblems('r2', new Map([['meta.json', file('aaa')]]), {}, folders({ r2: { 'meta.json': { size: null } } }))).toEqual(['meta.json: null bytes in r2, 3 built']);
  });

  it('a file sent in parts has no content hash to compare, so its size is checked', () => {
    expect(servedProblems('r2', new Map([['meta.json', file('aaa')]]), {}, folders({ r2: { 'meta.json': { size: 3, etag: `${file('zzz').md5}-4` } } }))).toEqual([]);
  });

  it('uploads at the shared concurrency and checks every served file before the manifest goes up', () => {
    expect(MCP_UPLOAD_CONCURRENCY).toBe(24);
    expect(src).toContain('MCP_UPLOAD_CONCURRENCY)');
    const check = src.indexOf('servedProblems(releaseId, built, p,');
    expect(check).toBeGreaterThan(src.indexOf('await runWithConcurrency(p.send.map('));
    expect(check).toBeLessThan(src.indexOf("await r2PutFile(`${prefix}/${splitPaths.manifest}`"));
  });
});

describe('only changed MCP files are sent (CIV-6257)', () => {
  it('the morning rewrite of the live release sends a new file, a changed one of the same size and one with no content hash; skips the same content', () => {
    const built = new Map([['meta.json', file('same')], ['new.json', file('new')], ['edited.json', file('every 10')], ['parts.json', file('big')], ['nohash.json', file('none')]]);
    const own = folders({ live: { 'meta.json': listed('same'), 'edited.json': listed('every 12'), 'parts.json': { size: 3, etag: `${file('big').md5}-2` }, 'nohash.json': { size: 4, etag: null } } });
    expect(planReuse('live', built, servedFiles('live', undefined, own), own('live')).send).toEqual(['edited.json', 'new.json', 'nohash.json', 'parts.json']);
    expect(planReuse('new', built, new Map(), new Map()).send).toEqual([...built.keys()].sort());
  });

  it('every MCP file is sent with one short cache time, recorded in the manifest, and a folder without the record is sent whole', () => {
    expect(MCP_FILE_CACHE_SECONDS).toBe(300);
    expect(src).toContain('max-age=${MCP_FILE_CACHE_SECONDS}');
    expect(src).not.toContain('IMMUTABLE_CACHE_CONTROL');
    expect(src).toContain('as SplitManifest, p, MCP_FILE_CACHE_SECONDS)'); // servedManifest writes it down: tested below
    expect(src).toContain('ownManifest ? ownManifest.cacheSeconds === MCP_FILE_CACHE_SECONDS : !liveRelease && releaseId !== liveId');
    expect(src).toContain('ownTrusted ? own : new Map');
    expect(src).toContain('liveManifest.cacheSeconds !== MCP_FILE_CACHE_SECONDS');
  });
});

describe('a release takes unchanged MCP groups from the live release (CIV-6370)', () => {
  const route = (slug: string, text: string) => [`agencies/${slug}/rows/Weekday/1.json`, text] as const;
  const built = new Map([
    ['catalog.json', file('cat-2')],
    [route('ttc', 'ttc rows')[0], file('ttc rows')], ['agencies/ttc/stops.json', file('ttc stops')],
    [route('yrt', 'yrt rows NEW')[0], file('yrt rows NEW')], ['agencies/yrt/stops.json', file('yrt stops')],
    ['history/ttc/index.json', file('ttc hist')],
    ['rank/labels/ttc.json', file('ttc labels')],
  ]);
  // The live release L serves ttc's agency folder from H (an earlier release) and the rest from its own folder.
  const listing = folders({
    L: { 'catalog.json': listed('cat-1'), 'agencies/yrt/rows/Weekday/1.json': listed('yrt rows'), 'agencies/yrt/stops.json': listed('yrt stops'), 'history/ttc/index.json': listed('ttc hist'), 'rank/labels/ttc.json': listed('ttc labels'), 'agencies/ttc/rows/Weekday/1.json': listed('stale, never read') },
    H: { 'agencies/ttc/rows/Weekday/1.json': listed('ttc rows'), 'agencies/ttc/stops.json': listed('ttc stops'), 'agencies/gone/stops.json': listed('x') },
  });
  const earlier = servedFiles('L', { reuse: { 'agencies/ttc': 'H' } }, listing);

  it('reuses each unchanged group from the release that holds it, and sends changed groups whole and the release-wide files', () => {
    const plan = planReuse('N', built, earlier, new Map());
    expect(plan.reuse).toEqual({ 'agencies/ttc': 'H', 'history/ttc': 'L', 'rank/labels/ttc.json': 'L' });
    expect(plan.send).toEqual(['agencies/yrt/rows/Weekday/1.json', 'agencies/yrt/stops.json', 'catalog.json']);
    expect(plan.kept).toBe(4);
    expect(reuseHolders({ reuse: plan.reuse }).sort()).toEqual(['H', 'L']);
  });

  it('a group with a file more or fewer than before, or a file R2 lists with no content hash, is sent whole', () => {
    const more = new Map([...built, ['agencies/ttc/routes.json', file('ttc names')]]);
    expect(planReuse('N', more, earlier, new Map()).send).toContain('agencies/ttc/stops.json');
    const fewer = new Map([...built].filter(([k]) => k !== 'agencies/ttc/stops.json'));
    expect(planReuse('N', fewer, earlier, new Map()).send).toContain('agencies/ttc/rows/Weekday/1.json');
    const parts = folders({ L: { 'history/ttc/index.json': { size: 8, etag: `${file('ttc hist').md5}-2` } } });
    expect(planReuse('N', built, servedFiles('L', undefined, parts), new Map()).send).toContain('history/ttc/index.json');
  });

  it('the morning rewrite keeps the live release reusing what is unchanged and writes nothing it already serves', () => {
    const plan = planReuse('L', built, earlier, listing('L'));
    expect(plan.reuse).toEqual({ 'agencies/ttc': 'H' });
    expect(plan.send).toEqual(['agencies/yrt/rows/Weekday/1.json', 'catalog.json']);
  });

  it('checks each reused file where its holder serves it', () => {
    const plan = planReuse('N', built, earlier, new Map());
    const n = { 'catalog.json': listed('cat-2'), 'agencies/yrt/rows/Weekday/1.json': listed('yrt rows NEW'), 'agencies/yrt/stops.json': listed('yrt stops') };
    const byId = (h: Record<string, ListedFile>) => folders({ N: n, L: Object.fromEntries(listing('L')), H: h });
    expect(servedProblems('N', built, plan, byId(Object.fromEntries(listing('H'))))).toEqual([]);
    expect(servedProblems('N', built, plan, byId({}))).toEqual(['agencies/ttc/rows/Weekday/1.json: not in N or a release it reuses', 'agencies/ttc/stops.json: not in N or a release it reuses']);
  });

  it('writes reuse into the manifest only after the check, and only when the hosted MCP reads it', () => {
    expect(src.indexOf('servedManifest(')).toBeGreaterThan(src.indexOf('servedProblems(releaseId, built, p,'));
    expect(src).toContain('return checkReader ? cannotReuse : null;');
    // CIV-7923: a group is shared in part only when the hosted MCP reads the manifest's list of the release's own files.
    expect(src).toContain("cannotShare = hosted.cannot(MCP_READS_OWN_FILES,");
    expect(src).toContain('const share = !(checkReader && cannotShare);');
    expect(servedManifest({ releaseId: 'N', builtAt: '', agencies: [], reuse: { a: 'old' }, ownFiles: { a: ['old'] } }, { reuse: { g: 'H' }, ownFiles: { g: ['x.json'] } }, 300))
      .toEqual({ releaseId: 'N', builtAt: '', agencies: [], cacheSeconds: 300, reuse: { g: 'H' }, ownFiles: { g: ['x.json'] } });
    expect(servedManifest({ releaseId: 'N', builtAt: '', agencies: [], reuse: { a: 'old' } }, { reuse: {}, ownFiles: {} }, 300)).toEqual({ releaseId: 'N', builtAt: '', agencies: [], cacheSeconds: 300 });
  });
});
