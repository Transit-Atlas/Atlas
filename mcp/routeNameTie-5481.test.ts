/**
 * CIV-5481 (#1698, accuracy first): GO's bus 18 and the LW train are both "Lakeshore West", and route_frequency answered for
 * bus 18 only because it came first. A name that is exactly several routes' answers for none and lists them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const line = (route: string, routeType: number) => FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: route, routeShortName: route, routeLongName: 'Lakeshore West', routeType } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...line('18', 3), ...line('LW', 2)])) } }));
  return (await import('./serverTools')).serverHandlers;
}

describe('a route name shared by two routes (CIV-5481)', () => {
  it('"Lakeshore West" answers for neither and lists both with their mode', async () => {
    const handlers = await setup();
    const res = await handlers.route_frequency({ agency: 'FX', route: 'Lakeshore West' }) as Record<string, unknown>;
    expect((res.matches as Array<{ route: string; mode: string }>).map(m => m.route).sort()).toEqual(['18', 'LW']);
    expect(res.note).toBe(MCP_ANSWER_NOTES.routeNameTie('Lakeshore West'));
    expect(res).not.toHaveProperty('periods');
  });
  it('the route number typed picks its route', async () => {
    const handlers = await setup();
    const res = await handlers.route_frequency({ agency: 'FX', route: 'LW' }) as Record<string, unknown>;
    expect(res).not.toHaveProperty('matches');
  });
});
