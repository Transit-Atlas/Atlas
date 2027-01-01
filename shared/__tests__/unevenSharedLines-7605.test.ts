import { describe, expect, it } from 'vitest';
import { stopRouteLineHeadway, type StopBranch } from '../stopRowFigures';
import { dropUnevenSharedLines, keepSharedTrips, loneBusesOnce } from '../stopRowStages';
import type { RouteMap } from '../stopRowStages';

// NJ Transit 25 at 28537, weekday 6-9 AM: 6:06, 6:22, 6:38, 6:52, 7:17, 7:56, 8:20 and 8:32, so "every 39" where the usual wait is 16.
const line = (over: { slug?: string; route?: string; every?: number; day?: string; signs?: string[]; saved?: boolean; dir?: number; period?: 'amPeak' | 'pmPeak' | 'late'; stops?: string[]; left?: boolean } = {}) => {
  const { slug = 'njt', route = '25', every = 39, day = 'Weekday', signs = ['Penn Station', 'Correctional Center'], saved = true, dir = 0, period = 'amPeak', stops = [], left = false } = over;
  const row = (headsign: string) => ({
    rKey: `${slug}::85`, headsign, directionId: dir, dirKey: `${slug}::85::0`, served: 1, patterns: 1, busesHere: 4, rowHeadway: every + 20,
    // left: its change of pace was left out, so it has no number of its own; its 8 buses leave from 11:05 PM to 1:40 AM.
    ...(left ? { rowHeadway: null, service: { value: null, byPeriod: {}, provenance: 'stop-specific' }, sharedPaceLeftOut: true } : { service: { value: every, byPeriod: { [period]: every }, provenance: 'stop-specific' } }), ...(saved ? { sharedTrips: { at: left ? [1385, 1540, 8] : [366, 512, 8], signs } } : {}),
  });
  const branches = new Map(['Penn Station', 'Correctional Center'].map(h => [`${dir}::${h}`, row(h)]));
  const map = new Map([[route, { shortName: route, agencySlug: slug, branches }]]) as unknown as RouteMap;
  const before = stopRouteLineHeadway([...branches.values()] as unknown as StopBranch[], period);
  dropUnevenSharedLines(map, day, period);
  keepSharedTrips(map, period, day, { [slug]: new Set(stops) });
  const rows = [...[...map.values()][0].branches.values()];
  return { before, after: stopRouteLineHeadway(rows as unknown as StopBranch[], period), trips: rows[0].sharedTripsText?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : '')) };
};

describe('Shared stretch lines whose one number is uneven, by name (CIV-7605)', () => {
  it('go where every bus has its own line', () => {
    expect(line()).toEqual({ before: 39, after: null, trips: undefined });
  });
  it('give their trips and hours where one doesn\'t', () => {
    expect(line({ signs: ['Penn Station', 'Correctional Center', 'Irvington'] })).toEqual({ before: 39, after: null, trips: '8 trips from 6–9 AM' });
  });
  it('keep any other number, day, route or agency, and stops where no change of pace was left out', () => {
    for (const other of [{ every: 5 }, { day: 'Saturday' }, { route: '85' }, { slug: 'septa' }, { saved: false }]) {
      const read = line(other);
      expect(read.after).toBe(read.before);
      expect(read.after).not.toBeNull();
    }
  });
  it('are the Bx22\'s "every 10" on Saturday from 6 to 9 AM, where its buses usually come every 12, and not its "every 13"', () => {
    const bx22 = { slug: 'nyct-bus-bronx', route: 'Bx22', day: 'Saturday' };
    expect(line({ ...bx22, every: 10 }).after).toBeNull();
    expect(line({ ...bx22, every: 13 }).after).toBe(13);
  });
  it('know LA Metro\'s route by its number, whatever its timetable\'s, and only that way', () => {
    expect(line({ slug: 'lacmta', route: '910-13999', every: 16, dir: 1, period: 'pmPeak' }).after).toBeNull();
    expect(line({ slug: 'lacmta', route: '910-13999', every: 16, dir: 0, period: 'pmPeak' }).after).toBe(16);
  });
});

describe('a Shared stretch line left off by name (NO_SHARED_TRIPS)', () => {
  it('is CTA 62 toward Archer on a Sunday night, at its named stops, and no other stop, day, direction or route', () => {
    const night = { slug: 'cta', route: '62', day: 'Sunday', period: 'late' as const, signs: ['Penn Station', 'Correctional Center', 'Midway'], stops: ['4471'] };
    const withIts = (over: object) => line({ ...night, left: true, ...over }).trips;
    expect(withIts({})).toBeUndefined();
    for (const other of [{ stops: ['1'] }, { day: 'Saturday' }, { dir: 1 }, { route: '63' }]) expect(withIts(other)).toMatch(/^8 trips/);
  });
});

describe('lone trips saved at several of a card\'s stops (loneBusesOnce)', () => {
  it('counts one bus that calls at both once: TTC 45 at 4295 and 4315, Sunday 7:39 and 7:40 AM', () => {
    expect(loneBusesOnce(new Map([['4295', [459]], ['4315', [460]]]), '4315')).toEqual([460]);
    // Milton 6 beside stop 00194: two buses, 5:22 and 5:52 AM, each at three stops a minute apart.
    expect(loneBusesOnce(new Map([['a', [321, 351]], ['b', [322, 352]], ['c', [323, 353]]]), 'b')).toEqual([322, 352]);
  });
  it('never lets one bus stand for two: the busiest stop\'s buses all count', () => {
    expect(loneBusesOnce(new Map([['a', [600]], ['b', [599, 602]]]), 'a')).toEqual([600, 602]);
    expect(loneBusesOnce(new Map([['a', [600, 604]], ['b', [602, 606]]]), 'a')).toEqual([600, 604]);
    expect(loneBusesOnce(new Map([['a', [600]], ['b', [601, 603, 605]], ['c', [602]]]), 'a')).toHaveLength(3);
  });
  it('follows one bus past more than two stops: Laketran 10 to Cleveland, over 10 minutes', () => {
    expect(loneBusesOnce(new Map([['924', [374, 404]], ['931', [383, 413]], ['932', [375, 405]], ['938', [379, 409]]]), '924')).toHaveLength(2);
  });
  it('keeps different buses, at two stops or close together at one', () => {
    expect(loneBusesOnce(new Map([['2584460', [1017]], ['2584490', [1045]]]), '2584460')).toEqual([1017, 1045]);
    expect(loneBusesOnce(new Map([['a', [600, 603]]]), 'a')).toEqual([600, 603]);
    expect(loneBusesOnce(undefined, 'a')).toEqual([]);
  });
});
