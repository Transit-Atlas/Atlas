/** CIV-7437: combined_frequency asked with no hours counts the trips before 6 AM, however the timetable writes them. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodWithHours } from '../shared/config';
import type { AtlasStore } from '../shared/mcpStore';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));

/** A combined_frequency answer over routes that all run from Alpha St to Beta St, given their departures in minutes. */
async function ask(routes: Record<string, number[]>, args: Record<string, unknown> = {}) {
  const names = Object.keys(routes);
  const stops = [{ id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: names }, { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: names }];
  const timetable: Timetable = {
    v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A1', 'B1'], routes: names.map(n => [n, n]), headsigns: ['Beta'],
    trips: names.flatMap((n, r) => routes[n].map(t => [r, 0, 1, [0, t, t, 1, t + 10, t + 10]] as Timetable['trips'][number])),
  };
  const { index, shards } = splitTimetable(timetable);
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: lineFeatures as never } });
  const store: AtlasStore = { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places };
  (await import('./atlasData')).useStore(store);
  const { handlers } = await import('./tools');
  return await handlers.combined_frequency({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St', ...args }) as Record<string, any>;
}
const OVERNIGHT = periodWithHours('overnight');
const count = (out: Record<string, any>, window: string) => out.byWindow.find((w: { window: string }) => w.window === window)?.combined.departures;

describe('trips before 6 AM with no hours asked (CIV-7437)', () => {
  // Owen Memorial Park to Wilshire & Crescent Heights, weekday, week of December 24, 2026.
  const AVTA_786 = [240, 265, 290, 320];
  it("AVTA 786: all 4 trips, at 4:00, 4:25, 4:50 and 5:20 AM", async () => {
    const out = await ask({ 786: AVTA_786 });
    expect(out.routes).toHaveLength(1);
    expect(out.answer).toBeUndefined();
    expect(out.byWindow).toHaveLength(1);
    expect(count(out, OVERNIGHT)).toBe(4);
    expect(out.byWindow[0].combined.every).not.toBe('no trips');
  });
  it('gives the same trips asked with those hours and without', async () => {
    const out = await ask({ 786: AVTA_786 }, { from_time: '4 AM', to_time: '6 AM' });
    expect(out.byWindow[0].combined.departures).toBe(count(await ask({ 786: AVTA_786 }), OVERNIGHT));
  });
  it('counts them asked from 10 PM to 6 AM too, in the wait and in the trip times', async () => {
    const hours = { from_time: '10 PM', to_time: '6 AM' };
    expect((await ask({ 786: AVTA_786 }, hours)).byWindow[0].combined.departures).toBe(4);
    const { handlers } = await import('./tools');
    const times = await handlers.trip_time({ agency: 'FX', from_stop: 'Alpha St', to_stop: 'Beta St', ...hours }) as Record<string, any>;
    expect(times.routes[0].trips).toBe(4);
  });
  it('keeps the early trips asked from 4 AM to 1 AM, with a bus after midnight written either way', async () => {
    const hours = { from_time: '4 AM', to_time: '1 AM' };
    expect((await ask({ 786: AVTA_786 }, hours)).byWindow[0].combined.departures).toBe(4);
    expect((await ask({ 786: [...AVTA_786, 30] }, hours)).byWindow[0].combined.departures).toBe(5);
    expect((await ask({ 786: [...AVTA_786, 1470] }, hours)).byWindow[0].combined.departures).toBe(5);
  });
  it('a bus after midnight counts once and in the same part, written 1:10 or 25:10', async () => {
    const late = periodWithHours('late');
    expect(count(await ask({ N1: [1400, 1510] }), late)).toBe(2);
    expect(count(await ask({ N1: [1400, 70] }), late)).toBe(2);
    expect((await ask({ N1: [1400, 1510] })).byWindow).toHaveLength(1);
  });
  it('leaves the rest of the day as it was, with the 6 AM trip in the morning', async () => {
    const out = await ask({ 5: [350, 360, 390, 420, 1000] });
    expect(count(out, OVERNIGHT)).toBe(1);
    expect(count(out, periodWithHours('amPeak'))).toBe(3);
    expect(count(out, periodWithHours('pmPeak'))).toBe(1);
  });
});
