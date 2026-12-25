/**
 * CIV-6292: a route out for a break (MiWay 126 over the holidays) read "no route matching". find_route and route_frequency say it
 * isn't running now and the day it's back, from the list the website's search reads, until that day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths, splitStore } from '../shared/mcpSplitStore';

const line = (routeId: string, short: string, long: string) => ({
  geometry: { type: 'LineString' }, properties: { routeId, routeShortName: short, routeLongName: long, routeType: 3, day: 'Weekday', directionId: 0, headway: 30, headsign: long, headwayByPeriod: { midday: 30 }, stopOrder: ['s1', 's2'] },
});
const row = (routeId: string, longName: string, backOn = '2027-01-04') => ({ routeId, shortName: routeId, longName, routeType: 3, backOn });
const catalog = [
  { slug: 'miway', name: 'MiWay', region: 'Ontario', lastFeedExpiry: '20271231' },
  { slug: 'starmetro', name: 'StarMetro', region: 'Florida', lastFeedExpiry: '20271231' },
];
const useAgencies = () => data.useStore(memoryStore({
  catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: '', parentAgency: null, timezone: 'America/Toronto' }])),
  files: { miway: [line('1', '1', 'Dundas'), line('26', '26', 'Burnhamthorpe'), line('126A', '126A', 'Short Turn')], starmetro: [line('9', '9', 'Campus')] },
  index: [],
  stopped: { miway: [row('126', 'Burnhamthorpe Express'), row('135', 'Eglinton Express')] },
}));
type Found = { matches: Array<{ routes: Array<{ route: string; name: string; status?: string }>; routesNote?: string }>; notRunningNow?: unknown };
const find = (args: Record<string, unknown>) => handlers.find_route(args) as Promise<Found>;
const frequency = async (agency: string, route: string) => { try { return JSON.stringify(await handlers.route_frequency({ agency, route, day: 'Weekday' })); } catch (e) { return (e as Error).message; } };

beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-28T17:00:00Z') }); useAgencies(); });
afterEach(() => { vi.useRealTimers(); });

describe('a route out for a break', () => {
  it('route_frequency says it is not running and when it is back, by number, name or both', async () => {
    const said = MCP_ANSWER_NOTES.routeStopped('MiWay', '126 — Burnhamthorpe Express', 'Not running, back Jan 4');
    for (const asked of ['126', 'Burnhamthorpe Express', '126 Burnhamthorpe Express', 'route 126']) expect(await frequency('MiWay', asked), asked).toBe(said);
  });

  it('never takes a running route\'s place', async () => {
    expect(await frequency('MiWay', '26')).not.toContain('Not running');
    expect(await frequency('MiWay', 'Burnhamthorpe')).not.toContain('Not running');
    expect(await frequency('MiWay', '126A')).not.toContain('Not running');
  });

  it('find_route lists it after a running route of that name and before the rest', async () => {
    const [m] = (await find({ agency: 'MiWay', route: '126' })).matches;
    expect(m.routes[0]).toEqual({ route: '126', name: '126 — Burnhamthorpe Express', mode: 'Bus', status: 'Not running, back Jan 4' });
    expect(m.routesNote).toContain(MCP_ANSWER_NOTES.notRunningNow);
    const words = (await find({ agency: 'MiWay', route: 'Burnhamthorpe' })).matches[0].routes.map(r => r.route);
    expect(words.slice(0, 2)).toEqual(['26', '126']);
  });

  it('find_route with no agency names the agency it is out at', async () => {
    expect((await find({ route: '126' })).notRunningNow).toEqual([{ agency: 'MiWay', region: 'Ontario', name: '126 — Burnhamthorpe Express', status: 'Not running, back Jan 4' }]);
    expect((await find({ route: '1' })).notRunningNow).toBeUndefined();
  });

  it('stops by itself on the day it is back, in the agency\'s own time', async () => {
    vi.setSystemTime(new Date('2027-01-04T04:30:00Z')); // still January 3 in Mississauga
    expect(await frequency('MiWay', '126')).toContain('back Jan 4');
    for (const now of ['2027-01-04T05:30:00Z', '2027-01-09T17:00:00Z']) {
      vi.setSystemTime(new Date(now));
      expect(await frequency('MiWay', '135')).toContain('has no route matching "135"');
      expect(JSON.stringify(await find({ agency: 'MiWay', route: '126' }))).not.toContain('Not running');
      expect((await find({ route: '126' })).notRunningNow).toBeUndefined();
    }
  });

  it('an agency that lists none answers as before', async () => {
    expect(await frequency('StarMetro', '80')).toContain('has no route matching "80"');
    expect((await find({ agency: 'StarMetro', route: '9' })).matches[0].routesNote).toBeUndefined();
  });
});

describe('the split release', () => {
  it('reads every agency\'s stopped routes from one file, and a release without it as none', async () => {
    const rows = { miway: [row('126', 'Burnhamthorpe Express')] };
    const store = splitStore(async path => (path === splitPaths.stoppedRoutes ? rows : null));
    expect(await store.stoppedRoutes!('miway')).toEqual(rows.miway);
    expect(await store.stoppedRoutes!('starmetro')).toBeNull();
    expect([...await store.agenciesWithStopped!()]).toEqual(['miway']);
    expect(await splitStore(async () => null).stoppedRoutes!('miway')).toBeNull();
  });
});
