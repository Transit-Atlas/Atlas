/**
 * CIV-5288 (Atlas-Internal#1647): stop_frequency matched TTC Kipling and Vaughan Metropolitan Centre as stations (their bays and
 * platforms, "Kipling Station at Bus Bay 2"), then read the every-route departures by the name again, found no stop of that
 * exact name and said "Atlas has no departure times yet for this stop". The reading now reads the stops the answer matched.
 */
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';

const stops = [{ id: 'B2', name: 'Kipling Station at Bus Bay 2', lat: 43.64, lon: -79.54, routeIds: ['45'] }];
const timetable: Timetable = {
  v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null },
  places: ['B2', 'NEXT'], routes: [['45', '45']], headsigns: ['Kipling'],
  trips: [[0, 0, 1, [0, 600, 600, 1, 610, 610]], [0, 0, 1, [0, 620, 620, 1, 630, 630]], [0, 0, 1, [0, 640, 640, 1, 650, 650]]],
};
const { index, shards } = splitTimetable(timetable);

async function trips() {
  const data = await import('./atlasData');
  const { memoryStore } = await import('../shared/mcpMemoryStore');
  const base = memoryStore({ catalog: [], meta: {}, files: {} } as never);
  const store: AtlasStore = { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places };
  data.useStore(store);
  return import('./tripData');
}

describe('the every-route reading reads the stops the answer matched (CIV-5288)', () => {
  it('a station name matched to its bays finds their departures by id', async () => {
    const t = await trips();
    expect(await t.rawDeparturesAtStop('fixture', 'Kipling Station', 'Weekday')).toBeNull();
    const byIds = await t.rawDeparturesAtStop('fixture', 'Kipling Station', 'Weekday', null, null, ['B2']);
    expect(byIds?.flat().map(d => d.start)).toEqual([600, 620, 640]);
  });
});
