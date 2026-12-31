/**
 * CIV-7471 (Strategy, 2026-12-25 to 27): route_standards reads a clock span's first and last waits each way, on trips over the whole
 * route. A rare long trip doesn't decide what the whole route is, and where 1 in 10 to 1 in 4 go further, a far end that misses makes
 * the route pass on its main part only. Each case is cut down from the named route's timetable.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, wholeRouteTrips, routeDayTrips, withPlaces, type Timetable, type TimetableIndex } from '../shared/timetable';
import { directionWaits } from './atlasData/standardEdges';
import { MCP_ANSWER_NOTES } from './answerNotes';

const DAYTIME = { start: 420, end: 1140 };
const every = (step: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
type Trip = [dir: number, stops: number[], start: number];
const run = (from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + (to > from ? i : -i));
const timetable = (trips: Trip[], route = 'r'): Timetable => ({
  v: 1, referenceDate: '2026-12-09', days: { Weekday: '2026-12-09', Saturday: null, Sunday: null },
  places: Array.from({ length: 200 }, (_, i) => `p${i}`), routes: [[route, '9']], headsigns: ['a', 'b'],
  trips: trips.map(([dir, stops, start]) => [0, dir, 1, stops.flatMap((p, k) => [p, start + k, start + k])]), tripDirections: trips.map(([dir]) => dir),
});
const read = (trips: Trip[], span = DAYTIME, minutes = 15) => directionWaits(routeDayTrips(splitTimetable(timetable(trips)).index, ['r'], 'Weekday')!, span, minutes);

describe('a miss with both ways read together stays a miss (M102)', () => {
  // One way's last bus leaves 20 min before 7 PM and the other's 18 min: both inside the allowance for every 15.
  const trips = [...every(10, 300, 1120).map((t): Trip => [0, run(0, 40), t]), ...every(10, 302, 1122).map((t): Trip => [1, run(40, 0), t])].concat([[0, run(0, 40), 1145], [1, run(40, 0), 1145]]);
  const day = routeDayTrips(splitTimetable(timetable(trips)).index, ['r'], 'Weekday')!;
  const misses = (together?: ('open' | 'close')[]) => directionWaits(day, DAYTIME, 15, together).flatMap(w => w.misses.map(m => [w.dir, m.side, m.wait]));
  it('is carried by the way that waits longest, and only on the side that missed', () => {
    expect(misses()).toEqual([]);
    expect(misses(['close'])).toEqual([[0, 'close', 20]]);
  });
});
const back = every(10, 300, 1500).map((t): Trip => [1, run(40, 0), t]);

describe('which trips run the whole route', () => {
  const lengths = (trips: Trip[]) => { const { whole, longer } = wholeRouteTrips(routeDayTrips(splitTimetable(timetable(trips)).index, ['r'], 'Weekday')!); return [whole.length, longer?.length ?? null]; };
  it('leaves out rare long trips with no note (MBTA 32: 2 of 94)', () => {
    expect(lengths([...every(10, 300, 1210).map((t): Trip => [0, run(0, 24), t]), [0, run(0, 40), 800], [0, run(0, 40), 820]])).toEqual([94, null]);
  });
  it('counts a trip with fewer stops between the same two ends (TransLink 412: 8 of 11), and not one that ends early', () => {
    const express = [0, 2, 4, 5, 6, 8, 9, 10];
    expect(lengths([...every(30, 300, 700).map((t): Trip => [0, run(0, 10), t]), [0, express.filter(p => p !== 5), 720], [0, run(0, 6), 740]])).toEqual([15, null]);
  });
  it('counts a branch, a trip with a stop of its own', () => {
    expect(lengths([...every(30, 300, 700).map((t): Trip => [0, run(0, 20), t]), [0, [0, 1, 2, 150], 720]])).toEqual([15, null]);
  });
  // CIV-7698: only a trip that uses the branch's other stop at an end is let in, and only one that makes about as many stops.
  it('never counts a trip that turns back early because an odd trip there has a stop of its own (SEPTA 22 at Willow Grove)', () => {
    const trips = [...every(30, 300, 700).map((t): Trip => [0, run(0, 40), t]), ...every(30, 310, 700).map((t): Trip => [0, run(0, 20), t]), [0, [0, 1, 2, 150, 19, 20], 705] as Trip];
    const { index } = splitTimetable(timetable(trips)), day = withPlaces(routeDayTrips(index, ['r'], 'Weekday')!, index.ends!, id => ({ name: id, lat: 43, lon: -79 }));
    expect([wholeRouteTrips(day).whole.length, wholeRouteTrips(day).branches.length]).toEqual([15, 1]);
  });
  it('never counts a trip that sets off partway round a loop, from another stop of the last one\'s name (Edmonton 722)', () => {
    const trips = [...every(30, 300, 700).map((t): Trip => [0, [...run(0, 32), 60], t]), [0, [...run(12, 32), 60], 280] as Trip];
    const { index } = splitTimetable(timetable(trips)), day = withPlaces(routeDayTrips(index, ['r'], 'Weekday')!, index.ends!, id => ({ name: id === 'p0' || id === 'p12' ? 'Casselman Link' : id, lat: 43, lon: -79 }));
    expect(new Set(day.map(x => x.between)).size).toBe(1);
    expect(wholeRouteTrips(day).whole.length).toBe(14);
  });
  it('never counts a trip that turns back early between a branch\'s two ends, however many trips the branch has (Champaign 50, Saturday 11:24 PM)', () => {
    const branch = [0, 1, 2, 150, 151, ...run(5, 24)], early = run(0, 24), main = every(30, 300, 700).map((t): Trip => [0, run(0, 40), t]);
    const { index } = splitTimetable(timetable([...main, ...every(30, 310, 460).map((t): Trip => [0, branch, t]), [0, early, 705] as Trip]));
    expect(wholeRouteTrips(withPlaces(routeDayTrips(index, ['r'], 'Weekday')!, index.ends!, id => ({ name: id, lat: 43, lon: -79 }))).branches.length).toBe(6);
  });
  it('counts a trip to a branch\'s other stop only where most trips there are the branch (Bee-Line 6 has 2 of 10)', () => {
    const branch = [...run(0, 19), 150], other = run(0, 20), main = every(30, 300, 700).map((t): Trip => [0, run(0, 40), t]);
    const read = (branches: number, others: number) => {
      const { index } = splitTimetable(timetable([...main, ...every(30, 310, 310 + 30 * (branches - 1)).map((t): Trip => [0, branch, t]), ...every(30, 320, 320 + 30 * (others - 1)).map((t): Trip => [0, other, t])]));
      return wholeRouteTrips(withPlaces(routeDayTrips(index, ['r'], 'Weekday')!, index.ends!, id => ({ name: id === 'p20' || id === 'p150' ? 'Transit Center' : id, lat: 43, lon: -79 }))).branches.length;
    };
    expect([read(6, 1), read(2, 8), read(3, 3)]).toEqual([7, 2, 3]);
  });
  it('takes the longer trips as the whole route once 1 in 4 run them (TTC 112)', () => {
    expect(lengths([...every(10, 300, 590).map((t): Trip => [0, run(0, 35), t]), ...every(10, 600, 690).map((t): Trip => [0, run(0, 63), t])])).toEqual([10, null]);
  });
});

describe('each direction alone', () => {
  it('misses where one way starts late, though the other way runs (Expo Line: 7:44 AM from Waterfront)', () => {
    const [east] = read([...back, ...every(10, 464, 1500).map((t): Trip => [0, run(0, 40), t]), [0, run(20, 40), 435]]);
    expect(east.misses).toMatchObject([{ side: 'open', wait: 44, trip: { start: 464 } }]);
    expect(east.misses[0].others.map(x => x.start)).toEqual([435]);
    // Without the late start nothing misses, so the test can fail.
    expect(read([...back, ...every(10, 300, 1500).map((t): Trip => [0, run(0, 40), t])]).every(w => !w.misses.length && !w.mainPart.length && !w.noWhole)).toBe(true);
  });
  it('misses where one way ends early', () => {
    expect(read([...back, ...every(10, 300, 1090).map((t): Trip => [0, run(0, 40), t])])[0].misses).toMatchObject([{ side: 'close', wait: 50, trip: { start: 1090 } }]);
  });
  it('misses where a way has trips in the hours but none over the whole route (SFMTA 5)', () => {
    const [out] = read([...back, ...every(30, 300, 400).map((t): Trip => [0, run(0, 40), t]), ...every(30, 1150, 1400).map((t): Trip => [0, run(0, 40), t]), ...every(20, 420, 1130).map((t): Trip => [0, run(0, 15), t])]);
    expect(out).toMatchObject({ noWhole: true, misses: [] });
  });
  it('leaves a way with no trip at all in the hours as it was (Kingston 2)', () => {
    expect(read([...back, [0, run(0, 40), 335]]).map(w => w.dir)).toEqual([1]);
  });
  it('passes on the main part only where the far end loses its trips early (TransLink 9), and plainly under 1 in 10', () => {
    const main = every(10, 300, 1500).map((t): Trip => [0, run(12, 40), t]), far = every(30, 330, 1080).map((t): Trip => [0, run(0, 40), t + 1]);
    const [w] = read([...back, ...main, ...far]);
    expect(w.misses).toEqual([]);
    expect(w.mainPart).toMatchObject([{ side: 'close', trip: { start: 1081 } }]);
    expect(read([...back, ...main, ...far.slice(0, 9)])[0].mainPart).toEqual([]);
  });
  it('passes on the main part only where most trips turn back at a stop of their own (TransLink 214, TTC 84)', () => {
    // 214: 33 trips of 14 stops end at a stop the 27-stop trips don't serve; the five long ones all leave by 8:37 AM.
    const short214 = every(25, 330, 1430).slice(0, 33).map((t): Trip => [0, [...run(0, 12), 90], t]), long214 = [345, 375, 405, 430, 517].map((t): Trip => [0, run(0, 26), t]);
    expect(read([...back, ...short214, ...long214], DAYTIME, 30)[0]).toMatchObject({ misses: [], mainPart: [{ side: 'close', trip: { start: 517 } }] });
    // 84: 107 of 153 trips run to branches of their own; the longest branch stops early.
    const branches = every(10, 300, 1500).map((t, i): Trip => [0, [...run(0, 20), i % 2 ? 80 : 90], t]), longest = every(40, 345, 1065).map((t): Trip => [0, run(0, 40), t]);
    expect(read([...back, ...branches, ...longest], DAYTIME, 30)[0]).toMatchObject({ misses: [], mainPart: [{ side: 'close', trip: { start: 1065 } }] });
  });
  it('passes on the main part only where no trip goes the whole way until 10:12 PM (TTC 60 eastbound: 14 of 125)', () => {
    const main = every(10, 300, 1500).map((t): Trip => [0, run(26, 56), t]), far = every(8, 1332, 1460).map((t): Trip => [0, run(0, 56), t]);
    expect(read([...back, ...main, ...far])[0]).toMatchObject({ misses: [], noWhole: false, mainPart: [], noLonger: expect.any(Number) });
    expect(read([...back, ...main, ...far], { start: 420, end: 1440 }, 30)[0]).toMatchObject({ misses: [], mainPart: [{ side: 'open', trip: { start: 1332 } }], noLonger: null });
  });
  it('passes plainly where shorter and longer trips run between the same two ends (King County 7: 83 of 35 stops, 31 of 55)', () => {
    const fewer = every(12, 300, 1430).map((t): Trip => [0, run(0, 54).filter(p => p % 2 === 0 || p > 46), t]), all = every(40, 330, 1080).map((t): Trip => [0, run(0, 54), t]);
    expect(read([...back, ...fewer, ...all], DAYTIME, 30)[0]).toMatchObject({ misses: [], mainPart: [], noLonger: null });
  });
  it("doesn't count a night trip that only makes more stops between the same ends against the day trains (New York's A)", () => {
    const day = every(10, 300, 1400).map((t): Trip => [0, run(0, 40).filter(p => p % 2 === 0), t]), night = every(20, 0, 280).map((t): Trip => [0, run(0, 40), t]);
    expect(read([...back, ...day, ...night])[0]).toMatchObject({ misses: [], mainPart: [], noLonger: null });
  });
  // AC Transit 40, weekday eastbound (CIV-7698): the branch's 11:35 and 11:55 PM buses end at another stop called Eastmont Transit Center, 58 m away.
  const LATE = { start: 420, end: 1440 };
  const ac40 = [...back, ...every(10, 300, 1390).map((t): Trip => [0, run(0, 40), t]), ...every(20, 300, 1395).map((t): Trip => [0, [...run(0, 20), 90], t])].filter(([d, s, t]) => d === 1 || t < 1200 || s.length < 40);
  const lastTwo: Trip[] = [[0, [...run(0, 3), ...run(8, 20), 91], 1415], [0, [...run(0, 3), ...run(8, 20), 91], 1435]], longer91: Trip = [0, [...run(0, 20), ...run(90, 96)], 600];
  const placed = (trips: Trip[], stopOf: (id: string) => { name: string; lat: number; lon: number } | undefined, minutes = 30) => {
    const { index } = splitTimetable(timetable(trips));
    return directionWaits(withPlaces(routeDayTrips(index, ['r'], 'Weekday')!, index.ends!, stopOf), LATE, minutes)[0].misses.map(m => [m.side, m.trip.start]);
  };
  const at = (names: Record<string, [string, number]>) => (id: string) => (names[id] ? { name: names[id][0], lat: 43 + names[id][1] / 111_195, lon: -79 } : { name: id, lat: 43, lon: -79 });
  it('counts a trip to another stop of the same name as going to the same place (AC Transit 40), but not one far off or by another name (Bx27)', () => {
    const trips = [...ac40, ...lastTwo, longer91];
    expect(placed(trips, at({ p90: ['Eastmont Transit Center', 0], p91: ['Eastmont Transit Center', 58] }))).toEqual([]);
    const missed = [['close', 1380]];
    expect(placed(trips, at({ p90: ['Eastmont Transit Center', 0], p91: ['Eastmont Transit Center', 400] }))).toEqual(missed);
    expect(placed(trips, at({ p90: ['Soundview Ferry', 0], p91: ['Cornell Av', 58] }))).toEqual(missed);
    expect(placed(trips, () => undefined)).toEqual(missed);
  });
  it('reads nothing from an index released before trips had their ends', () => {
    const { ends: _, tripEnds: __, ...old } = splitTimetable(timetable(back)).index;
    expect(routeDayTrips(old as TimetableIndex, ['r'], 'Weekday')).toBeNull();
  });
});

describe('the words', () => {
  const N = MCP_ANSWER_NOTES;
  it('name the direction, the stop and the shorter trips', () => {
    expect(N.standardDirectionMiss('Eastbound', 'open', 44, 'train', 'Waterfront', 464, { start: 420, end: 1440 }, null)).toBe('First wait, eastbound: 44 min from 7 AM to the first train over the whole route, which leaves Waterfront at 7:44 AM.');
    expect(N.standardDirectionMiss('Northbound', 'close', 30, 'bus', 'Virginia St & 6th Ave', 1110, DAYTIME, 1130)).toBe('Last wait, northbound: 30 min from the last bus over the whole route, which leaves Virginia St & 6th Ave at 6:30 PM, to 7 PM. Trips over only part of the route leave in between, the last at 6:50 PM.');
    expect(N.standardNoWholeTrip('Westbound', DAYTIME)).toBe('Westbound: no trip runs the whole route that way from 7 AM to 7 PM; shorter ones do.');
    expect(N.standardMainPart('Eastbound', 'close', ['UBC Exchange', 'Boundary'], 1092, 'start')).toBe("Eastbound: the last trip from UBC Exchange leaves at 6:12 PM; later trips don't start there.");
    // LA Metro 51, weekday 7-9 AM: the longest trips leave at 8:37 and then 9:02 AM.
    expect(N.standardMainPartInHours('Northbound', 'close', ['A', 'B'], 517, 542, { start: 420, end: 540 })).toBe('Northbound: the trip from A to B at 8:37 AM is the last before 9 AM; the next that goes that far leaves at 9:02 AM.');
    expect(N.standardMainPartInHours('Northbound', 'open', ['A', 'B'], 464, 380, DAYTIME)).toBe('Northbound: the trip from A to B at 7:44 AM is the first after 7 AM; the one before it left at 6:20 AM.');
    expect(N.standardDirectionMiss(null, 'close', 53, 'bus', 'A', 1087, DAYTIME, null, true)).toBe('Last wait: 53 min from the last bus over the whole route before 7 PM, which leaves A at 6:07 PM, to 7 PM.');
  });
});

describe('route_standards', () => {
  let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;
  let index: TimetableIndex;
  const rows = (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: { routeId: string } }> }).features.map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
  const split = (trips: Trip[]) => splitTimetable(timetable(trips, rows[0].properties.routeId)).index;
  beforeAll(async () => {
    const data = await import('./atlasData');
    const store = memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] }], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: rows as never } } as never);
    data.useStore({ ...store, timetableIndex: async () => index, stops: async () => Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, name: i === 90 || i === 91 ? 'Eastmont' : `Stop ${i}`, lat: 43 + (i === 91 ? 90.5 : i) / 1000, lon: -79 })) } as never);
    handlers = (await import('./tools')).handlers as never;
  });
  const ask = () => handlers.route_standards({ agency: 'FX', every: 15, from_time: '7 AM', to_time: '7 PM', limit: 50 });
  const counts = (r: any) => [r.tested, r.pass, r.passesOnMainPartOnly, r.fail];

  it('gives the three results apart, and a route on its main part only is never in passing', async () => {
    const whole = every(10, 300, 1500).map((t): Trip => [0, run(12, 40), t]);
    index = split([...back, ...whole]);
    const plain = await ask();
    expect(counts(plain)).toEqual([1, 1, 0, 0]);
    expect(plain.mainPartOnlyRoutes).toBeUndefined();
    index = split([...back, ...whole, ...every(30, 331, 1051).map((t): Trip => [0, run(0, 40), t])]);
    const main = await ask();
    expect(counts(main)).toEqual([1, 0, 1, 0]);
    expect(main.passing).toEqual([]);
    expect(main.failing).toEqual([]);
    expect(main.mainPartOnlyRoutes[0].mainPartOnly[0]).toMatch(/last trip from Stop 0 leaves at 5:31 PM; later trips don't start there\.$/);
    expect(main.totalsNote).toContain('0 pass, 1 pass on their main part only (not a pass) and 0 fail');
    // LA Metro 108, Sunday: the far end's trips leave at 6:07 and then 7:01 PM, so 6:07 is the last before 7 PM and not the day's.
    index = split([...back, ...whole, ...every(54, 331, 1000).map((t): Trip => [0, run(0, 40), t]), ...[1087, 1141, 1195].map((t): Trip => [0, run(0, 40), t])]);
    expect((await ask()).mainPartOnlyRoutes[0].mainPartOnly.at(-1)).toMatch(/trip from Stop 0 to Stop 40 at 6:07 PM is the last before 7 PM; the next that goes that far leaves at 7:01 PM\.$/);
    index = split([...back, ...every(10, 464, 1500).map((t): Trip => [0, run(0, 40), t])]);
    const miss = await ask();
    expect(counts(miss)).toEqual([1, 0, 0, 1]);
    expect(miss.failingRoutes[0].why).toHaveLength(1);
    expect(miss.failingRoutes[0].why[0]).toMatch(/^First wait.*: 44 min from 7 AM to the first bus over the whole route, which leaves Stop 0 at 7:44 AM\.$/);
  });
  it('misses where a bus after the hours goes to the branch\'s other stop, so the last one inside them isn\'t the day\'s last (CIV-7698)', async () => {
    const trips: Trip[] = [...back, ...every(10, 297, 1117).map((t): Trip => [0, run(0, 40), t]), ...every(20, 305, 1105).map((t): Trip => [0, [...run(0, 20), 90], t]), [0, [...run(0, 20), ...run(91, 97)], 600]];
    index = split(trips);
    expect(counts(await ask())).toEqual([1, 1, 0, 0]);
    for (const leaves of [1140, 1160]) {
      index = split([...trips, [0, [...run(0, 3), ...run(8, 20), 91], leaves]]);
      const r = await ask();
      expect(counts(r), `leaving at ${leaves}`).toEqual([1, 0, 0, 1]);
      expect(r.failingRoutes[0].why[0]).toMatch(/^Last wait.*: 23 min /);
    }
  });
  it('misses, and says why, where one way runs only shorter trips in the hours (SFMTA 5)', async () => {
    index = split([...back, ...[...every(10, 300, 410), ...every(10, 1150, 1500)].map((t): Trip => [0, run(0, 40), t]), ...every(10, 420, 1130).map((t): Trip => [0, run(0, 15), t])]);
    const r = await ask();
    expect(counts(r)).toEqual([1, 0, 0, 1]);
    expect(r.failingRoutes[0].why).toHaveLength(1);
    expect(r.failingRoutes[0].why[0]).toMatch(/no trip runs the whole route that way from 7 AM to 7 PM; shorter ones do\.$/i);
  });
  it('calls a branch a branch, and never calls a cut-short trip with more stops than it shorter (Baltimore light rail)', async () => {
    index = split([...back, ...every(10, 300, 1090).map((t): Trip => [0, run(0, 40), t]), ...every(30, 314, 1094).map((t): Trip => [0, run(50, 58), t]), ...every(10, 1100, 1400).map((t): Trip => [0, run(0, 20), t])]);
    const r = await ask();
    expect(counts(r)).toEqual([1, 0, 0, 1]);
    expect(r.failingRoutes[0].why[0]).toMatch(/46 min from the last bus over the whole route or a whole branch, which leaves Stop 50 at 6:14 PM, to 7 PM\. Trips over only part of the route leave in between, the last at 6:50 PM\.$/);
  });
  it('says so where the timetable gives no direction, and still reads both ways together', async () => {
    const { ends: _, tripEnds: __, ...old } = split(back.filter(t => t[2] > 470));
    index = old as TimetableIndex;
    const r = await ask();
    expect(r.bothWaysTogetherNote).toMatch(/^For 1 route, first and last waits were read with both directions together/);
    expect(r.failingRoutes[0].why[0]).toContain('either direction');
  });
});
