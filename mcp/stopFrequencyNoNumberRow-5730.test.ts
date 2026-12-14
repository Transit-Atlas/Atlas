/**
 * CIV-5730 (Atlas-Internal#1801): stop_frequency said Kipling Platform 11's card has no row for MiWay 307 while the app's
 * card lists it as a no-number row ("Irregular"): the MCP built the card without the stop points' routePeriodBits, so a
 * route with trips here in a period but no number there was left off. Both now read the bits through stopRoutePeriodBits.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { noNumberRowLabel } from '../shared/noticeCopy';
import { periodWithHours } from '../shared/config';
import { stopRoutePeriodBit } from '../shared/stopRoutePeriods';
import { stopRoutePeriodBits } from '../shared/stopRoutes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// A stop no row of route 29 reads, whose point says the route has trips here in the weekday AM peak.
const stop = (routePeriodBits?: number[]) => ({ geometry: { type: 'Point', coordinates: [-79.41, 43.71] }, properties: { stopId: 'P11', stopName: 'Platform 11', routeIds: ['29'], ...(routePeriodBits ? { routePeriodBits } : {}) } });
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const AM = periodWithHours('amPeak');

async function atStop(routePeriodBits?: number[]) {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, stop(routePeriodBits)])) } }));
  const a = (await data.findAgency('FX'))!;
  return await data.stopFrequency(a, '', 'Weekday', null, 'P11') as { routes: Array<{ route: string; allDestinations?: Record<string, string> }>; servedWithoutDepartures?: string[] };
}

describe('stop_frequency lists a no-number route as the app card does (CIV-5730, #1801)', () => {
  it('gives the route its no-number row in the period its stop point has trips', async () => {
    const res = await atStop([stopRoutePeriodBit('Weekday', 'amPeak')]);
    const row = res.routes.find(r => r.route === '29');
    expect(row?.allDestinations?.[AM]).toBe(noNumberRowLabel({ nightView: false }));
  });

  it('still leaves it off where the point proves no trips, or has no bits (an older build)', async () => {
    expect((await atStop([0])).routes.find(r => r.route === '29')).toBeUndefined();
    expect((await atStop()).routes.find(r => r.route === '29')).toBeUndefined();
  });

  it('reads the bits per route across sibling points, undefined where a point has none', () => {
    const bits = stopRoutePeriodBits([{ routeIds: ['a', 'b'], routePeriodBits: [1, 2] }, { routeIds: ['a'] }]);
    expect(bits.get('a')).toEqual([1, undefined]);
    expect(bits.get('b')).toEqual([2]);
  });
});
