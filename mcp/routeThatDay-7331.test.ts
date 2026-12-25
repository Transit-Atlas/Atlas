/**
 * CIV-7331 (Transit-Atlas/Atlas-Internal#2306): a route that isn't in the day's list is never answered with another one its name also fits.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { isNamed } from './atlasData/routeThatDay';
import type { AtlasStore } from '../shared/mcpStore';

type Row = [id: string, shortName: string, longName: string, days: string];
const agency = { slug: 'fixture', name: 'Island Transit (Galveston)', region: 'Texas' };
// release-my1wkmxm: Galveston's 1 runs on weekdays and the 1-3-4-2 at weekends. NJ Transit's 178 has route id 65; Santa Cruz's 4W runs at weekends.
const ROUTES: Row[] = [
  ['r1', '1', 'via Ball', 'Weekday'], ['r1342', '1-3-4-2', 'Island Circular', 'Saturday Sunday'], ['r65', '6-5', 'Island Connector', 'Saturday'], ['r5', '5', '81st Via Stewart Rd', 'Weekday'],
  ['77', '65', '', 'Weekday Saturday'], ['65', '178', '', 'Weekday Saturday Sunday'],
  ['30053', '', 'Expo Line', 'Weekday Saturday Sunday'], ['q13', '13A', 'Test', 'Sunday'], ['r9', '9', 'Same line', 'Weekday'], ['r9', '9X', 'Same line', 'Saturday'],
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
  it('says which days the route has, and names the other one as separate', async () => {
    const note = await data.routeNotFoundNote(agency as never, '1', 'Saturday', '2027-12-31');
    expect(note).toContain('it has weekday figures');
    expect(note).toContain('1-3-4-2 — Island Circular does run then');
    expect(await data.routeNotFoundNote(agency as never, '65', 'Sunday', '2027-12-31')).not.toContain('178');
  });
  it('takes only a whole name for a name', () => {
    const r = { shortName: '1-3-4-2', name: '1-3-4-2', longName: 'Island Circular' };
    expect(isNamed(r, '1')).toBe(false);
    expect(isNamed(r, 'the 1-3-4-2 bus')).toBe(true);
  });
});
