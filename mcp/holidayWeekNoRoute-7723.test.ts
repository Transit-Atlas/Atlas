/**
 * CIV-7723: a route missing only from the holiday week read as not in the schedule "on any day". Hamilton 42 runs on Saturdays and its December 26
 * trips are off for Boxing Day; Guelph 50 U runs on weekdays and is out until January.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';

const line = (id: string, long: string) => ({
  geometry: { type: 'LineString' }, properties: { routeId: id, routeShortName: id, routeLongName: long, routeType: 3, day: 'Weekday', directionId: 0, headway: 30, headsign: long, headwayByPeriod: { midday: 30 }, stopOrder: ['s1', 's2'] },
});
const catalog = [
  { slug: 'hamilton', name: 'Hamilton Street Railway', region: 'Ontario', lastFeedExpiry: '20270424' },
  { slug: 'guelph', name: 'Guelph Transit', region: 'Ontario', lastFeedExpiry: '20270102' },
  { slug: 'miway', name: 'MiWay', region: 'Ontario', lastFeedExpiry: '20271231' },
  { slug: 'over', name: 'Ended Transit', region: 'Ontario', lastFeedExpiry: '20261220' },
  { slug: 'big', name: 'Big Transit', region: 'Ontario', lastFeedExpiry: '20271231' },
];
const useWeek = (referenceDate: string) => data.useStore({
  ...memoryStore({
    catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: '', parentAgency: null, timezone: 'America/Toronto' }])),
    files: {
      hamilton: [line('41', 'Mohawk'), line('5', 'Delaware')], guelph: [line('99', 'Mainline'), line('50', 'Stone Road')], miway: [line('1', 'Dundas')],
      over: [line('1', 'Main')], big: Array.from({ length: 60 }, (_, i) => line(`${i + 100}`, `Street ${i}`)),
    },
    index: [], stopped: { miway: [{ routeId: '126', shortName: '126', longName: 'Burnhamthorpe Express', routeType: 3, backOn: '2027-01-04' }] },
  }),
  timetableIndex: async () => ({ referenceDate, routes: [], trips: [] }) as never,
});
const say = async (agency: string, route: string, day = 'Saturday') => { try { return JSON.stringify(await handlers.route_frequency({ agency, route, day })); } catch (e) { return (e as Error).message; } };
const find = async (agency: string, route: string) => ((await handlers.find_route({ agency, route })) as { matches: Array<{ routes: unknown[]; routesNote?: string }> }).matches[0];
const words = (route: string, agency: string) => `No route matching "${route}" runs at ${agency} in the week Atlas reads (Dec 21–27), which has a public holiday. It may be out for the holidays, run only on a day the holiday took out, or not be in the schedule at all: Atlas can't tell which. Say only that Atlas has no figures for it in that week, and never say the route doesn't exist or has ended.`;

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-27T20:00:00Z') }); useWeek('20261223'); });
afterEach(() => { vi.useRealTimers(); });

describe('a route in no day of a holiday week', () => {
  it('is never said to be missing from the schedule: Hamilton 42, Guelph 50 U and a made-up number', async () => {
    for (const [agency, route] of [['Hamilton Street Railway', '42'], ['Guelph Transit', '50 U'], ['Hamilton Street Railway', '987']]) for (const day of ['Weekday', 'Saturday', 'Sunday']) {
      const said = await say(agency, route, day);
      expect(said.startsWith(words(route, agency)), `${agency} ${route} ${day}: ${said}`).toBe(true);
      expect(said).not.toContain('on any day');
    }
  });
  it('the closest names still follow', async () => {
    expect(await data.routeNotFoundNote((await data.findAgency('Hamilton Street Railway'))!, 'Mohawke', 'Weekday', '2027-04-24')).toMatch(/has ended\. Closest: 41 — Mohawk/);
  });
  it('find_route says the same where none of the routes matches, whether it lists them all or not', async () => {
    const small = await find('Hamilton Street Railway', '987'), big = await find('Big Transit', 'Zzyzx');
    expect(small.routesNote).toBe(`${words('987', 'Hamilton Street Railway')} The routes listed are all the ones Atlas has for that week.`);
    expect(small.routes).toHaveLength(2);
    expect(big.routesNote).toBe(words('Zzyzx', 'Big Transit'));
  });
  it('a route out for a break keeps its own words (MiWay 126)', async () => {
    expect(await say('MiWay', '126', 'Weekday')).toContain('Not running, back Jan 4');
    expect((await find('MiWay', '126')).routesNote).not.toContain('public holiday');
  });
  it('an ended schedule and an ordinary week keep today\'s words', async () => {
    expect(await say('Ended Transit', '42')).toContain('Ended Transit\'s schedule, which ended on 2026-12-20, has no route matching "42" on any day.');
    expect((await find('Ended Transit', '42')).routesNote).toContain('None of Ended Transit\'s routes matches "42"');
    useWeek('20261209');
    expect(await say('Hamilton Street Railway', '42')).toContain('current schedule (valid through 2027-04-24) has no route matching "42" on any day.');
    expect((await find('Big Transit', 'Zzyzx')).routesNote).toContain('None of Big Transit\'s 60 routes matches');
  });
});
