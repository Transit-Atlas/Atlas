/**
 * CIV-5440 (Atlas-Internal#1691): list_agencies "near Poughkeepsie" left out Dutchess County Public Transit, which is held
 * by its data terms, with no word of it, while a name search says so (#2135). The near search now gives the same note.
 * Quinte Transit stands in since CIV-3721 put Dutchess County back on the MCP.
 */
import { describe, expect, it } from 'vitest';
import * as data from '../mcp/atlasData';
import { handlers } from '../mcp/tools';
import type { AtlasStore } from '../shared/mcpStore';

const catalog = [
  { slug: 'quinte', name: 'Quinte Transit', region: 'Ontario', cities: ['Belleville, Ontario'], center: [44.16, -77.38] },
  { slug: 'kingston', name: 'Kingston Transit', region: 'Ontario', cities: ['Kingston, Ontario'], center: [44.23, -76.49] },
  { slug: 'flint-hills', name: 'Flint Hills ATA', region: 'Kansas', cities: ['Manhattan, Kansas'], center: [39.18, -96.57] },
];
const store = {
  catalog: async () => catalog, available: async () => new Set(catalog.map(a => a.slug)),
  meta: async () => new Map(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])),
  index: async () => null, routeFeatures: async () => null, stops: async () => null, vehicles: async () => null,
} as unknown as AtlasStore;

describe('list_agencies near a place names the agencies nearby held by their data terms (CIV-5440)', () => {
  it('names Quinte Transit beside the agencies it lists, and not a held agency far away', async () => {
    data.useStore(store);
    const res = await handlers.list_agencies({ near: 'Belleville, Ontario', km: 100 }) as { agencies: string[]; leftOutAgencies?: string };
    expect(res.agencies.map(a => a.split(' | ')[0])).toEqual(['Kingston Transit']);
    expect(res.leftOutAgencies).toMatch(/^Also nearby, but left out by their data terms, though the Atlas map shows them: Quinte Transit \(Quinte Transit’s data terms don’t allow sharing/);
    expect(res.leftOutAgencies).not.toMatch(/Flint Hills/);
  });
  it('says nothing where no held agency is nearby', async () => {
    data.useStore(store);
    const res = await handlers.list_agencies({ near: 'Kingston, Ontario', km: 10 }) as { leftOutAgencies?: string };
    expect(res.leftOutAgencies).toBeUndefined();
  });
});
