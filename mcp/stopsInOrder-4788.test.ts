import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// CIV-4788: route_frequency gives each direction's stops in order when asked (stops: true), from the same rows route_now reads.
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';
import { handlers } from './tools';
import { MCP_ANSWER_NOTES } from './answerNotes';

const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const lines = fx.features.map(f => ({ ...f, properties: { ...f.properties, routeId: '511', routeShortName: '511' }, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const longest = (d: number) => fx.features.filter(f => f.properties.directionId === d).map(f => f.properties.stopOrder as string[]).sort((a, b) => b.length - a.length)[0];
const ids = [...new Set(fx.features.flatMap(f => f.properties.stopOrder as string[]))];
const points = ids.map((id, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-79.43, 43.64 + i * 0.001] }, properties: { stopId: id, stopName: `Stop ${id}`, routeIds: ['511'] } }));
const useFixture = () => data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } }, files: { ttc: [...lines, ...points] as never } }));

type Dir = { direction: string; stopCount: number; stopsInOrder: string[]; otherPatterns?: Array<{ stopsInOrder: string[]; stopCount: number; mainStopsNotServed: string[]; notOnMainPattern: string[] }> };

describe('route_frequency stops in order (CIV-4788)', () => {
  it('gives no stop list unless asked', async () => {
    useFixture();
    const res = await handlers.route_frequency({ agency: 'TTC', route: '511' }) as Record<string, unknown>;
    expect(res.stops).toBeUndefined();
    expect(res.stopsNote).toBeUndefined();
  });

  it("gives each direction's longest pattern by name with its count, and each other pattern's own stops", async () => {
    useFixture();
    const res = await handlers.route_frequency({ agency: 'TTC', route: '511', stops: true }) as { stops: Dir[]; stopsNote: string };
    expect(res.stopsNote).toBe(MCP_ANSWER_NOTES.stopsInOrder);
    const north = res.stops[0];
    expect(north.stopsInOrder).toEqual(longest(0).map(id => `Stop ${id}`));
    expect(north.stopCount).toBe(longest(0).length);
    expect(north.otherPatterns?.length).toBeGreaterThan(0);
    for (const p of north.otherPatterns!) {
      expect(p.stopCount).toBe(p.stopsInOrder.length);
      expect(p.stopsInOrder.join()).not.toBe(north.stopsInOrder.join());
      expect(p.mainStopsNotServed.every(n => north.stopsInOrder.includes(n) && !p.stopsInOrder.includes(n))).toBe(true);
    }
    // Stop lists only: no times of day.
    expect(JSON.stringify(res.stops)).not.toMatch(/\d:\d\d/);
  });
});
