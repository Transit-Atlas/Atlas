/**
 * CIV-5272 (Atlas-Internal#1631): route_standards reads a route's trips from the timetable, as route_frequency does, so a
 * route with a trip in the tested periods but no figure there (TTC 505's 4:14 AM trip, Overnight) is in someTripsOnly, never
 * notRunning, and the two lists never share a route (DRT 421 read as "no evening service").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { hasTripIn } from './atlasData/routes';
import { DAY_TYPES } from '../shared/rules/days';

const FIXTURES = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json', 'cta-green-weekday.json', 'go-lw-weekday.json', 'bart-yellow-weekday.json'];
const features = FIXTURES.flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> }).features)
  .map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
let data: typeof import('./atlasData');

beforeAll(async () => {
  data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
});

describe('route_standards some-trips routes (CIV-5272)', () => {
  it('a timetable trip counts in the period its hour falls in, as route_frequency reads it', async () => {
    expect(hasTripIn([4 * 60 + 14], ['overnight'])).toBe(true); // TTC 505's 4:14 AM trip
    expect(hasTripIn([22 * 60 + 30], ['evening'])).toBe(true); // Belleville N's 10:30 PM Sunday trip
    expect(hasTripIn([22 * 60 + 30], ['late', 'overnight'])).toBe(false);
    expect(hasTripIn([], ['overnight'])).toBe(false);
    expect(hasTripIn(null, ['overnight'])).toBe(false);
  });

  it('notRunning and someTripsOnly never share a route', async () => {
    const a = (await data.availableAgencies())[0];
    for (const k of ['amPeak', 'evening', 'late', 'overnight'] as const) {
      const res = await data.routeStandards(a, DAY_TYPES[0], [k], 60, null, async r => r.span, async () => [22 * 60 + 30]);
      expect(res.notRunning.filter(r => res.someTripsOnly.includes(r))).toEqual([]);
    }
  });
});
