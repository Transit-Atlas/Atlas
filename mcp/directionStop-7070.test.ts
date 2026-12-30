/**
 * CIV-7070 (Atlas-Internal#2210): a direction's first and last are timed at one stop. Made-up trips in the shapes of the
 * item's examples, run through the timetable the release is split from.
 */
import { describe, expect, it } from 'vitest';
import { splitTimetable, type Timetable } from '../shared/timetable';
import * as data from './atlasData';
import type { DirectionSpan } from './atlasData/cardLines';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { serviceClock } from './atlasData/serviceSpan';
import { branchStartsReader, spansAtOneStop } from './tripData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { latestLastGiven, startsGiven } from './atlasData/directionStop';

const places = ['A', 'B', 'C', 'D', 'X', 'Y'];
/** One direction's trips, each a list of [place, minutes]. */
async function answer(trips: Array<Array<[string, number]>>, noPickup: number[] = [], given: Partial<DirectionSpan> = {}, fullFirst: number | null = null, day: 'Weekday' | 'Saturday' = 'Weekday', sunday: Array<Array<[string, number]>> = []) {
  const t: Timetable = {
    v: 1, referenceDate: '2026-12-01', days: { Weekday: '2026-12-01', Saturday: null, Sunday: null }, places, routes: [['r', 'R']], headsigns: [], noPickup,
    trips: [...trips, ...sunday].map((visits, i) => [0, -1, i >= trips.length ? 4 : day === 'Weekday' ? 1 : 2, visits.flatMap(([p, m]) => [places.indexOf(p), m, m])]), tripDirections: [...trips, ...sunday].map(() => 0),
  };
  const { index, shards } = splitTimetable(t);
  data.useStore({ timetableIndex: async () => index, timetableShard: async (_: string, n: number) => shards[n].places, stops: async () => places.map(id => ({ id, name: `Stop ${id}` })), meta: async () => new Map(), routeFeatures: async () => [] } as never);
  const span = { direction: 'East', first: '12:00 AM', last: '11:00 PM', breaks: [], from: 'Stop B', ...given } as DirectionSpan;
  return (await spansAtOneStop('x', ['r'], day, [{ routeId: "r", directionId: 0 }] as never, [span], () => null, fullFirst == null ? null : { byDirection: new Map([[0, fullFirst]]) } as never))[0];
}
/** A trip from `from` through the stops after it, ten minutes apart. */
const run = (from: string, start: number, path = 'ABCD'): Array<[string, number]> => [...path.slice(path.indexOf(from))].map((p, i) => [p, start + i * 10]);
const usual = [run('A', 420), run('A', 480), run('A', 540)];

describe('a Saturday night\'s last bus is in Sunday\'s file (CIV-7752)', () => {
  const saturday = [run('A', 82), run('A', 226), ...Array.from({ length: 19 }, (_, i) => run('A', 300 + i * 60)), run('A', 1434)];
  const last = async (sunday: Array<Array<[string, number]>>, given = '1:22 AM (after midnight)') => (await answer(saturday, [], { first: '3:46 AM', last: given }, null, 'Saturday', sunday)).last;
  it('never Friday night\'s, whether that is later or earlier (CTA 12: 1:18 AM, not 1:22)', async () => {
    expect(await last([run('A', 8), run('A', 78), run('A', 228), run('A', 700)])).toBe('1:18 AM (after midnight)');
    expect(await last([run('A', 60), run('A', 120), run('A', 300)])).toBe('2 AM (after midnight)');
  });
  it('is before midnight where Sunday\'s buses start in the morning, and stays as given where the file has no Sunday or the night never breaks', async () => {
    expect(await last([run('A', 400), run('A', 700)])).toBe('11:54 PM');
    expect(await last([])).toBe('1:22 AM (after midnight)');
    expect(await last(Array.from({ length: 12 }, (_, i) => run('A', 10 + i * 60)))).toBe('1:22 AM (after midnight)');
  });
});

