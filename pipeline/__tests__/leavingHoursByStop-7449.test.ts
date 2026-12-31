import { describe, expect, it } from 'vitest';
import { LEFT_OUT, MORNING, countLeavesOneOut, leavingHoursIn, routeLeavesIn, stopsCountTwoMornings } from '../../shared/leavingHours';
import { stopRoutePeriodBit } from '../../shared/stopRoutePeriods';
import type { Timetable } from '../../shared/timetable';
import { leavingHoursByStop as byStop } from '../leavingHoursByStop';
import { DAY_TYPES, type DayType } from '../../shared/dayTypes';
import type { TripList } from '../serviceNight';
import { LIST_BIT } from '../timetable';

// One route: 7:00 a -> st (bays x then y) -> end; a Saturday trip at 9:00; visits are [place, departure, arrival].
const timetable = (extra: Partial<Timetable> = {}): Timetable => ({
  v: 1, referenceDate: '2027-01-04', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: null }, places: ['a', 'st', 'end'], routes: [['r', 'R']], headsigns: [],
  trips: [[0, -1, 1, [0, 420, 420, 1, 430, 430, 1, 432, 432, 2, 440, 440]], [0, -1, 2, [0, 540, 540, 2, 560, 560]]],
  childStops: { x: [0, 1], y: [0, 2] }, ...extra,
});
// A timetable's trips on their own lists, with the Monday's trips it has no room for beside it.
const listed = (t: Timetable, lists = t.trips.map(x => x[2])) => ({ timetable: t, lists, closedFrom: new Map<number, number>() });
const stopNames = new Map([['end', 'End'], ['b', 'Bee']]);
const leavingHoursByStop = (t: Timetable, ...rest: Parameters<typeof byStop> extends [unknown, ...infer R] ? R : never) =>
  byStop({ published: listed(t), nights: listed({ ...t, trips: [], childStops: undefined, noPickup: undefined }), feedDays: new Set<TripList>(['Weekday', 'Saturday']), stopNames }, ...rest);
const am = stopRoutePeriodBit('Weekday', 'amPeak'), sat = stopRoutePeriodBit('Saturday', 'midday');
const bits = (over: Record<string, number | undefined> = {}) => new Map(Object.entries({ a: am | sat, st: am, x: am, y: am, end: 0, ...over }).flatMap(([stop, b]) => (b === undefined ? [] : [[stop, new Map([['r', b]])] as const])));
const parents = new Map([['x', 'st'], ['y', 'st'], ['only', 'end']]);
const coords = new Map(['a', 'st', 'end'].map((id, i) => [id, { lat: 43 + i / 100, lon: -79 }] as const));

