/**
 * CIV-5361 (#1672): stop_frequency under GO Transit took route "UP Express" (its own agency) with no error: it answered a
 * silent routeNotFound and listed every route at the stop. A route the agency doesn't have is now an error with
 * route_frequency's note, and one that is another agency's own name points to that agency.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '1759', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
];
const files = () => JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures]));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const OTHER = { slug: 'upx', name: 'UP Express (Toronto)', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({
    catalog: [AGENCY, OTHER],
    meta: { fixture: { shortName: 'FX', parentAgency: null }, upx: { shortName: 'UPX', parentAgency: null } },
    files: { fixture: files(), upx: files() },
  }));
  return (await import('./tools')).handlers;
}

describe('stop_frequency with a route the agency does not have (CIV-5361)', () => {
  it('points to the agency a route name belongs to (UP Express under GO)', async () => {
    const handlers = await setup();
    await expect(handlers.stop_frequency({ agency: 'FX', stop: 'Broadview at Langley', route: 'UP Express' }))
      .rejects.toThrow('"UP Express" isn\'t a route of Fixture Transit: it is its own agency in Atlas, UP Express (Toronto).');
  });

  it('gives route_frequency\'s no-route note for any other unknown route, never every route at the stop', async () => {
    const handlers = await setup();
    await expect(handlers.stop_frequency({ agency: 'FX', stop: 'Broadview at Langley', route: 'Nowhere 999' }))
      .rejects.toThrow('has no route matching "Nowhere 999"');
    await expect(handlers.route_frequency({ agency: 'FX', route: 'UP Express' })).rejects.toThrow('it is its own agency in Atlas, UP Express (Toronto)');
  });

  it('still answers a route the agency has', async () => {
    const handlers = await setup();
    const res = await handlers.stop_frequency({ agency: 'FX', stop: 'Broadview at Langley', route: '29' }) as { matched: string };
    expect(res.matched).toBe('Broadview Ave at Langley Ave');
  });
});
