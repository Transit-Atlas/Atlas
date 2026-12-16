import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { needPeriod } from './toolHelpers';
import type { AtlasStore } from '../shared/mcpStore';
import { hasSameInitials, initialsOf, nameWords } from '../shared/agencyNameMatch';

// CIV-4418: names from the hosted call log that matched no agency though Atlas has it (Strategy, 2026-12-09), and the
// period left out of routes_at_frequency (sent as "undefined").
const catalog = [
  { slug: 'n-kcm', name: 'King County Metro (Seattle)', cities: ['Seattle'] },
  { slug: 'n-gcrta', name: 'GCRTA (Cleveland)', cities: ['Cleveland'] },
  { slug: 'n-tcl', name: 'TriCounty Link', cities: ['Summerville'] },
  { slug: 'n-niagara', name: 'Niagara Transit', cities: ['St. Catharines', 'Niagara Falls'] },
  { slug: 'n-kelowna', name: 'BC Transit (Kelowna)', cities: ['Kelowna'] },
  { slug: 'n-okanagan', name: 'BC Transit (South Okanagan-Similkameen)', cities: ['Kelowna', 'Penticton'] },
  { slug: 'n-longview', name: 'City of Longview Transit', cities: ['Longview'] },
  { slug: 'n-dayton', name: 'Greater Dayton RTA', cities: ['Dayton'] },
  { slug: 'n-metrobus', name: "Metrobus (St. John's)", cities: ["St. John's, Newfoundland and Labrador"] },
];
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: '', parentAgency: null }])),
  summaries: async () => [],
} as unknown as AtlasStore;

describe('agency names as people type them (CIV-4418)', () => {
  it('reads initials either way round, never two spelled-out names alike', () => {
    expect(initialsOf('Greater Cleveland RTA')).toBe('gcrta');
    expect(initialsOf('Société de transport de Montréal')).toBe('stm');
    expect(hasSameInitials(['King County Metro (Seattle)'], 'KCM')).toBe(true);
    expect(hasSameInitials(['GCRTA (Cleveland)'], 'Greater Cleveland Regional Transit Authority')).toBe(true);
    expect(hasSameInitials(['City of Longview Transit'], 'City of Lone Tree')).toBe(false);
  });

  it('finds the agency from its initials, a joined word or an added "Region"', async () => {
    data.useStore(store);
    expect((await data.findAgency('KCM'))?.slug).toBe('n-kcm');
    expect((await data.findAgency('Greater Cleveland RTA'))?.slug).toBe('n-gcrta');
    expect((await data.findAgency('Greater Cleveland Regional Transit Authority'))?.slug).toBe('n-gcrta');
    expect((await data.findAgency('Tri-County Link'))?.slug).toBe('n-tcl');
    expect((await data.findAgency('Niagara Region Transit'))?.slug).toBe('n-niagara');
    expect((await data.findAgency('Kelowna Regional Transit'))?.slug).toBe('n-kelowna');
    expect(await data.findAgency('City of Lone Tree')).toBeNull();
    // An agency's own words still win before initials: Dayton's RTA is not Cleveland's.
    expect((await data.findAgency('Greater Dayton RTA'))?.slug).toBe('n-dayton');
  });

  it('reads an apostrophe as nothing, typed or in the agency name ("St Johns" is Metrobus)', async () => {
    data.useStore(store);
    expect(nameWords("St. John's")).toEqual(['st', 'johns']);
    expect((await data.findAgency('St Johns'))?.slug).toBe('n-metrobus');
    expect((await data.findAgency('St Johns, Newfoundland and Labrador'))?.slug).toBe('n-metrobus');
    expect((await data.findAgency("St. John's"))?.slug).toBe('n-metrobus');
  });
});

describe('a period left out says so (CIV-4418)', () => {
  it('names the missing period and the choices', () => {
    for (const p of [undefined, null, '', 'undefined']) expect(() => needPeriod(p)).toThrow(/^No period was given\. Call again with period set to one of: AM peak, /);
    expect(() => needPeriod(undefined, true)).toThrow(/or "now" for the agency's current part of the day\.$/);
  });
  it('says a day type goes in day', () => {
    expect(() => needPeriod('Weekday')).toThrow(/^"Weekday" is a day type, not a part of the day: pass it as day/);
  });
  it('still reads a period and names an unknown one', () => {
    expect(needPeriod('midday')).toBe(data.parsePeriod('Midday'));
    expect(() => needPeriod('Teatime')).toThrow(/^Unknown period "Teatime"\. Use one of: /);
  });
});
