/**
 * CIV-5283 (Atlas-Internal#1642): REM (Montréal) read as an agency with no routes. find_route with route "REM" listed
 * routes: [] and route_frequency "REM" said no such route "runs only in another season, or has ended". The REM's lines
 * are A1, A3-A1 and A4-A1; a route asked for by the agency's own name now lists its routes, and find_route with nothing
 * close lists a small network's routes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit (Toronto)', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify(lineFeatures)) } }));
  return (await import('./tools')).handlers;
}

describe('a route asked for by the agency\'s own name (CIV-5283)', () => {
  it('route_frequency lists the agency\'s routes, not a seasonal or ended route', async () => {
    const handlers = await setup();
    const err = await handlers.route_frequency({ agency: 'FX', route: 'Fixture Transit' }).then(() => null, (e: Error) => e.message);
    expect(err).toContain('"Fixture Transit" is the agency\'s own name, not one of its routes. Fixture Transit (Toronto) runs 1 route: 29.');
    expect(err).not.toContain('another season');
  });

  it('find_route with nothing close lists a small network\'s routes, never an empty list', async () => {
    const handlers = await setup();
    const res = await handlers.find_route({ agency: 'FX', route: 'Zebra' }) as { matches: Array<{ routes: Array<{ route: string }>; routesNote?: string }> };
    expect(res.matches[0].routes.map(r => r.route)).toEqual(['29']);
    expect(res.matches[0].routesNote).toContain('None of Fixture Transit (Toronto)\'s routes matches "Zebra"');
  });
});
