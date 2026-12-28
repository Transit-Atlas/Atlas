/** CIV-7507: combined_frequency "now" counted the buses of a route with no trips on today's date; and the table sent after a release's other files is read again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { countedToday } from './todayService';
import { tripHandlers, tripHeader } from './tripTools';
import { handlers } from './tools';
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
const ask = async (more = {}) => await tripHandlers.combined_frequency({ agency: 'FX', from_stop: 'First Street', to_stop: 'Last Street', from_time: 'now', ...more }) as Record<string, unknown> & { routes: string[] };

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
  it('asked for one route, names the other as left out only on a date it runs (CIV-7404)', async () => {
    use(dates(false));
    const ordinary = await ask({ routes: ['1'] });
    expect(ordinary.routes).toEqual(['1']);
    expect(ordinary.otherRoutesNotCounted).toMatch(/2.* also goes between these stops and is left out/);
    use(dates(true));
    const a = await ask({ routes: ['1'] });
    expect(a.routes).toEqual(['1']);
    expect(a).not.toHaveProperty('otherRoutesNotCounted');
  });
});

describe('combined_frequency "now" across two agencies', () => {
  // The same two routes run by each agency, between the same stops.
  const useTwo = (first: unknown[], second: unknown[]) => {
    const { index, shards } = splitTimetable(t), patterns = (d: unknown[]) => ({ routes: [['2', ['2']]], patterns: d[0] === 'unknown' ? [null] : d, dates: d[0] === 'unknown' ? [-1, -1, -1] : [0, 0, 0] });
    data.useStore({ ...memoryStore({ catalog: ['fixture', 'other'].map(slug => ({ slug, name: slug === 'other' ? 'Other Transit' : 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' })) as never, meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' }, other: { shortName: 'OT', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: files.fixture, other: files.fixture } as never, serviceDates: { from: '20261216', days: 3, agencies: { fixture: patterns(first), other: patterns(second) } } as never }),
      routeNames: async () => [['1', '1', 'Route 1', 'Bus'], ['2', '2', 'Route 2', 'Bus']] as Array<[string, string, string | null, string]>, timetableIndex: async () => index, timetableShard: async (_s, n) => shards[n]?.places ?? null });
  };
  const askTwo = async (more = {}) => await tripHandlers.combined_frequency({ agency: 'FX', also_agencies: ['OT'], from_stop: 'First Street', to_stop: 'Last Street', from_time: 'now', ...more }) as Record<string, unknown> & { routes: string[]; todayElsewhere?: string[] };
  const out = { day: 0, differs: [[0, 0, null, null, 18, 550, 890]] };
  it('names each agency\'s route with no trips today, and counts neither', async () => {
    useTwo([out], [out]);
    const a = await askTwo();
    expect(a.routes).toHaveLength(2);
    expect(a.routes.every(r => r.endsWith('1'))).toBe(true);
    expect(a.today).toContain('No trips that date: 2.');
    expect(a.todayElsewhere).toEqual([expect.stringMatching(/Other Transit.*No trips that date: 2\./)]);
  });
  type Answer = Record<string, unknown> & { routes: string[]; notCounted?: string[]; today?: string; todayElsewhere?: string[]; byWindow: Array<Record<string, unknown>> };
  const askFor = async (first: unknown, second: unknown) => { useTwo([first], [second]); return await askTwo() as unknown as Answer; };
  const RUNS = { day: 0 }, SUNDAY = { day: 2 };
  // One agency's number is never called combined, and the answer is headed by that agency only.
  const alone = (a: Answer, who: string) => {
    expect(a.oneAgencyNote).toContain(`${who}'s alone`);
    expect(a.agency).not.toContain(',');
    for (const w of [...a.byWindow, a.newDay ?? {}]) expect(w).not.toHaveProperty('combined');
  };
  it('one with no buses at all today is left out and named, whichever is asked first', async () => {
    for (const [first, second, gone, left] of [[RUNS, null, 'Other', 'Fixture'], [null, RUNS, 'Fixture', 'Other']] as const) {
      const a = await askFor(first, second);
      expect(a.routes).toHaveLength(2);
      expect(a.byWindow[0]).toHaveProperty('oneAgency');
      expect(a.notCounted).toEqual([`${gone} Transit's timetable has no buses on Thursday, December 17.`]);
      expect(a.today).toBeUndefined();
      alone(a, `${left} Transit`);
    }
  });
  it('one Atlas can\'t tell for is left out and named, whichever is asked first', async () => {
    for (const [first, second, gone, left] of [[RUNS, 'unknown', 'Other', 'Fixture'], ['unknown', RUNS, 'Fixture', 'Other']] as const) {
      const a = await askFor(first, second);
      expect(a.routes).toHaveLength(2);
      expect(a.notCounted).toEqual([`Atlas can't tell what ${gone} Transit runs today, so its buses aren't in this number.`]);
      alone(a, `${left} Transit`);
    }
  });
  it('none known: the ordinary weekday\'s combined figure, labelled', async () => {
    const a = await askFor('unknown', 'unknown');
    expect(a.routes).toHaveLength(4);
    expect(a.byWindow[0]).toHaveProperty('combined');
    expect(a.notCounted).toBeUndefined();
    expect(a.today).toMatch(/Atlas can't tell what runs today\. .*ordinary weekday's/);
    expect(a.todayElsewhere).toEqual([expect.stringContaining("Atlas can't tell what runs today")]);
  });
  it('one ordinary and one on its Sunday: the first one\'s day is counted, the other named with its day', async () => {
    const a = await askFor(RUNS, SUNDAY);
    expect(a.routes).toHaveLength(2);
    expect(a.notCounted).toEqual(["On Thursday, December 17, Other Transit runs its Sunday timetable and this number is for a weekday, so its buses aren't in it."]);
    alone(a, 'Fixture Transit');
    const b = await askFor(SUNDAY, RUNS);
    expect(b.day).toBe('Sunday');
    expect(b.notCounted).toEqual([expect.stringMatching(/^On Thursday, December 17, Other Transit runs its weekday timetable and this number is for a Sunday, so its (buses|trips) aren't in it\.$/)]);
  });
  it('"now" with a day given: the order of the agencies changes nothing, and a day none runs today leaves nobody out', async () => {
    for (const [first, second, gone] of [[RUNS, SUNDAY, 'Other'], [SUNDAY, RUNS, 'Fixture']] as const) {
      useTwo([first], [second]);
      const a = await askTwo({ day: 'Weekday' }) as unknown as Answer;
      expect(a.routes).toHaveLength(2);
      expect(a.notCounted).toEqual([`On Thursday, December 17, ${gone} Transit runs its Sunday timetable and this number is for a weekday, so its buses aren't in it.`]);
    }
    useTwo([SUNDAY], [null]);
    const b = await askTwo({ day: 'Weekday' }) as unknown as Answer;
    expect(b.routes).toHaveLength(4);
    expect(b.notCounted).toBeUndefined();
  });
  it('both on their Sunday: that day, with nobody left out', async () => {
    const a = await askFor(SUNDAY, SUNDAY);
    expect(a).toMatchObject({ day: 'Sunday' });
    expect(a.notCounted).toBeUndefined();
  });
  it('one on a timetable of its own that date: left out', async () => {
    const a = await askFor(RUNS, { day: 0, other: true });
    expect(a.routes).toHaveLength(2);
    expect(a.notCounted).toEqual(["Other Transit's timetable for Thursday, December 17 isn't its ordinary weekday one. Its buses aren't in this number."]);
  });
  it('both on the ordinary day: both counted, as one number', async () => {
    const a = await askFor(RUNS, RUNS);
    expect(a.routes).toHaveLength(4);
    expect(a.byWindow[0]).toHaveProperty('combined');
    expect([a.notCounted, a.oneAgencyNote, a.todayElsewhere]).toEqual([undefined, undefined, undefined]);
  });
  it('before 6 AM: one with no buses on the new date isn\'t in the new day\'s number', () => {
    const a = countedToday(new Map([['fixture', { day: 'Weekday', service: null, morning: { kind: 'runs', date: '20261217', own: 'Weekday', day: 'Weekday', other: false, differs: [] } }], ['other', { morning: { kind: 'none', date: '20261217', own: 'Weekday' } }]]) as never, {} as never, { on: 'morning', read: 'Weekday' });
    expect([...a.out.keys()]).toEqual(['other']);
  });
});

it('the one end date is the earliest of the agencies counted', () => {
  const read = { from: ['A'], to: ['B'], fromAll: ['A'], toAll: ['B'], readOn: 'Weekday', scheduleEnds: null };
  expect(tripHeader([{ label: 'One', scheduleEnds: '2027-06-30' }, { label: 'Two', scheduleEnds: null }, { label: 'Three', scheduleEnds: '2027-01-09' }], read, 'Weekday').scheduleValidThrough).toBe('2027-01-09');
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

it('compare_agencies "now": an entry of several feeds counts only the feeds whose day Atlas knows, and names the rest', async () => {
  const feed = (slug: string) => ({ slug, name: slug === 'mta-bus-company' ? 'MTA Bus Company' : 'NYCT Bus Manhattan', region: 'New York', lastFeedExpiry: '20271231', parentAgency: 'mta-new-york' });
  const both2 = (route: string) => ['Weekday', 'Saturday'].map(day => ({ ...line(route), properties: { ...line(route).properties, day } }));
  const meta = { shortName: '', parentAgency: 'MTA New York', timezone: 'America/New_York' }, known = { routes: [], patterns: [{ day: 0 }], dates: [0, 0, 0] };
  const ask = async (agencies: Record<string, unknown>, more = {}) => {
    data.useStore(memoryStore({ catalog: [feed('nyct-bus-manhattan'), feed('mta-bus-company')] as never, meta: { 'nyct-bus-manhattan': meta, 'mta-bus-company': meta } as never, index: [],
      files: { 'nyct-bus-manhattan': both2('1'), 'mta-bus-company': both2('2') } as never, serviceDates: { from: '20261216', days: 3, agencies } as never }));
    return (await handlers.compare_agencies({ agencies: ['MTA New York'], period: 'now', every: 20, ...more })) as { agencies: Array<Record<string, unknown>>; today?: string; todayElsewhere?: string[] };
  };
  const row = async (agencies: Record<string, unknown>) => (await ask(agencies)).agencies[0];
  const both = await row({ 'nyct-bus-manhattan': known, 'mta-bus-company': known });
  expect([both.routesMeeting, both.notCounted]).toEqual([2, undefined]);
  for (const [slug, left] of [['nyct-bus-manhattan', 'MTA Bus Company'], ['mta-bus-company', 'NYCT Bus Manhattan']] as const) {
    const one = await row({ [slug]: known });
    expect([one.routesMeeting, one.notCounted]).toEqual([1, [`Atlas can't tell what ${left} runs today, so its trips aren't in this number.`]]);
  }
  // The one left out says so on the row only: no line gives its figures as an ordinary day's.
  for (const agencies of [{ 'nyct-bus-manhattan': known, 'mta-bus-company': { ...known, patterns: [null] } }, { 'mta-bus-company': known, 'nyct-bus-manhattan': { ...known, patterns: [null] } }]) {
    const a = await ask(agencies);
    expect([a.agencies[0].routesMeeting, (a.agencies[0].notCounted as string[]).length, a.today, a.todayElsewhere]).toEqual([1, 1, undefined, undefined]);
    // Saturday, asked on a Thursday, isn't about today: nobody is left out.
    expect((await ask(agencies, { day: 'Saturday' })).agencies[0]).toMatchObject({ routesMeeting: 2 });
  }
  // None known: the ordinary weekday's count, with the answer's own line saying so.
  const none = await row({});
  expect([none.routesMeeting, none.notCounted]).toEqual([2, undefined]);
});
