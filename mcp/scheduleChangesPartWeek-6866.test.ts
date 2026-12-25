/**
 * CIV-6866: schedule_changes on routes that run part of the week, in Strategy's sentences (2026-12-25): the day is named, two different
 * days are never compared, and a route in one of the two weeks alone is never called added or removed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = { slug: 'yrt', name: 'YRT', region: 'Ontario', cities: ['Vaughan'], lastFeedExpiry: '20271231', center: [43.8, -79.5] as [number, number] };
const side = (midday: number | null, trips: number, days: object = {}) => ({ headway: midday == null ? {} : { midday }, trips, first: 660, last: 900, runMinutes: [40], ...days });
const friday = { countedOn: 'Friday', runsOn: ['Friday'] };
const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const comparison = {
  slug: 'yrt', before: { file: 'a', date: '20261007' }, after: { file: 'b', date: '20261111' }, day: 'Weekday', leftOut: [],
  unchanged: ['1', '5'],
  changes: [
    { route: '360', name: "Canada's Wonderland", before: side(30, 30, friday), after: null, size: 'frequency' },
    { route: '361', name: null, before: null, after: side(30, 30, friday), size: 'frequency' },
    { route: '2', name: null, before: side(20, 30, friday), after: side(60, 10, { countedOn: 'Friday', runsOn: WEEK }), size: 'frequency' },
    { route: '3', name: null, before: side(20, 30, friday), after: side(60, 10, { countedOn: 'Monday', runsOn: WEEK.slice(0, 4) }), size: 'frequency' },
    { route: '4', name: null, before: side(20, 30, { countedOn: 'Friday' }), after: side(60, 10, { countedOn: 'Friday' }), size: 'frequency' },
    { route: '9', name: null, before: side(30, 40), after: null, size: 'frequency' },
  ],
  otherWeekdays: [{ route: '5', name: null, before: side(30, 20, { countedOn: 'Wednesday', runsOn: WEEK }), after: side(30, 20, { countedOn: 'Wednesday', runsOn: WEEK.slice(0, 4) }) }],
};
let call: (a: Record<string, unknown>) => Promise<any>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [agency], files: { yrt: [] }, history: [{ slug: 'yrt', routes: [] }] as never, comparisons: { yrt: comparison } as never }));
  const { handlers } = await import('./tools');
  call = a => (handlers as never as Record<string, typeof call>).schedule_changes({ agency: 'YRT', ...a });
});
const one = async (route: string) => (await call({ route })).routes[0];

describe('schedule_changes on part-week routes (CIV-6866)', () => {
  it('YRT 360: Fridays in the older week only, never removed', async () => {
    const r = await one('360');
    expect(r.result).toBe("In the week read from the older schedule, it runs on Friday (30 trips). The week read from the newer schedule has no weekday trips for it. Don't say it was removed: call route_frequency for today's service.");
    expect(r.frequencyChanges).toBeUndefined();
  });
  it('in the newer week only, never new', async () => {
    expect((await one('361')).result).toBe("In the week read from the newer schedule, it runs on Friday (30 trips). The week read from the older schedule has no weekday trips for it. Don't say it's new: call route_frequency for today's service.");
  });
  it('one shared day: compared, with the day', async () => {
    const r = await one('2');
    expect(r.daysNote).toBe('In the weeks read, it runs on Friday in the older schedule and Monday to Friday in the newer. Both counts are for a Friday: say so with them.');
    expect(r.frequencyChanges[0].tripsPerDay).toBe('30 → 10 on Friday');
  });
  it('no shared day: no arrow and no better or worse', async () => {
    const r = await one('3');
    expect(r.daysNote).toBe("In the weeks read, it runs on Friday in the older schedule and Monday to Thursday in the newer. Give each schedule's trips with its day. Don't compare them or say it has more or fewer trips.");
    expect(r.frequencyChanges[0].tripsByDay).toEqual({ older: '30 on Friday', newer: '10 on Monday' });
    expect(r.frequencyChanges[0]).not.toHaveProperty('tripsPerDay');
    expect(r.frequencyChanges[0]).not.toHaveProperty('better');
  });
  it('the same part-week days: the day beside the count, no sentence', async () => {
    const r = await one('4');
    expect(r).not.toHaveProperty('daysNote');
    expect(r.frequencyChanges[0].tripsPerDay).toBe('30 → 10 on Friday');
  });
  it('the same figures on other days is not "No change"', async () => {
    expect((await one('5')).result).toMatch(/Monday to Friday in the older schedule and Monday to Thursday in the newer/);
    expect((await one('1')).result).toBe(MCP_ANSWER_NOTES.changesRouteUnchanged);
  });
  it('the whole list keeps them out of added and removed', async () => {
    const r = await call({});
    expect([r.routesAdded, r.routesRemoved]).toEqual([[], ['9']]);
    expect(r.routesAddedOrRemovedTrips.map((x: { route: string }) => x.route)).toEqual(['9']);
    expect(r.partWeekRoutes.map((x: { route: string }) => x.route)).toEqual(['360', '361', '2', '3', '5']);
    expect(r.countedDayNote).toBe(MCP_ANSWER_NOTES.changesCountedDay);
    expect(r.frequencyChanges.some((x: { route: string }) => /^36/.test(x.route))).toBe(false);
  });
});
