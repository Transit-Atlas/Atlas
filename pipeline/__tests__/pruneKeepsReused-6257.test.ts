import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_HISTORY_KEY } from '../../shared/releaseHistory';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../shared/rules/paths';

/** CIV-6257: the clean-up that runs after every publish, over a made-up bucket, once releases take packed files from earlier ones. */
const bucket = new Map<string, string>();
vi.mock('../r2.js', () => ({
  r2Get: async (key: string) => bucket.get(key) ?? null,
  r2ListObjects: async (prefix: string) => [...bucket.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key, size: bucket.get(key)!.length })),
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

  it('deletes nothing when a kept release cannot say what it reuses', async () => {
    publish(1, ['ttc'], {});
    for (const n of [2, 3, 4]) publish(n, ['yrt'], { 'agencies/ttc': id(1) });
    bucket.delete(`${releaseMcpPrefix(id(3))}/manifest.json`);
    await expect(pruneOldReleases({ dryRun: false })).rejects.toThrow('no MCP manifest');
    expect(packs(1)).toHaveLength(3);
  });
});
