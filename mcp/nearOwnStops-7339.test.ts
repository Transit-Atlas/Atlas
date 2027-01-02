/**
 * CIV-7339: routes_near gave the whole route's wait at stops its buses skip. At DHMC East, weekday 6 to 9 AM, it said Advance Transit's
 * Pink Route comes every 15 min, where 3 buses leave; by Hamilton's Main at Dundurn on a Sunday it listed the 01, which stops at none of them.
 */
import { stopRoutePeriodBit } from '../shared/stopRoutePeriods';
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { ownScheduleWhereLonger, stopSchedule } from './nearOwnStops';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';

const every = (from: number, to: number, by: number) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
const side = (stop: string, starts: number[]) => ({ stops: [stop], starts });

describe('a stop\'s own schedule', () => {
  it('names the hours its buses keep, or counts them where there are too few for a wait', () => {
    expect(stopSchedule(every(360, 540, 15), 'amPeak').words).toBe('every 15 min');
    expect(stopSchedule([485, 515], 'amPeak').words).toMatch(/^2 trips/);
    expect(stopSchedule([], 'amPeak').wait).toBeNull();
  });
  const longer = (starts: number[], shown: string, more: ReturnType<typeof side>[] = []) => ownScheduleWhereLonger([side('DHMC East', starts), ...more], shown, 'amPeak');
  it('is given where it waits longer than the route\'s figure', () => {
    expect(longer(every(360, 540, 60), 'every 15 min')).toMatchObject({ stop: 'DHMC East', words: 'every 60 min' });
    expect(longer([485, 515], 'every 15 min')?.words).toMatch(/^2 trips/);
    expect(longer(every(360, 540, 20), 'every 15 min')?.words).toBe('every 20 min');
  });
  it('is given where its buses only start late', () => {
    expect(longer(every(480, 540, 15), 'every 15 min')?.words).toMatch(/^every 15 min from 8(:00)? AM$/);
  });
  it('counts a slow start\'s wait: 32 min and then every 15 isn\'t every 20', () => {
    const own = longer([360, 392, 424, ...every(439, 540, 15)], 'every 20 min');
    expect(own?.words).toMatch(/^every 32 min, then every 1\d (min )?from 7:04 AM/);
  });
  it('names its own first and last bus where its words don\'t', () => {
    expect(longer([420, 435, 450, 465, 480], 'every 10 min')).toMatchObject({ words: 'every 15 min', ends: { from: 420, until: 480 } });
    expect(longer([420, 435, 450, 465, 480], 'every 15 min')).toMatchObject({ ends: { from: 420, until: 480 } });
    expect(longer(every(360, 540, 20), 'every 15 min')?.ends).toEqual({});
  });
  it('is not where it is the same, shorter, or inside the route\'s range', () => {
    expect(longer(every(360, 540, 15), 'every 15 min')).toBeNull();
    expect(longer(every(375, 540, 15), 'every 15 min')).toBeNull();
    expect(longer(every(360, 540, 10), 'every 15 min')).toBeNull();
    expect(longer(every(360, 540, 20), 'every 5–20 min')).toBeNull();
  });
  it('holds the wait after an early bus to the route\'s own, and the rest to the route\'s regular wait', () => {
    const route = 'At 6 AM, then every 15 min from 7 AM', early = [360, ...every(420, 525, 15)];
    expect(stopSchedule(early, 'amPeak')).toMatchObject({ words: route, wait: 60, regular: 15, early: 60 });
    expect(longer(early, route)).toBeNull();
    // A longer wait after the early bus, a slower regular one, and an early bus the route's figure doesn't name are all still said.
    expect(longer([360, ...every(450, 540, 15)], route)?.words).toMatch(/^At 6 AM, then every 15 min from 7:30 AM/);
    expect(longer(every(360, 540, 30), route)?.words).toBe('every 30 min');
    expect(longer(early, 'every 15 min')?.words).toBe(route);
  });
  // As CTA 60 at 4537 W 26th St, Sunday evening: mostly every 10 min with a few waits of 15, then every 19. It read "every 15 min, then every 19".
  it('gives no first figure longer than the usual wait where its buses slow late', () => {
    const slows = (gaps: number[]) => gaps.reduce((t, g) => [...t, t[t.length - 1] + g], [1140]);
    const cta = slows([10, 10, 15, 10, 10, 15, 10, 10, 15, 10, 10, 15, 10, 10, 10, 10, 19, 19, 19]);
    expect(stopSchedule(cta, 'evening').words).toBe('every 12 min');
    expect(ownScheduleWhereLonger([side('26th St', cta)], 'every 12 min', 'evening')).toBeNull();
    // Where every wait before the slowdown is the usual one, both figures and the time stand.
    expect(stopSchedule(slows([15, 15, 15, 15, 15, 30, 30, 30, 30, 30, 30]), 'evening').words).toMatch(/^every 15 min until 8:15 PM, then every 30 min/);
  });
  it('never hides a long wait the route\'s words name', () => {
    const from = (start: number, gaps: number[]) => gaps.reduce((t, g) => [...t, t[t.length - 1] + g], [start]);
    const at = (starts: number[], shown: string, part: 'late' | 'evening' | 'amPeak' | 'pmPeak' | 'midday') => ownScheduleWhereLonger([side('Rathkeale', starts)], shown, part);
    // The timetables' own times, read January 2, 2027. In order: MiWay 9 at Creditview & Rathkeale, Vail GC at Hanson Ranch Road, Whistler 10 at Hwy 99 & Alpine Way,
    // Kelowna 1 at Lequime & Gordon, Omnitrans 3 at Highland & Arrowhead, and Hamilton 44 at 2110 Rymal, whose last wait is 20.
    expect(at(from(1383, [25, 25, 26, 41, 43]), 'every 26 min, with gaps of 41 and 43 min', 'late')).toBeNull();
    expect(at([406, 406, 466, 496, 526], 'every 30 min, with one 60 min gap', 'amPeak')).toBeNull();
    expect(at(from(1146, [24, 28, 28, 24, 25, 30, 44]), 'every 29 min, with one 44 min gap', 'evening')).toBeNull();
    expect(at(from(361, [30, 30, 15, 15, 16, 16, 16, 16, 16]), 'every 17 min, with gaps of 30 and 32 min', 'amPeak')).toBeNull();
    expect(at(from(374, [19, 27, 28, 23, 16, 15, 15, 18]), 'every 17 min, with gaps of 27 and 28 min', 'amPeak')).toBeNull();
    expect(at([...every(902, 1097, 15), 1117], 'every 15 min, with one 25 min gap', 'pmPeak')).toBeNull();
    // The same stop without that last wait still says when its last bus is.
    expect(at(every(902, 1097, 15), 'every 15 min, with one 25 min gap', 'pmPeak')?.words).toBe('every 15 min until 6:17 PM');
    // Niagara 408 at Welland & Page, Sunday midday: one stop name, two directions, and the quieter one waits 60.
    const ways = [side('Welland', every(588, 888, 30)), side('Welland', [572, 632, 662, 692, 722])];
    expect(ownScheduleWhereLonger(ways, 'every 30–60 min', 'midday')).toBeNull();
    expect(ownScheduleWhereLonger([ways[0], side('Another stop', ways[1].starts)], 'every 30–60 min', 'midday')).not.toBeNull();
    // A stop with no such wait still gives its own; one that leaves it out doesn't, though the route names none.
    expect(at(every(1140, 1200, 20), 'every 15 min, with one 45 min gap', 'evening')).not.toBeNull();
    expect(at(from(1380, [25, 25, 26, 41, 43]), 'every 20 min', 'late')).toBeNull();
  });
  it('is the busiest listed stop\'s, and none where the route gives no wait', () => {
    expect(longer(every(360, 540, 60), 'every 15 min', [side('Main St', every(360, 540, 30))])).toMatchObject({ stop: 'Main St', words: 'every 30 min' });
    expect(longer(every(360, 540, 60), 'Irregular')).toBeNull();
  });
});

