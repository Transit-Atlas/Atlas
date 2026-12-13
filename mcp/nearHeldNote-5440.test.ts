/**
 * CIV-5440 (Atlas-Internal#1691): list_agencies "near Poughkeepsie" left out Dutchess County Public Transit, which is held
 * by its data terms, with no word of it, while a name search says so (#2135). The near search now gives the same note.
 */
import { describe, expect, it } from 'vitest';
import * as data from '../mcp/atlasData';
import { handlers } from '../mcp/tools';
import type { AtlasStore } from '../shared/mcpStore';

const catalog = [
  { slug: 'dutchess', name: 'Dutchess County Public Transit', region: 'New York', cities: ['Poughkeepsie, New York'], center: [41.70, -73.92] },
  { slug: 'ulster', name: 'Ulster County Area Transit', region: 'New York', cities: ['Kingston, New York'], center: [41.93, -74.00] },
  { slug: 'whitehorse', name: 'Whitehorse Transit', region: 'Yukon', cities: ['Whitehorse, Yukon'], center: [60.72, -135.06] },
];
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])),
  index: async () => null, routeFeatures: async () => null, stops: async () => null, vehicles: async () => null,
} as unknown as AtlasStore;

describe('list_agencies near a place names the agencies nearby held by their data terms (CIV-5440)', () => {
  it('names Dutchess County beside the agencies it lists, and not a held agency far away', async () => {
    data.useStore(store);
    const res = await handlers.list_agencies({ near: 'Poughkeepsie', km: 50 }) as { agencies: string[]; leftOutAgencies?: string };
    expect(res.agencies.map(a => a.split(' | ')[0])).toEqual(['Ulster County Area Transit']);
    expect(res.leftOutAgencies).toMatch(/^Also nearby, but left out by their data terms, though the Atlas map shows them: Dutchess County Public Transit \(Dutchess County Public Transit’s data comes through 511NY/);
    expect(res.leftOutAgencies).not.toMatch(/Whitehorse/);
  });
  it('says nothing where no held agency is nearby', async () => {
    data.useStore(store);
    const res = await handlers.list_agencies({ near: 'Kingston, New York', km: 10 }) as { leftOutAgencies?: string };
    expect(res.leftOutAgencies).toBeUndefined();
  });
});
