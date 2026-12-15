/**
 * CIV-5928 (Atlas-Internal#1786): OC Transpo lists two stops named "HURDMAN D" under Hurdman station, one an old id with no
 * departures. The old one was read as the whole station, so stop_frequency gave the 19's departures twice.
 */
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';

const stop = (id: string, name: string) => ({ id, name, lat: 45.41, lon: -75.66, routeIds: ['19'], parent: 'STN' });
const stops = [stop('OLD', 'Hurdman D'), stop('D', 'Hurdman D'), stop('E', 'Hurdman E')];
const timetable = (childStops?: Timetable['childStops']): Timetable => ({
  v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null },
  places: ['STN', 'NEXT'], routes: [['19', '19']], headsigns: ['Parliament'],
  trips: [[0, 0, 1, [0, 600, 600, 1, 610, 610]], [0, 0, 1, [0, 620, 620, 1, 630, 630]], [0, 0, 1, [0, 640, 640, 1, 650, 650]]],
  ...(childStops ? { childStops } : {}),
});

async function departures(t: Timetable, ids: string[]) {
  const data = await import('./atlasData');
  const { memoryStore } = await import('../shared/mcpMemoryStore');
  const { index, shards } = splitTimetable(t);
  const base = memoryStore({ catalog: [], meta: {}, files: {} } as never);
  const store: AtlasStore = { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places };
  data.useStore(store);
  const raw = await (await import('./tripData')).rawDeparturesAtStop('fixture', 'Hurdman D', 'Weekday', null, null, ids);
  return raw?.map(side => side.map(d => d.start)) ?? null;
}
// D has the first two trips, E the third; OLD has none.
const BY_STOP = { D: [0, 0, 1, 0], E: [2, 0] };

describe('a station stop with no departures of its own (CIV-5928)', () => {
  it('adds nothing beside the stop in use, and reads as none alone', async () => {
    expect(await departures(timetable(BY_STOP), ['OLD', 'D'])).toEqual([[600, 620]]);
    expect(await departures(timetable(BY_STOP), ['OLD'])).toBeNull();
  });
  it('still reads the station once where its stops are not filed one by one', async () => {
    expect(await departures(timetable(), ['OLD', 'D'])).toEqual([[600, 620, 640]]);
  });
});
