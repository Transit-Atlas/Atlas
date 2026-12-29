/**
 * Atlas-Internal#1806 (CIV-5353 round b3 T25): list_agencies "RFTA BRT" found no agency, so the answer said Atlas doesn't
 * cover RFTA. Leading words that name exactly one agency, followed by one of its route names, find that agency.
 */
import '../src/test/savedReads';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
type Out = { matches: number; agencies?: string[]; routesNamed?: string[]; routesNamedNote?: string };

describe('list_agencies finds an agency named with one of its routes (#1806)', () => {
  // The route-name search reads the ranking list and the route-name file, as the release's split files serve them.
  data.useStore({
    ...memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify(lineFeatures)) } }),
    rankAgencies: async () => [{ slug: 'fixture', name: 'Fixture Transit' }] as never,
    routeNameText: async () => ({ fixture: '29 Dufferin\t29 Dufferin' }),
  });

  it('"FX 29" is the agency FX with its route 29 named', async () => {
    const out = await handlers.list_agencies({ query: 'FX 29' }) as Out;
    expect(out.matches).toBe(1);
    expect(out.agencies?.[0]).toMatch(/^Fixture Transit \|/);
    expect(out.routesNamed?.some(r => /29/.test(r))).toBe(true);
    expect(out.routesNamedNote).toBe(MCP_ANSWER_NOTES.agencyWithRouteWords('FX', '29', out.routesNamed!));
  });
  it('words after the agency that match none of its routes still find nothing', async () => {
    const out = await handlers.list_agencies({ query: 'FX 9999' }) as Out;
    expect(out.matches).toBe(0);
  });
});
