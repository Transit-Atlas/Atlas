/**
 * #1617 (CIV-5425): transfer_waits said the 505 "doesn't stop here" at Dufferin St at Dundas St West, where it stops at the
 * same corner as "Dundas St West at Dufferin St". The answer now names where each missing route stops nearby. Since CIV-7344 that pair is
 * read together (transferOneCorner-7344.test.ts), so this one names a stop that isn't the same two streets.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const line = (route: string) => FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: route, routeShortName: route, routeLongName: route === '29' ? 'Dufferin' : 'Dundas' } }));
const stops = [
  { geometry: { type: 'Point', coordinates: [-79.4325, 43.6497] }, properties: { stopId: 'a', stopName: 'Dufferin St at Dundas St West', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.4326, 43.6497] }, properties: { stopId: 'b', stopName: 'Dundas West Streetcar Loop', routeIds: ['505'] } },
  { geometry: { type: 'Point', coordinates: [-79.45, 43.66] }, properties: { stopId: 'c', stopName: 'Dundas St West at Lansdowne Ave', routeIds: ['505'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.43] as [number, number] };

describe('transfer_waits names where a missing route stops nearby (#1617)', () => {
  it('505 is not at the 29\'s stop name but stops at the same corner, a few metres away', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...line('29'), ...line('505'), ...stops])) } }));
    const { handlers } = await import('./tools');
    const res = await handlers.transfer_waits({ agency: 'FX', from_route: '29', to_route: '505', stop: 'Dufferin St at Dundas St West' }) as Record<string, unknown>;
    expect(res.routeNotHere).toEqual(['505']);
    const near = (res.nearestStops as Record<string, Array<{ stop: string; metresAway: number }>>)['505'];
    expect(near[0].stop).toBe('Dundas West Streetcar Loop');
    expect(near[0].metresAway).toBeLessThan(20);
    expect(res.note).toBe(MCP_ANSWER_NOTES.transferRouteNotHere);
    expect(MCP_ANSWER_NOTES.transferRouteNotHere).toMatch(/Never say the route doesn't serve the corner/);
  });
});
