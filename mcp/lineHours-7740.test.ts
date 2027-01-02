/**
 * CIV-7740: the lists by hours of service give a route's first and last trips as its own answer does, both are ones people can board,
 * and one that runs only part of the route says so. Made-up trips in the shapes of the item's examples.
 */
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import { partRouteTrips } from '../shared/partRouteTrips';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths } from '../shared/mcpSplitStore';
import type { RouteSummary } from '../shared/mcpStore';
import * as data from './atlasData';
import { lineHours } from './lineHours';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { withBoardableTrips } from './atlasData/boardableSpan';
import { serviceClock } from './atlasData/serviceSpan';
import { agencyFiles } from './splitBuild';
import { routeServiceSpan } from './routeSpanTools';
import { handlers } from './tools';
import { boardableTrips, type BoardableTrip } from './tripData';

const trip = (start: number, more: Partial<BoardableTrip> = {}): BoardableTrip => ({ dir: 0, start, end: start + 1, stops: 20, part: false, whole: !more.part, ...more });
const runs = (list: readonly BoardableTrip[], ride = 25): Array<[number, number]> => list.map(t => [t.start, t.start + ride]);
const span = (first: number, last: number) => ({ first: serviceClock(first), last: serviceClock(last), breaks: [] });

describe('a line\'s first and last are trips people can board', () => {
  it('a last that is only an arrival is the last trip\'s start (TTC 507 on weekends: 10:05 PM, not 10:20)', () => {
    const list = [trip(300), trip(1315), trip(1325)];
    expect(withBoardableTrips(span(300, 1340), list, runs(list)).last).toBe('10:05 PM');
  });
  it('and so is one that takes no riders (Windsor 1C on Saturday: 7:24 PM, not 8:36)', () => {
    const list = [trip(360), trip(1164)];
    expect(withBoardableTrips(span(360, 1236), list, [...runs(list), [1236, 1241]]).last).toBe('7:24 PM');
  });
  it('a first before anyone can board is the first trip they can (NYC Q5: its 12:20 AM bus takes no riders until 12:22; made-up times)', () => {
    const list = [trip(205), trip(400), trip(1200)];
    expect(withBoardableTrips(span(20, 1200), list, [...runs(list), [20, 50]]).first).toBe('3:25 AM');
  });
  it('a time no trip is running at is another weekday\'s bus and stays (Kenosha\'s school trips: 4:02 PM)', () => {
    const list = [trip(477), trip(902)];
    expect(withBoardableTrips(span(477, 962), list, runs(list)).last).toBe('4:02 PM');
    expect(withBoardableTrips(span(400, 902), list, runs(list)).first).toBe('6:40 AM');
  });
  it('a last that is the next morning\'s bus is this evening\'s last (CTA 169 on weekdays: 9:50 PM, not 3:40 AM; CIV-7752)', () => {
    const list = [trip(154), trip(220), trip(507), trip(1310)];
    expect(withBoardableTrips(span(507, 220 + 1440), list, runs(list)).last).toBe('9:50 PM');
  });
  it('nor is a weekday\'s last Saturday\'s morning bus (Pace 392: 3:50 AM), but Friday\'s later last bus stays', () => {
    const list = [trip(500), trip(1370)];
    expect(withBoardableTrips(span(500, 230 + 1440), list, runs(list), list, [trip(230)]).last).toBe('10:50 PM');
    expect(withBoardableTrips(span(500, 20 + 1440), list, runs(list), list, [trip(20)]).last).toBe('12:20 AM (after midnight)');
  });
  it('a last after midnight is that night\'s, from the next day\'s file (CTA 12 on Saturday: 1:18 AM, not Friday night\'s 1:22; CTA 71 on Sunday: 1:05, not 12:36)', () => {
    const list = [trip(82), trip(226), trip(700), trip(1434)], next = [trip(8), trip(78), trip(228), trip(700)];
    expect(withBoardableTrips(span(226, 82 + 1440), list, runs(list), next).last).toBe('1:18 AM (after midnight)');
    expect(withBoardableTrips(span(226, 36 + 1440), list, runs(list), next).last).toBe('1:18 AM (after midnight)');
    expect(withBoardableTrips(span(226, 82 + 1440), list, runs(list), [trip(400), trip(700)]).last).toBe('11:54 PM');
  });
  it('and that night\'s bus is no first of the next day, one direction at a time (NJ Transit 139 on Sunday: 3:39 AM, not 2:07)', () => {
    const list = [trip(127), trip(219), trip(1200), trip(240, { dir: 1 }), trip(300, { dir: 1 }), trip(1590, { dir: 1 })];
    const before = new Map([[0, [400, 1481]], [1, [400, 1590]]]);
    expect(withBoardableTrips(span(127, 1590), list, runs(list), [trip(400), trip(400, { dir: 1 })], [], before).first).toBe('3:39 AM');
  });
  it('a route whose buses run through to the morning keeps its first (NJ Transit 501 on Saturday: 4:30 AM, not 8:21; made-up times)', () => {
    const list = [trip(200), trip(270), trip(325), trip(390), trip(501), trip(1430)];
    expect(withBoardableTrips(span(270, 1430), list, runs(list), [trip(400)], [], new Map([[0, [400, 1435, 1560]]])).first).toBe('4:30 AM');
  });
  it('one the timetable has no bus for stays (a bus that runs only on Mondays), and so does one before 2 AM, however long the wait before it (LIRR Montauk\'s 12:40 AM, 107 minutes after the 10:53 PM; made-up times)', () => {
    const list = [trip(300), trip(1434)];
    expect(withBoardableTrips(span(300, 50 + 1440), list, runs(list), [trip(8), trip(400)]).last).toBe('12:50 AM (after midnight)');
    const late = [trip(40), trip(250), trip(1373)];
    expect(withBoardableTrips(span(250, 40 + 1440), late, runs(late), late, [], new Map([[0, [40, 250, 1373]]]))).toMatchObject({ first: '4:10 AM', last: '12:40 AM (after midnight)' });
  });
  it('a gap in the middle of the day is no night before: the first bus stays (GO 31 at 4 AM, TransLink N19 on Saturday at 4:34)', () => {
    const early = [trip(240), trip(245), trip(655), trip(1600)];
    expect(withBoardableTrips(span(240, 1600), early, runs(early))).toEqual(span(240, 1600));
    const night = [trip(274), trip(284), trip(680), trip(1443), trip(1660)];
    expect(withBoardableTrips(span(274, 1660), night, runs(night))).toEqual(span(274, 1660));
  });
  it('nor is a first bus just after midnight the night before\'s where the next leaves after noon', () => {
    const list = [trip(20), trip(1000), trip(1420)];
    expect(withBoardableTrips(span(30, 1420), list, runs(list))).toEqual(span(30, 1420));
  });
  it('the night before\'s last buses are never the first, and are the last where an arrival was (12:40 AM)', () => {
    const list = [trip(10), trip(40), trip(300), trip(1400)];
    const read = [...runs(list)] as Array<[number, number]>;
    expect(withBoardableTrips(span(298, 60 + 1440), [...list], [...read, [298, 330]])).toMatchObject({ first: '5 AM', last: '12:40 AM (after midnight)' });
    expect(withBoardableTrips(span(301, 1400), list, read).first).toBe('5 AM');
    expect(withBoardableTrips(span(302, 1400), list, runs(list, 1)).first).toBe('5:02 AM');
  });
  it('a time in seconds is read as the minute it is given as (TTC Line 1 on Sunday: 7:50:30 is 7:51)', () => {
    const list = [trip(465.3), trip(470.5), trip(1300.5)];
    expect(withBoardableTrips(span(465.3, 1300.5), list, runs(list))).toEqual(span(465.3, 1300.5));
  });
  it('a time a bus leaves a stop further along is taken back to when a trip starts (REM A1 on Saturday: 1:26 AM, not 1:44; Edmonton 009)', () => {
    const list = [trip(300, { end: 340 }), trip(1200, { end: 1250 }), trip(1230)];
    expect(withBoardableTrips(span(300, 1230), list, runs(list))).toEqual(span(300, 1230));
    // Two are on their way then: the last to set off is the last, whichever of them the time was read from.
    expect(withBoardableTrips(span(312, 1246), list, runs(list))).toEqual(span(300, 1230));
  });
  it('and on to the night\'s last trip, written after midnight, where a time only passes a stop (CTA 8A on weekdays: 12:20 AM, not 12:15 or 11:59 PM)', () => {
    const list = [trip(20, { end: 52 }), trip(326, { end: 353 }), trip(1420, { end: 1455 }), trip(1439, { end: 1471 })];
    expect(withBoardableTrips(span(326, 1455), list, runs(list, 32)).last).toBe('12:20 AM (after midnight)');
    // The first morning trip is the next day's, not this night's.
    const early = [trip(300, { end: 330 }), trip(1380, { end: 1450 })];
    expect(withBoardableTrips(span(300, 1445), early, runs(early, 70)).last).toBe('11 PM');
  });
  it('on Saturday night too, from the next day\'s timetable, never Friday night\'s bus', () => {
    const list = [trip(80), trip(300), trip(1437)], next = [trip(86, { end: 110 }), trip(330)];
    expect(withBoardableTrips(span(300, 104 + 1440), list, runs(list), next).last).toBe('1:26 AM (after midnight)');
    const real = [trip(231), trip(235)];
    expect(withBoardableTrips(span(300, 235 + 1440), list, runs(list), real).last).toBe('11:57 PM');
  });
});

