import '../../src/test/savedReads';
import { describe, expect, it } from 'vitest';
import * as data from '../../mcp/atlasData';
import { handlers } from '../../mcp/tools';
import { needAgency } from '../../mcp/toolHelpers';
import type { AtlasStore } from '../../shared/mcpStore';
import { closestByName, hasAllNameWords, nameWords } from '../../shared/agencyNameMatch';

// CIV-4445: names from the logged misses (CIV-4433) read through the one matcher every tool uses, and find_route lists
// the closest agencies and routes when a name doesn't settle.
const catalog = [
  { slug: 'fr-subway', name: 'MTA NYCT Subway', cities: ['New York', 'Manhattan'] },
  { slug: 'fr-bus-manhattan', name: 'MTA NYCT Bus (Manhattan)', cities: ['New York'] },
  { slug: 'fr-bus-brooklyn', name: 'MTA NYCT Bus (Brooklyn)', cities: ['New York'] },
  { slug: 'fr-rtd', name: 'RTD (Denver)', cities: ['Denver'] },
  { slug: 'fr-vm-phoenix', name: 'Valley Metro (Phoenix)', cities: ['Phoenix'] },
  { slug: 'fr-vm-roanoke', name: 'Valley Metro (Roanoke)', cities: ['Roanoke'] },
  { slug: 'fr-stm', name: 'STM (Montréal)', cities: ['Montréal'] },
  { slug: 'fr-njt', name: 'NJ Transit', cities: ['Newark'] },
];
const parentOf = (slug: string) => (slug === 'fr-subway' || slug.startsWith('fr-bus') ? 'MTA New York' : null);
const route = (shortName: string, longName: string | null = null, mode = 'bus') => ({ key: shortName, name: shortName, shortName, longName, mode, figures: {} });
const routes: Record<string, ReturnType<typeof route>[]> = {
  'fr-subway': [route('A', '8 Avenue Express', 'subway')],
  'fr-bus-manhattan': [route('M15'), route('M15-SBS', 'Select Bus Service')],
  'fr-bus-brooklyn': [route('B82'), route('B6')],
  'fr-rtd': [route('15')],
  'fr-vm-phoenix': [route('41'), route('19')],
  'fr-vm-roanoke': [route('Smart Way Express')],
  'fr-stm': [route('165', 'Côte-des-Neiges')],
};
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: a.slug === 'fr-stm' ? 'STM' : '', parentAgency: parentOf(a.slug) }])),
  summaries: async (slug: string) => routes[slug] ?? [],
} as unknown as AtlasStore;

