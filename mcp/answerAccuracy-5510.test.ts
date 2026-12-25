/**
 * CIV-5510 (Atlas-Internal#1712): MCP answers say only what their own figures show. F1/F2 schedule_changes steps and day type,
 * F4 all-night routes under starts_after, F5 which bunching fields keep the standard cut-offs, F6 night routes with some trips.
 * F3 (weekdays definition with no block) was already fixed by CIV-5492, tested in liveWeekdaysDays-5492.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const agency = { slug: 'fx', name: 'Fixture Transit' };
const row = (route: string, publicChange: boolean) => ({ cardWords: null, route, name: null, period: 'AM peak', hours: '6–9 AM', before: 8, after: 9, beforeRuns: true, afterRuns: true, steps: 1, better: false, publicChange, tripsBefore: 10, tripsAfter: 10 });
// Strategy's Cursor round (CIV-5510): TTC 29 evening read "every 10 → every 10" and still sat in the count of 92.
const sameStep = { ...row('29', false), period: 'Evening', hours: '7 PM–12 AM', before: 10, after: 10, steps: 0 };
const changes = [row('29', false), row('30', true), row('31', false), sameStep];
const file = { day: 'Weekday', before: { date: '20261021' }, after: { date: '20261118' }, unchanged: [] };

vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needPublicAgency: async () => agency, needAgency: async () => agency, validThrough: () => '2027-04-17' }));
vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  routeList: async () => [], scheduleComparison: async () => file, hasHistory: async () => true, frequencyChanges: () => changes, pairedChanges: () => [], comparedDaysOf: () => undefined, isOneWeekOnly: () => false,
  comparisonRoutes: (_f: unknown, q: string) => [{ route: q, name: null, kind: 'changed' }],
}));

const { scheduleChangesHandlers } = await import('./scheduleChangesTools');
const { MCP_ANSWER_NOTES } = await import('./answerNotes');
const { TOOLS } = await import('./toolDefs');
const ask = (a: Record<string, unknown>) => scheduleChangesHandlers.schedule_changes({ agency: 'x', ...a }) as Promise<Record<string, any>>;

describe('schedule_changes says only what the grades show (F1, F2)', () => {
  it('a route whose rows are all sameOnTheMap is not called a step, and names the day type', async () => {
    const r = await ask({ route: '29' });
    expect(r.routes[0].result).toMatch(/No step change on the map.s scale on Weekdays/);
    expect(r.routes[0].result).not.toMatch(/^Its frequency moved/);
  });
  it('a route with a real step still says it moved, with the day type', async () => {
    const r = await ask({ route: '30' });
    expect(r.routes[0].result).toMatch(/moved a step on Atlas.s scale in 1 part of the day on Weekdays/);
  });
  it('frequencyChangeCount counts only the rows that moved a step, and the rest are said', async () => {
    const r = await ask({});
    expect(r.frequencyChangeCount).toBe(1);
    expect(r.frequencyChanges).toHaveLength(4);
    expect(r.sameOnTheMapNote).toBe(MCP_ANSWER_NOTES.changesSameOnMapCount(3));
  });
  it('an "every 10 → every 10" row is marked sameOnTheMap and left out of the count (TTC 29 evening)', async () => {
    const r = await ask({});
    const evening = r.frequencyChanges.find((c: Record<string, unknown>) => c.route === '29' && String(c.period).startsWith('Evening'));
    expect(evening.sameOnTheMap).toBe(true);
    expect(evening.before).toBe(evening.after);
    expect(r.frequencyChangeCount).toBe(changes.filter(c => c.publicChange).length);
    const one = await ask({ route: '29' });
    expect(one.routes[0].result).toMatch(/No step change on the map.s scale/);
  });
  it('the no-step line and the tool description tie the claim to the one day type compared', () => {
    expect(MCP_ANSWER_NOTES.changesRouteNoStep('Saturday')).toMatch(/on Saturdays, the one day type this comparison reads/);
    const d = TOOLS.find(t => t.name === 'schedule_changes')!.description;
    expect(d).toMatch(/one day type this comparison reads \(named in compares\)/);
    expect(d).toMatch(/sameOnTheMap/);
  });
});

const src = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');

describe('routes_by_hours leaves all-night routes out of starts_after (F4)', () => {
  it('names them apart with a note, and the starts_after read skips them', async () => {
    const data = await import('./atlasData');
    const ttc = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
    const features = ttc.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
    data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
    const a = (await data.findAgency('FX'))!;
    expect(await data.allNightRoutesByHours(a, 'Weekday', null)).toEqual([]);
    expect(await data.allNightRoutesByHours(a, 'Weekday', 420)).toEqual([]);
    expect((await data.routesByHours(a, 'Weekday', null, 285)).map(r => r.route)).toContain('29');
    expect(src('atlasData/routes.ts')).toMatch(/startsAfter != null && runsThroughNight\(r\.night\)\) continue/);
    expect(src('routeSpanTools.ts')).toMatch(/allNightRoutes: allNight, allNightNote: MCP_ANSWER_NOTES\.startsAfterAllNight/);
    expect(MCP_ANSWER_NOTES.startsAfterAllNight).toMatch(/left out of routes/);
  });
});

describe('route_bunching names which fields keep the standard cut-offs (F5)', () => {
  it('the cutoffs line splits standard fields from atYourCutoffs', () => {
    const live = src('liveTools.ts');
    expect(live).toMatch(/Only atYourCutoffs uses the cut-offs asked for\. badShare, bunchedShare and byDirection \(pattern, formsAt, worstStops\) keep the standard cut-offs/);
  });
});

describe('night_service lists routes with some trips and no regular frequency by default (F6)', () => {
  it('names them without not_meeting, so an agency with such routes is never "none"', async () => {
    const fig = (shown: string, waitMinutes: number | null) => ({ hours: '', shown, waitMinutes });
    const route = (name: string, overnight: ReturnType<typeof fig>, night?: number) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night, figures: { late: fig('every 30 min', 30), overnight } });
    const list = [route('1', fig('every 30 min', 30), 30), route('7', fig('some trips (1), but no regular frequency', null)), route('8', fig('every 120 min', 120)), route('9', fig('no service', null))];
    vi.resetModules();
    vi.doMock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => list }));
    // The timetable is read too (Atlas-Internal#2073); this fixture has none.
    vi.doMock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async () => null }));
    const { nightHandlers } = await import('./nightTools');
    const r = await nightHandlers.night_service({ agency: 'x', every: 30 }) as Record<string, any>;
    expect(r.routesWithSomeTripsNoRegularFrequency.map((x: { route: string }) => x.route)).toEqual(['7']);
    expect(r.routesWithSomeTripsNoRegularFrequencyNote).toMatch(/never say the agency has no night service/);
    expect(r.routesNotMeetingGrade).toBe(2);
  });
});
