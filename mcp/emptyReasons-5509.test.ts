import '../src/test/savedReads';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { clockTime } from '../shared/timeText';
import { MCP_ANSWER_NOTES as N } from './answerNotes';
import { closestNamesIn } from './atlasData/closestNames';

// Transit-Atlas/Atlas-Internal#1711 (CIV-5509): an empty answer names the filter that emptied it and what does exist, with
// figures the tool already has, never a reason that blames the stops, or no reason at all.
const tripReads = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('./tripData', async importOriginal => {
  const real = await importOriginal<typeof import('./tripData')>();
  const base = { from: ['Kipling'], to: ['Islington'], fromAll: ['Kipling'], toAll: ['Islington'], readOn: 'Wednesday', routeIdsOf: new Map(), fromIds: new Set<string>(), toIds: new Set<string>(), routeShortNames: new Map(), scheduleEnds: '2026-12-21', noTimetable: [] as string[], oneWayStops: [] };
  const LINE_2 = '2 — Bloor-Danforth Line';
  return {
    ...real,
    // Line 2 goes between the stops, leaving 5:12 AM and 6:00 AM; a `routes` filter that names it by anything else matches nothing.
    tripTimes: async (...args: unknown[]) => {
      tripReads.calls.push(args);
      const only = args[4] as string[];
      const runs = [{ start: 312, minutes: 6 }, { start: 360, minutes: 6 }];
      return only.length && !only.includes('2')
        ? { ...base, byRoute: new Map(), noDirectTrip: true }
        : { ...base, byRoute: new Map([[LINE_2, runs]]), noDirectTrip: false };
    },
  };
});

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const line = (f: (typeof FIXTURE.features)[number]) => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } });
// Route 402 is on the map but has no trips in the timetable below (TTC 402 in #1711).
const features = [...FIXTURE.features.map(line), ...FIXTURE.features.map(f => line({ ...f, properties: { ...f.properties, routeId: '402', routeShortName: '402', routeLongName: 'Fixture Express' } }))];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
type Out = Record<string, any>;

async function setUp(withTimetable = false) {
  const data = await import('./atlasData');
  const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } });
  data.useStore(base);
  if (withTimetable) {
    const a = (await data.findAgency('FX'))!;
    const id = data.findRoute(await data.routeList(a, 'Weekday'), '29')!.routeIds[0];
    const t: Timetable = { v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A', 'B'], routes: [[id, '29']], headsigns: [], trips: [[0, -1, 1, [0, 360, 360, 1, 390, 390], 5.5]] };
    const index = splitTimetable(t).index;
    data.useStore({ ...base, timetableIndex: async slug => (slug === 'fixture' ? index : null) });
  }
  return { data, handlers: (await import('./tools')).handlers };
}

