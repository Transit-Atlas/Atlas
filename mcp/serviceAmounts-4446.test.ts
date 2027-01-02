/**
 * CIV-4446: service_amounts gives each route's scheduled trips, trip-hours and km from the timetable, an agency total that
 * equals the routes listed, the routes it could not count, and the in-service-only note.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const features = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function setUp(withService: boolean, kmMeasured = true, copies: Partial<Timetable> = {}) {
  const data = await import('./atlasData');
  const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } });
  data.useStore(base);
  const a = (await data.findAgency('FX'))!;
  const id = data.findRoute(await data.routeList(a, 'Weekday'), '29')!.routeIds[0];
  // Two weekday trips of 30 and 40 minutes, 5.5 and 6 km; one with no km (no shape). A Saturday trip is not counted.
  const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: '20261205', Sunday: null }, places: ['A', 'B'], routes: [[id, '29']], headsigns: [],
    trips: [[0, -1, 1, [0, 360, 360, 1, 390, 390], 5.5], [0, -1, 1, [0, 400, 400, 1, 440, 440], 6], [0, -1, 1, [0, 500, 500, 1, 520, 520]], [0, -1, 2, [0, 600, 600, 1, 630, 630], 5.5]], ...(kmMeasured ? { kmMeasured: true as const } : {}), ...copies };
  const index = splitTimetable(t).index;
  if (!withService) index.trips = index.trips.map(x => x.slice(0, 5) as typeof x);
  data.useStore({ ...base, timetableIndex: async slug => (slug === 'fixture' ? index : null) });
  return (await import('./tools')).handlers;
}

describe('service_amounts (CIV-4446)', () => {
  it('sums each route from the timetable, and the agency total equals the routes listed', async () => {
    const h = await setUp(true);
    const res = await h.service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    const r29 = res.routes.find((r: { route: string }) => r.route === '29');
    expect(r29).toMatchObject({ trips: 3, tripHours: 1.5, km: 12, tripsWithoutKm: 1 });
    expect(res.readOn).toBe('20261202');
    expect(res.agencyTotal).toMatchObject({ routes: res.routes.length, trips: 3, tripHours: 1.5, km: 12 });
    expect(res.inServiceNote).toMatch(/first stop to its last/);
  });

  it('says so where the agency\'s timetable has no service amounts yet', async () => {
    const h = await setUp(false);
    const res = await h.service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    expect(res.serviceAmounts).toBeNull();
  });

  // #1568 (CIV-5095): a timetable published before km was measured gave every TTC route km 0 and called every trip shapeless.
  it('gives no km, and says why, where the published timetable was built before km was measured', async () => {
    const h = await setUp(true, false);
    const res = await h.service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    const r29 = res.routes.find((r: { route: string }) => r.route === '29');
    expect(r29).toMatchObject({ trips: 3, tripHours: 1.5 });
    expect(r29).not.toHaveProperty('km');
    expect(r29).not.toHaveProperty('tripsWithoutKm');
    expect(res.agencyTotal).not.toHaveProperty('km');
    expect(res.kmNote).toMatch(/no km figure for Fixture Transit yet/);
    expect(res.figures).not.toMatch(/km/);
  });

  // CIV-6327: the first trip listed again, with nothing to say whether it's another bus.
  it('counts trips alike in every stop and time once, and names the copies beside the total, or not at all when they are known repeats', async () => {
    const twice: Partial<Timetable> = { trips: [[0, -1, 1, [0, 360, 360, 1, 390, 390], 5.5], [0, -1, 1, [0, 400, 400, 1, 440, 440], 6], [0, -1, 1, [0, 360, 360, 1, 390, 390], 5.5]] };
    const res = await (await setUp(true, true, { ...twice, repeats: [] })).service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    const beside = { trips: 2, tripHours: 1.2, km: 12, sameTimeTrips: { trips: 1, tripHours: 0.5, km: 6 } };
    expect(res.routes[0]).toMatchObject(beside);
    expect(res.routes[0]).not.toHaveProperty('same');
    expect(res.agencyTotal).toMatchObject(beside);
    expect(res.sameTimeTripsNote).toMatch(/^Fixture Transit: 2 weekday trips, and 1 more that runs at exactly the same times as another trip\. .* an extra vehicle or a repeat/);
    // One trip, or one copy, reads as one.
    expect(MCP_ANSWER_NOTES.sameTimeTrips('H1', 'Weekday', 1, 1, 'buses')).toMatch(/^H1: 1 weekday trip, and 1 more that runs .* leaves that trip out\.$/);
    expect(MCP_ANSWER_NOTES.sameTimeTrips('H1', 'Weekday', 2, 3, 'buses')).toMatch(/^H1: 2 weekday trips, and 3 more that run .* leaves those trips out\.$/);
    // A timetable built before the repeats were marked is counted as listed, as it was: nothing is called a possible extra bus that may be a known repeat.
    const before = await (await setUp(true, true, twice)).service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    expect(before.agencyTotal).toMatchObject({ trips: 3 });
    expect(before.agencyTotal).not.toHaveProperty('sameTimeTrips');
    expect(before).not.toHaveProperty('sameTimeTripsNote');
    const known = await (await setUp(true, true, { ...twice, repeats: [2, 1] })).service_amounts({ agency: 'FX', day: 'Weekday' }) as Record<string, any>;
    expect(known.agencyTotal).toMatchObject({ trips: 2 });
    expect(known.agencyTotal).not.toHaveProperty('sameTimeTrips');
    expect(known).not.toHaveProperty('sameTimeTripsNote');
  });
});
