/**
 * CIV-7331 (Transit-Atlas/Atlas-Internal#2306): a route that isn't in the day's list is never answered with another one its name also fits.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { holdsNumber, isNamed } from './atlasData/routeThatDay';
import type { AtlasStore } from '../shared/mcpStore';

type Row = [id: string, shortName: string, longName: string, days: string];
const agency = { slug: 'fixture', name: 'Island Transit (Galveston)', region: 'Texas' };
// release-my1wkmxm: Galveston's 1 runs on weekdays and the 1-3-4-2 at weekends. NJ Transit's 178 has route id 65; Santa Cruz's 4W runs at weekends.
const ROUTES: Row[] = [
  ['r1', '1', 'via Ball', 'Weekday'], ['r1342', '1-3-4-2', 'Island Circular', 'Saturday Sunday'], ['r65', '6-5', 'Island Connector', 'Saturday'], ['r5', '5', '81st Via Stewart Rd', 'Weekday'],
  ['77', '65', '', 'Weekday Saturday'], ['65', '178', '', 'Weekday Saturday Sunday'],
  ['30053', '', 'Expo Line', 'Weekday Saturday Sunday'], ['q13', '13A', 'Test', 'Sunday'], ['r9', '9', 'Same line', 'Weekday'], ['r9', '9X', 'Same line', 'Saturday'],
  ['B46', 'B46', 'Local', 'Weekday Saturday'], ['B46+', 'B46-SBS', 'Limited', 'Weekday Saturday'],
  ['M79+', 'M79-SBS', 'Yorkville - West Side', 'Sunday'], ['M86+', 'M86-SBS', 'Yorkville - West Side', 'Sunday'],
  ['61x', '61X', '61 Cross County Express', 'Weekday'], ['61xs', '61X SATURDAY', 'Saturday Cross County Express', 'Saturday'],
  ['sm', 'Smithsburg', '', 'Weekday Sunday'], ['smsat', 'Smithsburg (Saturday)', '', 'Saturday'], ['w20', '20', '', 'Weekday'], ['s20', '20 Sunday', '', 'Saturday Sunday'],
];

describe('the route a name asks for on one day (#2306)', () => {
  beforeEach(() => data.useStore({
    catalog: async () => [agency], available: async () => new Set([agency.slug]), meta: async () => new Map([[agency.slug, { shortName: '', parentAgency: null }]]),
    summaries: async (_: string, day: string) => ROUTES.filter(r => r[3].includes(day)).map(([id, shortName, longName]) => ({ key: `${id}-${shortName}`, name: shortName || longName, shortName, longName: longName || null, mode: 'Bus', routeIds: [id], figures: {}, night: {} })),
  } as unknown as AtlasStore));
  const on = async (route: string, day: 'Weekday' | 'Saturday' | 'Sunday') => (await data.findRouteOn(agency as never, route, day))?.name ?? null;

  it('finds none on a day the route asked for has no figures, however it is typed', async () => {
    for (const route of ['1', 'Route 1', '1 via Ball', 'via Ball']) { expect(await on(route, 'Weekday')).toBe('1'); expect(await on(route, 'Saturday')).toBeNull(); }
    expect(await on('5', 'Saturday')).toBeNull();
  });
  it("never takes a route's number for another route's id", async () => {
    expect(await on('65', 'Saturday')).toBe('65');
    expect(await on('65', 'Sunday')).toBeNull();
  });
  it('still finds a route by its own name, by an id no route is named after, by a letter after its number, and under another name for the same line', async () => {
    expect(await on('1-3-4-2', 'Saturday')).toBe('1-3-4-2');
    expect(await on('30053', 'Sunday')).toBe('Expo Line');
    expect(await on('13', 'Sunday')).toBe('13A');
    expect(await on('9', 'Saturday')).toBe('9X');
  });
  it("prefers the day's own route of that name, and keeps an id that only looks like one", async () => {
    expect(await on('B46+', 'Saturday')).toBe('B46-SBS');
    expect(await on('M86-SBS Yorkville - West Side', 'Sunday')).toBe('M86-SBS');
  });
  it('says which days the route has, and names the other one as separate', async () => {
    const note = await data.routeNotFoundNote(agency as never, '1', 'Saturday', '2027-12-31');
    expect(note).toContain('it has weekday figures');
    expect(note).toContain('Atlas has Saturday figures for 1-3-4-2 — Island Circular, listed as its own route');
    expect(await data.routeNotFoundNote(agency as never, '65', 'Sunday', '2027-12-31')).not.toContain('178');
  });
  it("answers with the same name plus the day asked, and not with one for another day", async () => {
    expect(await on('61X', 'Saturday')).toBe('61X SATURDAY');
    expect(await on('Smithsburg', 'Saturday')).toBe('Smithsburg (Saturday)');
    expect(await on('20', 'Sunday')).toBe('20 Sunday');
    expect(await on('20', 'Saturday')).toBeNull();
  });
  it('names another route only where its number holds the one asked for', () => {
    for (const [name, asked] of [['1-3-4-2', '1'], ['7/6', '6'], ['4D', '4'], ['C-N', 'C']]) expect(holdsNumber(name, asked), `${name} for ${asked}`).toBe(true);
    for (const [name, asked] of [['10', '1'], ['138', '13'], ['T15', 'T1'], ['CM', 'C'], ['178', '65']]) expect(holdsNumber(name, asked), `${name} for ${asked}`).toBe(false);
  });
  it('takes only a whole name for a name', () => {
    const r = { shortName: '1-3-4-2', name: '1-3-4-2', longName: 'Island Circular' };
    expect(isNamed(r, '1')).toBe(false);
    expect(isNamed(r, 'the 1-3-4-2 bus')).toBe(true);
    expect(isNamed({ shortName: 'Line/Linwood', name: 'Line/Linwood', longName: 'Line / Linwood' }, 'Linwood')).toBe(false);
    expect(isNamed({ shortName: 'Line/Linwood', name: 'Line/Linwood', longName: 'Line / Linwood' }, 'line/linwood')).toBe(true);
    expect(isNamed({ shortName: '', name: 'Hudson Line', longName: 'Hudson Line' }, 'Hudson')).toBe(true);
  });
  it("buses_needed says the route has no figures that day, and never gives another route's vehicles", async () => {
    const group = (route: string) => ({ routes: [route], scheduled: 3, implied: 3, runningMin: 60, layoverMin: 10, atTarget: { 10: 6 } });
    const store = data.currentStore();
    data.useStore({ ...store, routeFeatures: async () => null, stops: async () => [], vehicles: async () => ({ feed: 'x', referenceDate: '20261202', periods: { amPeak: [group('1')] }, days: { Saturday: { amPeak: [group('1-3-4-2')] }, Sunday: {} } }) } as unknown as AtlasStore);
    const { handlers } = await import('./tools');
    const answer = JSON.stringify(await handlers.buses_needed({ agency: 'Island Transit (Galveston)', route: '1', period: 'AM peak', day: 'Saturday' }));
    expect(answer).toContain('it has weekday figures');
    expect(answer).not.toContain('routesSharingBuses');
  });
});
