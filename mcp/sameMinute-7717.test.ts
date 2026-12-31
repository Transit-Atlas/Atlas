/** CIV-7717: a trip that reaches the next stop in the minute it leaves counts, as a file in whole minutes gives neighbouring stops one time. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AtlasStore } from '../shared/mcpStore';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const lines = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));

/** Trips from Alpha St to Beta St, each as when it leaves and how many minutes later it arrives. */
async function ask(tool: 'combined_frequency' | 'trip_time', runs: Array<[start: number, minutes: number]>, from = 'Alpha St', to = 'Beta St') {
  const stops = [{ id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: ['618'] }, { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: ['618'] }];
  const timetable: Timetable = {
    v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A1', 'B1'], routes: [['618', '618']], headsigns: ['Beta'],
    trips: runs.map(([t, m]) => [0, 0, 1, [0, t, t, 1, t + m, t + m]] as Timetable['trips'][number]),
  };
  const { index, shards } = splitTimetable(timetable);
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: lines as never } });
  const store: AtlasStore = { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places };
  (await import('./atlasData')).useStore(store);
  return await (await import('./tools')).handlers[tool]({ agency: 'FX', from_stop: from, to_stop: to, from_time: '9 AM', to_time: '3 PM' }) as Record<string, any>;
}
// TransLink 618 on a Saturday midday: a bus every 30 minutes, two of them reaching the next stop a minute later.
const every30 = Array.from({ length: 12 }, (_, i) => [550 + i * 30, i === 1 || i === 3 ? 1 : 0] as [number, number]);

describe('trips between stops with the same minute (CIV-7717)', () => {
  it('counts every bus to the next stop (TransLink 618 read "too few trips", 2 of 12)', async () => {
    const { combined } = (await ask('combined_frequency', every30)).byWindow[0];
    expect(combined.departures).toBe(12);
    expect(combined.every).toBe('every 30 min');
  });
  it('gives trip_time every trip, and says what 0 minutes is', async () => {
    const out = await ask('trip_time', every30);
    expect(out.routes[0]).toMatchObject({ trips: 12, typicalMinutes: 0, longest: 1 });
    expect(out.sameMinuteNote).toBe(MCP_ANSWER_NOTES.tripSameMinute);
    expect(await ask('trip_time', every30.map(([t]) => [t, 4]))).not.toHaveProperty('sameMinuteNote');
  });
  it('still counts no trip the other way, and none whose times run backwards', async () => {
    expect((await ask('trip_time', every30, 'Beta St', 'Alpha St')).routes).toEqual([]);
    expect((await ask('trip_time', every30.map(([t]) => [t, -3]))).routes).toEqual([]);
  });
});
