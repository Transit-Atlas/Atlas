import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';

// CIV-5279 (Atlas-Internal#1638): names people use that didn't resolve, or resolved to the wrong agency or route.
const agency = (slug: string, name: string, region: string, cities: string[] = []) => ({ slug, name, region, cities });
data.useStore(memoryStore({
  catalog: [
    agency('sudbury', 'Greater Sudbury Transit', 'Ontario', ['Greater Sudbury, Ontario']),
    agency('moorpark', 'Moorpark City Transit', 'California', ['Moorpark, California']),
    agency('avta', 'Antelope Valley Transit Authority (AVTA)', 'California', ['Mid-City, California', 'Canoga Park, California']),
    agency('kcata', 'Kansas City Area Transportation Authority (KCATA)', 'Missouri', ['Kansas City, Missouri', 'Overland Park, Kansas']),
  ],
  files: { sudbury: [], moorpark: [], avta: [], kcata: [] },
  meta: { sudbury: { shortName: '', parentAgency: null, searchAliases: ['GOVA'] } },
} as never));

describe('agency names (CIV-5279)', () => {
  it("a brand in config searchAliases finds its agency (Sudbury's GOVA)", async () => {
    expect((await data.findAgency('GOVA'))?.slug).toBe('sudbury');
  });
  it('letters inside a word, or words spread over different places, match no agency', async () => {
    expect(await data.findAgency('Park City')).toBeNull();
  });
  it('a place typed whole still finds its agency, with its own name words', async () => {
    expect((await data.findAgency('Overland Park'))?.slug).toBe('kcata');
    expect((await data.findAgency('Moorpark'))?.slug).toBe('moorpark');
  });
});

describe('route names (CIV-5279)', () => {
  const r = (shortName: string, longName: string, mode = 'Bus') => ({ shortName, name: shortName || longName, longName, mode });
  const ttc = [r('36', 'Finch West'), r('6', 'Finch West Line', 'Light rail'), r('336', 'Finch West'), r('504', 'King')];
  it('"X Line" is a route named X (Metro-North "Hudson Line" is "Hudson")', () => {
    expect(data.findRoute([r('', 'Hudson', 'Rail'), r('', 'Harlem', 'Rail')], 'Hudson Line')?.longName).toBe('Hudson');
  });
  it("the answer for bus 36 Finch West names Line 6's Finch West Line too", () => {
    const picked = data.findRoute(ttc, 'Finch West')!;
    expect(picked.shortName).toBe('36');
    expect(data.otherExactMatches(ttc, 'Finch West', picked).map(x => x.shortName)).toEqual(['6', '336']);
  });
  it('a number with a name that is not its own resolves to no route ("1 King"); with its own, it does', () => {
    expect(data.findRoute([r('1', 'Yonge-University'), ...ttc], '1 King')).toBeNull();
    expect(data.findRoute(ttc, '504 King')?.shortName).toBe('504');
  });
});