describe('routes_near', () => {
  const line = (route: string, day: string) => ({ geometry: { type: 'LineString', coordinates: [[-72.3, 43.6], [-72.2, 43.7]] as never }, properties: { routeId: route, routeShortName: route, routeLongName: `Route ${route}`, routeType: 3, day, directionId: 0, headway: 15, headsign: 'Downtown', headwayByPeriod: { amPeak: 15 } } });
  const stop = (stopId: string, stopName: string, lon: number, routeIds: string[]) => ({ geometry: { type: 'Point', coordinates: [lon, 43.65] as [number, number] }, properties: { stopId, stopName, routeIds } });
  const files = { fixture: [line('P', 'Weekday'), line('Q', 'Weekday'), stop('E', 'DHMC East', -72.27, ['P', 'Q']), stop('W', 'DHMC West', -72.2705, ['P', 'Q']), stop('F', 'Far End', -72.1, ['P', 'Q'])] };
  /** P leaves West every 15 and East hourly; Q leaves only West, and only in the evening. */
  const trips = [
    ...every(360, 540, 15).map((t, i) => [0, -1, 1, [...(i % 4 ? [] : [0, t, t]), 2, t + 20, t + 20], 5]),
    ...every(360, 540, 15).map(t => [1, -1, 1, [3, t, t, 2, t + 20, t + 20], 5]),
    ...every(1140, 1200, 15).map(t => [1, -1, 1, [1, t, t, 2, t + 20, t + 20], 5]),
  ];
  const timetable = { v: 1, referenceDate: '20261202', days: { Weekday: 'Wednesday', Saturday: null, Sunday: null }, places: ['E', 'W', 'F', 'X'], routes: [['P', 'P'], ['Q', 'Q']], headsigns: [], trips, tripDirections: trips.map(() => 0) } as unknown as Timetable;
  const use = (shardsLoad = true, rides: unknown[] = trips, west = 'DHMC West', bits: Record<string, number[]> = {}, left: { at: string; blank: boolean; fails?: true } | null = null, estimated: number[] = [], own: Record<string, unknown> | null = null) => {
    const base = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231', ...(left?.blank ? { blankStopTimes: true } : {}) }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: files.fixture.map(f => ('stopName' in f.properties && f.properties.stopName === 'DHMC West' ? { ...f, properties: { ...f.properties, stopName: west } } : own && !('stopName' in f.properties) ? { ...f, properties: { ...f.properties, ...own } } : f)) } as never, index: [] });
    const { index, shards } = splitTimetable({ ...timetable, trips: rides, tripDirections: rides.map(() => 0), ...(estimated.length ? { estimated } : {}) } as never);
    data.useStore({ ...base, ...(left ? { stopEdges: async () => { if (left.fails) throw new Error('no file'); return ({ version: 1, edges: {}, leaving: { P: { [left.at]: ['', '', '', stopRoutePeriodBit('Weekday', 'amPeak').toString(36)] } } }) as never; } } : {}), stops: async slug => (await base.stops(slug))?.map(s => ({ ...s, ...(bits[s.id] ? { routePeriodBits: bits[s.id] } : {}) })) ?? null, timetableIndex: async () => index, timetableShard: async (_s, n) => (shardsLoad ? shards[n]?.places ?? null : null) });
  };
  type Out = { routes: Array<{ route: string; stops: string[]; closestStop: string; schedule?: string }>; notLeaving?: string; atStopNote?: string; routesTotal: number };
  const ask = async (more = {}) => await handlers.routes_near({ agency: 'FX', place: 'DHMC East', ...more }) as unknown as Out;

  it('gives the stop\'s own wait by name, leaves off the stop none leave, and names the route none leave from', async () => {
    use();
    const a = await ask({ period: 'AM peak' });
    expect(a.routes.map(r => [r.route, r.stops])).toEqual([['P', ['DHMC East']]]);
    expect(a.routes[0].schedule).toMatch(/every 60 min.*, at DHMC East$/i);
    expect(a.atStopNote).toBeDefined();
    expect(a.notLeaving).toMatch(/^The Q doesn't leave from these stops on weekdays from 6–9 AM, by Wednesday's timetable\./);
    expect(a.routesTotal).toBe(1);
  });
  it('says nothing of a route with no trip on the weekday read (one that runs Fridays and Saturdays only)', async () => {
    use(true, trips.map(t => (t[0] === 1 ? [t[0], t[1], 2, ...t.slice(3)] : t)));
    const a = await ask({ period: 'AM peak' });
    expect(a.routes.map(r => r.route)).toEqual(['P', 'Q']);
    expect(a.notLeaving).toBeUndefined();
  });
  it('reads two bays of one name as one stop: hourly at each, half an hour apart, is every 30 there', async () => {
    const bays = [...every(360, 540, 60).map(t => [0, -1, 1, [0, t, t, 2, t + 20, t + 20], 5]), ...every(390, 510, 60).map(t => [0, -1, 1, [1, t, t, 2, t + 20, t + 20], 5])];
    use(true, bays, 'DHMC East');
    expect((await ask({ period: 'AM peak' })).routes.find(r => r.route === 'P')?.schedule).toMatch(/every 30 min.*, at DHMC East$/i);
  });
  it('says the stop\'s own hours in the line: five buses from 7 to 8 AM aren\'t every 15 to 9', async () => {
    use(true, [...trips, ...every(360, 540, 5).map(t => [0, -1, 1, [3, t, t, 2, t + 20, t + 20], 5])].filter(t => t[0] !== 0 || (t[3] as number[])[0] === 3).concat([420, 435, 450, 465, 480].map(t => [0, -1, 1, [0, t, t, 2, t + 20, t + 20], 5])));
    expect((await ask({ period: 'AM peak' })).routes.find(r => r.route === 'P')?.schedule).toMatch(/every 15 min from 7 AM to 8 AM, at DHMC East$/i);
  });
  it('says a time in the line is one Atlas worked out, only where the line names it', async () => {
    const rides = [...trips.filter(t => t[0] === 1), ...[420, 435, 450, 465, 480].map(t => [0, -1, 1, [0, t, t, 2, t + 20, t + 20], 5])], first = rides.length - 5;
    use(true, rides, 'DHMC West', {}, null, [first, 0]);
    expect(await ask({ period: 'AM peak' })).toHaveProperty('estimatedTimesNote');
    use(true, rides, 'DHMC West', {}, null, [first + 1, 0]);
    expect(await ask({ period: 'AM peak' })).not.toHaveProperty('estimatedTimesNote');
  });
  it('names no route as not leaving in a part of the day it runs nowhere', async () => {
    use(true, trips, 'DHMC West', {}, null, [], { headway: null, departuresByHour: { 6: 4, 7: 4, 8: 4 } });
    const late = await ask({ period: 'Late' });
    expect(late.notLeaving).toBeUndefined();
    expect((await ask({ period: 'AM peak' })).notLeaving).toMatch(/^The Q doesn't leave/);
  });
  // Corona's Blue: 8 of its 52 stops have a time, so the timetable holds nothing at the others, where 19 buses a day stop.
  describe('a stop the agency prints no time for', () => {
    const morning = stopRoutePeriodBit('Weekday', 'amPeak'), evening = stopRoutePeriodBit('Weekday', 'evening');
    /** P's times at East are gone; `marks` are P's and Q's at East, then at West. */
    const marked = (marks: [number, number, number, number], rides: unknown[] = trips.filter(t => t[0] === 1 || (t[3] as number[])[0] === 2)) => {
      use(true, rides, 'DHMC West', { E: marks.slice(0, 2), W: marks.slice(2) });
    };
    it('stays listed with the route\'s own words where its mark says buses stop there then', async () => {
      marked([morning, 0, 0, evening], [[0, -1, 1, [2, 380, 380, 3, 400, 400], 5], ...trips.filter(t => t[0] === 1)]);
      const a = await ask({ period: 'AM peak' }), p = a.routes.find(r => r.route === 'P')!;
      expect(p.stops).toEqual(['DHMC East']);
      expect(p.schedule).toMatch(/every 15 min/i);
      expect(p.schedule).not.toContain(', at ');
      expect(a.notLeaving).toMatch(/^The Q doesn't leave/);
    });
    it('is left off where the mark says none stop, and where buses stop only to end their trip', async () => {
      marked([evening, 0, morning, 0], [[0, -1, 1, [3, 380, 380, 1, 400, 400], 5], ...trips.filter(t => t[0] === 1)]);
      const a = await ask({ period: 'AM peak' });
      expect(a.routes).toEqual([]);
      expect(a.notLeaving).toMatch(/^The P and the Q don't leave|^The P and Q don't leave/);
    });
    it('leaves which listed stop is busiest unsaid beside one with times', async () => {
      marked([morning, 0, morning, 0], trips.filter(t => t[0] === 1 || (t[3] as number[])[0] === 0));
      const p = (await ask({ period: 'AM peak' })).routes.find(r => r.route === 'P')!;
      expect([...p.stops].sort()).toEqual(['DHMC East', 'DHMC West']);
      expect(p.schedule).not.toContain(', at ');
    });
  });
  // The built hours mark a stop where they leave a departure out: a bus with no printed time, or the same bus's second call. Only the agency's setting tells the two apart.
  describe('a stop where only some buses have a printed time', () => {
    /** Two of P's buses leave East, at 8:05 and 8:35, and the stop has the mark. */
    const two = (blank: boolean, at = 'E', fails?: true) => use(true, [...trips.filter(t => t[0] === 1 || (t[3] as number[])[0] === 2), [0, -1, 1, [0, 485, 485, 2, 505, 505], 5], [0, -1, 1, [0, 515, 515, 2, 535, 535], 5]], 'DHMC West', {}, { at, blank, fails });
    const pink = async (more = {}) => (await ask({ period: 'AM peak', ...more })).routes.find(r => r.route === 'P')!;
    it('keeps the route\'s own words at an agency that leaves times blank (Winter Park\'s Telemark Drive: two timed buses and a 7:32 PM one with no time)', async () => {
      two(true);
      const p = await pink();
      expect(p.stops).toEqual(['DHMC East']);
      expect(p.schedule).toMatch(/every 15 min/i);
      expect(p.schedule).not.toContain(', at ');
    });
    it('keeps them at such an agency where its built hours don\'t load', async () => {
      two(true, 'E', true);
      expect((await pink()).schedule).not.toContain(', at ');
    });
    it('still gives the stop\'s own buses where the mark is a second call and the agency isn\'t one of those (DHMC East, MBTA 238 at Crawford Square)', async () => {
      two(false);
      expect((await pink()).schedule).toMatch(/^2 trips from 8[^A-Za-z]+9\s?AM, at DHMC East$/);
    });
    it('still says none leave where the marked stop only ends their trip (Coast RTA 16 at Ivory Wilson Transfer Center, 7:55 PM)', async () => {
      use(true, [...trips.filter(t => t[0] === 1), [0, -1, 1, [2, 485, 485, 0, 505, 505], 5]], 'DHMC West', {}, { at: 'E', blank: true });
      const a = await ask({ period: 'AM peak' });
      expect(a.routes.find(r => r.route === 'P')).toBeUndefined();
      expect(a.notLeaving).toMatch(/\bP\b.*leave from these stops/);
    });
    it('still gives them at such an agency where this stop has no mark', async () => {
      two(true, 'F');
      expect((await pink()).schedule).toMatch(/^2 trips from 8[^A-Za-z]+9\s?AM, at DHMC East$/);
    });
  });
  it('with no hours asked, reads the whole day', async () => {
    use();
    const a = await ask();
    expect(a.routes.map(r => [r.route, r.stops])).toEqual([['P', ['DHMC East']], ['Q', ['DHMC West']]]);
    expect(a.notLeaving).toBeUndefined();
  });
  it('a timetable that doesn\'t load changes nothing', async () => {
    use(false);
    const a = await ask({ period: 'AM peak' });
    expect(a.routes.map(r => r.route)).toEqual(['P', 'Q']);
    expect(a.notLeaving).toBeUndefined();
    expect(a.routes[0].schedule).not.toContain(', at ');
  });
});
