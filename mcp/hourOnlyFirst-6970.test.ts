/**
 * CIV-6970 (Transit-Atlas/Atlas-Internal#2169): a direction whose rows give its first bus only by the hour took the timetable's first trip
 * of any length. It is now the first full-route bus, with the short one named. Rows and trips from the Dec 2026 schedules.
 */
import { describe, expect, it } from 'vitest';
import fixture from '../shared/__tests__/fixtures/hour-only-first-6970.json';
import type { DayType } from '../shared/rules/days';
import { firstsPastLoneShortTrips, tripPatterns, type RowFirsts } from '../shared/timetable';
import * as data from './atlasData';
import type { RouteRows } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { directionSpansFor } from './atlasData/cardLines';
import { routeServiceSpan } from './routeSpanTools';
import { routeFirstsPastShortTrips, routeStartsByDirection } from './tripData';

/** The route's answer, with any more trips given: [stops, start, end, direction]. */
async function answer(agency: string, more: number[][] = []) {
  const c = fixture.cases.find(x => x.agency === agency)!, day = c.day as DayType, all = [...c.trips, ...more];
  const index = { routes: [[c.routeId, c.route]], trips: all.map(([stops, start, end]) => [0, -1, 7, stops, start, end, null]), tripDirections: all.map(t => t[3]), shortTurns: all.map((_, i) => i) };
  data.useStore({ timetableIndex: async () => index } as never);
  const r = { key: c.route, name: c.route, shortName: c.route, longName: null, mode: 'Bus', rows: c.rows } as unknown as RouteRows;
  const summary = data.summarize(r, agency), past = await routeFirstsPastShortTrips(agency, summary, day);
  const directions = directionSpansFor(r, undefined, () => null, null, await routeStartsByDirection(agency, summary.routeIds, day), past);
  return { directions, line: data.withDirectionFirsts(await routeServiceSpan(agency, summary, day), directions, past?.line) };
}

describe('a first bus said only by the hour, past a lone short trip', () => {
  it('GO 65 on Saturday: 8:35 AM, with the 7-stop 7:07 named beside it, and no break counted from the short bus', async () => {
    const { directions, line } = await answer('go');
    const north = directions.find(d => d.shorterTripsFirst);
    expect(north).toMatchObject({ first: '8:35 AM', shorterTripsFirst: [{ leaves: '7:07 AM', stops: 7 }], breaks: ['4:10 PM–11:27 PM'] });
    expect(line?.first).toBe('5:05 AM');
  });

  it("CTtransit 532 on weekdays: 6:20 AM, and the line starts at the other direction's 5:42", async () => {
    const { directions, line } = await answer('cttransit');
    expect(directions.map(d => d.first).sort()).toEqual(['5:42 AM', '6:20 AM']);
    expect(line?.first).toBe('5:42 AM');
  });

  it('two short buses before the full-route one can be regular early service: nothing moves', async () => {
    const { directions } = await answer('go', [[7, 440, 460, 0]]);
    expect(directions.map(d => d.first)).toContain('7:07 AM');
    expect(directions.some(d => d.shorterTripsFirst)).toBe(false);
  });
});

