/**
 * CIV-7713: a route its agency's file splits into several ids was read from the timetable by one of them: Champaign's weekday 120 is "TEAL EVENING"
 * (30 trips) and "TEAL LATE NIGHT" (16), its card counts all 46, and Studio's first, last and trip counts read 30.
 */
import { describe, expect, it } from 'vitest';
import { withJoinedRouteIds } from './atlasData/joinedRouteIds';
import * as data from './atlasData';
import { agencyFiles } from './splitBuild';
import { splitPaths } from '../shared/mcpSplitStore';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { RouteSummary } from '../shared/mcpStore';

const route = (shortName: string, ...routeIds: string[]) => ({ shortName, name: shortName, routeIds }) as RouteSummary;
/** Trips as [route, days, first stop, last stop, direction]. */
const table = (routes: Array<[string, string | null]>, trips: Array<[number, number, string?, string?, number?]>) => ({
  routes, trips: trips.map(([r, days]) => [r, -1, days, 5, 600, 640, null]), tripDirections: trips.map(t => t[4] ?? 0), ends: trips.map(([, , from = 'A', to = 'B']) => [from, to]), tripEnds: trips.map((_, i) => i),
}) as never;
const ids = (list: RouteSummary[]) => list.map(r => r.routeIds);

describe('every id a card joins', () => {
  const champaign = table([['TEAL EVENING', '120'], ['TEAL LATE NIGHT', '120'], ['TEAL SATURDAY', '120'], ['NAVY', '130']], [[0, 1], [1, 1], [2, 2], [3, 1]]);
  it('adds an id of the same number that runs that day, and none that runs another day', () => {
    expect(ids(withJoinedRouteIds([route('120', 'TEAL EVENING'), route('130', 'NAVY')], champaign, 'Weekday'))).toEqual([['TEAL EVENING', 'TEAL LATE NIGHT'], ['NAVY']]);
  });
  it('never takes an id with a card of its own, or one whose number is on two cards or none', () => {
    const own = [route('120', 'TEAL EVENING'), route('120', 'TEAL LATE NIGHT')];
    expect(withJoinedRouteIds(own, champaign, 'Weekday')).toEqual(own);
    const two = [route('120', 'TEAL EVENING'), route('120', 'OTHER')];
    expect(withJoinedRouteIds(two, champaign, 'Weekday')).toEqual(two);
    expect(ids(withJoinedRouteIds([route('9', 'X')], table([['X', '9'], ['Y', '10'], ['Z', null]], [[1, 1], [2, 1]]), 'Weekday'))).toEqual([['X']]);
  });
  it('takes a shorter run between the card\'s own ends (Champaign\'s GOLDHOPPER), never another bus filed under the same number (Fort McMurray 401AM: another start)', () => {
    const at = (from: string, to: string) => ids(withJoinedRouteIds([route('10', 'GOLD')], table([['GOLD', '10'], ['OTHER', '10']], [[0, 1, 'Lot', 'East'], [0, 1, 'West', 'Square'], [1, 1, from, to]]), 'Weekday'))[0];
    expect(at('Lot', 'Square')).toEqual(['GOLD', 'OTHER']);
    expect(at('Elsewhere', 'Square')).toEqual(['GOLD']);
    expect(at('Lot', 'Elsewhere')).toEqual(['GOLD']);
  });
  it('needs most of its trips to match, the same way', () => {
    const with_ = (...trips: Array<[number, number, string?, string?, number?]>) => ids(withJoinedRouteIds([route('10', 'GOLD')], table([['GOLD', '10'], ['OTHER', '10']], [[0, 1, 'Lot', 'East'], ...trips]), 'Weekday'))[0];
    expect(with_([1, 1, 'Lot', 'East'], [1, 1, 'Lot', 'East'], [1, 1, 'Lot', 'Garage'])).toEqual(['GOLD', 'OTHER']);
    expect(with_([1, 1, 'Lot', 'East'], [1, 1, 'Lot', 'Garage'])).toEqual(['GOLD']);
    expect(with_([1, 1, 'Lot', 'East', 1])).toEqual(['GOLD']);
  });
  it('leaves the list alone with no timetable', () => {
    const list = [route('120', 'TEAL EVENING')];
    expect(withJoinedRouteIds(list, null, 'Weekday')).toBe(list);
  });
  it('the release\'s files carry them, with the added id\'s name, and so does an answer made without those files', async () => {
    const row = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-88.2, 40.1], [-88.1, 40.1]] }, properties: { routeId: 'TEAL EVENING', routeShortName: '120', routeLongName: 'Teal', routeType: 3, day: 'Weekday', directionId: 0, headway: 20, headsign: 'Orchard Downs', headwayByPeriod: { late: 20 }, stopOrder: ['a', 'b'] } };
    const catalog = [{ slug: 'mtd', name: 'MTD', region: 'Illinois' }];
    data.useStore({ ...memoryStore({ catalog: catalog as never, meta: { mtd: { shortName: '', parentAgency: null, timezone: 'America/Chicago' } }, files: { mtd: [row] } as never, index: [], stopped: {} }), timetableIndex: async () => ({ v: 1, shards: 0, headsigns: [], ...(champaign as object) }) as never, timetableShard: async () => ({}) });
    const a = (await data.publicAgencies())[0], files = new Map(await agencyFiles(a));
    expect((files.get(splitPaths.summary('mtd', 'Weekday')) as RouteSummary[])[0].routeIds).toEqual(['TEAL EVENING', 'TEAL LATE NIGHT']);
    expect(files.get(splitPaths.routeNames('mtd'))).toContainEqual(['TEAL LATE NIGHT', '120', 'Teal', 'Bus']);
    expect((await data.routeList(a, 'Weekday'))[0].routeIds).toEqual(['TEAL EVENING', 'TEAL LATE NIGHT']);
  });
});