describe('first and last timed at the main first stop', () => {
  it('times both there, where the list named a later stop (ACE, AVTA 786)', async () => {
    expect(await answer(usual)).toMatchObject({ from: 'Stop A', first: serviceClock(420), last: serviceClock(540) });
  });

  describe('a bus after midnight that the file writes as 0:25', () => {
    const day = [...Array.from({ length: 19 }, (_, i) => run('A', 300 + i * 60)), run('A', 1435)];
    const late = '12:25 AM (after midnight)';
    it('is the last, never the first (CTA 28, CTA 6)', async () => {
      expect(await answer([run('A', 25), ...day], [], { first: '5 AM', last: late })).toMatchObject({ from: 'Stop A', first: serviceClock(300), last: late });
    });
    it('is no shorter trip before the first either (LIRR West Hempstead)', async () => {
      const shorterTripsFirst = [{ leaves: '12:25 AM', stops: 4 }, { leaves: '4:50 AM', stops: 2 }];
      expect((await answer([run('A', 25), run('C', 290), ...day], [], { first: '5 AM', last: late, shorterTripsFirst } as never)).shorterTripsFirst).toEqual([shorterTripsFirst[1]]);
    });
    it('from another stop, it is given with that stop', async () => {
      const span = await answer([run('C', 25), ...day], [], { first: '5 AM', last: late });
      expect(span).toMatchObject({ from: 'Stop A', last: serviceClock(1435), laterElsewhere: MCP_ANSWER_NOTES.laterElsewhere('Stop C', late) });
    });
    it('is a weekday\'s last even where the last given is before midnight (CTA 67)', async () => {
      expect((await answer([run('A', 25), ...day], [], { first: '5 AM', last: serviceClock(1435) })).last).toBe(late);
    });
    it('is the night before\'s on a Saturday, so the last stays before midnight unless it was given after it', async () => {
      expect((await answer([run('A', 25), ...day], [], { first: '5 AM', last: serviceClock(1435) }, null, 'Saturday')).last).toBe(serviceClock(1435));
      expect((await answer([run('A', 25), ...day], [], { first: '5 AM', last: late }, null, 'Saturday')).last).toBe(late);
    });
    it('on a Saturday or Sunday is never later than the last given (NJ Transit 139: 12:41 AM, not 2:07)', async () => {
      const trips = [run('A', 127), ...day, run('A', 1481)], given = { first: '5 AM', last: serviceClock(1481) };
      expect((await answer(trips, [], given, null, 'Saturday')).last).toBe(serviceClock(1481));
      expect((await answer(trips, [], given)).last).toBe(serviceClock(1567));
    });
    it('written as 24:25 it reads the same, on any day', async () => {
      for (const d of ['Weekday', 'Saturday'] as const) expect(await answer([...day, run('A', 1465)], [], { first: '5 AM', last: late }, null, d)).toMatchObject({ first: serviceClock(300), last: late });
    });
  });

  it('a bus from another stop that sets off first but gets here after the first bus is given (TransLink 320 on Sunday, King County 215)', async () => {
    const span = await answer([[['X', 400], ['A', 440], ['B', 450]], ...usual, [['X', 500], ['A', 541], ['B', 551]]]);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(420), earlierElsewhere: MCP_ANSWER_NOTES.earlierElsewhere('Stop X', serviceClock(400)) });
    expect(span.firstStartsEarlier).toBeUndefined();
  });

  it('a short trip that leaves its stop after the main first bus gets there is no earlier one (Bloomington 3)', async () => {
    const span = await answer([...usual, run('C', 448)]);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(420) });
    expect(span.earlierElsewhere).toBeUndefined();
  });

  it('one that leaves before the main first bus, and before it gets there, is given with its stop (LIRR Greenport, Votran 31, Bloomington 3 on Saturday)', async () => {
    expect((await answer([...usual, run('C', 418), run('C', 415)])).earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop C', serviceClock(415)));
  });

  it('one that leaves before the main first bus gets there, but after it set off, is not called earlier (Expo Line westbound, Sunday: 7:09 beside 7:06)', async () => {
    const span = await answer([...usual, run('C', 423)]);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(420) });
    expect(span.earlierElsewhere).toBeUndefined();
  });

  it('of those that pass both, the earliest is given, not an earlier one that passes only one', async () => {
    expect((await answer([...usual, run('C', 423), [['X', 410], ['C', 450]]])).earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop X', serviceClock(410)));
  });

  it('a stretch of the evening from a later start keeps the main stop\'s own last (OC Transpo 19 at Hurdman, Sunday: 7:28 PM, not 10:38)', async () => {
    const evening = [1208, 1268, 1358].map((m): Array<[string, number]> => [['X', m], ['C', m + 12], ['D', m + 20]]);
    expect(await answer([...usual, run('A', 1168), ...evening])).toMatchObject({ from: 'Stop A', last: serviceClock(1168), laterElsewhere: MCP_ANSWER_NOTES.laterElsewhere('Stop X', serviceClock(1358)) });
  });

  it('the first is the morning\'s, though the day\'s last bus comes hours after the one before it and reads as the night\'s (DRT 901: 5:53 AM, not 5:31 AM the next day)', async () => {
    const day = Array.from({ length: 18 }, (_, i) => run('A', 353 + i * 60));
    expect(await answer([...day, run('A', 1771)])).toMatchObject({ from: 'Stop A', first: serviceClock(353), last: serviceClock(1771) });
    // After-midnight buses the file writes as 0:10 and 1:00 are still no first of this day; they are its last.
    expect(await answer([run('A', 10), run('A', 60), ...day, run('A', 1430)], [], { first: serviceClock(353) })).toMatchObject({ first: serviceClock(353), last: serviceClock(1500) });
  });

  it('keeps early buses before a morning gap where the first given is one of them (NJ Transit 501: 4:30, 5:25 and 6:30 AM, then from 9:30)', async () => {
    const trips = [270, 325, 390, 570, 630, 690, 750, 810, 870, 930, 990, 1050, 1110, 1170, 1230, 1290, 1350, 1410, 1470, 1530, 1590, 1655].map(m => run('A', m));
    expect(await answer(trips, [], { first: serviceClock(270) })).toMatchObject({ first: serviceClock(270) });
    expect(await answer(trips, [], { first: serviceClock(570) })).toMatchObject({ first: serviceClock(570) });
  });

  it('a bus before the first full-route one that no list names is given (TTC 44: 5:16 AM from another stop; Gary R3: 6 AM)', async () => {
    expect((await answer([run('B', 400), ...usual], [], { first: serviceClock(420) }, 420)).earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop B', serviceClock(400)));
    expect(await answer([run('A', 360), ...usual], [], { first: serviceClock(420) }, 420)).toMatchObject({ first: serviceClock(360) });
  });

  it('where no last is given, the first is still timed at its stop (TransLink N24, Saturday: 5:15 AM leaves another stop)', async () => {
    const span = await answer([run('B', 315), run('A', 1501), run('A', 1557), run('A', 1653)], [], { last: null });
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(1501), last: null, earlierElsewhere: MCP_ANSWER_NOTES.earlierElsewhere('Stop B', serviceClock(315)) });
    expect(span.laterElsewhere).toBeUndefined();
  });

  it('counts a bus that set off further back and calls at the stop (OC Transpo 35: 6:24 AM at Place d\'Orléans, not 9:29; DRT 618\'s 7:25 PM)', async () => {
    const further = (start: number): Array<[string, number]> => [['X', start], ...run('A', start + 19)], span = await answer([further(365), ...usual, further(600), run('B', 700)]);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(384), last: serviceClock(619), laterElsewhere: MCP_ANSWER_NOTES.laterElsewhere('Stop B', serviceClock(700)) });
    expect(span.earlierElsewhere).toBeUndefined();
    expect(span.firstStartsEarlier).toBe(`The ${serviceClock(384)} trip starts earlier on the line, at Stop X, at ${serviceClock(365)}.`);
  });

  it('says where the first trip set off only where it is the first here, beside an earlier trip from another stop', async () => {
    const further = (start: number): Array<[string, number]> => [['X', start], ...run('A', start + 19)];
    const both = await answer([further(365), ...usual, [['Y', 350], ['C', 380], ['D', 390]]]);
    expect(both).toMatchObject({ firstStartsEarlier: expect.stringContaining('at Stop X, at'), earlierElsewhere: MCP_ANSWER_NOTES.earlierElsewhere('Stop Y', serviceClock(350)) });
    // Not for a later trip from further back, nor where another starts here at the same minute.
    expect((await answer([...usual, further(450)])).firstStartsEarlier).toBeUndefined();
    expect((await answer([...usual, further(401)])).firstStartsEarlier).toBeUndefined();
  });

  it('a full-route first bus keeps the shorter ones before it out only where it leaves the stop named (Pierce Transit 212, Saturday)', async () => {
    const named = { shorterTripsFirst: [{ leaves: serviceClock(400), stops: 2 }] };
    expect(await answer([[['A', 400], ['B', 410]], ...usual], [], { ...named, first: serviceClock(420) }, 420)).toMatchObject({ first: serviceClock(420), ...named });
    const span = await answer([run('A', 400), ...usual, [['X', 460], ['C', 480], ['D', 490]]], [], { ...named, first: serviceClock(460) }, 460);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(400) });
    expect(span.shorterTripsFirst).toBeUndefined();
  });

  it('the first full-route bus is the longer of two at its minute (TransLink 250: 6:05 AM from Horseshoe Bay and from Marine Drive)', async () => {
    const far: Array<[string, number]> = [['X', 420], ['Y', 430], ...run('A', 450)];
    expect(await answer([run('A', 400), ...usual, far], [], { first: serviceClock(420) }, 420)).toMatchObject({ from: 'Stop A', first: serviceClock(400) });
    // With a shorter one listed, and another from the stop itself at the full bus's minute.
    const listed = { first: serviceClock(420), shorterTripsFirst: [{ leaves: serviceClock(396), stops: 5 }] }, set: Array<[string, number]> = [['Y', 396], ...run('A', 400)];
    const span = await answer([set, ...usual, far], [], listed, 420);
    expect(span).toMatchObject({ from: 'Stop A', first: serviceClock(400), firstStartsEarlier: MCP_ANSWER_NOTES.firstStartsEarlier(serviceClock(400), 'Stop Y', serviceClock(396)) });
    // That bus is the first itself, so no shorter trip before it.
    expect(span.shorterTripsFirst).toBeUndefined();
  });

  it('an earlier trip already listed as a shorter one is not said twice (LA Metro 108, Sunday: 4:33 AM)', async () => {
    const trips = [[['X', 400], ['Y', 410]] as Array<[string, number]>, ...usual], listed = { first: serviceClock(420), shorterTripsFirst: [{ leaves: serviceClock(400), stops: 2 }] };
    const span = await answer(trips, [], listed);
    expect(span.shorterTripsFirst).toEqual(listed.shorterTripsFirst);
    expect(span.earlierElsewhere).toBeUndefined();
    // The next one is, on no list of its own (4:50 AM from another stop).
    expect((await answer([...trips, [['X', 405], ['Y', 415]]], [], listed)).earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop X', serviceClock(405)));
    // Another bus at another minute still is.
    expect((await answer([...trips, [['X', 390], ['Y', 395]]], [], listed)).earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop X', serviceClock(390)));
  });

  it('a later bus whose own time isn\'t after the last given is not called later, though it leaves its stop after the main last bus did', async () => {
    expect((await answer([...usual, [['X', 535], ['C', 600]], [['X', 300], ...run('A', 350)]])).laterElsewhere).toBeUndefined();
  });

  it('one that leaves after the main last bus has gone is given as later (Imperial Valley 2, Redwood Coast 20)', async () => {
    expect((await answer([...usual, run('C', 565)])).laterElsewhere).toBe(MCP_ANSWER_NOTES.laterElsewhere('Stop C', serviceClock(565)));
    expect((await answer([...usual, run('C', 555)])).laterElsewhere).toBeUndefined();
  });

  it('a stop the main buses only arrive at has no departure of theirs to compare with (Bloomington 2W: 9:20 PM from the far end, beside a last at 9:10)', async () => {
    expect((await answer([...usual, [['D', 550], ['X', 560]]])).laterElsewhere).toBe(MCP_ANSWER_NOTES.laterElsewhere('Stop D', serviceClock(550)));
  });

  it('off the main path, the departure times are compared (Columbia Gorge)', async () => {
    const span = await answer([...usual, [['X', 400], ['C', 430]]]);
    expect(span.earlierElsewhere).toBe(MCP_ANSWER_NOTES.earlierElsewhere('Stop X', serviceClock(400)));
  });

  it('where the first and last bus both leave another stop, it is named (Pierce Transit 595)', async () => {
    const early = (start: number): Array<[string, number]> => [['X', start], ...run('A', start + 5)];
    expect(await answer([early(300), ...usual, early(600)])).toMatchObject({ from: 'Stop X', first: serviceClock(300), last: serviceClock(600) });
  });

  it('of a tie, names the stop further back (Edmonton 727)', async () => {
    expect((await answer([run('B', 400), run('A', 420)])).from).toBe('Stop A');
  });

  it('where no stop starts half the trips, gives each its own times (GO Barrie)', async () => {
    const span = await answer([run('A', 420), run('B', 430), run('C', 440)]);
    expect(span.from).toBeNull();
    expect(span.originTimes).toEqual(['A', 'B', 'C'].map((p, i) => ({ from: `Stop ${p}`, first: serviceClock(420 + i * 10), last: serviceClock(420 + i * 10) })));
  });

  it('each of several stops counts every bus people can board there (SEPTA 55: Willow Grove from 5:40 AM, not 7:44)', async () => {
    const span = await answer([run('A', 420), run('B', 460), run('C', 480)]);
    expect(span.originTimes).toEqual([['A', 420, 420], ['B', 430, 460], ['C', 440, 480]].map(([p, f, l]) => ({ from: `Stop ${p}`, first: serviceClock(Number(f)), last: serviceClock(Number(l)) })));
  });

  it('and the direction starts at the earliest of them, which is no longer listed as a shorter trip before it (SEPTA 55)', async () => {
    const span = await answer([run('A', 460), run('B', 420), run('C', 480)], [], { first: serviceClock(460), shorterTripsFirst: [{ leaves: serviceClock(420), stops: 3 }] }, 460);
    expect(span).toMatchObject({ first: serviceClock(420), from: null });
    expect(span.shorterTripsFirst).toBeUndefined();
  });

  it('an arrival, or a stop nobody can board at, is no departure (Broome 53)', async () => {
    expect((await answer([...usual, [['C', 600], ['D', 610]]], [3, 0])).last).toBe(serviceClock(540));
  });
});