describe('empty answers name the filter that emptied them (#1711, CIV-5509)', () => {
  it('E1 trip_time: a routes filter no trip matches says no such route serves both stops, and which do', async () => {
    const { handlers } = await setUp();
    const out = await handlers.trip_time({ agency: 'FX', from_stop: 'Kipling', to_stop: 'Islington', routes: ['999'] }) as Out;
    expect(out.routes).toEqual([]);
    expect(out.answer).toBe(N.tripTimeNoRoute(['999'], ['2 — Bloor-Danforth Line'], closestNamesIn([], '999')));
    expect(out.answer).toMatch(/^No route 999 serves both stops; this one does: 2 — Bloor-Danforth Line\./);
    expect(out.answer).not.toMatch(/without a transfer/);
  });

  it('E1 trip_time: no routes filter keeps the plain no-direct-trip answer, and a filter that matches keeps its routes', async () => {
    const { handlers } = await setUp();
    const hit = await handlers.trip_time({ agency: 'FX', from_stop: 'Kipling', to_stop: 'Islington', routes: ['2'] }) as Out;
    expect(hit.answer).toBeUndefined();
    expect(hit.routes).toHaveLength(1);
  });

  it('E2 combined_frequency: a window with no trip says so and where the nearest trip is', async () => {
    const { handlers } = await setUp();
    const out = await handlers.combined_frequency({ agency: 'FX', from_stop: 'Kipling', to_stop: 'Islington', from_time: '3 AM', to_time: '4 AM' }) as Out;
    expect(out.byWindow).toEqual([]);
    expect(out.answer).toBe(N.combinedNoTripsInWindow('3–4 AM', ['2 — Bloor-Danforth Line'], { word: 'next', at: clockTime(312) }));
    expect(out.answer).toMatch(/the next one leaves at 5:12 AM/);
    const busy = await handlers.combined_frequency({ agency: 'FX', from_stop: 'Kipling', to_stop: 'Islington', from_time: '5 AM', to_time: '7 AM' }) as Out;
    expect(busy.answer).toBeUndefined();
    expect(busy.byWindow.length).toBeGreaterThan(0);
  });

  it('E3 service_amounts: a route on the map with no trips says so, and is named as not counted', async () => {
    const { handlers } = await setUp(true);
    const out = await handlers.service_amounts({ agency: 'FX', day: 'Weekday', route: '402' }) as Out;
    expect(out.routes).toEqual([]);
    expect(out.routesNotCounted).toHaveLength(1);
    expect(out.notCountedNote).toBe(N.notCounted);
    // CIV-6184: weekday amounts are one weekday's, so a route with none on it may still run on other weekdays.
    expect(out.answer).toBe(N.serviceAmountsOneWeekday(out.routesNotCounted[0], out.readOn as string));
    expect(out.answer).toMatch(/may run on other weekdays/);
    const counted = await handlers.service_amounts({ agency: 'FX', day: 'Weekday', route: '29' }) as Out;
    expect(counted.answer).toBeUndefined();
    expect(counted.routes).toHaveLength(1);
  });

  it('E4 routes_by_hours: starts_after at or after ends_before says the two cannot both hold', async () => {
    const { handlers } = await setUp();
    const out = await handlers.routes_by_hours({ agency: 'FX', ends_before: '22:00', starts_after: '23:00' }) as Out;
    expect(out.count).toBe(0);
    expect(out.answer).toBe(N.startsAfterEndsBefore('11 PM', '10 PM'));
    const fine = await handlers.routes_by_hours({ agency: 'FX', ends_before: '23:00', starts_after: '22:00' }) as Out;
    expect(fine.answer).toBeUndefined();
    // A night route can end before 2 AM and start after 11 PM: the filters can hold, so no such answer.
    expect((await handlers.routes_by_hours({ agency: 'FX', ends_before: '02:00', starts_after: '23:00' }) as Out).answer).toBeUndefined();
  });

  it('E5 buses_needed: a route Atlas does not have gets the not-found answer with the closest route names', async () => {
    const { data, handlers } = await setUp();
    data.useStore(memoryStore({ catalog: [AGENCY] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never }, vehicles: { fixture: { feed: 'f.zip', referenceDate: '20261202', periods: { midday: [{ routes: ['29'], scheduled: 3, implied: 3, runningMin: 60, layoverMin: 10, atTarget: {} }] } } as never } }));
    const a = (await data.findAgency('FX'))!;
    const out = await handlers.buses_needed({ agency: 'FX', route: 'ZZ', period: 'midday', every: 17 }) as Out;
    expect(out.answer).toBe(await data.routeNotFoundNote(a, 'ZZ', 'Weekday', out.scheduleValidThrough));
    expect(out.answer).toMatch(/no route matching "ZZ"/);
    expect(out.answer).not.toMatch(/written differently/);
  });

  it('E6 list_agencies: a country Atlas has no agency in says so and names the countries it covers', async () => {
    const { handlers } = await setUp();
    const out = await handlers.list_agencies({ country: 'Narnia', query: 'transit' }) as Out;
    expect(out.matches).toBe(0);
    expect(out.countryNote).toBe(N.noCountry('Narnia', ['Canada', 'United States']));
    expect(out.countryNote).toMatch(/Canada and United States/);
    expect(((await handlers.list_agencies({ country: 'Canada', query: 'transit' })) as Out).countryNote).toBeUndefined();
  });

  it('the notes live in the shared answer notes (guard)', () => {
    const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
    expect(read('./tripTools.ts')).toContain('MCP_ANSWER_NOTES.tripTimeNoRoute(');
    expect(read('./tripTools.ts')).toContain('MCP_ANSWER_NOTES.combinedNoTripsInWindow(');
    expect(read('./tools.ts')).toContain('MCP_ANSWER_NOTES.serviceAmountsNoTrips(');
    expect(read('./routeSpanTools.ts')).toContain('MCP_ANSWER_NOTES.startsAfterEndsBefore(');
    expect(read('./regionTotals.ts')).toContain('MCP_ANSWER_NOTES.noCountry(');
    expect(read('./tripTools.ts')).toContain('data.closestRouteNames(');
  });
});
