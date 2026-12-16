import { describe, it, expect } from 'vitest';
import { prepareAgencyGroupsForDisplay, searchAgencyGroups } from '../agencySearch';

describe('agencySearch', () => {
  it('caps agency lists for display', () => {
    const groups = Array.from({ length: 12 }, (_, i) => ({
      key: `Agency ${i}::Ontario`,
      name: `Agency ${i}`,
      region: 'Ontario',
      slug: `agency-${i}`,
      inView: true,
      distanceM: i,
    }));
    const prepared = prepareAgencyGroupsForDisplay(groups);
    expect(prepared.totalMatches).toBe(12);
    expect(prepared.groups).toHaveLength(10);
    expect(prepared.truncated).toBe(true);
  });

  it('matches city aliases for agencies whose names omit the city', () => {
    const groups = searchAgencyGroups([
      {
        slug: 'octranspo',
        name: 'OC Transpo',
        region: 'Ontario',
        center: [45.32, -75.69],
        url: '',
        searchAliases: ['Ottawa'],
      },
    ], 'ottawa', null);
    expect(groups.map(g => g.slug)).toEqual(['octranspo']);
  });

  it('finds agencies by their folded name, leading space aside', () => {
    const stm = { slug: 'stm', name: 'Société de transport de Montréal', region: 'Québec', center: [45.5, -73.57], url: '', cities: ['Montréal'] };
    const rtl = { slug: 'rtl', name: 'Réseau de transport de Longueuil', region: 'Québec', center: [45.53, -73.51], url: '', cities: ['Longueuil'] };
    const agencies = [stm, rtl] as any;
    expect(searchAgencyGroups(agencies, 'societe', null).map(g => g.slug)).toEqual(['stm']);
    expect(searchAgencyGroups(agencies, 'reseau', null).map(g => g.slug)).toEqual(['rtl']);
    expect(searchAgencyGroups(agencies, ' société', null).map(g => g.slug)).toEqual(['stm']);
    expect(searchAgencyGroups(agencies, 'longueuil', null).map(g => g.slug)).toEqual(['rtl']);
  });
});

describe('a parent agency is one search result (CIV-1963)', () => {
  const feed = (slug: string, name: string, extra: Record<string, unknown> = {}) => ({ slug, name, region: 'New York', center: [40.7, -74] as [number, number], url: '', parentAgency: 'mta-new-york', ...extra });
  const agencies = [feed('nyct-subway', 'MTA New York City Transit'), feed('nyct-bus-queens', 'MTA NYCT Bus (Queens)', { cities: ['Queens Village, New York'], nameQualifier: 'Queens' }), feed('lirr', 'Long Island Rail Road')] as any;

  it('finds the parent by its own name or any feed, as one row', () => {
    expect(searchAgencyGroups(agencies, 'mta new york', null).map(g => g.name)).toEqual(['MTA New York']);
    expect(searchAgencyGroups(agencies, 'queens', null).map(g => g.name)).toEqual(['MTA New York']);
    expect(searchAgencyGroups(agencies, 'long island', null).map(g => g.name)).toEqual(['MTA New York']);
  });
});

// CIV-3143: one search rule for the agency list and About → Sources.
describe('agencyMatchesQuery', () => {
  const ttc = { name: 'Toronto Transit Commission', slug: 'ttc', cities: ['Toronto'] };
  it('matches name, slug or city, ignoring case; empty matches all', async () => {
    const { agencyMatchesQuery } = await import('../agencySearch');
    expect(agencyMatchesQuery(ttc, 'transit')).toBe(true);
    expect(agencyMatchesQuery(ttc, 'TTC')).toBe(true);
    expect(agencyMatchesQuery(ttc, 'ttc')).toBe(true);
    expect(agencyMatchesQuery(ttc, 'toronto ')).toBe(true);
    expect(agencyMatchesQuery(ttc, '')).toBe(true);
    expect(agencyMatchesQuery(ttc, ' ttc')).toBe(true);
    expect(agencyMatchesQuery(ttc, 'boston')).toBe(false);
    const stm = { name: 'Société de transport de Montréal', slug: 'stm', cities: ['Montréal'] };
    expect(agencyMatchesQuery(stm, 'societe')).toBe(true);
    expect(agencyMatchesQuery(stm, 'montreal')).toBe(true);
  });
});
