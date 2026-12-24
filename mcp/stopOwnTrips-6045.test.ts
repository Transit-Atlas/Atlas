/**
 * CIV-6045 (Atlas-Internal#1868): TTC 320 at stop 11902, weekday, in TTC's own GTFS: 3 trips leave in Late, 31 overnight and none in
 * the AM peak (the southbound trips end there). The answer gave the route card's "10 trips from 1–2 AM" and "3 trips from 6–7 AM".
 */
import { describe, expect, it } from 'vitest';
import { periodWithHours } from '../shared/config';
import { noNumberRowLabel } from '../shared/noticeCopy';
import { loneTripWords } from '../shared/keptRowWords';
import { stopOwnTrips } from './stopOwnTrips';

const LATE = periodWithHours('late'), AM = periodWithHours('amPeak'), WORD = noNumberRowLabel({ nightView: false });
const both = [{ route: '320', period: 'late' as const }, { route: '320', period: 'amPeak' as const }];
const card = (destinations: unknown[] = [{}]) => ({ routes: [{ route: '320', destinations, allDestinations: { [LATE]: '10 trips', [AM]: '3 trips' } as Record<string, string> }, { route: '97', destinations: [{}] }] });
const leaving = (starts: number[]) => [{ byRoute: new Map([['320', starts]]) }];
const names = new Map([['320', '320'], ['97', '97']]);
const of = (c: ReturnType<typeof card>) => c.routes.find(r => r.route === '320');

describe('a stop\'s trips are the ones that leave it (CIV-6045)', () => {
  it('counts them, and drops a part of the day where none do', () => {
    const r = of(stopOwnTrips(card(), both, leaving([1505, 1520, 1550, 1570]), names, true))!;
    expect(r.allDestinations).toEqual({ [LATE]: loneTripWords([1505, 1520, 1550], 'late', WORD) });
    expect(r.allDestinations![LATE]).toMatch(/^3 trips /);
  });
  it('a route whose trips all end here is named as having none, not listed', () => {
    const res: ReturnType<typeof card> & { servedWithoutDepartures?: string[] } = stopOwnTrips(card([]), both, null, names, true);
    expect(of(res)).toBeUndefined();
    expect(res.servedWithoutDepartures).toEqual(['320']);
  });
  it('keeps the card\'s words where the timetable can\'t say', () => {
    expect(stopOwnTrips(card(), both, null, null, true)).toEqual(card());
    expect(stopOwnTrips(card(), both, null, names, false)).toEqual(card());
    expect(stopOwnTrips(card(), both, leaving([1505]), new Map([['97', '97']]), true)).toEqual(card());
  });
  it('leaves "Irregular" where trips do leave', () => {
    const c = card(); c.routes[0].allDestinations![LATE] = WORD;
    expect(of(stopOwnTrips(c, both, leaving([1505]), names, true))!.allDestinations).toEqual({ [LATE]: WORD });
  });
});