describe('a first or last that runs only part of the route says so', () => {
  const list = [trip(310, { stops: 10, part: true }), trip(345), trip(1200), trip(1230, { stops: 8, part: true })];
  it('with its stops and the nearest bus that runs all of it (DRT 224: 5:10 AM, 10 stops)', () => {
    expect(withBoardableTrips(span(310, 1230), list, runs(list))).toMatchObject({ firstIsShort: MCP_ANSWER_NOTES.firstIsShort(10, '5:45 AM'), lastIsShort: MCP_ANSWER_NOTES.lastIsShort(8, '8 PM') });
  });
  it('never naming a short branch as the bus that runs the whole route (Kingston 6: 3 stops at 9:11 PM)', () => {
    const branch = [...list, trip(320, { stops: 3, whole: false }), trip(1220, { stops: 3, whole: false })];
    expect(withBoardableTrips(span(310, 1230), branch, runs(branch))).toMatchObject({ firstIsShort: MCP_ANSWER_NOTES.firstIsShort(10, '5:45 AM'), lastIsShort: MCP_ANSWER_NOTES.lastIsShort(8, '8 PM') });
    const none = branch.filter(t => !t.whole);
    expect(withBoardableTrips(span(310, 1230), none, runs(none))).toEqual(span(310, 1230));
  });
  it('not where a full bus leaves at that minute too', () => {
    const both = [...list, trip(310), trip(1230)];
    const said = withBoardableTrips(span(310, 1230), both, runs(both));
    expect(said).not.toHaveProperty('firstIsShort');
    expect(said).not.toHaveProperty('lastIsShort');
  });
  it('nor keeps the other direction\'s sentence where a full bus is the first (London 10 on weekends: 6:34 AM)', () => {
    const own = [trip(394), trip(403, { stops: 20, part: true }), trip(408), trip(1200)];
    expect(withBoardableTrips({ ...span(394, 1200), firstIsShort: MCP_ANSWER_NOTES.firstIsShort(20, '6:48 AM') }, own, runs(own))).toEqual(span(394, 1200));
  });
  it('names the nearest full bus of the night, also one the file writes as 1:03 AM (the M101)', () => {
    const night = [trip(63), trip(310), trip(345), trip(1200), trip(1485), trip(1549, { stops: 8, part: true })];
    // Sunday night's early hours are the weekday file's, which has no such bus (NJ Transit 505: not 3:24 AM).
    expect(withBoardableTrips(span(63, 1549), night, runs(night), [trip(330)])).toMatchObject({ lastIsShort: MCP_ANSWER_NOTES.lastIsShort(8, serviceClock(1485)) });
    expect(withBoardableTrips(span(63, 1549), night, runs(night))).toMatchObject({ lastIsShort: MCP_ANSWER_NOTES.lastIsShort(8, serviceClock(1503)) });
  });
  it('and a listed shorter trip that isn\'t before the first is left off', () => {
    const listed = { ...span(345, 1200), shorterTripsFirst: [{ leaves: '5:10 AM', stops: 10 }, { leaves: '6 AM', stops: 10 }] };
    expect(withBoardableTrips(listed, list, runs(list)).shorterTripsFirst).toEqual([{ leaves: '5:10 AM', stops: 10 }]);
  });
  it('a short bus of the night before is none of them (LIRR Montauk on weekdays: 12:40 AM, before a first of 4:10; CIV-7752)', () => {
    const list = [trip(40, { part: true }), trip(250), trip(1300), trip(1373)], listed = { ...span(250, 1373), shorterTripsFirst: [{ leaves: '12:40 AM', stops: 10 }] };
    expect(withBoardableTrips(listed, list, runs(list), list, [], new Map([[0, [1300, 1373]]])).shorterTripsFirst).toBeUndefined();
  });
});

