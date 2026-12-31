// CIV-7567: a destination's early buses count on the day whose night they belong to (CIV-7522), so its line isn't left off that night's card.
// SEPTA 63 to Overbrook Rail Station at 24439, Sunday: its own count is 0, and four buses leave from 4:22 AM, all on Monday's list.
import { describe, expect, it } from 'vitest';
import { stopRoutePeriodBit } from '../../shared/stopRoutePeriods';
import type { Timetable } from '../../shared/timetable';
import type { GeoJsonFeature } from '../geojson-types';
import { leavingHoursByStop } from '../leavingHoursByStop';
import type { TripList } from '../serviceNight';
import type { StopTripGroup } from '../stopDepartureIndex';
import { signNightsOf, stampStopNightDepartures } from '../stopNightDepartures';

const SUNDAY = 4, WEEKDAY = 1, MONDAY = 8;
/** Trips from stop a to the end stop: [sign, minute it leaves a, its lists]. */
type Trip = [string, number, number, elsewhere?: boolean];
const stamp = (trips: Trip[], rows: Array<[string, string, object]>, { incomplete = [] as TripList[], branch = false, bay = false, ride = 0, elsewhere = false } = {}) => {
  const timetable: Timetable = {
    v: 1, referenceDate: '2027-01-04', days: { Weekday: 'Tuesday', Saturday: 'Saturday', Sunday: 'Sunday' }, places: ['a', 'end', 'first', 'other'], routes: [['r', 'R']], headsigns: [],
    trips: trips.map(([, at, lists, elsewhere]) => [0, -1, lists & 7, [...(ride ? [2, at - ride, at - ride] : []), 0, at, at, elsewhere ? 3 : 1, at + 20, at + 20]]),
  };
  const night = (['Weekday', 'Saturday', 'Sunday'] as const).reduce((bits, day) => bits | stopRoutePeriodBit(day, 'overnight') | stopRoutePeriodBit(day, 'late'), 0);
  const parents = new Map(bay ? [['a1', 'a']] : []);
  const nights = signNightsOf(new Map(trips.map(([headsign], i) => [`t${i}`, [{ shortName: 'R', dirId: '0', headsign } as StopTripGroup]])));
  leavingHoursByStop(
    {
      published: { timetable, lists: trips.map(t => t[2]), ids: trips.map((_, i) => `t${i}`), closedFrom: new Map() },
      nights: { timetable: { ...timetable, trips: [] }, lists: [], ids: [], closedFrom: new Map() },
      feedDays: new Set<TripList>(['Weekday', 'Saturday', 'Sunday', 'Monday']), incomplete: new Set(incomplete), stopNames: new Map(),
    },
    new Map([['a', new Map([['r', night]])], ['end', new Map([['r', 0]])]]), parents, new Map(), new Map(), nights,
  );
  const features = rows.map(([, , own]) => ({ properties: { [Array.isArray(own) ? 'stopLoneDepartures' : branch ? 'stopBranchDepartures' : 'stopOwnDepartures']: { [bay ? 'a1' : 'a']: own } } }) as unknown as GeoJsonFeature);
  stampStopNightDepartures(nights, {
    slots: new Map(features.map((f, i) => [f, { shortName: 'R', dirId: '0', day: rows[i][1] }])), headsignOf: f => rows[features.indexOf(f)][0], absorbedShapesOf: new Map(), childToParent: parents,
  });
  return features.map(f => (elsewhere ? f.properties.stopNightsElsewhere : f.properties.stopNightDepartures));
};
// Sunday evening, then after midnight every half hour until 5:34 on Monday's list.
const sunday: Trip[] = [['Rail', 1380, SUNDAY], ['Rail', 1410, SUNDAY]];
const mondayEarly: Trip[] = [10, 40, 70, 100, 130, 160, 190, 220, 262, 283, 304, 334].map(at => ['Rail', at, WEEKDAY | MONDAY]);

