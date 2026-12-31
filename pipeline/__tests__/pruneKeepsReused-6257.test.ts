import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_HISTORY_KEY } from '../../shared/releaseHistory';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../shared/rules/paths';

/** CIV-6257: the clean-up that runs after every publish, over a made-up bucket, once releases take packed files from earlier ones. */
const bucket = new Map<string, string>();
const listed: string[] = [];
vi.mock('../r2.js', () => ({
  r2Get: async (key: string) => bucket.get(key) ?? null,
  r2ListOneLevel: async (prefix: string) => {
    const under = [...bucket.keys()].filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
    return { folders: [...new Set(under.filter(k => k.includes('/')).map(k => k.split('/')[0]))], objects: under.filter(k => !k.includes('/')).map(k => ({ key: prefix + k })) };
  },
  r2ListObjects: async (prefix: string) => [...bucket.keys()].filter(k => { listed.push(prefix); return k.startsWith(prefix); }).map(key => ({ key, size: bucket.get(key)!.length })),
  r2DeleteKeys: async (keys: string[]) => { for (const k of keys) bucket.delete(k); return keys.length; },
}));
const { pruneOldReleases } = await import('../pruneReleases');

const id = (n: number) => `release-${n}`;
/** Publishes release n: its own packs for `sent`, and the holder of each group it takes from an earlier release. */
function publish(n: number, sent: string[], reuse: Record<string, string>) {
  const mcp = releaseMcpPrefix(id(n));
  for (const slug of sent) for (const f of ['rows.pack', 'rows.pack.json', 'stops.json']) bucket.set(`${mcp}/agencies/${slug}/${f}`, `${slug} from ${n}`);
  bucket.set(`${mcp}/manifest.json`, JSON.stringify({ releaseId: id(n), builtAt: '', agencies: [], packs: true, reuse }));
  bucket.set(RELEASE_POINTER_KEY, JSON.stringify({ releaseId: id(n) }));
  const history = JSON.parse(bucket.get(RELEASE_HISTORY_KEY) ?? '[]') as unknown[];
  bucket.set(RELEASE_HISTORY_KEY, JSON.stringify([...history, { releaseId: id(n), generatedAt: new Date(Date.UTC(2026, 11, n)).toISOString() }]));
}
const packs = (n: number) => [...bucket.keys()].filter(k => k.startsWith(`${releaseMcpPrefix(id(n))}/agencies/`));