describe('a route with no directions listed never leaves out an earlier bus (CIV-7014)', () => {
  const noDirections = (given: ReturnType<typeof span>, list: readonly BoardableTrip[], before: ReadonlyMap<number, readonly number[]> | null = null) => withBoardableTrips(given, list, runs(list), list, [], before, true);
  it('a full-length one is the first (Yakima 3 on Saturday: 8:45 AM, not 2:15 PM)', () => {
    const list = [525, 595, 665, 735, 805, 855, 925].map(t => trip(t, { stops: 90 }));
    expect(noDirections(span(855, 925), list)).toEqual(span(525, 925));
    // Where its directions are listed, they name it.
    expect(withBoardableTrips(span(855, 925), list, runs(list))).toEqual(span(855, 925));
  });
  it('a short one is named before the first (Kingston 31: 5:55 AM, 32 stops)', () => {
    const list = [trip(355, { stops: 32, part: true }), trip(390, { stops: 44 }), trip(1200, { stops: 44 })];
    expect(noDirections(span(390, 1200), list)).toEqual({ ...span(390, 1200), shorterTripsFirst: [{ leaves: '5:55 AM', stops: 32 }] });
    // One already named isn't named twice, and its first stays.
    const listed = { ...span(390, 1200), shorterTripsFirst: [{ leaves: '5:55 AM', stops: 32 }] };
    expect(noDirections(listed, list)).toEqual(listed);
  });
  it('the earliest is the first where every early bus is short (West Kootenay 31 on Saturday: 8:57 AM, not 9:49)', () => {
    const list = [trip(537, { stops: 14, part: true }), trip(589, { stops: 14, part: true }), trip(700, { stops: 29 })];
    expect(noDirections(span(589, 700), list)).toEqual({ ...span(537, 700), firstIsShort: MCP_ANSWER_NOTES.firstIsShort(14, '11:40 AM') });
    // Blacksburg CRC on weekdays: 6:32 AM, 6 stops, not 6:40.
    const crc = [trip(392, { stops: 6, part: true }), trip(400, { stops: 6, part: true }), trip(420, { stops: 20 }), trip(1200, { stops: 20 })];
    expect(noDirections(span(400, 1200), crc)).toEqual({ ...span(392, 1200), firstIsShort: MCP_ANSWER_NOTES.firstIsShort(6, '7 AM') });
  });
  it('a short branch\'s bus is named, never made the first without a word (Cornwall 8 on weekdays: 6:11 AM, 28 stops, before 6:45)', () => {
    const list = [trip(371, { stops: 28, whole: false }), trip(405, { stops: 44, whole: false }), trip(1100, { stops: 72 })];
    expect(noDirections(span(405, 1100), list)).toEqual({ ...span(405, 1100), shorterTripsFirst: [{ leaves: '6:11 AM', stops: 28 }] });
  });
  it('a trip the timetable lists twice is named once (Dutchess B MS: 5:15 AM)', () => {
    const list = [trip(315, { stops: 2, part: true }), trip(315, { stops: 2, part: true }), trip(330, { stops: 44 }), trip(1200, { stops: 44 })];
    expect(noDirections(span(330, 1200), list)).toEqual({ ...span(330, 1200), shorterTripsFirst: [{ leaves: '5:15 AM', stops: 2 }] });
  });
  it('a first from another weekday stays (CCTA 349: 3 PM, and 2 PM on the Wednesday the timetable reads)', () => {
    expect(noDirections(span(900, 900), [trip(840, { stops: 3 })])).toMatchObject({ first: '3 PM' });
  });
  it('a bus of the night before is never the first, or named before it', () => {
    const list = [trip(12), trip(40, { stops: 9, part: true }), trip(360), trip(1300), trip(1410)];
    expect(noDirections(span(360, 1410), list, new Map([[0, [360, 1300, 1410, 1452, 1480]]]))).toMatchObject({ first: '6 AM' });
    expect(noDirections(span(360, 1410), list, new Map([[0, [360, 1300, 1410, 1452, 1480]]]))).not.toHaveProperty('shorterTripsFirst');
    expect(noDirections(span(360, 1410), list).first).toBe('6 AM');
  });
  it('nor where the day starts after noon (Clemson TL-24 on Saturday: 5 PM, not 12 AM)', () => {
    const list = [trip(0), trip(30, { stops: 9, part: true }), trip(1020), trip(1200), trip(1410)];
    expect(noDirections(span(1020, 1410), list)).toEqual(span(1020, 1410));
  });
});