describe('a branch names one stop its trips start at, and how many leave it (OC Transpo 19, Sunday: "from Hurdman D", 27 trips, 5 of them from St-Laurent)', () => {
  const row = (trips: number) => ({ routeId: 'r', directionId: 0, headsign: 'D', stopOrder: ['A', 'B', 'C', 'D'], departuresByHour: { 7: trips } });
  const branches = async (trips: Array<Array<[string, number]>>, counted: number) => {
    await answer(trips);
    return data.branchesOf({ slug: 'x', name: 'X' } as never, 'Weekday', { shortName: '19', longName: '', rows: [row(counted)] } as never, branchStartsReader('x', ['r'], 'Weekday', () => null));
  };
  const from = (stop: string, ...starts: number[]) => starts.map((m): Array<[string, number]> => [[stop, m], ['C', m + 12], ['D', m + 20]]);
  it('names one stop, and says how many leave it and where the others start', async () => {
    const [b] = await branches([...usual, ...from('X', 600)], 4);
    expect(b).toMatchObject({ from: 'Stop A', to: 'Stop D', trips: 4, startsNote: '3 of them leave Stop A; the other starts at Stop X.' });
    expect(b.startsAt).toBeUndefined();
  });
  it('where the others start at several, gives the one most of them use (OC Transpo 1)', async () => {
    expect((await branches([...usual, ...from('X', 600, 620), ...from('Y', 640)], 6))[0].startsNote).toBe('3 of them leave Stop A; most of the others start at Stop X.');
    expect((await branches([...usual, run('A', 660), run('A', 720), ...from('X', 600, 610), ...from('Y', 640), ...from('B', 650)], 9))[0].startsNote).toBe('5 of them leave Stop A; the others start at several stops, most often Stop X.');
    expect((await branches([...usual, ...from('X', 600), ...from('Y', 640)], 5))[0].startsNote).toBe('3 of them leave Stop A; the others start at several stops.');
  });
  it('names the stop most start at even where most trips never leave it', async () => {
    expect((await branches([...usual, ...from('X', 600, 620), ...from('Y', 640, 660)], 7))[0]).toMatchObject({ from: 'Stop A', startsNote: expect.stringMatching(/^3 of them leave Stop A/) });
    expect((await branches([...from('X', 600, 620, 640), ...usual.slice(1)], 5))[0]).toMatchObject({ from: 'Stop X', startsNote: '3 of them leave Stop X; the others start at Stop A.' });
  });
  it('adds nothing where every trip calls at the stop named, some from further back, or the timetable counts other trips', async () => {
    expect((await branches(usual, 3))[0].startsNote).toBeUndefined();
    expect((await branches([[['X', 400], ...run('A', 410)], ...usual], 4))[0]).toEqual(expect.not.objectContaining({ startsNote: expect.anything() }));
    expect((await branches([...usual, ...from('X', 600)], 5))[0].startsNote).toBeUndefined();
  });
});

