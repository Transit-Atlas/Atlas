import '../src/test/savedReads';
import { readdirSync, readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { registryAgencyName, type AgencyNameFields } from '../shared/agencyRegistryName';
import { agencyShows } from '../shared/agencyShows';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-6268: an agency Atlas names by its letters is found by the official full name in its config too. Read against every
// public agency's real names, so a full name that another agency also answers to shows up here.
type Config = AgencyNameFields & { slug: string; region?: string; cities?: string[]; shortName?: string; formerNames?: string[]; fullNames?: string[]; searchAliases?: string[] };
const configs = readdirSync('config/agencies').filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(`config/agencies/${f}`, 'utf8')) as Config)
  .filter(c => c.slug && c.officialName && agencyShows(c.slug, 'map', 'public'));
const catalog = configs.map(c => ({ slug: c.slug, name: registryAgencyName(c), region: c.region ?? null, cities: c.cities ?? [] }));
const store = {
  catalog: async () => catalog,
  available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(configs.map(c => [c.slug, { shortName: c.shortName ?? '', parentAgency: null, formerNames: c.formerNames, fullNames: c.fullNames, searchAliases: c.searchAliases }])),
  summaries: async () => [],
  historyIndex: async () => null,
  comparison: async () => null,
} as unknown as AtlasStore;
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const asked = async (q: string): Promise<string[]> => {
  try { const a = await data.findAgency(q); return a ? [a.slug] : []; } catch (e) { return e instanceof data.AgencyChoiceError ? e.candidates.map(a => a.slug) : [String(e)]; }
};

describe('agencies found by their full names (CIV-6268)', () => {
  data.useStore(store);
  const named = configs.filter(c => c.fullNames?.length);

  it('finds each by its full name, with and without accents and capitals', async () => {
    expect(named.length).toBeGreaterThan(20);
    const wrong: string[] = [];
    // WMATA's data terms keep it out of the MCP, so the MCP has no answer for it under any name.
    for (const c of named.filter(x => x.slug !== 'wmata')) {
      for (const name of c.fullNames!) for (const q of [name, plain(name)]) {
        const hits = await asked(q);
        if (hits.length !== 1 || hits[0] !== c.slug) wrong.push(`${q} → ${hits.join(', ') || 'nothing'}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('still finds the STM by its letters, and asks which "société" is meant', async () => {
    expect(await asked('STM')).toEqual(['stm']);
    // Beside the agencies whose own name starts with it (Société de transport du Saguenay).
    for (const q of ['société', 'societe', 'Société de transport']) expect(await asked(q), q).toEqual(expect.arrayContaining(['stl', 'stm', 'sto']));
  });

  it('asks about PATH beside Pittsburgh for "Port Authority", a name both answer to (#2049)', async () => {
    expect((await asked('Port Authority')).sort()).toEqual(['path', 'port-authority-pa']);
  });

  it('lists the STM for its full name under the name Atlas shows', async () => {
    for (const query of ['Société de transport de Montréal', 'societe de transport de montreal']) {
      const listed = await handlers.list_agencies({ query }) as { matches: number; agencies: string[] };
      expect(listed.matches, query).toBe(1);
      expect(listed.agencies[0]).toContain('STM (Montréal)');
    }
  });
});
