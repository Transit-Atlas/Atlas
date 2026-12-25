/**
 * CIV-6764 (Atlas-Internal#2024): Lowell's "Middlesex Plaza" is two stops, each with a station record of its own under the same
 * name, and stop_frequency said "4 stops share this name". A stop's own station record isn't another stop.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { McpStop } from '../shared/mcpStore';
import { withoutOwnStationRecords } from '../shared/ownStationRecords';

const stop = (id: string, parent?: string): Pick<McpStop, 'id' | 'parent'> => ({ id, ...(parent ? { parent } : {}) });
const kept = (matched: string[], all: ReturnType<typeof stop>[]) => withoutOwnStationRecords(all.filter(s => matched.includes(s.id)), all).map(s => s.id);

describe('withoutOwnStationRecords', () => {
  const plaza = [stop('38'), stop('0:38', '38'), stop('25'), stop('0:25', '25')];
  it('counts two stops with a record each as two', () => {
    expect(kept(['38', '0:38', '25', '0:25'], plaza)).toEqual(['0:38', '0:25']);
  });
  it('keeps a record matched without its stop', () => {
    expect(kept(['38', '25', '0:25'], plaza)).toEqual(['38', '0:25']);
  });
  it('keeps a station with several platforms, even where one of them matched', () => {
    const all = [stop('st'), stop('p1', 'st'), stop('p2', 'st')];
    expect(kept(['st', 'p1', 'p2'], all)).toEqual(['st', 'p1', 'p2']);
    expect(kept(['st', 'p1'], all)).toEqual(['st', 'p1']);
  });
  it('keeps stops with no station, one that names itself, and one whose record is not listed', () => {
    expect(kept(['a', 'b', 'c'], [stop('a'), stop('b', 'b'), stop('c', 'gone')])).toEqual(['a', 'b', 'c']);
  });
});

describe('the tools (Middlesex Plaza)', () => {
  const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
  const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
  const point = (stopId: string, lon: number, parentStation?: string) => ({ geometry: { type: 'Point', coordinates: [lon, 42.6] as [number, number] }, properties: { stopId, stopName: 'Middlesex Plaza', routeIds: ['29'], ...(parentStation ? { parentStation } : {}) } });
  const points = [point('38', -71.3), point('0:38', -71.3, '38'), point('25', -71.3004), point('0:25', -71.3004, '25')];
  const AGENCY = { slug: 'lowell', name: 'Lowell Regional Transit Authority', region: 'Massachusetts', cities: ['Lowell, Massachusetts'], lastFeedExpiry: '20271231', center: [42.6, -71.3] as [number, number] };
  const setup = async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], files: { lowell: JSON.parse(JSON.stringify([...lines, ...points])) } }));
    return { data, agency: AGENCY as unknown as Parameters<typeof data.stopsOf>[0] };
  };
  it('reads two stops, not four', async () => {
    const { data, agency } = await setup();
    const m = await data.matchStopPlace(agency, 'Middlesex Plaza');
    expect(m.matched === null ? [] : m.at.map(s => s.id)).toEqual(['0:38', '0:25']);
  });
  it('still answers for a station record asked for by id', async () => {
    const { agency } = await setup();
    const { stopById } = await import('./atlasData/stopsNear');
    expect((await stopById(agency, '38'))?.name).toBe('Middlesex Plaza');
  });
});

describe('guard: every tool that lists matched stops leaves the records out', () => {
  const src = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
  it('matchStopPlace, matchForRoute and transfer_waits go through onePerStop', () => {
    expect(src('atlasData/stopsNear.ts').match(/(?<!const )onePerStop\(/g)).toHaveLength(2);
    expect(src('transferTools.ts').match(/onePerStop\(/g)).toHaveLength(3); // CIV-7344's corner under its other name too
  });
  it('onePerStop is the only place either rule is applied', () => {
    const files = readdirSync(import.meta.dirname, { recursive: true }).map(String).filter(f => f.endsWith('.ts') && !f.includes('.test.'));
    for (const rule of ['withoutOwnStationRecords(', 'withoutUndrawnTwins(']) expect(files.filter(f => src(f).includes(rule))).toEqual(['atlasData/stopsNear.ts']);
    expect(src('atlasData/stopsNear.ts').match(/withoutUndrawnTwins\(withoutOwnStationRecords\(/g)).toHaveLength(1);
  });
  it('only matchStopPlace calls the unfiltered match', () => {
    const files = readdirSync(import.meta.dirname, { recursive: true }).map(String).filter(f => f.endsWith('.ts') && !f.includes('.test.'));
    expect(files.filter(f => src(f).includes('matchStopPlaceAs('))).toEqual(['atlasData/stopsNear.ts']);
    expect(src('atlasData/stopsNear.ts').match(/matchStopPlaceAs\(/g)).toHaveLength(3); // its definition and matchStopPlace's two calls
  });
});
