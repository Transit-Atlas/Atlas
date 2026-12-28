import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planSearchIndex, uploadSearchIndex, type SearchAgencyInput } from '../searchIndex';
import { parseReadList, planSearchPrune, pruneSearchIndex, type SearchObject } from '../searchPrune';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-01T12:00:00Z');

const agency = (slug: string, stops: Record<string, string>): SearchAgencyInput => ({
  slug,
  routes: { features: [] },
  stops: Object.fromEntries(Object.entries(stops).map(([id, name], i) => [id, { name, lat: 40 + i, lon: -80 }])),
});

/** An in-memory bucket: build-pmtiles' upload, then a prune over it. */
function bucket() {
  const files = new Map<string, { body: string; at: number }>();
  let clock = NOW - 10 * DAY;
  const io = {
    getText: async (key: string) => files.get(key)?.body ?? null,
    listObjects: async (prefix: string): Promise<SearchObject[]> => [...files.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, f]) => ({ key, lastModified: new Date(f.at), size: f.body.length })),
    listLevel: async (prefix: string) => {
      const under = [...files.keys()].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
      return { folders: [...new Set(under.filter(k => k.includes('/')).map(k => k.split('/')[0]))], objects: under.filter(k => !k.includes('/')) };
    },
    deleteKeys: async (keys: string[]) => { for (const k of keys) files.delete(k); return keys.length; },
    now: () => NOW,
    log: () => {},
  };
  const publish = async (releaseId: string, agencies: SearchAgencyInput[], at = clock) => {
    clock = at;
    const prefix = `atlas/releases/${releaseId}`;
    const plan = planSearchIndex(agencies, prefix);
    await uploadSearchIndex(plan.files, {
      listKeys: async p => [...files.keys()].filter(k => k.startsWith(p)),
      put: async (key, body) => { files.set(key, { body, at: clock }); },
      runWithConcurrency: async tasks => { for (const t of tasks) await t(); },
    });
    files.set(`${prefix}/manifest.json`, { body: '{}', at: clock });
    files.set('atlas/release.json', { body: JSON.stringify({ releaseId }), at: clock });
  };
  return { files, io, publish, dropRelease: (id: string) => { for (const k of [...files.keys()]) if (k.startsWith(`atlas/releases/${id}/`)) files.delete(k); } };
}