describe('leavingHoursByStop (CIV-7449)', () => {
  it('counts each bus where people can board and ride on, once at a station', () => {
    const out = leavingHoursByStop(timetable(), bits(), parents, coords).r;
    expect(leavingHoursIn(out.a[0], 'amPeak')).toEqual({ 7: 1 });
    expect(leavingHoursIn(out.a[1], 'midday')).toEqual({ 9: 1 });
    expect(leavingHoursIn(out.st[0], 'amPeak')).toEqual({ 7: 1 });
    expect(leavingHoursIn(out.x[0], 'amPeak')).toEqual({ 7: 1 });
    expect(out.end).toEqual(['', '', '']);
  });
  it('leaves out a stop where nobody may board', () => {
    const out = leavingHoursByStop(timetable({ noPickup: [0, 1, 0, 2] }), bits({ st: 0, x: 0, y: 0 }), parents, coords).r;
    expect([out.st[0], out.x[0], out.y[0]]).toEqual(['', '', '']);
  });
  it('says where a departure is left out: a time the feed leaves blank, and a station\'s second bay in a row', () => {
    const out = leavingHoursByStop(timetable(), bits(), parents, coords, new Map([['a', new Map([['r', sat]])]])).r;
    expect(out.a[LEFT_OUT]).toBe(sat.toString(36));
    expect(out.st[LEFT_OUT]).toBe(am.toString(36));
    expect(out.end).toHaveLength(3);
  });
  it('is not known where a bus leaves only on another weekday, or where nothing proves a zero', () => {
    const pm = stopRoutePeriodBit('Weekday', 'pmPeak');
    const out = leavingHoursByStop(timetable(), bits({ a: am | pm | sat, end: undefined }), parents, coords).r;
    expect(leavingHoursIn(out.a[0], 'pmPeak')).toBeNull();
    expect(leavingHoursIn(out.a[0], 'amPeak')).toEqual({ 7: 1 });
    expect(leavingHoursIn(out.end[2], 'midday')).toBeNull();
  });
  it('gives the one bay of a station its station\'s buses', () => {
    const out = leavingHoursByStop(timetable(), new Map([...bits(), ['only', new Map([['r', 0]])]]), parents, coords).r;
    expect(out.only).toEqual(out.end);
  });
  it('counts a bus looping round a block once, and one on its way back twice (CIV-6721)', () => {
    // a -> st -> end -> st -> a goes back the way it came; a -> st -> b -> st -> end loops and carries on.
    const run = (places: string[]) => leavingHoursByStop(
      { ...timetable({ childStops: undefined }), places: ['a', 'st', 'end', 'b'], trips: [[0, -1, 1, places.flatMap((id, i) => [['a', 'st', 'end', 'b'].indexOf(id), 420 + i * 5, 420 + i * 5])]] },
      new Map(['a', 'st', 'end', 'b'].map(id => [id, new Map([['r', am]])])), new Map(),
      new Map([['a', { lat: 43, lon: -79 }], ['st', { lat: 43.01, lon: -79 }], ['b', { lat: 43.01, lon: -78.99 }], ['end', { lat: 43.02, lon: -79 }]]),
    ).r;
    expect(leavingHoursIn(run(['a', 'st', 'end', 'st', 'a']).st[0], 'amPeak')).toEqual({ 7: 2 });
    expect(leavingHoursIn(run(['a', 'st', 'b', 'st', 'end']).st[0], 'amPeak')).toEqual({ 7: 1 });
    // The bus it counts once leaves twice, which the entry says; the one counted twice has nothing left out.
    expect(run(['a', 'st', 'b', 'st', 'end']).st[LEFT_OUT]).toBe(am.toString(36));
    expect(run(['a', 'st', 'end', 'st', 'a']).st[LEFT_OUT]).toBeUndefined();
  });
  it('is not known at a stop only another weekday\'s buses leave from, on a card with others too', () => {
    const evening = stopRoutePeriodBit('Weekday', 'evening');
    const saved = leavingHoursByStop(timetable(), new Map([...bits(), ['friday', new Map([['r', evening]])]]), parents, coords);
    expect(leavingHoursIn(saved.r.friday[0], 'evening')).toBeNull();
    expect(leavingHoursIn(saved.r.friday[0], 'midday')).toEqual({});
    expect(routeLeavesIn(saved, ['r'], ['a', 'friday'], () => null, 'Weekday', 'evening')).toBeNull();
    expect(routeLeavesIn(saved, ['r'], ['a', 'friday'], () => null, 'Weekday', 'amPeak')).toEqual({ 7: 1 });
  });
  it('is not known at one bay only another weekday\'s buses use, where the station has others', () => {
    const saved = leavingHoursByStop(timetable({ childStops: undefined }), new Map([...bits(), ['z', new Map([['r', am]])]]), new Map([...parents, ['z', 'st']]), coords).r;
    expect(leavingHoursIn(saved.z[0], 'amPeak')).toBeNull();
  });
  // [stop times], one route each way; SEPTA 108 at Airport Terminal A and TTC 112 at stop 14721, both on Sunday, 2-6 AM.
  const sundayNight = (sunday: number[], monday: number[], direction = 0) => {
    const trips = (starts: number[], mask: number): Timetable['trips'] => starts.map(s => [0, -1, mask, [0, s, s, 1, s + 30, s + 30, 2, s + 60, s + 60]]);
    const own: Timetable = { ...timetable({ childStops: undefined }), trips: trips(sunday, 4), tripDirections: sunday.map(() => 0) };
    const next: Timetable = { ...own, trips: trips(monday, 0), tripDirections: monday.map(() => direction) };
    const night = stopRoutePeriodBit('Weekday', 'overnight') | (sunday.some(s => s >= 1560) ? stopRoutePeriodBit('Sunday', 'overnight') : 0) | stopRoutePeriodBit('Sunday', 'evening');
    const out = byStop({ published: listed(own), nights: listed(next, monday.map(() => 8)), feedDays: new Set<TripList>(['Weekday', 'Sunday', 'Monday']), stopNames }, new Map(['a', 'st', 'end'].map(id => [id, new Map([['r', id === 'end' ? 0 : night]])])), new Map(), coords).r;
    return leavingHoursIn(out.st[2], 'overnight');
  };
  it('counts Monday\'s early buses in Sunday\'s night where the route runs at night that way (CIV-7522)', () => {
    expect(sundayNight([1200], [174, 229])).toEqual({ 27: 1, 28: 1 });
    expect(sundayNight([1200, 1570, 1650], [310])).toEqual({ 26: 1, 28: 1, 29: 1 });
    expect(sundayNight([1200, 1570], [310])).toEqual({ 26: 1 }); // after a wait of three hours, it starts Monday
  });
  it('leaves Monday\'s first buses out of Sunday\'s night where it doesn\'t, or only does the other way', () => {
    expect(sundayNight([1200], [310])).toEqual({});
    expect(sundayNight([1200, 1570, 1650], [310], 1)).toEqual({ 26: 1, 28: 1 });
  });
  it('is not known where the real Friday or Monday isn\'t read whole (TTC 301 at stop 5187, Saturday 6-7 AM)', () => {
    const run = (s: number, mask: number): Timetable['trips'][number] => [0, -1, mask, [0, s, s, 1, s + 10, s + 10, 2, s + 20, s + 20]];
    const own: Timetable = { ...timetable({ childStops: undefined }), trips: [run(1800, 1), run(300, 1), run(1800, 2), run(1200, 4)], tripDirections: [0, 0, 0, 0] };
    const all = DAY_TYPES.reduce((b, d) => b | stopRoutePeriodBit(d, 'amPeak'), stopRoutePeriodBit('Weekday', 'overnight') | stopRoutePeriodBit('Sunday', 'evening'));
    const at = (incomplete?: ReadonlySet<TripList>) => byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), incomplete, stopNames }, new Map(['a', 'st', 'end'].map(id => [id, new Map([['r', id === 'end' ? 0 : all]])])), new Map(), coords).r.st;
    expect(leavingHoursIn(at()[1], 'amPeak')).toEqual({});
    expect(leavingHoursIn(at(new Set(['Friday']))[1], 'amPeak')).toBeNull();
    // Friday runs a holiday's service there, whose last bus no typical weekday has: Saturday's own night still says so.
    own.trips = own.trips.slice(1);
    own.tripDirections = [0, 0, 0];
    expect(leavingHoursIn(at(new Set(['Friday']))[1], 'amPeak')).toBeNull();
    expect(leavingHoursIn(at(new Set(['Monday']))[2], 'overnight')).toBeNull();
  });
  it('keeps a Saturday\'s early bus on Saturday unless the night before shows one to the same place, by name (CIV-7522, SEPTA 68)', () => {
    const run = (s: number, mask: number, end: number): Timetable['trips'][number] => [0, -1, mask, [0, s, s, 1, s + 30, s + 30, end, s + 60, s + 60]];
    const saturday = (names: Array<[string, string]>, ends = [3, 3]) => {
      // The weekday's night: 24:30 to 28:50, the last within 30 minutes of both of Saturday's, and two between them back to `a`. Saturday's own early buses go to `end` at 5:00 and 5:10.
      const own: Timetable = { ...timetable({ childStops: undefined }), places: ['a', 'st', 'end', 'b'], trips: [run(1470, 1, ends[0]), run(1560, 1, 0), run(1650, 1, 0), run(1730, 1, ends[1]), run(300, 2, 2), run(310, 2, 2)], tripDirections: [0, 0, 0, 0, 0, 0] };
      const night = stopRoutePeriodBit('Weekday', 'overnight') | stopRoutePeriodBit('Weekday', 'evening') | stopRoutePeriodBit('Saturday', 'overnight');
      return leavingHoursIn(byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), stopNames: new Map(names) },
        new Map([['st', new Map([['r', night]])]]), new Map(), coords).r.st[1], 'overnight');
    };
    expect(saturday([['end', 'End'], ['b', 'Bee']])).toEqual({ 29: 2 }); // none goes there: both stay, counted, never "not known"
    expect(saturday([['end', 'End'], ['b', 'End']])).toEqual({ 29: 1 }); // two stops of one name: one bus stands for one, from 2 AM on
    expect(saturday([['end', 'End'], ['b', 'Bee']], [3, 2])).toEqual({ 29: 1 });
  });
  // King County 4 at 41255: Saturday's 4:41, 5:11 and 5:40 go where no Friday night bus does; Sunday's 4:30, 5:00 and 5:30 are Saturday's night.
  it('is not known in an hour that holds two mornings\' buses one way, on Saturday; two directions\' or a weekday\'s add up', () => {
    const overnight = (day: 0 | 1 | 2, runs: Array<[start: number, mask: number, direction: number]>) => {
      const own: Timetable = { ...timetable({ childStops: undefined }), trips: runs.map(([s, mask]) => [0, -1, mask, [0, s, s, 1, s + 1, s + 1, 2, s + 20, s + 20]]), tripDirections: runs.map(r => r[2]) };
      const all = DAY_TYPES.reduce((b, d) => b | stopRoutePeriodBit(d, 'overnight') | stopRoutePeriodBit(d, 'late') | stopRoutePeriodBit(d, 'evening'), 0);
      return leavingHoursIn(byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), stopNames },
        new Map([['st', new Map([['r', all]])]]), new Map(), coords).r.st[day], 'overnight');
    };
    const evening = (direction: number): Array<[number, number, number]> => [1200, 1500, 1580, 1640].map(s => [s, 2, direction]);
    const saturday: Array<[number, number, number]> = [280, 310, 339].map(s => [s, 2, 0]), sunday = (direction: number): Array<[number, number, number]> => [269, 299, 329].map(s => [s, 4, direction]);
    expect(overnight(1, [...saturday, ...evening(0), ...sunday(0)])).toBeNull();
    expect(overnight(1, [...evening(0), ...sunday(0)])).toEqual({ 26: 1, 27: 1, 28: 1, 29: 2 });
    expect(overnight(1, [...saturday, ...evening(1), ...sunday(1)])).toEqual({ 26: 1, 27: 1, 28: 2, 29: 4 });
    expect(overnight(2, [...saturday, ...evening(0), ...sunday(0)])).toEqual({}); // Sunday's early buses are Saturday's night
    expect(overnight(0, [1200, 1500, 1580, 1640, 300, 339].map(s => [s, 1, 0]))).not.toBeNull();
  });
  it('says a second call after midnight on the days either side of that night too', () => {
    const own: Timetable = { ...timetable({ childStops: undefined }), places: ['a', 'st', 'b', 'end'], trips: [[0, -1, 4, [0, 280, 280, 1, 290, 290, 2, 292, 292, 1, 295, 295, 3, 310, 310]]], tripDirections: [0] };
    const night = stopRoutePeriodBit('Sunday', 'overnight');
    const st = byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), stopNames }, new Map([['st', new Map([['r', night]])]]), new Map(), coords).r.st;
    expect(parseInt(st[LEFT_OUT], 36) & night).toBe(night);
    expect(parseInt(st[LEFT_OUT], 36) & stopRoutePeriodBit('Saturday', 'overnight')).not.toBe(0);
  });
  // MiWay 48 at 0057 on Saturday: 3, its night's 2:03 beside two of its own 5 AM buses, when Sunday morning has 2.
  it('says where a day\'s hours after midnight are neither of its mornings\' buses, on that day only', () => {
    const marks = (runs: Array<[start: number, mask: number, direction: number]>) => {
      const own: Timetable = { ...timetable({ childStops: undefined }), trips: runs.map(([s, mask]) => [0, -1, mask, [0, s, s, 1, s + 1, s + 1, 2, s + 20, s + 20]]), tripDirections: runs.map(r => r[2]) };
      const all = DAY_TYPES.reduce((b, d) => b | stopRoutePeriodBit(d, 'overnight') | stopRoutePeriodBit(d, 'late') | stopRoutePeriodBit(d, 'evening'), 0);
      return byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), stopNames },
        new Map([['st', new Map([['r', all]])]]), new Map(), coords).r.st;
    };
    const mixed = marks([[1200, 2, 0], [1500, 2, 0], [1562, 2, 0], [310, 2, 1], [339, 2, 1]]);
    expect(leavingHoursIn(mixed[1], 'overnight')).toEqual({ 26: 1, 29: 2 });
    expect(mixed[LEFT_OUT]).toBe(stopRoutePeriodBit('Saturday', 'overnight').toString(36));
    expect(marks([[1200, 2, 0], [1500, 2, 0], [1562, 2, 0]])[LEFT_OUT]).toBeUndefined();
    expect(marks([[1200, 1 | LIST_BIT.Friday, 0], [1500, 1 | LIST_BIT.Friday, 0], [1562, 1 | LIST_BIT.Friday, 0], [310, 1, 1], [339, 1, 1]])[LEFT_OUT]).toBeUndefined();
    // MBTA 39 at 175: Saturday morning has the 2:00 AM bus only a Friday runs, and three of its own.
    expect(marks([[319, 2, 1], [334, 2, 1], [349, 2, 1], [1560, LIST_BIT.Friday, 0]])[LEFT_OUT]).toBe(stopRoutePeriodBit('Saturday', 'overnight').toString(36));
    // Houston 800 at 25054 (CIV-7863): Sunday's early buses are Saturday's night, and Monday's start Monday, so Sunday's hours hold none though some leave either morning.
    const houston = marks([[1200, 2, 0], [1590, 2, 0], [1640, 2, 0], [219, 4, 0], [237, 4, 0], [1200, 4, 0], [222, LIST_BIT.Monday, 0], [240, LIST_BIT.Monday, 0]]);
    expect(leavingHoursIn(houston[2], 'overnight')).toEqual({});
    expect(parseInt(houston[LEFT_OUT], 36) & stopRoutePeriodBit('Sunday', 'overnight')).not.toBe(0);
    // With buses on only one of the two mornings, none is the other's own answer.
    expect(marks([[1200, 4, 0], [310, LIST_BIT.Monday, 0]])[LEFT_OUT]).toBeUndefined();
  });
  // TriMet 100 at Lloyd Center, Sunday 2-6 AM: eastbound's hours are Sunday's own trains, westbound's are Monday's. The card added them up: 9, when 6 and 10 leave.
  it('says which morning each stop\'s hours are where a route\'s stops differ, and nothing where they don\'t (CIV-7878)', () => {
    const marks = (runs: Array<[start: number, mask: number, direction: number]>, numbers = ['R', 'R']) => {
      const own: Timetable = { ...timetable({ childStops: undefined }), places: ['a', 'east', 'west', 'end'], routes: [['r0', numbers[0]], ['r1', numbers[1]]],
        trips: runs.map(([s, mask, direction]) => [direction, -1, mask, [0, s, s, 1 + direction, s + 1, s + 1, 3, s + 20, s + 20]]), tripDirections: runs.map(r => r[2]) };
      const all = DAY_TYPES.reduce((b, d) => b | stopRoutePeriodBit(d, 'overnight') | stopRoutePeriodBit(d, 'late') | stopRoutePeriodBit(d, 'evening'), 0);
      return byStop({ published: listed(own), nights: listed({ ...own, trips: [] }), feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday', 'Friday']), stopNames },
        new Map([['east', new Map([['r0', all]])], ['west', new Map([['r1', all]])]]), new Map(), coords);
    };
    const { Monday } = LIST_BIT;
    const east: Array<[number, number, number]> = [[1200, 2, 0], [289, 4, 0], [1200, 4, 0], [353, Monday, 0]];
    // Westbound runs through both nights, so its early buses are the night before's: Sunday's hours hold Monday's 3:19 and 4:01, not its own 3:35, 4:07 and 4:28.
    const nights: Array<[number, number, number]> = [1440, 1470, 1500, 1530, 1560].flatMap(t => [[t, 2, 1], [t, 4, 1]] as Array<[number, number, number]>);
    const west: Array<[number, number, number]> = [[1200, 2, 1], [1200, 4, 1], ...nights, [1620, 2, 1], [1600, 4, 1], [215, 4, 1], [247, 4, 1], [268, 4, 1], [199, Monday, 1], [241, Monday, 1]];
    const both = marks([...east, ...west]), nights36 = (stopRoutePeriodBit('Saturday', 'overnight') | stopRoutePeriodBit('Sunday', 'overnight')).toString(36);
    expect(leavingHoursIn(both.r0.east[2], 'overnight')).toEqual({ 28: 1 });
    expect(leavingHoursIn(both.r1.west[2], 'overnight')).toEqual({ 26: 2, 27: 1, 28: 1 });
    expect([both.r0.east[MORNING], both.r1.west[MORNING]]).toEqual([`0.${nights36}`, `${nights36}.0`]);
    // Saturday differs too: eastbound's 4:49 on Sunday starts its own day, and westbound's three end Saturday's night.
    const two = (day: DayType, stops: string[]) => stopsCountTwoMornings(both, ['r0', 'r1'], stops, day, 'overnight');
    expect([two('Sunday', ['east', 'west']), two('Sunday', ['east']), two('Sunday', ['west']), two('Saturday', ['east', 'west']), two('Weekday', ['east', 'west'])]).toEqual([true, false, false, true, false]);
    // The text before it holds its place, and says nothing is left out.
    expect(countLeavesOneOut(both, ['r0', 'r1'], ['east', 'west'], 'Sunday', 'overnight')).toBe(false);
    for (const alone of [marks(east), marks(west), marks([...east, ...west], ['R', 'S'])]) for (const texts of Object.values(alone).flatMap(stops => Object.values(stops))) expect(texts[MORNING]).toBeUndefined();
  });
  it('counts trips alike in every stop and time once, and two directions at one minute as two buses', () => {
    const way = (direction: number) => (direction ? [2, 420, 420, 1, 430, 430, 0, 440, 440] : [0, 420, 420, 1, 430, 430, 2, 440, 440]);
    const at = (directions: number[]) => leavingHoursByStop({ ...timetable({ childStops: undefined }), trips: directions.map(d => [0, -1, 1, way(d)]), tripDirections: directions }, bits({ x: undefined, y: undefined }), new Map(), coords).r;
    expect(leavingHoursIn(at([0, 0]).st[0], 'amPeak')).toEqual({ 7: 1 });
    expect(leavingHoursIn(at([0, 1]).st[0], 'amPeak')).toEqual({ 7: 2 });
  });
});