describe('the first full-route bus read from the timetable', () => {
  /** One direction's trips [stops, start, day mask] (Weekday 1, Saturday 2), read for Saturday. A short trip is part of a longer one unless `branch` says otherwise. */
  const read = (trips: number[][], row: RowFirsts['directions'][number], branch?: { loneRuns: number[] }) => firstsPastLoneShortTrips({
    routes: [['r', 'R']], trips: trips.map(([stops, start, mask]) => [0, -1, mask, stops, start, start + 30, null]), tripDirections: trips.map(() => 0), ...(branch ? { shortTurns: [], ...branch } : { shortTurns: trips.map((_, i) => i) }),
  } as never, ['r'], 'Saturday', { line: row[1], directions: [row] });

  it('a longer trip that runs once that day and on no other day type moves nothing (CTtransit 272 on Saturday)', () => {
    expect(read([[8, 470, 2], [16, 1185, 2]], [0, 470])).toBeNull();
  });

  it('it moves where that trip runs again that day, or on another day type', () => {
    for (const again of [[16, 1245, 2], [16, 700, 1]]) {
      expect(read([[8, 470, 2], [16, 1185, 2], again], [0, 470])).toMatchObject({ line: 1185, shortBefore: [{ dir: 0, start: 470, stops: 8 }] });
    }
  });

  it('one longer trip among many buses, once on every day type, is not the whole route (MBTA B)', () => {
    const regular = Array.from({ length: 12 }, (_, i) => [23, 301 + i * 10, 7]);
    expect(read([regular[0], [32, 306, 7], ...regular.slice(1)], [0, 301])).toBeNull();
    // RTD 76 on Sunday: the longer trip runs all day on weekdays, so it is.
    expect(read([regular[0], [32, 306, 7], ...regular.slice(1), [32, 700, 1]], [0, 301])).toMatchObject({ line: 306 });
  });

  it("says so where a direction's first is short but the line can't start later with it", () => {
    // The other way opens with a regular branch, at 6:01.
    const trips = [[11, 359, 0], [58, 364, 0], [58, 394, 0], [6, 361, 1], [48, 363, 1], [48, 393, 1]];
    const past = firstsPastLoneShortTrips({ routes: [['r', 'R']], trips: trips.map(([stops, start]) => [0, -1, 7, stops, start, start + 30, null]), tripDirections: trips.map(x => x[2]), shortTurns: [0] } as never,
      ['r'], 'Weekday', { line: 359, directions: [[0, 359], [1, 361]] });
    expect(past).toMatchObject({ line: null, shortBefore: [], stuck: [{ dir: 0, start: 359, stops: 11, full: 364 }] });
    expect(past?.byDirection.size).toBe(0);
    expect(past?.stuckLine).toMatchObject({ start: 359, stops: 11, full: 363 });
  });

  it("says so of the line's first too, where the rows miss an earlier full-route bus (London 10 on Saturday)", () => {
    const trips = [[75, 394, 0], [90, 416, 0], [90, 436, 0], [20, 403, 1], [95, 408, 1], [95, 439, 1]];
    const past = firstsPastLoneShortTrips({ routes: [['r', 'R']], trips: trips.map(([stops, start]) => [0, -1, 7, stops, start, start + 30, null]), tripDirections: trips.map(x => x[2]), shortTurns: trips.map((_, i) => i) } as never,
      ['r'], 'Saturday', { line: 403, directions: [[0, 416], [1, 403]] });
    expect(past?.stuckLine).toMatchObject({ dir: 1, start: 403, stops: 20, full: 408 });
  });

  it("nothing moves past a short bus that may be the night before's, but it is said to be short (Cincinnati 78 on weekdays)", () => {
    const past = read([[46, 230, 2], ...Array.from({ length: 24 }, (_, i) => [94, 257 + i * 60, 2])], [0, null]);
    expect(past?.byDirection.size).toBe(0);
    expect(past?.stuckLine).toMatchObject({ start: 230, stops: 46, full: 257 });
  });

  it('a branch counts as full-route where it runs more than once that day (London 13 on Saturday), not where it runs once (CTtransit 213)', () => {
    const trips = [[10, 391, 2], [16, 461, 2], [16, 521, 2], [10, 581, 2]];
    expect(read(trips, [0, 391], { loneRuns: [] })).toBeNull();
    expect(read(trips.slice(0, 3), [0, 391], { loneRuns: [0, 2] })).toMatchObject({ line: 461, shortBefore: [{ start: 391, stops: 10 }] });
  });

  it('a one-off branch stays where no full-route bus runs more than once either', () => {
    expect(read([[10, 391, 2], [16, 461, 2], [17, 521, 2]], [0, 391], { loneRuns: [0, 2, 1, 2, 2, 2] })).toBeNull();
  });

  it('nothing is read from an index made before it listed short trips', () => {
    expect(firstsPastLoneShortTrips({ routes: [['r', 'R']], trips: [[0, -1, 2, 7, 427, 450], [0, -1, 2, 19, 515, 560], [0, -1, 2, 19, 575, 620]], tripDirections: [0, 0, 0] } as never,
      ['r'], 'Saturday', { line: 427, directions: [[0, 427]] })).toBeNull();
  });

  it("a night route's one early bus, before a full-route bus after midnight, is the night before's (TransLink N24 on Saturday)", () => {
    expect(read([[24, 315, 2], [50, 1501, 2], [50, 1524, 2]], [0, 315])).toBeNull();
  });

  it('a one-direction route already at its full-route bus still names the short one (Barrie 7A)', () => {
    expect(read([[2, 329, 2], [40, 334, 2], [40, 364, 2]], [0, 334])).toMatchObject({ byDirection: new Map([[0, 334]]), shortBefore: [{ start: 329, stops: 2 }] });
  });
});

