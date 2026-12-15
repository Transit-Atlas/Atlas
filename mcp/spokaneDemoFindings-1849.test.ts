/**
 * Strategy's Spokane demo findings (2026-12-15):
 * - Atlas-Internal#1849 (CIV-5954): routes_near pooled closest-match stops at sites kilometres apart into one "complete" list.
 * - Atlas-Internal#1852 (CIV-5957): routes_at_frequency with no every listed every route as shown slower than asked.
 * - Atlas-Internal#1851 (CIV-5956): explain_method "figures" opened with the map's engineering, before why figures differ.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { stopSites } from './atlasData/stopsNear';
import { STATION_STOPS_MAX_APART_M } from '../shared/rules/limits';
import { DOCS_METHOD_TEXT } from './docsMethods.generated';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const STOPS: Array<[string, [number, number]]> = [
  ['Boone @ Spokane Transit Authority', [-117.43, 47.665]],
  ['SCC Transit Center Bay 1', [-117.36, 47.674]],
  ['SCC Transit Center Bay 2', [-117.3602, 47.6741]],
  ['Valley Transit Center Bay 2', [-117.24, 47.657]],
  ['Plaza Bay 1', [-117.42, 47.658]],
];
const stopFeatures = STOPS.map(([stopName, coordinates], i) => ({ geometry: { type: 'Point', coordinates }, properties: { stopId: `s${i}`, stopName, routeIds: ['29'] } }));
const AGENCY = { slug: 'spokane', name: 'Spokane Transit Authority', region: 'Washington', cities: ['Spokane, Washington'], lastFeedExpiry: '20271231', center: [47.66, -117.42] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { spokane: { shortName: 'STA', parentAgency: null } }, files: { spokane: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  const handlers = (await import('./tools')).handlers as Record<string, (a: Record<string, unknown>) => Promise<any>>;
  return { data, handlers };
}

describe('routes_near: closest-match stops at separate places (#1849)', () => {
  it('groups stops by the station distance', () => {
    const s = (lat: number, lon: number) => ({ lat, lon });
    expect(stopSites([s(47.674, -117.36), s(47.6741, -117.3602), s(47.657, -117.24)])).toHaveLength(2);
    expect(STATION_STOPS_MAX_APART_M).toBeGreaterThan(20);
  });
  it('"Spokane Transit Center" names each place and lists no pooled routes', async () => {
    const { handlers } = await setup();
    const r = await handlers.routes_near({ agency: 'Spokane Transit Authority', place: 'Spokane Transit Center' });
    expect(r.routes).toEqual([]);
    expect(r.places.length).toBeGreaterThan(1);
    expect(r.places.flat()).toEqual(expect.arrayContaining(['SCC Transit Center Bay 1', 'Valley Transit Center Bay 2']));
    expect(r.note).toMatch(/separate places/);
  });
  it('a stop name typed exactly still finds its routes', async () => {
    const { handlers } = await setup();
    const r = await handlers.routes_near({ agency: 'Spokane Transit Authority', place: 'SCC Transit Center Bay 1' });
    expect(r.places).toBeUndefined();
    expect(r.matchedStops).toContain('SCC Transit Center Bay 1');
  });
});

describe('routes_at_frequency and compare_agencies need every (#1852)', () => {
  it('asks for every instead of listing every route as slower than asked', async () => {
    const { handlers } = await setup();
    await expect(handlers.routes_at_frequency({ agency: 'Spokane Transit Authority', period: 'Midday', day: 'Weekday' })).rejects.toThrow(/every .*takes a frequency in minutes/);
    await expect(handlers.compare_agencies({ agencies: ['Spokane Transit Authority'], period: 'Midday' })).rejects.toThrow(/every .*takes a frequency in minutes/);
  });
});

describe('explain_method "figures" starts at why figures differ (#1851)', () => {
  it('opens with the why-values-differ heading, not the map engineering', () => {
    expect(DOCS_METHOD_TEXT.figures.startsWith('## Why Values Can Differ')).toBe(true);
    expect(DOCS_METHOD_TEXT.figures).not.toMatch(/MapLibre|React/);
  });
});
