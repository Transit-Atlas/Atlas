/** CIV-7507: combined_frequency "now" counted the buses of a route with no trips on today's date; and the table sent after a release's other files is read again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { tripHandlers } from './tripTools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { ServiceDateTable } from '../shared/serviceDates';

const line = (route: string) => ({ geometry: { type: 'LineString', coordinates: [[-79.3, 43.7], [-79.2, 43.8]] as never }, properties: { routeId: route, routeShortName: route, routeLongName: `Route ${route}`, routeType: 3, day: 'Weekday', directionId: 0, headway: 20, headsign: 'B', headwayByPeriod: { midday: 20 } } });
const stop = (stopId: string, stopName: string, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, 43.7] as [number, number] }, properties: { stopId, stopName, routeIds: ['1', '2'] } });
const files = { fixture: [line('1'), line('2'), stop('A', 'First Street', -79.3), stop('B', 'Last Street', -79.2)] };
// Both routes every 20 minutes from 9 AM to 3 PM, ten minutes apart.
const t = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A', 'B'], routes: [['1', '1'], ['2', '2']], headsigns: ['B'],
  trips: Array.from({ length: 36 }, (_, i) => [i % 2, 0, 1, [0, 540 + i * 10, 540 + i * 10, 1, 550 + i * 10, 550 + i * 10], 1]) } as unknown as Timetable;
const dates = (out: boolean): ServiceDateTable => ({ from: '20261216', days: 3, agencies: { fixture: { routes: [['2', ['2']]], patterns: [{ day: 0, ...(out ? { differs: [[0, 0, null, null, 18, 550, 890]] } : {}) } as never], dates: [0, 0, 0] } } });
const use = (table: ServiceDateTable) => {
  const { index, shards } = splitTimetable(t);
  data.useStore({ ...memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: files as never, index: [], serviceDates: table }),
    routeNames: async () => [['1', '1', 'Route 1', 'Bus'], ['2', '2', 'Route 2', 'Bus']] as Array<[string, string, string | null, string]>, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
};
const ask = async () => await tripHandlers.combined_frequency({ agency: 'FX', from_stop: 'First Street', to_stop: 'Last Street', from_time: 'now' }) as Record<string, unknown> & { routes: string[] };

const had = process.env.ATLAS_MCP_NOW_AT;
beforeEach(() => { process.env.ATLAS_MCP_NOW_AT = String(Date.parse('2026-12-17T15:00:00Z') / 1000); });
afterEach(() => { vi.useRealTimers(); if (had == null) delete process.env.ATLAS_MCP_NOW_AT; else process.env.ATLAS_MCP_NOW_AT = had; });

describe('combined_frequency "now"', () => {
  it('leaves out the route with no trips today, and names it', async () => {
    use(dates(false));
    expect((await ask()).routes).toEqual(['1', '2']);
    use(dates(true));
    const a = await ask();
    expect(a.routes).toEqual(['1']);
    expect(a.today).toContain('No trips that date: 2.');
  });
});

describe('combined_frequency "now" across two agencies', () => {
  // The same two routes run by each agency, between the same stops.
  const useTwo = (first: unknown[], second: unknown[]) => {
    const { index, shards } = splitTimetable(t), patterns = (d: unknown[]) => ({ routes: [['2', ['2']]], patterns: d, dates: [0, 0, 0] });
    data.useStore({ ...memoryStore({ catalog: ['fixture', 'other'].map(slug => ({ slug, name: slug === 'other' ? 'Other Transit' : 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' })) as never, meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' }, other: { shortName: 'OT', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: files.fixture, other: files.fixture } as never, serviceDates: { from: '20261216', days: 3, agencies: { fixture: patterns(first), other: patterns(second) } } as never }),
      routeNames: async () => [['1', '1', 'Route 1', 'Bus'], ['2', '2', 'Route 2', 'Bus']] as Array<[string, string, string | null, string]>, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
  };
  const askTwo = async () => await tripHandlers.combined_frequency({ agency: 'FX', also_agencies: ['OT'], from_stop: 'First Street', to_stop: 'Last Street', from_time: 'now' }) as Record<string, unknown> & { routes: string[]; todayElsewhere?: string[] };
  const out = { day: 0, differs: [[0, 0, null, null, 18, 550, 890]] };
  it('names each agency\'s route with no trips today, and counts neither', async () => {
    useTwo([out], [out]);
    const a = await askTwo();
    expect(a.routes).toHaveLength(2);
    expect(a.routes.every(r => r.endsWith('1'))).toBe(true);
    expect(a.today).toContain('No trips that date: 2.');
    expect(a.todayElsewhere).toEqual([expect.stringMatching(/Other Transit.*No trips that date: 2\./)]);
  });
  it('leaves out an agency with no buses at all today, and says so', async () => {
    useTwo([{ day: 0 }], [null]);
    const a = await askTwo();
    expect(a.routes).toHaveLength(2);
    expect(a.todayElsewhere).toEqual([expect.stringMatching(/^Other Transit's timetable has no buses on Thursday, December 17\.$/)]);
  });
});

it('the table is read again after a while, and a read that fails keeps the last one', async () => {
  vi.useFakeTimers({ now: 0 });
  let sent: unknown = { from: '20261224', days: 30, agencies: {} };
  const read = vi.fn(async (path: string) => { if (path !== splitPaths.serviceDates) return null; if (sent instanceof Error) throw sent; return sent; });
  const store = splitStore(read as never), agencies = async () => Object.keys((await store.serviceDates!())!.agencies);
  expect(await agencies()).toEqual([]);
  sent = { from: '20261224', days: 30, agencies: { kingston: {} } };
  expect(await agencies()).toEqual([]);
  vi.setSystemTime(16 * 60_000);
  expect(await agencies()).toEqual(['kingston']);
  sent = new Error('not now');
  vi.setSystemTime(40 * 60_000);
  expect(await agencies()).toEqual(['kingston']);
});