describe("route_frequency's Overnight words", () => {
  it('say so where the first trip they name is a short one (CTtransit 532: 5:34 AM, 4 stops)', () => {
    const c = fixture.cases.find(x => x.agency === 'cttransit')!;
    const r = { key: c.route, name: c.route, shortName: c.route, longName: null, mode: 'Bus', rows: c.rows.map(row => ({ ...row, departuresByHour: null })) } as unknown as RouteRows;
    expect(data.periodFigure(r, 'overnight', 334, undefined, null, 4).meaning).toContain('leaves at 5:34 AM and runs only part of the route (4 stops)');
    expect(data.periodFigure(r, 'overnight', 334).meaning).toContain('leaves at 5:34 AM; Atlas');
  });
});

describe("what a trip's stops say of it (tripPatterns)", () => {
  const visits = (places: number[]) => places.flatMap((p, i) => [p, 400 + i, 400 + i]);
  const patterns = (...trips: Array<[places: number[], mask: number]>) => tripPatterns({ trips: trips.map(([places, mask]) => [0, -1, mask, visits(places)]) as never, places: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'] }, trips.map(() => 0));
  const whole: [number[], number] = [[0, 1, 2, 3, 4], 7];

  it('a short trip is one a longer trip holds every stop of, in order (GO 15 on Sunday)', () => {
    expect(patterns(whole, [[2, 3, 4], 7]).shortTurns).toEqual([1]);
  });

  it('not one that leaves the longer trip, runs in another order, or is nearly as long', () => {
    for (const places of [[2, 3, 9], [3, 2, 4], [1, 2, 3, 4]]) expect(patterns(whole, [places, 7]).shortTurns).toEqual([]);
  });

  it("the first full-route bus's own first stop is kept, not the short bus's (GO Kitchener on Saturday)", () => {
    const { fullStarts } = tripPatterns({ places: ['Mount Pleasant', 'Union', 'Kitchener', 'Guelph', 'Brampton'], trips: [[0, -1, 2, [0, 467, 467, 1, 520, 520]], [0, -1, 2, [2, 470, 470, 3, 490, 490, 4, 520, 520, 0, 527, 527, 1, 580, 580]]] as never }, [0, 0]);
    expect(fullStarts).toEqual([[1, 'Kitchener']]);
  });

  it('a lone run is the only trip with its stops on a day type', () => {
    // The first pattern runs twice on Saturday (2) and once on weekdays (1).
    expect(patterns([[0, 1], 3], [[0, 1], 2]).loneRuns).toEqual([0, 1]);
  });
});

it("the short-bus note speaks only for the directions that name one: another can start with two short buses (GO Kitchener on Saturday)", () => {
  expect(MCP_ANSWER_NOTES.shorterTripsFirst).toMatch(/^Where a direction has shorterTripsFirst, its first is the first bus that runs the whole route\./);
  expect(MCP_ANSWER_NOTES.shorterTripsFirst).not.toContain('service.first');
});
