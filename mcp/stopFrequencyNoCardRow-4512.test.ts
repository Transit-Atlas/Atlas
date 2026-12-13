/**
 * #1405 (CIV-4512): TTC 63 at stop 5916 has no row on the map's stop card (the feed splits each trip at Ossington), so
 * stop_frequency said "no trip leaves from this stop" and then listed 48 timetable departures in the same answer. With
 * the route asked for and departures in the timetable, it says the card has no row here and points at thisRoute instead.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// A stop route 29 serves where its card rows have no departure (as at the 2209 end stop), and a second stop.
const stops = [
  { id: 'END1', name: 'Dufferin Loop', lat: 43.71, lon: -79.41, routeIds: ['29'] },
  { id: 'NEXT', name: 'Dufferin St at Lawrence Ave', lat: 43.72, lon: -79.41, routeIds: ['29'] },
];
const timetable: Timetable = {
  v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null },
  places: ['END1', 'NEXT'], routes: [['29', '29']], headsigns: ['Liberty Village'],
  trips: [[0, 0, 1, [0, 600, 600, 1, 610, 610]], [0, 0, 1, [0, 630, 630, 1, 640, 640]]],
};
const { index, shards } = splitTimetable(timetable);

async function handlers(timetableToo: boolean) {
  const data = await import('./atlasData');
  const { memoryStore } = await import('../shared/mcpMemoryStore');
  const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify(lineFeatures)) } });
  const store: AtlasStore = timetableToo
    ? { ...base, stops: async () => stops, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n].places }
    : { ...base, stops: async () => stops };
  data.useStore(store);
  return (await import('./tools')).handlers;
}

describe('stop_frequency where the card has no row but the timetable has departures (CIV-4512)', () => {
  it('never says no trip leaves beside the route\'s own departures', async () => {
    const h = await handlers(true);
    const res = await h.stop_frequency({ agency: 'FX', stop_id: 'END1', route: '29' }) as Record<string, unknown>;
    expect(res).not.toHaveProperty('servedWithoutDepartures');
    expect(res).not.toHaveProperty('servedWithoutDeparturesNote');
    expect(res.noCardRowNote).toMatch(/^The map's stop card has no row for route 29 at this stop/);
    expect(res.thisRoute).toBeTypeOf('object');
  });
  // CIV-4719: the same with no route asked: allRoutes counts the 63's departures, so it isn't "no trip leaves" either.
  it('with no route asked, names the route as having no card row, not as no trip leaving', async () => {
    const h = await handlers(true);
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const res = await h.stop_frequency({ agency: 'FX', stop_id: 'END1' }) as Record<string, unknown>;
    expect(res).not.toHaveProperty('servedWithoutDepartures');
    expect(res.noCardRow).toEqual(['29']);
    expect(res.noCardRowNote).toBe(MCP_ANSWER_NOTES.noCardRowsHere(['29']));
    expect(res.allRoutes).toBeTypeOf('object');
  });
  it('with no route asked, keeps the no-trip note where the timetable has no departures either', async () => {
    const h = await handlers(false);
    const res = await h.stop_frequency({ agency: 'FX', stop_id: 'END1' }) as Record<string, unknown>;
    expect(res.servedWithoutDepartures).toEqual(['29']);
    expect(res).not.toHaveProperty('noCardRow');
  });
  it('keeps the no-trip note where the timetable has no departures either', async () => {
    const h = await handlers(false);
    const res = await h.stop_frequency({ agency: 'FX', stop_id: 'END1', route: '29' }) as Record<string, unknown>;
    expect(res.servedWithoutDepartures).toEqual(['29']);
    expect(res).not.toHaveProperty('noCardRowNote');
  });
});
