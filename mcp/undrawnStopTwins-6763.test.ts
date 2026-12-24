/**
 * CIV-6763 (Atlas-Internal#2023): STL's feed holds January's timetable beside the running one under new ids, and
 * stop_frequency said "8 stops share this name" at de la Bernina / Bédard, 4 of them with no routes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { withoutUndrawnTwins } from '../shared/undrawnStopTwins';

const drawn = new Set(['OCTO39', 'OCTO27']);
const stop = (id: string, routeIds: string[], lat = 45.6, name = 'de la Bernina / Bédard') => ({ id, name, lat, lon: -73.7, routeIds });
const ids = (stops: ReturnType<typeof stop>[]) => withoutUndrawnTwins(stops, drawn).map(s => s.id);
const METRE = 1 / 111_195;

describe('withoutUndrawnTwins', () => {
  it('counts a stop once where the next timetable repeats it under a new id', () => {
    expect(ids([stop('OCTO2641130', ['OCTO39']), stop('JANV2741130', ['JANV39']), stop('OCTO26CP41131', ['OCTO27'], 45.601), stop('JANV27CP41131', ['JANV27'], 45.601)])).toEqual(['OCTO2641130', 'OCTO26CP41131']);
  });
  it('keeps two stops that both have a drawn route, however close', () => {
    expect(ids([stop('a', ['OCTO39']), stop('b', ['OCTO27'])])).toEqual(['a', 'b']);
  });
  it('keeps a stop with no drawn route that stands apart, or has another name', () => {
    expect(ids([stop('a', ['OCTO39']), stop('far', ['JANV39'], 45.6 + 6 * METRE)])).toEqual(['a', 'far']);
    expect(ids([stop('a', ['OCTO39']), stop('other', ['JANV39'], 45.6, 'Quai 4')])).toEqual(['a', 'other']);
  });
  it('keeps every stop where none has a drawn route', () => {
    expect(ids([stop('a', ['JANV39']), stop('b', [])])).toEqual(['a', 'b']);
  });
});

describe('the tools (de la Bernina / Bédard)', () => {
  const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
  const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
  const routeId = String(FIXTURE.features[0].properties.routeId);
  const point = (stopId: string, lat: number, id: string) => ({ geometry: { type: 'Point', coordinates: [-73.7, lat] as [number, number] }, properties: { stopId, stopName: 'de la Bernina / Bédard', routeIds: [id] } });
  const points = [point('OCTO2641130', 45.6, routeId), point('OCTO2641131', 45.6003, routeId), point('JANV2741130', 45.6, 'JANV39'), point('JANV2741131', 45.6003, 'JANV39')];
  const AGENCY = { slug: 'stl', name: 'Société de transport de Laval', region: 'Quebec', cities: ['Laval, Quebec'], lastFeedExpiry: '20271231', center: [45.6, -73.7] as [number, number] };
  it('reads two stops, not four, and still finds the other id when asked for it', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], files: { stl: JSON.parse(JSON.stringify([...lines, ...points])) } }));
    const agency = AGENCY as unknown as Parameters<typeof data.stopsOf>[0];
    const m = await data.matchStopPlace(agency, 'de la Bernina / Bédard');
    expect(m.matched === null ? [] : m.at.map(s => s.id)).toEqual(['OCTO2641130', 'OCTO2641131']);
    const { stopById } = await import('./atlasData/stopsNear');
    expect((await stopById(agency, 'JANV2741130'))?.name).toBe('de la Bernina / Bédard');
  });
});
