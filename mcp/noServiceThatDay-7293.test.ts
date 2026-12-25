/**
 * CIV-7293 (Transit-Atlas/Atlas-Internal#2299): a route whose agency's timetable has no trip of it on the day asked has no service then, and
 * the answer says so. Where the timetable can't show that, today's careful words stay.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES as N } from './answerNotes';
import { holidayMayHideService, noServiceThatDay } from './atlasData/noServiceDay';
import { nearSchedule } from './toolHelpers';
import type { AtlasStore } from '../shared/mcpStore';

const agency = { slug: 'valley-transit', name: 'Valley Transit', region: 'Wisconsin' };
const ORDINARY = '20261209', HOLIDAY_WEEK = '20261223';
const [WEEKDAY, SATURDAY, SUNDAY] = [1, 2, 4];
// Each route's id, name and the day types its trips run on, as Valley Transit's file has them: 11 runs on weekdays only.
const ROUTES: Array<[id: string, name: string, days: number]> = [['11', '11', WEEKDAY], ['1', '1', WEEKDAY | SATURDAY]];
const stop = { id: 's1', name: 'Transit Center', lat: 44.26, lon: -88.41, routeIds: ['11', '1'] };

function use({ routes = ROUTES, referenceDate = ORDINARY, timetable = true, listed = routes, stopped = [] as string[], region = agency.region } = {}) {
  const at = (bit: number) => listed.filter(([, , days]) => days & bit);
  const bits: Record<string, number> = { Weekday: WEEKDAY, Saturday: SATURDAY, Sunday: SUNDAY };
  const figures = {};
  data.useStore({
    catalog: async () => [{ ...agency, region }], available: async () => new Set([agency.slug]), meta: async () => new Map(),
    summaries: async (_slug: string, day: string) => at(bits[day]).map(([id, name]) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [id], figures, span: null, bounds: null })),
    routeNames: async () => listed.map(([id, name]) => [id, name, null, 'Bus']),
    stops: async () => [stop],
    stoppedRoutes: async () => stopped.map(id => ({ routeId: id, shortName: id, longName: '', routeType: 3, backOn: '2099-01-04' })),
    timetableIndex: async () => (timetable ? { v: 1, referenceDate, days: { Weekday: 'Wednesday', Saturday: 'Saturday', Sunday: 'Sunday' }, shards: 1, headsigns: [], routes: routes.map(([id, name]) => [id, name]), trips: routes.flatMap(([, , days], i) => [[i, -1, days, 10, 420], [i, -1, days, 10, 480]]) } : null),
  } as unknown as AtlasStore);
  return { ...agency, region } as never;
}
const note = (a: never, route: string, day: 'Weekday' | 'Saturday' | 'Sunday') => data.routeNotFoundNote(a, route, day, '2027-12-31');
const careful = /Atlas has no .* figures for a route matching .* Never say it doesn't run on/;

describe('a route with no service on the day asked (#2299)', () => {
  let a: never;
  beforeEach(() => { a = use(); });

  it('says so where the timetable has other routes that day and none of its trips', async () => {
    const text = await note(a, '11', 'Saturday');
    expect(text).toBe(N.routeNoServiceThatDay('11', 'Valley Transit', 'Saturday', ['Weekday']));
    expect(text).toMatch(/^Route "11" has no Saturday service at Valley Transit/);
    expect(text).not.toMatch(/[Nn]ever say/);
  });

  it('says so for a route near a place, and as "no service" in a part of that day', async () => {
    const res = await data.routesNear(a, 'Transit Center', 400, async () => null, 'Saturday');
    const near = res.routes.find(r => r.route === '11')! as { service?: unknown };
    expect(near.service).toBe('none: this route has no Saturday service');
    expect(nearSchedule(near, 'Saturday', null)).toBe('no service');
    // Route 1 is in Saturday's list with no hours to give, so it keeps the careful words.
    expect((res.routes.find(r => r.route === '1') as { service?: unknown }).service).toBe(N.nearNoHours('Saturday'));
  });

  it('keeps the careful words with no timetable, or where no route at all runs that day', async () => {
    expect(await note(use({ timetable: false }), '11', 'Saturday')).toMatch(careful);
    expect(await note(use(), '11', 'Sunday')).toMatch(careful);
  });

  it('keeps them where the timetable has the route that day under another id (Hamilton 10: 5829, and 5934 on Sundays)', async () => {
    const routes: typeof ROUTES = [['5829', '10', WEEKDAY | SATURDAY], ['5934', '10', SUNDAY], ['1', '1', SUNDAY]];
    // As if Sunday's list had missed it: its trips are in the timetable all the same.
    expect(await note(use({ routes, listed: [routes[0], routes[2]] }), '10', 'Sunday')).toMatch(careful);
    expect(await noServiceThatDay(use({ routes }), ['5829'], 'Sunday')).toBe(false);
  });

  it('keeps them in a week with a public holiday, on every day type', async () => {
    const holiday = use({ referenceDate: HOLIDAY_WEEK });
    expect(await note(holiday, '11', 'Saturday')).toMatch(careful);
    expect((await data.routesNear(holiday, 'Transit Center', 400, async () => null, 'Saturday')).routes.map(r => (r as { service?: unknown }).service)).toEqual([N.nearNoHours('Saturday'), N.nearNoHours('Saturday')]);
    expect(holidayMayHideService(HOLIDAY_WEEK, 'Wisconsin')).toBe(true);
    expect(holidayMayHideService('20261227', 'Wisconsin')).toBe(true);
    expect(holidayMayHideService(ORDINARY, 'Wisconsin')).toBe(false);
    // US Thanksgiving is an ordinary week in Canada.
    expect(holidayMayHideService('20261125', 'Ontario')).toBe(false);
  });

  it('keeps them for a route out for a break', async () => {
    expect(await noServiceThatDay(use({ stopped: ['11'] }), ['11'], 'Saturday')).toBe(false);
    expect(await note(use({ stopped: ['11'] }), '11', 'Saturday')).toMatch(/isn't running now/);
  });

  it('never says it of a route the timetable has no trips of on any day', async () => {
    expect(await noServiceThatDay(use({ routes: [ROUTES[1]], listed: ROUTES }), ['11'], 'Saturday')).toBe(false);
  });
});
