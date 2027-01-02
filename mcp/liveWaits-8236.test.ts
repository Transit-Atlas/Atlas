/**
 * CIV-8236: stop_now and route_now judge live gaps against a stop's scheduled wait. The stop card says trips where a line's buses don't keep to its wait
 * (CIV-7593, CIV-7605), and its number then joined the direction's: the TTC 72 was judged against 9 where buses come every 30 until 7:40.
 * The real rows of dry run 53242048405, cut to one stop each. Each wait is the one Atlas Studio gave before those changes.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { PeriodKey } from '../shared/config';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AgencyStopEdges } from '../shared/stopEdges';

const REAL = JSON.parse(readFileSync(new URL('./__fixtures__/live-waits-civ8236.json', import.meta.url), 'utf8')) as Record<string, { points: GeoJSON.Feature[]; features: GeoJSON.Feature[]; file: AgencyStopEdges }>;

it.each([
  ['ttc', '72', 1, '4895', 'Sunday', 'amPeak', 30],
  ['njt', '160', 1, '825', 'Weekday', 'pmPeak', 61],
  ['nyct-bus-manhattan', 'M2', 0, '404856', 'Weekday', 'amPeak', 39],
  ['mta-maryland', 'LIGHT RAILLINK', 0, 's7010', 'Sunday', 'midday', 15],
] as [string, string, number, string, 'Weekday' | 'Sunday', PeriodKey, number][])('%s %s direction %i at %s, %s %s: every %i, in stop_now and route_now', async (slug, route, direction, stopId, day, period, wait) => {
  const { points, features, file } = structuredClone(REAL[slug]), ids = new Set(features.map(f => String(f.properties!.routeId)));
  const data = await import('./atlasData'), agency = { slug, name: slug, region: '', cities: [], lastFeedExpiry: '20271231', center: [0, 0] as [number, number] };
  data.useStore({ ...memoryStore({ catalog: [agency], files: { [slug]: [...points, ...features] } } as never), stopEdges: async () => file });
  const names = new Map([...ids].map(id => [id, { name: route }])) as never;
  const one = (await data.stopCardGaps(agency as never, day, period, stopId, ids, names)).gaps, all = (await data.stopCardGapsAt(agency as never, day, period, [stopId], ids, names)).get(stopId);
  expect([one.get(route)?.get(direction), all?.get(route)?.get(direction)]).toEqual([wait, wait]);
});