const places = ['A', 'B', 'C', 'D', 'E', 'X'];
const run = (path: string, start: number): Array<[string, number]> => [...path].map((p, i) => [p, start + i * 10]);
const timetable = (trips: Array<{ dir: number; visits: Array<[string, number]>; route?: number; days?: number }>, noPickup: number[] = []): Timetable => ({
  v: 1, referenceDate: '2026-12-01', days: { Weekday: '2026-12-01', Saturday: null, Sunday: '2026-12-06' }, places, routes: [['10', 'R'], ['11', 'R']], headsigns: [], noPickup,
  trips: trips.map(t => [t.route ?? 0, -1, t.days ?? 1, t.visits.flatMap(([p, m]) => [places.indexOf(p), m, m])]), tripDirections: trips.map(t => t.dir),
}) as Timetable;

describe('the short-trip test', () => {
  const of = (extra: string) => partRouteTrips(splitTimetable(timetable([{ dir: 0, visits: run('ABCDE', 400) }, { dir: 0, visits: run('ABCDE', 460) }, { dir: 0, visits: run(extra, 380) }])).index, ['10'], 'Weekday');
  it('is a short turn of its direction\'s longest trip, never a branch or one nearly as long', () => {
    expect([...of('BCD')!.part]).toEqual([2]);
    expect(of('BCX')!.part.size).toBe(0);
    expect(of('ABCD')!.part.size).toBe(0);
    // A short branch is no whole trip either.
    expect([...of('BCX')!.whole]).toEqual([0, 1]);
    expect([...of('ABCD')!.whole]).toEqual([0, 1, 2]);
  });
});

