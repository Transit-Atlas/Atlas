/**
 * CIV-5875: a search alias written as an abbreviation counts as a short name, so "STA" finds Spokane Transit Authority
 * (the Spokane demo round: "STA" matched Stark, Stanford and StarMetro, never Spokane). A place alias stays a place, and a
 * name typed in full still finds its own agency.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { isAbbreviation } from '../shared/agencyNameMatch';
import type { AtlasStore } from '../shared/mcpStore';

// Fake slugs (n-…), as in agencyStateAlias-5868.test.ts.
const catalog = [
  { slug: 'n-sta', name: 'Spokane Transit Authority', cities: ['Spokane, Washington'], region: 'Washington' },
  { slug: 'n-sarta', name: 'Stark Area Regional Transit Authority', cities: ['Canton'], region: 'Ohio' },
  { slug: 'n-stan', name: 'Stanford Marguerite Shuttle', cities: ['Stanford'], region: 'California' },
  { slug: 'n-star', name: 'StarMetro', cities: ['Tallahassee'], region: 'Florida' },
  { slug: 'n-grt', name: 'Grand River Transit', cities: ['Kitchener'], region: 'Ontario' },
];
const aliases: Record<string, string[]> = { 'n-sta': ['STA'], 'n-grt': ['Kitchener', 'Waterloo'] };
const store = {
  catalog: async () => catalog,
  available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: '', parentAgency: null, ...(aliases[a.slug] ? { searchAliases: aliases[a.slug] } : {}) }])),
  summaries: async () => [],
  historyIndex: async () => null,
  comparison: async () => null,
} as unknown as AtlasStore;

describe('an abbreviation alias reads as a short name (CIV-5875)', () => {
  data.useStore(store);

  it('finds Spokane by STA, in any case, ahead of names starting with those letters', async () => {
    for (const q of ['STA', 'sta']) expect((await data.findAgency(q))?.slug).toBe('n-sta');
    expect((await data.findAgency('Stark'))?.slug).toBe('n-sarta');
    expect((await data.findAgency('Spokane Transit Authority'))?.slug).toBe('n-sta');
  });

  it('reads only capitals as an abbreviation, so a place alias is never a short name', () => {
    expect(['STA', 'GOVA'].map(isAbbreviation)).toEqual([true, true]);
    expect(['Kitchener', 'Sta', 'Spokane, Washington'].map(isAbbreviation)).toEqual([false, false, false]);
  });

});
