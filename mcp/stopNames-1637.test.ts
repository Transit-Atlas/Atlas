import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { stopsNamed } from './atlasData/stopsNear';
import { placeParts } from '../shared/stopNameText';
import { memoryStore } from '../shared/mcpMemoryStore';

// CIV-5278 (Atlas-Internal#1637): stop and place names matched the wrong stops, or none with no suggestion.
const stop = (stopId: string, stopName: string, lat = 43.65, lon = -79.4) => ({ geometry: { type: 'Point', coordinates: [lon, lat] as [number, number] }, properties: { stopId, stopName } });
const names = (xs: Array<{ name: string }>) => xs.map(x => x.name);

describe('stop names match whole words first (CIV-5278)', () => {
  const stops = [
    { name: 'Queen St West at Spadina Ave' }, { name: 'Spadina Ave at Queen St West North Side' },
    { name: 'Queens Quay Loop at Lower Spadina Ave' }, { name: 'Spadina Ave at Queens Quay West North Side' },
  ];
  it('"Queen and Spadina" is not Queens Quay', () => {
    expect(names(stopsNamed(stops, placeParts('Queen and Spadina')))).toEqual(['Queen St West at Spadina Ave', 'Spadina Ave at Queen St West North Side']);
  });
  it('a part typed inside a word still finds a stop where no whole word does', () => {
    expect(names(stopsNamed(stops, placeParts('Quay and Spadina')))).toEqual(['Queens Quay Loop at Lower Spadina Ave', 'Spadina Ave at Queens Quay West North Side']);
  });
});

describe('a spelled-out Saint finds a stop the feed abbreviates (STM)', () => {
  const stops = [{ name: 'Station Crémazie Sud (St-Denis / Crémazie)' }, { name: 'Station Crémazie' }];
  it('"Saint-Denis and Crémazie" finds the St-Denis platforms', () => {
    expect(names(stopsNamed(stops, placeParts('Saint-Denis and Crémazie')))).toEqual(['Station Crémazie Sud (St-Denis / Crémazie)']);
  });
});

describe('a stop typed without its side reads every side (CIV-5278)', () => {
  data.useStore(memoryStore({
    catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario' }],
    files: { ttc: [stop('1', 'Spadina Ave at College St North Side'), stop('2', 'Spadina Ave at College St South Side'), stop('3', 'College St at Spadina Ave')] },
  } as never));
  it('"Spadina Ave at College St" is both sides, with the cross street\'s stop named alike', async () => {
    const m = await data.matchStopPlace((await data.findAgency('TTC'))!, 'Spadina Ave at College St');
    expect(m.matched).toBe('Spadina Ave at College St');
    expect(m.matched !== null && m.at.map(s => s.id).sort()).toEqual(['1', '2']);
    expect(m.matched !== null && m.alsoNamed).toEqual(['College St at Spadina Ave']);
  });
  it('a name typed with its side is that side only', async () => {
    const m = await data.matchStopPlace((await data.findAgency('TTC'))!, 'Spadina Ave at College St North Side');
    expect(m.matched !== null && m.at.map(s => s.id)).toEqual(['1']);
  });
});