describe('stopNightDepartures (CIV-7567)', () => {
  it('counts a Sunday night\'s last buses, on Monday\'s list, for the destination they go to', () => {
    const [rail] = stamp([...sunday, ...mondayEarly], [['Rail', 'Sunday', { late: 2 }]]);
    expect(rail).toEqual({ a: [1570, 1774, 8] });
  });
  it('counts none for a destination with no bus that night, whatever another destination has', () => {
    const [mall] = stamp([...sunday, ...mondayEarly, ['Mall', 1390, SUNDAY]], [['Mall', 'Sunday', { late: 1 }], ['Rail', 'Sunday', { late: 2 }]]);
    expect(mall).toBeUndefined();
  });
  it('gives 0 where every early bus on the day\'s own list belongs to the night before', () => {
    const saturday: Trip[] = [1380, 1410, 1450, 1480, 1510, 1540, 1570, 1600, 1630, 1660].map(at => ['Rail', at, 2]);
    const out = stamp([...saturday, ...[130, 160, 190, 220].map((at): Trip => ['Rail', at, SUNDAY]), ['Rail', 600, SUNDAY]], [['Rail', 'Sunday', { overnight: 4, midday: 1 }], ['Rail', 'Saturday', { late: 2, overnight: 6 }]]);
    expect(out).toEqual([{ a: 0 }, undefined]);
  });
  // CTA 77 to Belmont & Halsted at 9225: Saturday's early list is Friday night's, and Saturday night's last buses are on Sunday's.
  it('gives the night\'s own buses where the day\'s list has others', () => {
    const friday = [1380, 1410, 1440, 1470, 1500, 1530, 1560, 1590, 1620, 1650, 1680, 1695].map((at): Trip => ['Rail', at, WEEKDAY]);
    const out = stamp([...friday, ...[1380, 1410, 1440, 1470, 1500, 1530, 1560, 1590, 1620, 1650].map((at): Trip => ['Rail', at, 2]), ...[240, 255].map((at): Trip => ['Rail', at, 2]),
      ...[240, 255, 280, 310, 330, 350].map((at): Trip => ['Rail', at, SUNDAY]), ['Rail', 700, 2], ['Rail', 700, SUNDAY]],
      [['Rail', 'Weekday', { overnight: 6 }], ['Rail', 'Saturday', { overnight: 6 }]]);
    expect(out[1]).toEqual({ a: [1560, 1790, 10] });
  });
  it('keeps the count where the night before has no row for the destination, so no bus is on no card', () => {
    const saturday: Trip[] = [1380, 1410, 1450, 1480, 1510, 1540, 1570, 1600, 1630, 1660].map(at => ['Rail', at, 2]);
    expect(stamp([...saturday, ...[130, 160, 190, 220].map((at): Trip => ['Rail', at, SUNDAY]), ['Rail', 600, SUNDAY]], [['Rail', 'Sunday', { overnight: 4, midday: 1 }], ['Mall', 'Saturday', { midday: 2 }]])).toEqual([undefined, undefined]);
  });
  // SEPTA 63 to Lankenau at 24351: its one early bus is Saturday night's, and Saturday's card has only the route's own line, which counts it.
  it('moves them where the night before lists no destination of the route, since the route\'s own line counts them', () => {
    const saturday: Trip[] = [1380, 1410, 1450, 1480, 1510, 1540, 1570, 1600, 1630, 1660].map(at => ['Rail', at, 2]);
    expect(stamp([...saturday, ...[130, 160, 190, 220].map((at): Trip => ['Rail', at, SUNDAY]), ['Rail', 600, SUNDAY]], [['Rail', 'Sunday', { overnight: 4, midday: 1 }]])).toEqual([{ a: 0 }]);
  });
  // CTA 77 to Belmont & Halsted at 9245: Saturday's own 4:37 AM bus stays its own, in the hour that night has 4:23 and 4:52. King County 4's rule (CIV-7449).
  it('gives no count of its own where an hour holds two mornings\' buses', () => {
    const evening: Trip[] = [1380, 1410, 1470, 1530].map(at => ['Halsted', at, 2]), night: Trip[] = [144, 174, 204, 234, 263, 292, 320, 340].map(at => ['Halsted', at, SUNDAY]);
    expect(stamp([...evening, ...night], [['Halsted', 'Saturday', { late: 4 }]])[0]).toEqual({ a: [1584, 1780, 8] });
    expect(stamp([...evening, ...night, ['Halsted', 277, 2]], [['Halsted', 'Saturday', { late: 4, overnight: 1 }]])[0]).toEqual({ a: null });
    expect(stamp([...evening, ...night.filter(t => Math.floor(t[1] / 60) !== 4), ['Halsted', 277, 2]], [['Halsted', 'Saturday', { late: 4, overnight: 1 }]])[0]).toEqual({ a: [1584, 1780, 7] });
  });
  it('is not known where Monday isn\'t read whole, so the row stays', () => {
    expect(stamp([...sunday, ...mondayEarly], [['Rail', 'Sunday', { late: 2 }]], { incomplete: ['Monday'] })).toEqual([{ a: null }]);
  });
  // New Orleans 3 at 1291, Weekday: the day's buses read "Main Library-CBD" and the night's "Main Lib.", which has no row there. Both end at Elk Pl.
  describe('night buses under a sign with no row', () => {
    const day: Trip[] = [600, 660].map(at => ['Library-CBD', at, WEEKDAY]), rows: Array<[string, string, object]> = [['Library-CBD', 'Weekday', { midday: 2 }]];
    const night = (elsewhere: boolean): Trip[] => [1535, 1575, 1615, 267, 307, 347].map(at => ['Lib.', at, WEEKDAY, elsewhere]);
    it('is not known for a row whose buses go to the same last stop, so its line stays', () => {
      expect(stamp([...day, ...night(false)], rows)).toEqual([{ a: null }]);
    });
    it('is none for a row whose buses go somewhere else', () => {
      expect(stamp([...day, ...night(true)], rows)).toEqual([undefined]);
    });
    // LA Metro 51 at 5506, Saturday: the line to Avalon Station is all that shows the 2:22 and 3:22 AM buses to Avalon / Florence.
    it('says where they go for a row that goes somewhere else, and that a row going there covers them', () => {
      expect(stamp([...day, ...night(true)], rows, { elsewhere: true })).toEqual([{ a: ['other'] }]);
      expect(stamp([...day, ...night(false)], rows, { elsewhere: true })).toEqual([undefined]);
      expect(stamp([...day, ['Mall', 660, WEEKDAY, true], ...night(true)], [...rows, ['Mall', 'Weekday', { midday: 1 }]], { elsewhere: true })).toEqual([{ a: ['other'] }, { a: [] }]);
    });
    it('says nothing of a sign\'s day buses, and that a row which counts the night ones covers them', () => {
      expect(stamp([...day, ['Lib.', 700, WEEKDAY, true], ...night(false)], rows, { elsewhere: true })).toEqual([undefined]);
      expect(stamp([...day, ...night(true)], [...rows, ['Lib.', 'Weekday', { overnight: 6 }]], { elsewhere: true })).toEqual([{ a: ['other'] }, { a: [] }]);
    });
    it('reads a row listed only for its lone trips as going there too (LA Metro 111 to Pacific / Florence at 1433)', () => {
      expect(stamp([...day, ...night(true)], [...rows, ['Lib.', 'Weekday', [1535]]], { elsewhere: true })).toEqual([{ a: ['other'] }, { a: [] }]);
    });
    it('is none where the other sign has its own row, which counts them', () => {
      expect(stamp([...day, ...night(false)], [...rows, ['Lib.', 'Weekday', { overnight: 6 }]])[0]).toBeUndefined();
    });
  });
  it('leaves a count alone where the timetable\'s own day has none of its buses (another weekday\'s)', () => {
    expect(stamp(sunday, [['Rail', 'Weekday', { overnight: 3 }]])).toEqual([undefined]);
  });
  it('reads a stop only a branch serves, and a station\'s one bay, the same way', () => {
    expect(stamp([...sunday, ...mondayEarly], [['Rail', 'Sunday', {}]], { branch: true, bay: true })).toEqual([{ a1: [1570, 1774, 8] }]);
  });
});

