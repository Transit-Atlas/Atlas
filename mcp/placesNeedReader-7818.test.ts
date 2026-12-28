/** CIV-7818: a script's copy of the release reader that left out agencyPlaces opened all 651 agencies' files on each start, each a paid read. */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AtlasStore } from '../shared/mcpStore';

const stop = (i: number) => ({ geometry: { type: 'Point', coordinates: [-79 + i / 100, 43] as [number, number] }, properties: { stopId: `s${i}`, stopName: `Stop ${i}`, routeIds: ['1'] } });
const AGENCIES = Array.from({ length: 30 }, (_, i) => ({ slug: `made-up-${i}`, name: `Made Up ${i}`, region: 'Ontario', cities: [], lastFeedExpiry: '20271231', center: [43, -79 + i / 100] as [number, number] }));

/** A store over paid storage: the memory store without its mark, counting the stop files it opens. */
function paidStore(count: number, extra: Partial<AtlasStore> = {}) {
  const base = memoryStore({ catalog: AGENCIES, files: Object.fromEntries(AGENCIES.slice(0, count).map((a, i) => [a.slug, [stop(i)]])) });
  const stops = vi.fn(base.stops);
  return { store: { ...base, freeReads: undefined, stops, ...extra } as AtlasStore, stops };
}

describe('the places of every agency (CIV-7818)', () => {
  it("refuses to open every agency's stops, before reading one", async () => {
    const data = await import('./atlasData');
    const { store, stops } = paidStore(30);
    data.useStore(store);
    await expect(data.agenciesNear('Made Up 0')).rejects.toThrow("can't give each agency's places");
    expect(stops).not.toHaveBeenCalled();
  });

  it('reads the ready-made file when the store passes it through', async () => {
    const data = await import('./atlasData');
    const { store, stops } = paidStore(30, { agencyPlaces: async () => ({ 'made-up-0': [[43, -79]] }) });
    data.useStore(store);
    expect((await data.agenciesNear('Made Up 0'))?.agencies.length).toBeGreaterThan(0);
    expect(stops).not.toHaveBeenCalled();
  });

  it('still makes them from the files for a few agencies, and for files on disk or in memory', async () => {
    const data = await import('./atlasData');
    data.useStore(paidStore(3).store);
    expect(await data.agenciesNear('Made Up 0')).not.toBeNull();
    data.useStore({ ...paidStore(30).store, freeReads: true });
    expect(await data.agenciesNear('Made Up 0')).not.toBeNull();
  });
});