describe('agency names read the same in every tool (CIV-4445)', () => {
  it('reads words in any order, accents and spelled-out names aside', () => {
    // The STM's full name is one of its own names now (config fullNames, CIV-6268; mcp/agencyFullNames-6268.test.ts).
    expect(nameWords('Société de transport de Montréal')).toEqual(nameWords('societe de transport de montreal'));
    expect(hasAllNameWords(['STM (Montréal)', 'Société de transport de Montréal'], 'STM societe de transport')).toBe(true);
    expect(nameWords('MTA New York City Transit')).toEqual(['mta', 'nyct']);
    expect(hasAllNameWords(['RTD (Denver)'], 'Denver RTD')).toBe(true);
    expect(hasAllNameWords(['RTD (Denver)'], 'Denver Transit')).toBe(false);
  });

  it('finds the agency every word names, its own name before its places', async () => {
    data.useStore(store);
    expect((await data.findAgency('Denver RTD'))?.slug).toBe('fr-rtd');
    expect((await data.findAgency('Valley Metro Roanoke'))?.slug).toBe('fr-vm-roanoke');
    expect((await data.findAgency('MTA NYCT Bus Manhattan'))?.slug).toBe('fr-bus-manhattan');
    await expect(data.findAgency('MTA New York City Transit')).rejects.toThrow(/matches several agencies/);
    // #2297: a mode typed after a name whose feeds hold every mode.
    expect((await data.findAgency('NJ Transit Bus'))?.slug).toBe('fr-njt');
    expect((await data.findAgency('NJ Transit Rail'))?.slug).toBe('fr-njt');
  });

  it('list_agencies finds a name the route tools resolve (#2297, CIV-4515)', async () => {
    data.useStore(store);
    const { handlers } = await import('../../mcp/tools');
    const res = await handlers.list_agencies({ query: 'NJ Transit Bus' }) as { matches: number; agencies: string[] };
    expect(res.matches).toBe(1);
    expect(res.agencies[0]).toMatch(/NJ Transit/);
  });

  it('list_agencies lists each agency the route tools would ask about, never "no match" (CIV-4523)', async () => {
    data.useStore(store);
    expect((await data.agenciesMatching('Valley Metro Bus')).agencies.map(a => a.slug).sort()).toEqual(['fr-vm-phoenix', 'fr-vm-roanoke']);
    expect((await data.agenciesMatching('Nowhere Transit')).agencies).toEqual([]);
    // A mode typed beyond the names keeps only agencies running it; the one agency found that runs none is named.
    const modes: Record<string, string[]> = { 'fr-vm-phoenix': ['Bus', 'Light rail'], 'fr-vm-roanoke': ['Bus'], 'fr-njt': ['Bus', 'Commuter rail'], 'fr-rtd': ['Bus'] };
    const modesOf = (slug: string) => new Set(modes[slug] ?? []);
    expect((await data.agenciesMatching('Valley Metro Rail', undefined, modesOf)).agencies.map(a => a.slug)).toEqual(['fr-vm-phoenix']);
    expect((await data.agenciesMatching('Valley Metro Ferry', undefined, modesOf)).agencies).toEqual([]);
    expect((await data.agenciesMatching('NJ Transit Rail', undefined, modesOf)).agencies.map(a => a.slug)).toEqual(['fr-njt']);
    const rtd = await data.agenciesMatching('Denver RTD Rail', undefined, modesOf);
    expect(rtd.agencies).toEqual([]);
    expect(rtd.otherMode?.slug).toBe('fr-rtd');
    const { handlers } = await import('../../mcp/tools');
    const res = await handlers.list_agencies({ query: 'Valley Metro Bus' }) as { matches: number; agencies: string[] };
    expect(res.matches).toBe(2);
  });

  it('reads the modes an agency may run from its ranking row (CIV-4523)', () => {
    const row = (railRoutes: number, weekdayRoutes: number, kind: 'bus' | 'rail' | 'ferry') => ({ slug: 'x', name: 'X', region: null, country: null, partOf: null, railRoutes, weekdayRoutes, kind });
    const bus = data.modesMaybeRun(row(0, 12, 'bus'));
    expect(bus.has('Bus')).toBe(true);
    expect([...data.RAIL_MODE_LABELS].some(l => bus.has(l))).toBe(false);
    const rail = data.modesMaybeRun(row(3, 3, 'rail'));
    expect(rail.has('Bus')).toBe(false);
    expect(rail.has('Commuter rail')).toBe(true);
    expect(data.modesMaybeRun(row(0, 4, 'ferry')).has('Bus')).toBe(false);
  });

  it('settles a name that answers to several agencies by the route asked, when one runs it', async () => {
    data.useStore(store);
    expect((await needAgency('MTA New York', 'M15')).slug).toBe('fr-bus-manhattan');
    expect((await needAgency('MTA New York City Transit', 'B82')).slug).toBe('fr-bus-brooklyn');
    expect((await needAgency('Valley Metro', '41')).slug).toBe('fr-vm-phoenix');
    await expect(needAgency('Valley Metro', '999')).rejects.toThrow(/matches several agencies/);
    await expect(needAgency('MTA New York')).rejects.toThrow(/split across several feeds/);
  });

  it('names the closest agencies when none matches', async () => {
    data.useStore(store);
    await expect(needAgency('Valley Metro Phoenix Express Buses')).rejects.toThrow(/Closest: Valley Metro \(Phoenix\)/);
    expect(closestByName(['Valley Metro (Phoenix)', 'RTD (Denver)'], x => [x], x => x, 'Transit Authority')).toEqual([]);
  });

  it('find_route lists the agencies a name may mean, with each one\'s closest routes', async () => {
    data.useStore(store);
    const out = await handlers.find_route({ agency: 'MTA New York', route: 'M15' }) as { result: string; matches: Array<{ agency: string; routes: Array<{ route: string }> }> };
    expect(out.matches.map(m => m.agency)).toEqual(['MTA NYCT Bus (Manhattan)']);
    expect(out.matches[0].routes[0].route).toBe('M15');
    const several = await handlers.find_route({ agency: 'Valley Metro' }) as { matches: Array<{ agency: string }> };
    expect(several.matches.map(m => m.agency).sort()).toEqual(['Valley Metro (Phoenix)', 'Valley Metro (Roanoke)']);
  });
});