// The buses that really leave between 2 and 6 AM after each day's evening, read off the service days themselves and not through the night
// rule: Saturday night's are the ones leaving on Sunday's date. The card's count (the night's, else the row's own) has to be theirs.
describe('the night count against the timetable\'s own service days', () => {
  const EVENING = [1290, 1320, 1350, 1380, 1410], every = (gap: number) => Array.from({ length: Math.floor(355 / gap) + 1 }, (_, i) => i * gap);
  const EARLY = { Weekday: every(30), Saturday: every(35), Sunday: every(50) }, LISTS = { Weekday: WEEKDAY | MONDAY, Saturday: 2, Sunday: SUNDAY };
  const days = ['Weekday', 'Saturday', 'Sunday'] as const, NEXT = { Weekday: 'Weekday', Saturday: 'Sunday', Sunday: 'Weekday' } as const;
  const isNight = (minute: number) => minute >= 120 && minute < 360;
  it.each([
    ['a stop on the line', {}], ['a stop only a branch serves', { branch: true }], ['a station\'s one bay', { bay: true }], ['a stop far down the line, where the last ones come after 6', { ride: 25 }],
  ])('%s, with the early buses on the next day\'s list', (_, kind: { branch?: boolean; bay?: boolean; ride?: number }) => {
    const ride = kind.ride ?? 0;
    const at = (day: typeof days[number]) => EARLY[day].map(minute => minute + ride);
    const trips = days.flatMap(day => [...at(day), ...EVENING].map((minute): Trip => ['Rail', minute, LISTS[day]]));
    const own = days.map(day => at(day).filter(isNight).length);
    const out = stamp(trips, days.map((day, i) => ['Rail', day, { overnight: own[i] }]), kind);
    const real = days.map(day => at(NEXT[day]).filter(isNight));
    expect(new Set(real.map(buses => buses.length)).size).toBeGreaterThan(1);
    expect(days.map((_day, i) => { const night = Object.values(out[i] ?? {})[0] as number[] | undefined; return night ? night[2] : own[i]; })).toEqual(real.map(buses => buses.length));
    // Where the night has its own entry, its first and last are the real ones.
    days.forEach((_day, i) => { const night = Object.values(out[i] ?? {})[0] as number[] | undefined; if (night) expect([night[0] - 1440, night[1] - 1440]).toEqual([real[i][0], real[i][real[i].length - 1]]); });
    expect([out[1], out[2]].every(Boolean)).toBe(true);
  });
  it('a night written past 24:00 is on its own day already, so the row\'s count stands', () => {
    const trips = days.flatMap(day => [...EVENING, ...EARLY[NEXT[day]].map(minute => minute + 1440)].map((minute): Trip => ['Rail', minute, LISTS[day]]));
    const own = days.map(day => EARLY[NEXT[day]].filter(isNight).length);
    expect(stamp(trips, days.map((day, i) => ['Rail', day, { overnight: own[i] }]))).toEqual([undefined, undefined, undefined]);
  });
});
