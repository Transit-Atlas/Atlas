import { afterEach, describe, expect, it, vi } from 'vitest';

// The catalog is asked for by many components in the same mount (the app, Studio Live's page, its map hook,
// its route panel, the agency-name hook): one shared fetch, as loadHistoryConfig shares History's config.
const ok = () => Promise.resolve(new Response(JSON.stringify({ agencies: [{ slug: 'ttc', name: 'TTC' }] }), { status: 200 }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('loadAgencyCatalog fetches once', () => {
  it('shares one fetch across simultaneous and later asks', async () => {
    const fetchFn = vi.fn(ok);
    vi.stubGlobal('fetch', fetchFn);
    const { loadAgencyCatalog } = await import('../useAgencies');
    const [a, b] = await Promise.all([loadAgencyCatalog(), loadAgencyCatalog()]);
    const c = await loadAgencyCatalog();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(c).toBe(a);
    expect(a.map(x => x.slug)).toEqual(['ttc']);
  });

  it('does not remember a failed fetch, so the next ask tries again', async () => {
    const fetchFn = vi.fn()
      .mockImplementationOnce(() => Promise.resolve(new Response('{}', { status: 502 })))
      .mockImplementation(ok);
    vi.stubGlobal('fetch', fetchFn);
    const { loadAgencyCatalog } = await import('../useAgencies');
    await expect(loadAgencyCatalog()).rejects.toThrow('HTTP 502');
    await expect(loadAgencyCatalog()).resolves.toMatchObject([{ slug: 'ttc' }]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
