import '../../src/test/savedReads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { REDISTRIBUTION_REASONS, mayRedistribute, redistributionExcludedSlugs, redistributionExclusion } from '../../shared/rules/redistribution';
import type { AtlasStore } from '../../shared/mcpStore';

// #1693 (CIV-2121): WMATA's terms bar an API to its data, so no MCP tool answers for it; the map and History keep it.
const catalog = [{ slug: 'wmata', name: 'WMATA (Washington, DC)' }, { slug: 'ttc', name: 'Toronto Transit Commission' }];
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map([['wmata', { shortName: 'WMATA', parentAgency: null }], ['ttc', { shortName: 'TTC', parentAgency: null }]]),
  index: async () => catalog.map(a => ({ ...a, region: '', country: 'US', railRoutes: 0, days: {} })),
} as unknown as AtlasStore;

describe('agencies the MCP may not serve', () => {
  it('lists WMATA with its reason', () => {
    // CIV-2124 (Whitehorse from CIV-2125, St. Cloud from CIV-3245, the 511NY six, Broward, Sun Tran and Flint Hills from CIV-3500):
    // group A (terms bar sharing) and group C (out until written permission), each with its own reason. Quinte, RTC Southern
    // Nevada and Rochester Public Transit from CIV-4687.
    expect(new Set(redistributionExcludedSlugs())).toEqual(new Set(['quinte', 'rtcsnv', 'rochester-mn', 'wmata', 'des-moines', 'embark', 'broward-transit', 'cata-lansing', 'nyc-ferry', 'norta', 'trimet', 'vre', 'rtcwashoe', 'max-transit', 'citybus-lafayette', 'stcloud', 'sun-tran', 'flint-hills']));
    for (const slug of ['sun-tran', 'flint-hills']) expect(redistributionExclusion(slug)?.reason).toMatch(/permission is given\.$|until the agency gives written permission\.$/);
    expect(new Set(Object.values(REDISTRIBUTION_REASONS)).size).toBe(redistributionExcludedSlugs().length);
    // CIV-4187: the reasons are kept beside the setting, never deciding it: exactly the agencies whose MCP setting is "nowhere" have one.
    expect(Object.keys(REDISTRIBUTION_REASONS).sort()).toEqual([...redistributionExcludedSlugs()].sort());
    for (const slug of ['norta', 'trimet', 'vre', 'embark', 'broward-transit', 'cata-lansing', 'des-moines']) expect(redistributionExclusion(slug)?.reason).toMatch(/until the agency gives written permission\.$/);
    for (const slug of ['nyc-ferry']) expect(redistributionExclusion(slug)?.reason).not.toMatch(/permission/);
    expect(mayRedistribute('wmata')).toBe(false);
    expect(mayRedistribute('ttc')).toBe(true);
    // CIV-4845: terms that allow use (Strategy's re-check, 2026-12-09) put these four on the MCP.
    for (const slug of ['cherriots', 'mta-flint', 'uta', 'beeline', 'indygo']) expect(mayRedistribute(slug)).toBe(true);
    // CIV-3721 (Strategy, 2026-12-21, corrected 2026-12-22 on CIV-6817): Whitehorse and the six 511NY feeds are on again.
    for (const slug of ['whitehorse', 'part', 'tor', 'dutchess', 'hudsonlink', 'jfk-airtrain', 'chemung-county']) expect(mayRedistribute(slug)).toBe(true);
    // CIV-3051: C-TRAN's agreement grants redistribution to anyone who uses the data, with its notice shown.
    expect(mayRedistribute('ctran')).toBe(true);
    expect(redistributionExclusion('wmata')?.reason).toMatch(/terms don’t allow an API/);
  });

  it('leaves WMATA out of every list and says why when asked', async () => {
    data.useStore(store);
    expect((await data.availableAgencies()).map(a => a.slug)).toEqual(['ttc']);
    expect((await data.publicAgencies()).map(a => a.slug)).toEqual(['ttc']);
    expect((await data.agencyIndex())?.map(a => a.slug)).toEqual(['ttc']);
    for (const q of ['WMATA', 'wmata', 'WMATA (Washington, DC)']) await expect(data.findAgency(q)).rejects.toThrow(/Atlas can't serve WMATA \(Washington, DC\) here: WMATA’s terms/);
    expect((await data.findAgency('TTC'))?.slug).toBe('ttc');
    const listed = await handlers.list_agencies({ query: 'WMATA' }) as { matches: number; note: string };
    expect(listed.matches).toBe(0);
    expect(listed.note).toMatch(/can't serve WMATA/);
  });

  // #2135: "CityBus" answered with Santa Rosa CityBus, and "CityBus Lafayette" found nothing, while CityBus of Greater
  // Lafayette is left out by its terms.
  it('never passes over a held agency that the words asked also name', async () => {
    const cat = [
      { slug: 'citybus-lafayette', name: 'CityBus of Greater Lafayette', region: 'Indiana' },
      { slug: 'santarosa', name: 'Santa Rosa CityBus', region: 'California' },
      { slug: 'lafayette', name: 'Lafayette Transit System', region: 'Louisiana' },
    ];
    data.useStore({
      catalog: async () => cat, available: async () => new Set(cat.map(a => a.slug)), meta: async () => new Map(),
      index: async () => cat.map(a => ({ ...a, country: 'US', railRoutes: 0, days: {} })),
    } as unknown as AtlasStore);
    await expect(data.findAgency('CityBus Lafayette')).rejects.toThrow(/Atlas can't serve CityBus of Greater Lafayette here: CityBus’s data terms/);
    await expect(data.findAgency('CityBus')).rejects.toThrow(/"CityBus" matches several agencies: Santa Rosa CityBus; CityBus of Greater Lafayette \(Atlas can't serve it here/);
    expect((await data.findAgency('Santa Rosa CityBus'))?.slug).toBe('santarosa');
    expect((await data.findAgency('Santa Rosa'))?.slug).toBe('santarosa');
    const listed = await handlers.list_agencies({ query: 'Lafayette' }) as { matches: number; leftOutAgencies?: string };
    expect(listed.matches).toBe(1);
    expect(listed.leftOutAgencies).toMatch(/CityBus of Greater Lafayette \(CityBus’s data terms/);
    expect((await handlers.list_agencies({ query: 'Santa Rosa' }) as { leftOutAgencies?: string }).leftOutAgencies).toBeUndefined();
  });
});

// CIV-4187: the MCP reads the one per-city setting. "mac" in the mcp place shows on the local dev MCP and not on the hosted one;
// "nowhere" (a terms exclusion) shows on neither.
describe('the MCP reads the per-city setting', () => {
  afterEach(() => { vi.resetModules(); vi.doUnmock('../../shared/data/agency-shows.json'); });
  const fixtureCatalog = ['ttc', 'fixture-mac', 'fixture-nowhere'].map(slug => ({ slug, name: slug }));
  async function agenciesWhere(where: 'hosted' | 'dev'): Promise<{ list: string[]; leftOut: string[]; mayDev: boolean; live: boolean }> {
    vi.resetModules();
    vi.doMock('../../shared/data/agency-shows.json', () => ({ default: { byAgency: {
      'fixture-mac': { default: 'public', mcp: 'mac', liveAnalysis: 'mac' },
      'fixture-nowhere': { default: 'public', mcp: 'nowhere' },
    } } }));
    if (where === 'dev') await import('../../shared/agencyShowsMac');
    const fresh = await import('../../mcp/atlasData');
    const shows = await import('../../shared/agencyShows');
    const red = await import('../../shared/rules/redistribution');
    fresh.useStore({
      catalog: async () => fixtureCatalog, available: async () => new Set(fixtureCatalog.map(a => a.slug)), meta: async () => new Map(),
      index: async () => fixtureCatalog.map(a => ({ ...a, region: '', country: 'US', railRoutes: 0, days: {} })),
    } as unknown as AtlasStore);
    return {
      list: (await fresh.publicAgencies()).map(a => a.slug), leftOut: (await fresh.excludedCatalog()).map(a => a.slug),
      mayDev: red.mayRedistribute('fixture-mac'), live: shows.agencyShows('fixture-mac', 'liveAnalysis'),
    };
  }
  it('the hosted MCP leaves a "mac" agency out; the dev MCP answers for it', async () => {
    const hosted = await agenciesWhere('hosted');
    expect(hosted.list).toEqual(['ttc']);
    expect(hosted.mayDev).toBe(false);
    expect(hosted.live).toBe(false);
    const dev = await agenciesWhere('dev');
    expect(dev.list).toEqual(['ttc', 'fixture-mac']);
    expect(dev.mayDev).toBe(true);
    expect(dev.live).toBe(true);
  });
  it('a "nowhere" agency is left out of both and named as left out by its terms; a "mac" one is not', async () => {
    for (const where of ['hosted', 'dev'] as const) {
      const r = await agenciesWhere(where);
      expect(r.list).not.toContain('fixture-nowhere');
      expect(r.leftOut).toEqual(['fixture-nowhere']);
    }
  });
});
