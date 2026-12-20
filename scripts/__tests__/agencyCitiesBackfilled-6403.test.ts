import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agencyMatchesQuery } from '../../src/utils/agencySearch';

// CIV-6403 (Atlas-Internal#1668): CIV-5354 ranked city lists by stops inside each city's official boundary, but the
// configs were never rewritten, so Community Transit still led with Shoreline. The ranking now sets only the lead and the
// order; every other place the stops serve follows it, because search reads the whole list (DECISIONS 2026-12-12,
// CIV-5338: "the stop-derived cities list is for search and the fallback for new agencies only").
type Config = { slug: string; name?: string; officialName?: string; cities?: string[] };
const config = (slug: string): Config => JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as Config;
const cities = (slug: string): string[] => config(slug).cities ?? [];
const finds = (slug: string, query: string): boolean => {
  const c = config(slug);
  return agencyMatchesQuery({ name: c.name ?? c.officialName ?? slug, slug, cities: c.cities }, query);
};

describe('agency city lists: lead from the boundary count, search by every place served (CIV-6403, #1668)', () => {
  it("leads with a city the agency serves, not the nearest big neighbour", () => {
    expect(cities('communitytransit')[0]).toBe('Lynnwood, Washington');
    expect(cities('actransit')[0]).toBe('Oakland, California');
    expect(cities('ttc')[0]).toBe('Toronto, Ontario');
    expect(cities('brampton')[0]).toBe('Brampton, Ontario');
  });

  it('search still finds an agency by a neighbourhood or a small share of its stops', () => {
    expect(finds('ttc', 'Etobicoke')).toBe(true);
    expect(finds('ttc', 'Woburn')).toBe(true);
    expect(finds('kingcountymetro', 'Shoreline')).toBe(true);
    expect(finds('soundtransit', 'Shoreline')).toBe(true);
    expect(finds('lacmta', 'Hollywood')).toBe(true);
    expect(finds('countyconnection', 'Berkeley')).toBe(true);
  });
});