describe('the lists and the route\'s own answer', () => {
  // Out and back all day; the first two buses back start partway, before any other, and the last trip out takes no riders.
  const trips = [...[420, 480, 1100].map(s => ({ dir: 0, visits: run('ABCDE', s) })), { dir: 1, visits: run('CBA', 390) }, { dir: 1, visits: run('CBA', 400) }, ...[430, 490, 1110].map(s => ({ dir: 1, visits: run('EDCBA', s) })), { dir: 0, visits: run('AB', 1200) }];
  const use = (t: Timetable, day = 'Weekday', last = 1110) => {
    const { index, shards } = splitTimetable(t);
    const row = (directionId: number, first: number, last: number, stopOrder: string[]) => ({ geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { routeId: '10', routeShortName: 'R', routeLongName: 'Main', routeType: 3, day, directionId, headway: 60, headsign: `Way ${directionId}`, headwayByPeriod: { midday: 60 }, stopOrder, tripStartFirst: first, tripStartLast: last, fullTripFirst: first, fullTripLast: last, departuresByHour: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 7, 1])) } });
    data.useStore({
      ...memoryStore({ catalog: [{ slug: 'x', name: 'X Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { x: { shortName: '', parentAgency: null, timezone: 'America/Toronto' } } as never, files: { x: [row(0, 420, 1200, [...'ABCDE']), row(1, 430, last, [...'EDCBA'])] } as never, index: [], stopped: {} }),
      timetableIndex: async () => index, timetableShard: async (_: string, n: number) => shards[n].places,
      stops: async () => places.map(id => ({ id, name: `Stop ${id}`, lon: 0, lat: 0, routeIds: ['10'] })) as never,
    });
  };
  const noRiders = [8, 0, 8, 1];
  it('give one first and one last, and the list says which are short', async () => {
    use(timetable(trips, noRiders));
    const own = await handlers.route_frequency({ agency: 'X Transit', route: 'R', day: 'Weekday' }) as { service: { first: string; last: string; firstIsShort?: string } };
    const [made] = (new Map(await agencyFiles((await data.availableAgencies())[0] as never)).get(splitPaths.summary('x', 'Weekday')) as RouteSummary[]);
    expect(own.service).toMatchObject({ first: '6:30 AM', last: '6:30 PM' });
    expect(made.hours).toMatchObject({ first: own.service.first, last: own.service.last, firstIsShort: MCP_ANSWER_NOTES.firstIsShort(3, '7 AM') });
    expect(own.service.firstIsShort).toBe(made.hours!.firstIsShort);
  });
  it('the line\'s last is when its last trip starts, and the answer says a direction timed further along is that (REM A1)', async () => {
    // Most trips out start at A; the last out starts there too, but the only trips back start at C, so its last is timed at C.
    use(timetable(trips, noRiders));
    const plain = await handlers.route_frequency({ agency: 'X Transit', route: 'R', day: 'Weekday' }) as { directionSpansNote: string };
    expect(plain.directionSpansNote).toBe(MCP_ANSWER_NOTES.directionSpans);
    const back = [...[430, 490, 700].map(s => ({ dir: 1, visits: run('CBA', s) })), { dir: 1, visits: run('EDCBA', 1110) }];
    use(timetable([...[420, 480, 1100].map(s => ({ dir: 0, visits: run('ABCDE', s) })), ...back]));
    const own = await handlers.route_frequency({ agency: 'X Transit', route: 'R', day: 'Weekday' }) as { service: { last: string }; directionSpans: Array<{ direction: string; last: string }>; directionSpansNote: string };
    expect(own.directionSpans.map(d => d.last)).toContain('6:50 PM');
    expect(own.service.last).toBe('6:30 PM');
    expect(own.directionSpansNote).toBe(MCP_ANSWER_NOTES.directionSpans + MCP_ANSWER_NOTES.directionLastLater([own.directionSpans.find(d => d.last === '6:50 PM')!.direction]));
    const [made] = (new Map(await agencyFiles((await data.availableAgencies())[0] as never)).get(splitPaths.summary('x', 'Weekday')) as RouteSummary[]);
    expect(made.hours!.last).toBe('6:30 PM');
  });
  it('on Sunday night, names no full bus from Sunday\'s own early morning (NJ Transit 505)', async () => {
    const sunday = (dir: number, path: string, start: number) => ({ dir, visits: run(path, start), days: 4 });
    const own = [sunday(0, 'ABCDE', 40), ...[420, 480, 1100].map(s => sunday(0, 'ABCDE', s)), ...[430, 490, 1110].map(s => sunday(1, 'EDCBA', s)), sunday(1, 'CBA', 1500)];
    const last = async (more: typeof own) => {
      use(timetable([...own, ...more]), 'Sunday', 1500);
      const [a] = await data.availableAgencies(), [r] = await data.routesOn(a as never, 'Sunday');
      const z = await lineHours({ slug: 'x' }, r, data.summarize(r, 'x'), 'Sunday', { nameOf: id => id }); return (z.span as { lastIsShort?: string } | null)?.lastIsShort;
    };
    expect(await last([])).toBe(MCP_ANSWER_NOTES.lastIsShort(3, '6:30 PM'));
    expect(await last([{ ...sunday(0, 'ABCDE', 30), days: 1 }])).toBe(MCP_ANSWER_NOTES.lastIsShort(3, '12:30 AM (after midnight)'));
  });
  it('on Saturday night, reads Sunday\'s early morning, not the weekday\'s', async () => {
    const day = (days: number, dir: number, path: string, start: number) => ({ dir, visits: run(path, start), days });
    use(timetable([...[420, 480, 1100].map(s => day(2, 0, 'ABCDE', s)), ...[430, 490, 1110].map(s => day(2, 1, 'EDCBA', s)), day(2, 1, 'CBA', 1500), day(4, 0, 'ABCDE', 30), day(1, 0, 'ABCDE', 45)]), 'Saturday', 1500);
    const [a] = await data.availableAgencies(), [r] = await data.routesOn(a as never, 'Saturday');
    const z = await lineHours({ slug: 'x' }, r, data.summarize(r, 'x'), 'Saturday', { nameOf: id => id });
    expect(z.span).toMatchObject({ lastIsShort: MCP_ANSWER_NOTES.lastIsShort(3, '12:30 AM (after midnight)') });
  });
  it('a direction\'s last timed further along isn\'t the line\'s where the trips\' starts can\'t be read', async () => {
    const back = [...[430, 490, 700].map(s => ({ dir: 1, visits: run('CBA', s) })), { dir: 1, visits: run('EDCBA', 1110) }];
    use(timetable([...[420, 480, 1100].map(s => ({ dir: 0, visits: run('ABCDE', s) })), ...back, { dir: 0, visits: run('ABCDE', 900), route: 1 }]));
    const [a] = await data.availableAgencies(), [r] = await data.routesOn(a as never, 'Weekday');
    const z = await lineHours({ slug: 'x' }, r, data.summarize(r, 'x'), 'Weekday', { nameOf: id => id });
    expect(z.oneStopSpans.map(s => s.last)).toContain('6:50 PM');
    expect(z.span!.last).toBe('6:30 PM');
  });
  it('a list reads the saved hours, and without them the old way (files made before)', async () => {
    use(timetable(trips, noRiders));
    const [made] = (new Map(await agencyFiles((await data.availableAgencies())[0] as never)).get(splitPaths.summary('x', 'Weekday')) as RouteSummary[]);
    const { hours, ...old } = made;
    expect(await routeServiceSpan('x', { ...made, hours: { ...hours!, first: '3:33 AM' } }, 'Weekday')).toMatchObject({ first: '3:33 AM', last: '6:30 PM', breaks: made.span!.breaks });
    expect((await routeServiceSpan('x', old, 'Weekday'))?.last).toBe('8 PM');
  });
  it('reads nothing where the file puts some of the day\'s trips under another ID of the route (Champaign 120)', async () => {
    use(timetable([...trips, { dir: 0, visits: run('ABCDE', 1300), route: 1 }], noRiders));
    expect(await boardableTrips('x', ['10'], 'Weekday')).toBeNull();
    use(timetable(trips, noRiders));
    expect((await boardableTrips('x', ['10'], 'Weekday'))!.boardable).toHaveLength(8);
    // A short branch is neither a part of the route nor a bus that runs all of it (Kingston 6's 3 stops).
    use(timetable([...trips, { dir: 0, visits: run('BX', 1150) }], noRiders));
    expect((await boardableTrips('x', ['10'], 'Weekday'))!.boardable.find(t => t.start === 1150)).toMatchObject({ part: false, whole: false });
  });
});
