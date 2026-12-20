import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// CIV-4788: route_frequency gives each direction's stops in order when asked (stops: true), from the same rows route_now reads.
import * as data from './atlasData';
import { memoryStore } from '../shared/mcpMemoryStore';
import { handlers } from './tools';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { ShapeProperties } from '../shared/cardTypes';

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

// CIV-6046: RTL 98 to Parent: the pipeline ends stopOrder at the last stop served all day (5042) and keeps the real
// end only in endStopId (CIV-5684), so the list stops short mid-route. The answer names where the route continues
// to without listing the stops in between, for the main pattern and the other patterns alike.
const rtlRow = (directionId: number, stopOrder: string[], extra: Record<string, unknown> = {}) => ({
  routeId: '98', routeShortName: '98', routeLongName: 'RTL 98', directionId, day: 'Weekday', headsign: 'Parent',
  departuresInDay: 9, departuresByHour: { 7: 3 }, stopOrder, ...extra,
});
const rtlStop = (stopId: string, stopName: string) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-73.5, 45.5] }, properties: { stopId, stopName, routeIds: ['98'] } });
const rtlFeatures = [
  { geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: rtlRow(0, ['A', 'B', 'C'], { endStopId: 'Z' }) },
  { geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: rtlRow(0, ['A', 'B', 'D'], { endStopId: 'Y', departuresInDay: 2, departuresByHour: { 7: 1 } }) },
  { geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: rtlRow(1, ['P', 'B', 'A'], { endStopId: 'A', headsign: 'Alpha', departuresInDay: 5 }) },
  rtlStop('A', 'Alpha'), rtlStop('B', 'Beta'), rtlStop('C', 'Gamma'), rtlStop('D', 'Delta'), rtlStop('P', 'Papa'), rtlStop('Y', 'Yorktown'), rtlStop('Z', 'Parent'),
];
type RtlDir = { to: string; continuesTo?: string; stopCount: number; stopsInOrder: string[]; otherPatterns?: Array<{ to: string; continuesTo?: string; stopCount: number; stopsInOrder: string[] }> };

describe('a stop list that stops short names where the route continues to (CIV-6046)', () => {
  it('names the real end past the listed stops, on the main pattern and the other pattern, and invents no stops in between', async () => {
    data.useStore(memoryStore({ catalog: [{ slug: 'rtl', name: 'RTL Test', region: 'Quebec', lastFeedExpiry: '20271231' }] as never, meta: { rtl: { shortName: 'RTL', parentAgency: null } }, files: { rtl: rtlFeatures as never } }));
    const a = (await data.findAgency('RTL Test'))!;
    const rows = await data.routeList(a, 'Weekday');
    const r = await data.routeWithRows(a, 'Weekday', data.findRoute(rows, '98')!);
    const stops = await data.stopsInOrderOf(a, 'Weekday', r) as unknown as RtlDir[];
    const north = stops[0];
    expect(north.stopsInOrder).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(north.continuesTo).toBe('Parent');
    expect(north.to).toBe('Parent');
    expect(north.stopCount).toBe(3);
    expect(north.otherPatterns).toHaveLength(1);
    expect(north.otherPatterns![0].stopsInOrder).toEqual(['Alpha', 'Beta', 'Delta']);
    expect(north.otherPatterns![0].continuesTo).toBe('Yorktown');
    expect(north.otherPatterns![0].to).toBe('Yorktown');
    // The opposite way already reaches its end in its list: no continuesTo, and to stays its last listed stop.
    expect(stops[1].continuesTo).toBeUndefined();
    expect(stops[1].to).toBe('Alpha');
  });

  it('reads the same end for a route_now pattern, whose listed stops are unfiltered', () => {
    const rows = rtlFeatures.slice(0, 3).map(f => f.properties) as unknown as ShapeProperties[];
    const names: Record<string, string> = { A: 'Alpha', B: 'Beta', C: 'Gamma', D: 'Delta', Y: 'Yorktown', Z: 'Parent' };
    expect(data.continuesToForPattern(rows.filter(row => Number(row.directionId) === 0), ['A', 'B', 'C'], id => names[id] ?? null, new Map())).toBe('Parent');
    expect(data.continuesToForPattern(rows.filter(row => Number(row.directionId) === 1), ['P', 'B', 'A'], id => names[id] ?? null, new Map())).toBeNull();
  });

  it('keeps the listed end where most trips stop there, and only a few of the same list go on', () => {
    const rows = [rtlRow(0, ['A', 'B', 'C'], { departuresInDay: 2, departuresByHour: { 7: 2 }, endStopId: 'Z' }), rtlRow(0, ['A', 'B', 'C'], { departuresInDay: 30, departuresByHour: { 7: 30 } })] as unknown as ShapeProperties[];
    expect(data.continuesToForPattern(rows, ['A', 'B', 'C'], () => 'Parent', new Map())).toBeNull();
  });

  it('says nothing where the end has the last listed stop\'s own name', () => {
    const rows = [rtlRow(0, ['A', 'B', 'C'], { endStopId: 'C2' })] as unknown as ShapeProperties[];
    expect(data.continuesToForPattern(rows, ['A', 'B', 'C'], id => id[0], new Map())).toBeNull();
  });

  it('matches a pattern that lists a station beside its own platform (route_now)', () => {
    const rows = [rtlRow(0, ['A', 'S', 'S1', 'C'], { endStopId: 'Z' })] as unknown as ShapeProperties[];
    expect(data.continuesToForPattern(rows, ['A', 'S', 'S1', 'C'], id => (id === 'Z' ? 'Parent' : id), new Map([['S1', 'S']]))).toBe('Parent');
  });

  it('the note says the list stops short there and the stops in between are not listed', () => {
    expect(MCP_ANSWER_NOTES.stopsInOrder).toContain('continuesTo');
    expect(MCP_ANSWER_NOTES.stopsInOrder).toContain('stops short');
    expect(MCP_ANSWER_NOTES.stopsInOrder).toContain('are not listed');
    expect(MCP_ANSWER_NOTES.stopsInOrder).not.toContain('first to last');
  });
});
