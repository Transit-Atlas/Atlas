/**
 * CIV-5868: a capitalised state postal abbreviation in an agency name reads as the state, so "WA Ferries" finds
 * Washington State Ferries (hosted 0.33.8: list_agencies{query:"WA Ferries"} matched 0, and find_route{agency:"WA
 * Ferries"} refused it, its closest list headed by BC Ferries, Pierce County Ferries and C-TRAN). Exact names still
 * win, a bogus name still refuses with the closest names, and short forms like TTC are untouched.
 */
import '../src/test/savedReads';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { needAgency, needPublicAgency } from './toolHelpers';
import { handlers } from './tools';
import { hasAllNameWords, nameWordScore, nameWords } from '../shared/agencyNameMatch';
import type { AtlasStore } from '../shared/mcpStore';

// Fake slugs (n-…): real ones like tor/trimet are left out by their data terms, as in agencyLookup-5340.test.ts.
const catalog = [
  { slug: 'n-wsf', name: 'Washington State Ferries', cities: ['Seattle'], region: 'Washington' },
  { slug: 'n-bcf', name: 'BC Ferries', cities: ['Victoria'], region: 'British Columbia' },
  { slug: 'n-pcf', name: 'Pierce County Ferries', cities: ['Tacoma'], region: 'Washington' },
  { slug: 'n-ctran', name: 'C-TRAN (Vancouver, WA)', cities: ['Vancouver, WA'], region: 'Washington' },
  { slug: 'n-trimet', name: 'TriMet (Portland, OR)', cities: ['Portland, OR'], region: 'Oregon' },
  { slug: 'n-ttc', name: 'Toronto Transit Commission', cities: ['Toronto'], region: 'Ontario' },
];
const shortNames: Record<string, string> = { 'n-wsf': 'WSF', 'n-ttc': 'TTC' };
const store = {
  catalog: async () => catalog,
  available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: shortNames[a.slug] ?? '', parentAgency: null }])),
  summaries: async () => [],
  historyIndex: async () => null,
  comparison: async () => null,
} as unknown as AtlasStore;

const message = async (run: () => unknown | Promise<unknown>) => {
  try { await run(); return 'did not throw'; } catch (e) { return (e as Error).message; }
};

describe('a state postal abbreviation in a name reads as the state (CIV-5868)', () => {
  data.useStore(store);

  it('nameWords expands a capitalised abbreviation, typed or in an agency\'s own name, and leaves short forms alone', () => {
    expect(nameWords('WA Ferries')).toEqual(['washington', 'ferries']);
    expect(nameWords('TriMet (Portland, OR)')).toEqual(['trimet', 'portland', 'oregon']);
    expect(nameWords('OR TriMet')).toEqual(['oregon', 'trimet']);
    expect(nameWords('TTC')).toEqual(['ttc']);
    expect(nameWords('wa ferries')).toEqual(['wa', 'ferries']);
    expect(hasAllNameWords(['Washington State Ferries'], 'WA Ferries')).toBe(true);
  });

  it('"WA Ferries" finds Washington State Ferries over BC Ferries, Pierce County Ferries and C-TRAN', async () => {
    expect((await data.findAgency('WA Ferries', catalog))?.slug).toBe('n-wsf');
    expect((await needAgency('WA Ferries')).slug).toBe('n-wsf');
    expect((await needPublicAgency('WA Ferries')).slug).toBe('n-wsf');
    expect(nameWordScore(['Washington State Ferries'], 'WA Ferries')).toBeGreaterThan(nameWordScore(['BC Ferries'], 'WA Ferries'));
    expect(nameWordScore(['Washington State Ferries'], 'WA Ferries')).toBeGreaterThan(nameWordScore(['C-TRAN (Vancouver, WA)'], 'WA Ferries'));
  });

  it('find_route and list_agencies answer for "WA Ferries" (the hosted break)', async () => {
    const found = await handlers.find_route({ agency: 'WA Ferries' }) as { result: string; matches: Array<{ agency: string }> };
    expect(found.result).toBe('"WA Ferries" matches one agency.');
    expect(found.matches).toEqual([expect.objectContaining({ agency: 'Washington State Ferries' })]);
    const listed = await handlers.list_agencies({ query: 'WA Ferries' }) as { matches: number; agencies: string[] };
    expect(listed.matches).toBeGreaterThanOrEqual(1);
    expect(listed.agencies.join('\n')).toContain('Washington State Ferries');
  });

  it('exact names still win, and TTC still resolves by its short form', async () => {
    expect((await needAgency('Washington State Ferries')).slug).toBe('n-wsf');
    expect((await needAgency('TTC')).slug).toBe('n-ttc');
    expect((await needAgency('BC Ferries')).slug).toBe('n-bcf');
  });

  it('a Portland-area abbreviation resolves the same way (OR)', async () => {
    expect((await needAgency('OR TriMet')).slug).toBe('n-trimet');
    expect((await needAgency('Portland Oregon')).slug).toBe('n-trimet');
  });

  it('a bogus name still refuses, with the closest names named', async () => {
    expect(await message(() => needAgency('Zzyzx Transit'))).toBe('No agency matching "Zzyzx Transit" has data here. Use find_route or list_agencies to search.');
    expect((await data.closestAgencies('Washingtn Ferries', catalog))[0].slug).toBe('n-wsf');
    expect(await message(() => needPublicAgency('Washingtn Ferries'))).toContain('Closest: Washington State Ferries');
  });
});
