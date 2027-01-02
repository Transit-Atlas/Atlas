import { describe, expect, it } from 'vitest';
import type { TimePeriod } from '../cardTypes';
import { noNumberRowLabel } from '../noticeCopy/routeLabels';
import { keepSharedTrips, type RouteMap } from '../stopRowStages';

const IRREGULAR = noNumberRowLabel({ nightView: false });
type Row = { sign: string; every?: number; trips?: string; words?: string };
type Card = { slug: string; route: string; dir: number; day: string; period: TimePeriod; at: [first: number, last: number, buses: number]; rows: Row[]; hadLine?: boolean; slowdown?: boolean };

/** What the Shared stretch line says on a card whose change of pace was left out, from the stop's own saved trips. Every bus here has a line. */
const shared = ({ slug, route, dir, day, period, at, rows, hadLine = true, slowdown = false }: Card): string | undefined => {
  const branches = new Map(rows.map(({ sign, every = null, trips = IRREGULAR, words }) => [`${dir}::${sign}`, {
    rKey: `${slug}::${route}`, headsign: sign, directionId: dir, dirKey: `${slug}::${route}::${dir}`, served: 1, patterns: 1, busesHere: 2, rowHeadway: every,
    service: { value: every, byPeriod: every == null ? {} : { [period]: every }, provenance: 'stop-specific' }, ownTripsAtStop: true, tripsText: trips, ...(words ? { periodText: words } : {}),
    ...(hadLine ? { sharedPaceLeftOut: true, ...(slowdown ? {} : { sharedStartLeftOut: true }) } : {}), paceLeftOut: [88, 35], sharedTrips: { at, signs: rows.map(r => r.sign) },
  }]));
  const map = new Map([[route, { shortName: route, agencySlug: slug, branches }]]) as unknown as RouteMap;
  keepSharedTrips(map, period, day);
  return [...map.get(route)!.branches.values()][0].sharedTripsText?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''));
};

const njt107 = (at: [number, number, number], rows: Row[] = [{ sign: 'IRVINGTON IVY HILL' }, { sign: 'IRVINGTON S ORANGE VIA IVY HILL' }, { sign: 'IRVINGTON TERMINAL' }], hadLine = true) =>
  shared({ slug: 'njt', route: '107', dir: 1, day: 'Weekday', period: 'pmPeak', at, rows, hadLine });

// First bus, last bus and how many, week of January 4, 2027.
describe('a Shared stretch line that goes where every line left says "Irregular" (CIV-7605)', () => {
  it('stays with its trips and hours: NJ Transit 107 at 2334, 2139 and 1722, weekday PM peak', () => {
    expect([njt107([915, 1133, 12]), njt107([923, 1126, 11]), njt107([902, 1134, 12])]).toEqual(['12 trips from 3–7 PM', '11 trips from 3–7 PM', '12 trips from 3–7 PM']);
  });
  it('and Muni 38 at 13566, Saturday AM peak', () => {
    expect(shared({ slug: 'sfmta', route: '38', dir: 0, day: 'Saturday', period: 'amPeak', at: [369, 534, 9], rows: [{ sign: 'Lands End - 48th Avenue' }, { sign: 'V. A. Hospital' }] })).toBe('9 trips from 6–9 AM');
  });
  it('goes where another line still gives a wait, in a number or in words, or its trips', () => {
    const two = (other: Omit<Row, 'sign'>) => njt107([915, 1133, 12], [{ sign: 'IRVINGTON IVY HILL' }, { sign: 'IRVINGTON TERMINAL', ...other }]);
    expect([two({ every: 40 }), two({ words: 'every 40 min from 4:10 PM' }), two({ trips: '4 trips from 4–7 PM' })]).toEqual([undefined, undefined, undefined]);
    expect(two({})).toBe('12 trips from 3–7 PM');
  });
  it('is not added where a slowdown took the line away, as it was gone before (Norwalk Transit 4 at 1105, weekday midday)', () => {
    // Its first and last bus are made up.
    expect(shared({ slug: 'norwalktransit', route: '4', dir: 1, day: 'Weekday', period: 'midday', at: [560, 880, 11], rows: [{ sign: 'C Line Sta Via Metro link Sta' }], slowdown: true })).toBeUndefined();
  });
  it('is never added to a card that had none', () => {
    expect(njt107([915, 1133, 12], undefined, false)).toBeUndefined();
  });
});
