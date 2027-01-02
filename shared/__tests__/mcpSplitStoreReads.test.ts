import { describe, expect, it } from 'vitest';
import { splitPaths, splitStore, splitUrl } from '../mcpSplitStore';

describe('split store reads (multi-tool chain test, 2026-11-21)', () => {
  it('encodes a file name that already holds an encoded route key, so the server finds that exact file', () => {
    const path = splitPaths.rows('translink', 'Weekday', 'id:30053');
    expect(path).toBe('agencies/translink/rows/Weekday/id%3A30053.json');
    // A server decodes the URL once, back to the file's own name.
    const url = splitUrl('https://example.test/mcp/', path);
    expect(decodeURIComponent(new URL(url).pathname)).toBe('/mcp/agencies/translink/rows/Weekday/id%3A30053.json');
    expect(splitUrl('https://example.test/mcp', 'agencies/ttc/rows/Weekday/504.json')).toBe('https://example.test/mcp/agencies/ttc/rows/Weekday/504.json');
  });

  // Round 5 call log (2026-12-09): a failed manifest read stayed failed, so rank_agencies kept answering
  // "promise created by a request that has since ended" until the release changed.
  it('reads the manifest again after a failed read instead of keeping the failure', async () => {
    let calls = 0;
    const store = splitStore(async path => {
      if (path !== splitPaths.manifest) return null;
      calls++;
      if (calls === 1) throw new Error('This promise was created by a request that has since ended');
      return { agencies: ['ttc'] };
    });
    await expect(store.available!()).rejects.toThrow();
    await expect(store.available!()).resolves.toEqual(new Set(['ttc']));
    await store.available!();
    expect(calls).toBe(2);
  });

  it('reads a file again after a failed read instead of keeping the failure', async () => {
    let calls = 0;
    const store = splitStore(async () => {
      calls++;
      if (calls === 1) throw new Error('This promise was created by a request that has since ended');
      return [{ slug: 'ttc', name: 'TTC' }];
    });
    await expect(store.rankAgencies!()).rejects.toThrow();
    await expect(store.rankAgencies!()).resolves.toEqual([{ slug: 'ttc', name: 'TTC' }]);
    await store.rankAgencies!();
    expect(calls).toBe(2);
  });

  it('keeps nothing of a file read through unkept, and uses the kept one where there is one (CIV-7338, a Worker\'s 128 MB)', async () => {
    let calls = 0;
    const store = splitStore(async () => { calls++; return { rows: [{ directionId: 0 }] }; });
    await store.unkept!.routeRows('ttc', 'Weekday', '1');
    await store.unkept!.routeRows('ttc', 'Weekday', '1');
    expect(calls).toBe(2);
    await store.routeRows!('ttc', 'Weekday', '1');
    await expect(store.unkept!.routeRows('ttc', 'Weekday', '1')).resolves.toEqual([{ directionId: 0 }]);
    expect(calls).toBe(3);
  });
});
