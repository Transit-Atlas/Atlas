/**
 * CIV-6221: every MCP tool that gives a clock time at a stop adds the stop card's explanation as a note when a time it gives is one
 * Atlas worked out. Where the tool reads the timetable the note is exact (TimetableIndex.estimated, per visit); where it reads stop
 * edges or route rows it is the read stop's (stopTimesEstimated). A plain answer carries no note.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';
import type { AgencyStopEdges } from '../shared/stopEdges';
import { ESTIMATED_TIME_HINT } from '../shared/noticeCopy';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stops = [
  { id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: ['29'] },
  { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: ['29'] },
];
// Three trips Alpha to Beta, at 10:00, 10:30 and 11:00 AM; the visit marks name which of their times Atlas worked out.
const timetable = (estimated?: number[]): Timetable => ({
  v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null },
  places: ['A1', 'B1'], routes: [['29', '29']], headsigns: ['Beta'],
  trips: [0, 1, 2].map(i => [0, 0, 1, [0, 600 + i * 30, 600 + i * 30, 1, 610 + i * 30, 610 + i * 30]] as Timetable['trips'][number]),
  ...(estimated ? { estimated } : {}),
});

async function handlers(estimated?: number[], edgesEstimated?: AgencyStopEdges['estimated']) {
  const data = await import('./atlasData');
  const { memoryStore } = await import('../shared/mcpMemoryStore');
  const { index, shards } = splitTimetable(timetable(estimated));
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify(lineFeatures)) } });
  const store: AtlasStore = {
    ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places,
    stopEdges: async () => ({ version: 1, edges: {}, ...(edgesEstimated ? { estimated: edgesEstimated } : {}) }),
  };
  data.useStore(store);
  return (await import('./tools')).handlers;
}
const note = (r: unknown) => (r as Record<string, unknown>).estimatedTimesNote;

describe('trip_time (CIV-6221)', () => {
  it('adds the explanation when a trip\'s time at either stop is estimated', async () => {
    for (const marks of [[1, 1], [2, 0]]) expect(note(await (await handlers(marks)).trip_time({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St' }))).toBe(ESTIMATED_TIME_HINT);
  });
  it('adds nothing when no time is estimated, or only one outside the window asked', async () => {
    expect(note(await (await handlers()).trip_time({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St' }))).toBeUndefined();
    expect(note(await (await handlers([2, 0])).trip_time({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St', from_time: '10:00', to_time: '10:45' }))).toBeUndefined();
  });
});

describe('combined_frequency (CIV-6221)', () => {
  it('adds the explanation when a trip counted leaves at an estimated time', async () => {
    expect(note(await (await handlers([1, 0])).combined_frequency({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St' }))).toBe(ESTIMATED_TIME_HINT);
  });
  it('adds nothing for a plain schedule', async () => {
    expect(note(await (await handlers()).combined_frequency({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St' }))).toBeUndefined();
  });
});

describe('stop_frequency reads the timetable\'s own marks too (CIV-6221)', () => {
  it('adds the explanation when the first or last departure it gives is estimated', async () => {
    const h = await handlers([0, 0]);
    expect(note(await h.stop_frequency({ agency: 'FX', stop_id: 'A1' }))).toBe(ESTIMATED_TIME_HINT);
    expect(note(await (await handlers([2, 0])).stop_frequency({ agency: 'FX', stop_id: 'A1' }))).toBe(ESTIMATED_TIME_HINT);
  });
  it('adds nothing when only a departure between the first and last is estimated, or none', async () => {
    expect(note(await (await handlers([1, 0])).stop_frequency({ agency: 'FX', stop_id: 'A1' }))).toBeUndefined();
    expect(note(await (await handlers()).stop_frequency({ agency: 'FX', stop_id: 'A1' }))).toBeUndefined();
  });
});

describe('route_frequency (CIV-6221)', () => {
  // The exact cases (a row's own flags, the fallback for an all-estimated read stop with a clock time) are in estimatedTimesExact-6221.test.ts.
  it('adds nothing where no card line gives a clock time, even at a read stop where every time is estimated', async () => {
    expect(note(await (await handlers(undefined, { '2048': [8, 8] })).route_frequency({ agency: 'FX', route: '29' }))).toBeUndefined();
  });
  it('adds nothing when that stop is plain, or only partly estimated', async () => {
    expect(note(await (await handlers(undefined, { '2048': [3, 8], '9999': [8, 8] })).route_frequency({ agency: 'FX', route: '29' }))).toBeUndefined();
    expect(note(await (await handlers()).route_frequency({ agency: 'FX', route: '29' }))).toBeUndefined();
  });
});
