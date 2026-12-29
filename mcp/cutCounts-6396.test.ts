/**
 * CIV-6396: a list cut short says how many it left out. list_agencies' route names for an agency named with its route
 * (routesNamedMore) and the agencies found only in route names (inRouteNamesMore) each count the rest; the notes say
 * "names", since the lists hold distinct names. on_demand_zones' matched stops are covered in mcpOnDemandZones.test.ts.
 */
import '../src/test/savedReads';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { matchedStopsOf } from './matchedStops';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = () => FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } })) as never;
const agency = (slug: string, name: string) => ({ slug, name, region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] });
type Out = { matches: number; routesNamed?: string[]; routesNamedMore?: string; inRouteNames?: unknown[]; inRouteNamesMore?: string };

describe('list_agencies counts the route names it leaves out (CIV-6396)', () => {
  beforeAll(() => data.useStore({
    ...memoryStore({ catalog: [agency('fixture', 'Fixture Transit')], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: lineFeatures() } }),
    rankAgencies: async () => [{ slug: 'fixture', name: 'Fixture Transit' }] as never,
    routeNameText: async () => ({ fixture: Array.from({ length: 8 }, (_, i) => `Harbour Ferry ${i + 1}\tHarbour Ferry ${i + 1}`).join('\n') }),
  }));
  it('an agency named with its route shows six route names and counts the other two', async () => {
    const out = await handlers.list_agencies({ query: 'FX Harbour Ferry' }) as Out;
    expect(out.matches).toBe(1);
    expect(out.routesNamed).toHaveLength(6);
    expect(out.routesNamedMore).toBe(MCP_ANSWER_NOTES.routeNamesMore(2));
    expect(out.routesNamedMore).toMatch(/^2 more route names of this agency hold these words and are not listed here; /);
  });
});

describe('list_agencies counts the agencies found in route names that it leaves out (CIV-6396)', () => {
  const slugs = 'abcdefghij'.split('');
  beforeAll(() => data.useStore({
    ...memoryStore({ catalog: slugs.map(s => agency(s, `Agency ${s.toUpperCase()}`)), meta: Object.fromEntries(slugs.map(s => [s, { shortName: null, parentAgency: null }])) as never, files: Object.fromEntries(slugs.map(s => [s, lineFeatures()])) as never }),
    rankAgencies: async () => slugs.map(s => ({ slug: s, name: `Agency ${s.toUpperCase()}` })) as never,
    routeNameText: async () => Object.fromEntries(slugs.map(s => [s, 'Zephyr Line\tZephyr Line'])),
  }));
  it('a brand found in ten agencies\' route names lists eight and counts the other two', async () => {
    const out = await handlers.list_agencies({ query: 'Zephyr' }) as Out;
    expect(out.matches).toBe(0);
    expect(out.inRouteNames).toHaveLength(8);
    expect(out.inRouteNamesMore).toBe(MCP_ANSWER_NOTES.agenciesInRouteNamesMore(2));
  });
});

describe('the cut notes count names (CIV-6396)', () => {
  it('matched stops: eight names, the rest counted as names, none when nothing is left out', () => {
    const seeds = Array.from({ length: 10 }, (_, i) => ({ name: `Stop ${i + 1}` })).concat([{ name: 'Stop 1' }]);
    expect(matchedStopsOf(seeds)).toEqual({ matchedStops: seeds.slice(0, 8).map(s => s.name), matchedStopsMore: MCP_ANSWER_NOTES.matchedStopsMore(2) });
    expect(matchedStopsOf(seeds.slice(0, 8))).toEqual({ matchedStops: seeds.slice(0, 8).map(s => s.name) });
  });
  it('each note reads one name or several', () => {
    expect(MCP_ANSWER_NOTES.matchedStopsMore(1)).toBe('1 more stop name matches this place; the stops under it are read too, but that name is not listed here.');
    expect(MCP_ANSWER_NOTES.matchedStopsMore(3)).toBe('3 more stop names match this place; the stops under them are read too, but those names are not listed here.');
    expect(MCP_ANSWER_NOTES.otherStopNamesMore(2)).toMatch(/^2 more stop names match the words asked for and are not listed here; /);
    expect(MCP_ANSWER_NOTES.routeNamesMore(1)).toMatch(/^1 more route name of this agency holds these words and is not listed here; /);
    expect(MCP_ANSWER_NOTES.agenciesInRouteNamesMore(1)).toMatch(/^1 more agency has a route name holding these words and is not listed here; /);
  });
});