describe("route_frequency's own first bus", () => {
  // Made up as Decatur 52, read by its full-route firsts.
  const ask = async (early: [from: string, start: number, path: string]) => {
    const at = (dir: number, from: string, start: number, path: string) => ({ dir, visits: run(from, start, path) });
    const trips = [at(0, 'A', 353, 'ABCDXY'), at(0, 'A', 420, 'ABCDXY'), at(1, ...early), at(1, 'Y', 376, 'YXDCBA'), at(1, 'C', 460, 'CBA'), at(1, 'C', 520, 'CBA')];
    const { index, shards } = splitTimetable({
      v: 1, referenceDate: '2026-12-01', days: { Weekday: '2026-12-01', Saturday: null, Sunday: null }, places, routes: [['10', 'R']], headsigns: [], noPickup: [],
      trips: trips.map(t => [0, -1, 1, t.visits.flatMap(([p, m]) => [places.indexOf(p), m, m])]), tripDirections: trips.map(t => t.dir),
    } as Timetable);
    const row = (directionId: number, first: number, stopOrder: string[]) => ({ geometry: { type: 'LineString' }, properties: { routeId: '10', routeShortName: 'R', routeLongName: 'Main', routeType: 3, day: 'Weekday', directionId, headway: 60, headsign: `Way ${directionId}`, headwayByPeriod: { midday: 60 }, stopOrder, tripStartFirst: first, tripStartLast: 520, fullTripFirst: first, fullTripLast: 520, departuresByHour: { 6: 1, 7: 1, 8: 1 } } });
    data.useStore({
      ...memoryStore({ catalog: [{ slug: 'decatur', name: 'X Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { decatur: { shortName: '', parentAgency: null, timezone: 'America/Toronto' } } as never, files: { decatur: [row(0, 353, [...'ABCDXY']), row(1, 376, [...'YXDCBA'])] } as never, index: [], stopped: {} }),
      timetableIndex: async () => index, timetableShard: async (_: string, n: number) => shards[n].places,
      stops: async () => places.map(id => ({ id, name: `Stop ${id}`, lon: 0, lat: 0, routeIds: ['10'] })) as never,
    });
    return await handlers.route_frequency({ agency: 'X Transit', route: 'R', day: 'Weekday' }) as { service: { first: string; last: string }; directionSpans: DirectionSpan[] };
  };
  it("is never later than a direction's, as it is given beside it (DRT 901: 5:47 AM southbound, not 5:53)", async () => {
    const said = await ask(['C', 347, 'CB']);
    expect(said.directionSpans.map(d => d.first)).toEqual([serviceClock(353), serviceClock(347)]);
    expect(said.service.first).toBe(serviceClock(347));
  });
  it('nor later than when that first trip set off, further back (Beaumont 4: 6:30 AM, not 7:02)', async () => {
    const said = await ask(['D', 337, 'DCB']);
    expect(said.directionSpans[1]).toMatchObject({ first: serviceClock(347), firstStartsEarlier: MCP_ANSWER_NOTES.firstStartsEarlier(serviceClock(347), 'Stop D', serviceClock(337)) });
    expect(said.service.first).toBe(serviceClock(337));
  });
  it("and its last is when the last trip sets off, though a direction's is timed further along (Edmonton 002: 2:35 AM, westbound 2:53; CIV-7740)", async () => {
    // Its last bus sets off from D at 540 and leaves C, the stop named, at 550.
    const said = await ask(['D', 540, 'DCB']);
    expect(said.directionSpans[1].last).toBe(serviceClock(550));
    expect(said.service.last).toBe(serviceClock(540));
    expect(latestLastGiven([{ direction: null, first: null, last: 'during the 11 PM hour' } as never])).toBeNull();
    // And no earlier than a later trip named beside it (LA Metro 81: 3:55 AM, not 3:49).
    expect(latestLastGiven([{ direction: null, first: null, last: serviceClock(1660), laterElsewhere: MCP_ANSWER_NOTES.laterElsewhere('Figueroa / Pico', serviceClock(1675)) } as never])).toBe(1675);
    // Also where the stop's own name holds "at" (Hamilton).
    const atBryna = 'Upper Wellington at Bryna';
    expect(latestLastGiven([{ direction: null, first: null, last: null, laterElsewhere: MCP_ANSWER_NOTES.laterElsewhere(atBryna, serviceClock(1320)) } as never])).toBe(1320);
    expect(startsGiven([{ direction: null, first: null, last: null, earlierElsewhere: MCP_ANSWER_NOTES.earlierElsewhere(atBryna, serviceClock(310)) } as never])[1]).toEqual({ first: serviceClock(310) });
  });
  it('nor later than an earlier trip named beside it (MBTA Red Line: 5:10 AM from Braintree, not 5:15)', () => {
    const northbound = { direction: 'Northbound', first: '5:15 AM', last: '12:30 AM (after midnight)', from: 'Ashmont', earlierElsewhere: MCP_ANSWER_NOTES.earlierElsewhere('Braintree', '5:10 AM') } as DirectionSpan;
    expect(data.withDirectionFirsts({ first: '5:15 AM' }, startsGiven([northbound]))).toEqual({ first: '5:10 AM' });
    // One listed as a shorter trip is no start of the line's (CIV-6937).
    expect(data.withDirectionFirsts({ first: '5:15 AM' }, startsGiven([{ ...northbound, earlierElsewhere: undefined, shorterTripsFirst: [{ leaves: '5:09 AM', stops: 9 }] } as DirectionSpan]))).toEqual({ first: '5:15 AM' });
  });
});