describe('search prune (CIV-1056)', () => {
  it('keeps files any release still in R2 names, and deletes only the rest', async () => {
    const b = bucket();
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station', 2: 'King St' })], NOW - 9 * DAY);
    await b.publish('release-b', [agency('ttc', { 1: 'Union Station', 2: 'Queen St' })], NOW - 8 * DAY);
    // Both releases still in R2: nothing goes, even release-a's "kin" split.
    const both = await pruneSearchIndex({ dryRun: false }, b.io);
    expect(both.delete).toEqual([]);
    expect(both.keep.length).toBeGreaterThan(0);

    // The release prune removes release-a: its own split and page go, the shared "uni" split stays.
    b.dropRelease('release-a');
    const dry = await pruneSearchIndex({ dryRun: true }, b.io);
    expect(dry.delete.length).toBeGreaterThan(0);
    expect(dry.deleted).toBe(0);
    expect(b.files.size).toBeGreaterThan(0);
    const before = [...b.files.keys()];
    const run = await pruneSearchIndex({ dryRun: false }, b.io);
    expect(run.deleted).toBe(dry.delete.length);
    expect([...b.files.keys()].filter(k => !before.includes(k))).toEqual([]);
    // What release-b names is all still there.
    const again = await pruneSearchIndex({ dryRun: true }, b.io);
    expect(again.delete).toEqual([]);
    expect(again.keep.length).toBe(run.keep.length);
  });

  it('keeps the route splits a release names and deletes the ones none does (CIV-6264)', async () => {
    const b = bucket();
    const withRoute = (name: string): SearchAgencyInput => ({
      ...agency('ttc', { 1: 'Union Station' }),
      routes: { features: [{ properties: { routeId: '1', routeShortName: '504', routeLongName: name }, geometry: { type: 'LineString', coordinates: [[-79, 43], [-79.1, 43.1]] } }] },
    });
    const splitFiles = () => [...b.files.keys()].filter(k => k.startsWith('atlas/search/routes/'));
    await b.publish('release-a', [withRoute('King')], NOW - 9 * DAY);
    const first = splitFiles();
    expect(first.length).toBeGreaterThan(0);
    await b.publish('release-b', [withRoute('Queen')], NOW - 8 * DAY);
    expect((await pruneSearchIndex({ dryRun: false }, b.io)).delete).toEqual([]);
    b.dropRelease('release-a');
    await pruneSearchIndex({ dryRun: false }, b.io);
    expect(splitFiles().length).toBeGreaterThan(0);
    expect(splitFiles().some(k => first.includes(k))).toBe(false);
  });

  it('keeps an unpublished newer release\'s files, and anything uploaded in the last day', async () => {
    const b = bucket();
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })], NOW - 9 * DAY);
    const live = b.files.get('atlas/release.json')!;
    // release-b uploaded but never published (the pointer still says release-a).
    await b.publish('release-b', [agency('ttc', { 1: 'Bathurst' })], NOW - 8 * DAY);
    b.files.set('atlas/release.json', live);
    expect((await pruneSearchIndex({ dryRun: true }, b.io)).delete).toEqual([]);
    // A split uploaded an hour ago that no index names yet (a build in progress).
    b.files.set('atlas/search/stops/0123456789abcdef.json', { body: '{}', at: NOW - 60 * 60 * 1000 });
    const plan = await pruneSearchIndex({ dryRun: true }, b.io);
    expect(plan.recent).toEqual(['atlas/search/stops/0123456789abcdef.json']);
    expect(plan.delete).toEqual([]);
  });

  it('deletes only what is on the list that was read (CIV-7193)', async () => {
    const b = bucket(), old = NOW - 9 * DAY;
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })], NOW - 8 * DAY);
    const [read, later] = ['0123456789abcdef', 'fedcba9876543210'].map(h => `atlas/search/stops/${h}.json`), named = [...b.files.keys()].find(k => k.startsWith('atlas/search/stops/'))!;
    for (const k of [read, later]) b.files.set(k, { body: '{}', at: old });
    const only = parseReadList(`release\trelease-a\n2\t${read}\n9\t${named}\n`);
    const run = await pruneSearchIndex({ dryRun: false, only }, b.io);
    expect(run.delete).toEqual([read]);
    expect([read, later, named].map(k => b.files.has(k))).toEqual([false, true, true]);
    expect(() => parseReadList(`2\t${read}\n`)).toThrow(/no release/);
  });

  it('deletes nothing from a list made before a release went up', async () => {
    const b = bucket(), unused = 'atlas/search/stops/0123456789abcdef.json';
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })], NOW - 8 * DAY);
    b.files.set(unused, { body: '{}', at: NOW - 9 * DAY });
    let list = '';
    await pruneSearchIndex({ dryRun: true, onPlan: text => { list = text; } }, b.io);
    expect(list).toBe(`release\trelease-a\n2\t${unused}\n`);
    await b.publish('release-b', [agency('ttc', { 1: 'Bathurst' })], NOW);
    await expect(pruneSearchIndex({ dryRun: false, only: parseReadList(list) }, b.io)).rejects.toThrow(/release-b went up after the list/);
    expect(b.files.has(unused)).toBe(true);
  });

  it('refuses while another release has map files and no index, or a file a release names is gone; one that keeps only files a later release uses is passed over', async () => {
    const b = bucket();
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })], NOW - 9 * DAY);
    await b.publish('release-b', [agency('ttc', { 1: 'Bathurst' })], NOW - 8 * DAY);
    b.files.delete('atlas/releases/release-a/search/index.json');
    await expect(pruneSearchIndex({ dryRun: false }, b.io)).rejects.toThrow(/release-a has map files but no search index/);
    b.dropRelease('release-a');
    for (const f of ['mcp/agencies/x/rows-1.pack', 'agencies/x.json']) b.files.set(`atlas/releases/release-a/${f}`, { body: '', at: NOW - 9 * DAY });
    expect((await pruneSearchIndex({ dryRun: true }, b.io)).delete.length).toBeGreaterThan(0);
    b.files.delete([...b.files.keys()].filter(k => k.startsWith('atlas/search/stops/')).find(k => (b.files.get(k)!.at === NOW - 8 * DAY))!);
    await expect(pruneSearchIndex({ dryRun: false }, b.io)).rejects.toThrow(/not in storage/);
  });

  it('refuses on a folder beside the releases that is not one', async () => {
    const b = bucket();
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })]);
    b.files.set('atlas/releases/copy of a/atlas.pmtiles', { body: '', at: NOW });
    await expect(pruneSearchIndex({ dryRun: true }, b.io)).rejects.toThrow(/not a release's folder/);
  });

  it('writes down what goes before anything does, and fails loudly when a release uploaded meanwhile names a file just deleted', async () => {
    const b = bucket(), seen: string[] = [];
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })], NOW - 9 * DAY);
    await b.publish('release-b', [agency('ttc', { 1: 'Bathurst' })], NOW - 8 * DAY);
    b.dropRelease('release-a');
    // A build that saw release-a's files still there, and so didn't send them, finishes during the delete.
    const io = { ...b.io, deleteKeys: async (keys: string[]) => { seen.push('deleted'); await b.publish('release-c', [agency('ttc', { 1: 'Union Station' })], NOW); return b.io.deleteKeys(keys); } };
    const run = pruneSearchIndex({ dryRun: false, onPlan: () => { seen.push('listed'); } }, io);
    await expect(run).rejects.toThrow(/After the prune/);
    expect(seen).toEqual(['listed', 'deleted']);
  });

  it('refuses when the live release has no search index or a page it names is missing', async () => {
    const b = bucket();
    await b.publish('release-a', [agency('ttc', { 1: 'Union Station' })]);
    b.files.delete('atlas/releases/release-a/search/index.json');
    await expect(pruneSearchIndex({ dryRun: true }, b.io)).rejects.toThrow(/no search index/);

    const c = bucket();
    await c.publish('release-a', [agency('ttc', { 1: 'Union Station' })]);
    const page = [...c.files.keys()].find(k => k.startsWith('atlas/search/pages/'))!;
    c.files.delete(page);
    await expect(pruneSearchIndex({ dryRun: false }, c.io)).rejects.toThrow(/could not be read/);
    expect([...c.files.keys()].some(k => k.startsWith('atlas/search/stops/'))).toBe(true);
  });

  it('never touches a file under atlas/search/ that is not a content-addressed split or page', () => {
    const old = new Date(NOW - 30 * DAY);
    const plan = planSearchPrune({
      objects: [
        { key: 'atlas/search/stops/0123456789abcdef.json', lastModified: old, size: 1 },
        { key: 'atlas/search/README.txt', lastModified: old, size: 1 },
        { key: 'atlas/search/stops/kept0123456789ab.json', lastModified: old, size: 1 },
      ],
      referenced: new Set(),
      now: NOW,
    });
    expect(plan.delete).toEqual(['atlas/search/stops/0123456789abcdef.json']);
    expect(plan.foreign).toEqual(['atlas/search/README.txt', 'atlas/search/stops/kept0123456789ab.json']);
  });
});

describe('the clean-up workflow (CIV-7193)', () => {
  it('gets write keys, and deletes, only in a delete run from main that names the list somebody read', () => {
    const yml = readFileSync('.github/workflows/search-files-cleanup.yml', 'utf8');
    expect(yml.match(/secrets\.R2_ACCESS_KEY_ID|secrets\.R2_SECRET_ACCESS_KEY/g)).toHaveLength(2);
    expect(yml.match(/inputs\.mode == 'delete' && github\.ref == 'refs\/heads\/main' && (secrets\.R2_(SECRET_)?ACCESS_KEY|'1')/g)).toHaveLength(3);
    expect(yml.match(/--apply/g)).toHaveLength(1);
    expect(yml).toContain('--apply --only "$RUNNER_TEMP/read/unused-search-files.tsv"');
  });
});
