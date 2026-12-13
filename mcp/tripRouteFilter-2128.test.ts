import { describe, it, expect } from 'vitest';
import { routeIdsNamed } from './tripData';

// #2128: Athens names route 6 only by its long name, so the timetable's route name is "Line 6 Chauncey".
const routes: Array<[string, string]> = [['7833', 'Line 6 Chauncey'], ['7834', 'Line 7 Albany'], ['9', '9'], ['10', '09'], ['11', '90']];
const longNames = new Map<string, string | null>([['Line 6 Chauncey', null], ['9', 'Nine Mile']]);
const ids = (q: string) => [...routeIdsNamed(routes, longNames, new Set([q.toLowerCase()]))].sort();

describe('trip_time routes filter (#2128)', () => {
  it('takes the number of a route the feed names only "Line 6 Chauncey"', () => expect(ids('6')).toEqual(['7833']));
  it('still takes the full name and the route id', () => {
    expect(ids('Line 6 Chauncey')).toEqual(['7833']);
    expect(ids('7833')).toEqual(['7833']);
  });
  it('keeps an exact name as it was: "9" is route 9 only', () => expect(ids('9')).toEqual(['9']));
  it('finds nothing for a route that is not there', () => expect(ids('zzz')).toEqual([]));
});
