/**
 * CIV-7045 (Atlas-Internal#2201; Strategy, 2026-12-23): the 3 at 96 St, weekday 11 PM–2 AM, read "40 trips" on the live MCP, each
 * trip counted at the station and again at its platform (fixed with #2116), then "20 trips" with no word that they run both ways.
 */
import { describe, expect, it } from 'vitest';
import { periodWithHours } from '../shared/config';
import { noNumberRowLabel } from '../shared/noticeCopy';
import { loneTripWords } from '../shared/keptRowWords';
import { allRoutesReading, directionSplit, type DirectionTrip } from './tripData';
import { stopOwnTrips } from './stopOwnTrips';

const LATE = periodWithHours('late'), WORD = noNumberRowLabel({ nightView: false });
const trip = (start: number, direction: number | undefined, towards: string): DirectionTrip => ({ route: '3', start, direction, towards });
const north = [1390, 1410, 1430].map(t => trip(t, 0, 'Harlem'));
const south = [trip(1395, 1, '34 St'), trip(1420, 1, 'New Lots')];
const side = (trips: DirectionTrip[]) => ({ towards: [...new Set(trips.map(t => t.towards))], starts: trips.map(t => t.start), byRoute: new Map([['3', trips.map(t => t.start)]]), trips });
const late = (sides: ReturnType<typeof side>[]) => stopOwnTrips({ routes: [{ route: '3', destinations: [], allDestinations: { [LATE]: '9 trips' } }] }, [{ route: '3', period: 'late' }], sides, new Map([['3', '3']]), false).routes[0].allDestinations![LATE];

describe('a trip count over both directions says so (CIV-7045)', () => {
  it('splits the count by direction, with every destination of each', () => {
    const words = loneTripWords([...north, ...south].map(t => t.start), 'late', WORD);
    expect(late([side(north), side(south)])).toBe(`${words}, both directions together: 3 toward Harlem, 2 toward 34 St or New Lots`);
  });
  it('counts only the part of the day asked about', () => {
    expect(late([side(north), side([trip(600, 1, '34 St')])])).toBe(loneTripWords(north.map(t => t.start), 'late', WORD));
  });
  it('adds nothing for one direction, or where the timetable gives none', () => {
    expect(late([side(south)])).toBe(loneTripWords(south.map(t => t.start), 'late', WORD));
    expect(directionSplit([trip(1390, undefined, 'Harlem'), trip(1395, 1, '34 St')])).toBeNull();
  });
  it('names no place where one direction has none, or both have the same', () => {
    expect(directionSplit([trip(1390, 0, ''), trip(1395, 1, '34 St')])).toBe('both directions together: 1 one way, 1 the other');
    expect(directionSplit([trip(1390, 0, 'Loop'), trip(1395, 1, 'Loop')])).toBe('both directions together: 1 one way, 1 the other');
  });
  it('a stop record holding both directions of the route asked for says so, and one platform does not', () => {
    const stops = (sides: ReturnType<typeof side>[], oneRoute = true) => allRoutesReading(sides, oneRoute, oneRoute).stops as Array<{ directions?: string }>;
    expect(stops([side([...north, ...south])])[0].directions).toMatch(/^both directions together: 3 toward Harlem/);
    expect(stops([side(north)])[0].directions).toBeUndefined();
    expect(stops([side([...north, ...south])], false)[0].directions).toBeUndefined();
  });
});
