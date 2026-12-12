import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #1192: an on-demand-only agency (zones, no fixed routes) is found by name, service name or place from the on-demand release
// on_demand_zones reads, so the agency lookups never call it "not in Atlas" (Airdrie Hello To Go, Chandler Flex).
vi.mock('../../mcp/atlasData', () => ({
  hasWordsAt: (text: string, q: string) => new RegExp(`(^|[^a-z0-9])${q.toLowerCase()}`).test(text.toLowerCase()),
}));

const service = (slug: string, name: string, region: string, cities: string[], serviceName: string, isPublic = false) => ({
  slug, public: isPublic, bbox: [0, 0, 1, 1], geometryKey: `agencies/${slug}.json`, area: { serviceName },
  agency: { slug, name, region, cities, displayArea: cities[0].split(',')[0] },
});
const files: Record<string, unknown> = {
  'manifest.json': { schemaVersion: 1, version: 'v1', generatedAt: '', indexKey: 'v/v1/index.json' },
  'v/v1/index.json': { schemaVersion: 1, version: 'v1', generatedAt: '', services: [
    service('airdrie-hello-to-go', 'Airdrie Hello To Go', 'Alberta', ['Airdrie, Alberta'], 'Hello To Go'),
    service('chandler-flex', 'Chandler Flex', 'Arizona', ['Chandler, Arizona'], 'Chandler Flex'),
    service('bwg', 'BWG Transit', 'Ontario', ['Bradford, Ontario'], 'BWG On-Demand'),
    // An agency with fixed routes too has no `agency` entry here: the catalog finds it.
    { slug: 'green-bay', public: false, bbox: [0, 0, 1, 1], geometryKey: 'agencies/green-bay.json', area: { serviceName: 'Green Bay Metro On-Demand' } },
  ] },
};

describe('onDemandOnlyAgencies (#1192)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const find = async (q: string, beta = true) => {
    const { onDemandOnlyAgencies, useOnDemandBase } = await import('../../mcp/onDemandTools');
    useOnDemandBase('https://od.test', beta);
    return onDemandOnlyAgencies(q);
  };

  it('finds an on-demand-only agency by its name, its service name or its city', async () => {
    expect(await find('Airdrie Hello To Go')).toEqual([{ slug: 'airdrie-hello-to-go', name: 'Airdrie Hello To Go', region: 'Alberta' }]);
    expect((await find('Hello To Go')).map(a => a.name)).toEqual(['Airdrie Hello To Go']);
    expect((await find('Chandler Flex')).map(a => a.name)).toEqual(['Chandler Flex']);
    expect((await find('Chandler')).map(a => a.name)).toEqual(['Chandler Flex']);
    expect((await find('BWG')).map(a => a.name)).toEqual(['BWG Transit']);
    expect((await find('Bradford')).map(a => a.name)).toEqual(['BWG Transit']);
  });
  it('leaves an agency with fixed routes to the catalog, and matches only where a word starts', async () => {
    expect(await find('Green Bay')).toEqual([]);
    expect(await find('andler')).toEqual([]);
  });
  it('a beta-only service is not found on a server that reads only public services', async () => {
    expect(await find('Chandler Flex', false)).toEqual([]);
  });
  it('answers nothing, rather than failing the lookup, when the release can\'t be read', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
    expect(await find('Chandler Flex')).toEqual([]);
  });
});