describe('old-release clean-up with reused files', () => {
  beforeEach(() => bucket.clear());

  it('keeps a pack while any kept release still points to it, however many releases later, and deletes it when none does', async () => {
    publish(1, ['ttc', 'yrt'], {});
    for (let n = 2; n <= 6; n++) {
      publish(n, ['yrt'], { 'agencies/ttc': id(1) });
      if (n >= 3) await pruneOldReleases({ dryRun: false });
    }
    expect(packs(1)).toEqual(['rows.pack', 'rows.pack.json', 'stops.json'].map(f => `${releaseMcpPrefix(id(1))}/agencies/ttc/${f}`));
    expect([packs(2), packs(3)]).toEqual([[], []]);
    expect([packs(4), packs(5), packs(6)].map(p => p.length)).toEqual([3, 3, 3]);

    publish(7, ['ttc', 'yrt'], {});
    publish(8, ['yrt'], { 'agencies/ttc': id(7) });
    await pruneOldReleases({ dryRun: false });
    expect(packs(1)).toHaveLength(3); // release 6 is still kept and reads it
    publish(9, ['yrt'], { 'agencies/ttc': id(7) });
    await pruneOldReleases({ dryRun: false });
    expect(packs(1)).toEqual([]);
    expect(packs(7)).toHaveLength(6);
  });

  it('says the size of the files that went, not of those another release still takes (CIV-7875)', async () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => {});
    publish(1, ['ttc', 'yrt'], {});
    publish(2, ['yrt'], { 'agencies/ttc': id(1) });
    publish(3, ['yrt'], { 'agencies/ttc': id(1) });
    publish(4, ['yrt'], { 'agencies/ttc': id(1) });
    const before = new Map(bucket), size = () => [...before].filter(([k]) => !bucket.has(k)).reduce((n, [, v]) => n + v.length, 0);
    const got = await pruneOldReleases({ dryRun: false });
    expect(got.deletedKeys).toBe(4); // yrt's three files and the manifest
    expect(got.deletedBytes).toBe(size());
    expect(got.bytesById).toEqual({ [id(1)]: size() });
    expect(said.mock.calls.flat().join('\n')).toContain(`Deleting ${id(1)}: 4 files, 0.00 GB; 3 stay for other releases`);
    said.mockRestore();
  });

  // CIV-7815: today's shape. The live release takes most agencies' files, and MCP files, from releases that aren't kept.
  it('keeps every file the live release takes from an older release, and what a release missing from the list takes', async () => {
    const agency = (n: number, slug: string) => ['', '-stops', '-stretches'].map(s => `atlas/releases/${id(n)}/agencies/${slug}${s}.json`);
    const names = (n: number, agencyReuse: Record<string, string>) => bucket.set(`atlas/releases/${id(n)}/manifest.json`, JSON.stringify({ releaseId: id(n), agencyReuse }));
    for (const slug of ['ttc', 'yrt', 'drt']) for (const k of agency(1, slug)) bucket.set(k, slug);
    publish(1, ['ttc', 'yrt', 'drt'], {});
    names(1, {});
    for (const n of [2, 3, 4, 5]) {
      publish(n, ['go'], n === 5 ? { 'agencies/ttc': id(1) } : n === 3 ? { 'agencies/yrt': id(1) } : {});
      names(n, n === 5 ? { ttc: id(1) } : n === 3 ? { yrt: id(1) } : {});
    }
    bucket.set(RELEASE_POINTER_KEY, JSON.stringify({ releaseId: id(5), agencyReuse: { ttc: id(1) } }));
    // Release 3 fell off the list, so 2, 4 and 5 are kept by name and 3 is left alone.
    bucket.set(RELEASE_HISTORY_KEY, JSON.stringify((JSON.parse(bucket.get(RELEASE_HISTORY_KEY)!) as Array<{ releaseId: string }>).filter(r => r.releaseId !== id(3))));
    await pruneOldReleases({ dryRun: false });
    const left = [...bucket.keys()].filter(k => k.startsWith(`atlas/releases/${id(1)}/`));
    const mcp = (slug: string) => ['rows.pack', 'rows.pack.json', 'stops.json'].map(f => `${releaseMcpPrefix(id(1))}/agencies/${slug}/${f}`);
    expect(left.sort()).toEqual([...agency(1, 'ttc'), ...agency(1, 'yrt'), ...mcp('ttc'), ...mcp('yrt')].sort());
    expect([2, 3, 4, 5].map(n => packs(n).length)).toEqual([3, 3, 3, 3]);
  });

  // CIV-7873: a clean-up listed every file of every release, about 100 paid listings.
  it('lists the files of the releases it deletes, and of no other', async () => {
    for (const n of [1, 2, 3, 4, 5]) publish(n, ['ttc'], {});
    listed.length = 0;
    await pruneOldReleases({ dryRun: false });
    expect([...new Set(listed)].sort()).toEqual([`atlas/releases/${id(1)}/`, `atlas/releases/${id(2)}/`]);
  });

  it('counts no folder as a release that has only a marker in it, so the ways back are three real ones', async () => {
    for (const n of [1, 2, 3, 4]) publish(n, ['ttc'], {});
    for (const k of [...bucket.keys()]) if (k.startsWith(`atlas/releases/${id(3)}/`)) bucket.delete(k);
    bucket.set(`atlas/releases/${id(3)}/`, '');
    await pruneOldReleases({ dryRun: false });
    expect([1, 2, 4].map(n => packs(n).length)).toEqual([3, 3, 3]);
  });

  it('deletes no agency file while a newer release that is still going up has no manifest yet', async () => {
    const key = `atlas/releases/${id(1)}/agencies/ttc.json`;
    bucket.set(key, 'ttc');
    for (const n of [1, 2, 3, 4]) { publish(n, ['ttc'], {}); bucket.set(`atlas/releases/${id(n)}/manifest.json`, '{}'); }
    bucket.set(`atlas/releases/${id(9)}/agencies/yrt.json`, 'yrt');
    await pruneOldReleases({ dryRun: false });
    expect(bucket.has(key)).toBe(true);
    expect(packs(1)).toEqual([]);
  });

  it('deletes nothing when a kept release cannot say what it reuses', async () => {
    publish(1, ['ttc'], {});
    for (const n of [2, 3, 4]) publish(n, ['yrt'], { 'agencies/ttc': id(1) });
    bucket.delete(`${releaseMcpPrefix(id(3))}/manifest.json`);
    await expect(pruneOldReleases({ dryRun: false })).rejects.toThrow('no MCP manifest');
    expect(packs(1)).toHaveLength(3);
  });
});
