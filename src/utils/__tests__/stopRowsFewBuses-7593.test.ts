/**
 * CIV-7593 (CIV-4832 B, Ryan: "Stop card rows read their own buses at that stop, with a number only when 3 or more buses come there"):
 * whatever gave a stop card row its words, 1 or 2 of its buses in a part of the day show no wait. Rows are from the week of December 28, 2026.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';
import { FEW_BUSES_KEPT_AS_MAIN } from '../../../shared/fewBusesKeptAsMain';
import { dropWaitsOfFewBuses, mostBusesHere, rowBusesHere, savedBusesHere, stationsOfPoints, stopsCountedOnce, tooFewForWait, unshownBusesHere, untimedBusesHere, withoutWait } from '../../../shared/stopFewBuses';
import { buildStopRoutes, stopRouteLineHeadway, stopRowHeadway, type StopBranch } from '../../../shared/stopRoutes';
import { stopRowWords } from '../../../shared/stopRowText';

const FIXTURE: Record<string, GeoJSON.Feature[]> = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/few-buses-civ7593.json'), 'utf8'));
// The buses the build saves for the fixture's rows (pipeline/fewBuses.ts), from the same timetables: minutes by row, stop and part of the day.
const SAVED: Record<string, Record<string, Record<string, (number | [number, string])[]>>> = {
  'the-rapid 33|Central Station': { 8441: { amPeak: [495], pmPeak: [1073, 1133] } },
  'pace-bus 411|Village Crossing/Jewel-Osco': { '411v0005': { pmPeak: [902] } },
  'wmata Y|Mt Vernon Sq': { STN_C11: { late: [1390, 1417] }, STN_C15: { late: [1382] } },
  'njt 114|DUNELLEN': { 4570: { amPeak: [385], pmPeak: [942, 1023], evening: [1322, 1375] } },
  'pace-bus 552|Elgin Transportation Center - Bus Stop A': { '552s0025': { amPeak: [484, 514], evening: [1144] } },
  'lacmta 62|Civic Center / Ibex': { 13597: { evening: [1264] }, 7345: { evening: [[1271, 't1264']] } }, // one bus, at two of the card's stops
};
const saved = (byStop: Record<string, Record<string, (number | [number, string])[]>>, destination = '') => Object.fromEntries(Object.entries(byStop).map(([stop, periods]) =>
  [stop, Object.fromEntries(Object.entries(periods).map(([period, minutes]) => [period, minutes.map(m => typeof m === 'number' ? { minute: m, trip: `t${m}`, destination } : { minute: m[0], trip: m[1], destination })]))]));
const plain = (s: string | undefined) => s?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

function row(name: string, stops: string[], day: string, period: TimePeriod, to: string, points: GeoJSON.Feature[] = [], more: Partial<ShapeProperties> = {}) {
  const slug = name.split(' ')[0], features = FIXTURE[name].map(f => {
    const buses = SAVED[`${name}|${f.properties?.headsign}`];
    return buses ? { ...f, properties: { ...f.properties, stopFewBuses: saved(buses), ...more } } : f;
  });
  const branch = buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(stops) },
    routesByAgency: { [slug]: new Set(features.map(f => (f.properties as ShapeProperties).routeId as string)) },
    layers: { [slug]: { type: 'FeatureCollection', features: [...features, ...points] } },
    day, period, branchReadings: true,
  }).flatMap(r => r.branches).find(b => b.headsign === to)!;
  const hw = stopRowHeadway(branch, period);
  return plain(stopRowWords({ hw, periodText: branch.periodText, tripsText: branch.tripsText }, period).label) ?? `every ${hw}`;
}

describe('a stop card row with 1 or 2 buses gives its trips, not a wait (CIV-7593)', () => {
  it('The Rapid 33 at 8441: its branch said "every 30 min until 4:42 PM", and its 2 buses leave after 5', () => {
    expect(row('the-rapid 33', ['8441'], 'Weekday', 'pmPeak', 'Central Station')).toBe('2 trips from 5–7 PM');
  });
  it('a bus with no time at a stop on the card may be a third, so the row keeps its number (Glendale Beeline 3 at Harvard & Louise)', () => {
    const at = (trip: string) => row('the-rapid 33', ['8441'], 'Weekday', 'pmPeak', 'Central Station', [], { stopUntimedBuses: { 8441: { pmPeak: [trip] } } });
    expect(at('another')).toBe('every 30 min until 4:42 PM, then every 77 min');
    expect(at(`t${SAVED['the-rapid 33|Central Station'][8441].pmPeak[0]}`)).toBe('2 trips from 5–7 PM');
  });
  it('Pace 411 at 411v0005: 1 bus to Village Crossing; the 3 to the garage, which has no line, only let people off there', () => {
    expect(row('pace-bus 411', ['411v0005'], 'Weekday', 'pmPeak', 'Village Crossing/Jewel-Osco')).toBe('1 trip from 3–4 PM');
  });
  it('LA Metro 62 to Civic Center / Ibex beside stop 13597: its own words count 4 trips, so it keeps its number', () => {
    expect(row('lacmta 62', ['40', '278', '2456', '4686', '5138', '7345', '13597', '13598', '13600', '13971', '15694', '15710', '19022', '104710', '140995'], 'Saturday', 'evening', 'Civic Center / Ibex')).toBe('every 57 min from 8:20 PM');
  });
  it('WMATA Yellow at STN_C11 and STN_C15: 1 or 2 trains to Mt Vernon Sq, not "every 10 min until 11:48 PM"', () => {
    expect(row('wmata Y', ['STN_C11'], 'Sunday', 'late', 'Mt Vernon Sq')).toBe('2 trips from 11 PM–12 AM');
    expect(row('wmata Y', ['STN_C15'], 'Sunday', 'late', 'Mt Vernon Sq')).toBe('1 trip from 11 PM–12 AM');
  });
  it('NJ Transit 114 at 4570: 2 buses to Dunellen after 10 PM, not another branch\'s "every 14 min until 8:23 PM"', () => {
    expect(row('njt 114', ['4570'], 'Weekday', 'evening', 'DUNELLEN')).toBe('2 trips from 10–11 PM');
  });
});

describe('a row that keeps its wait (CIV-7593)', () => {
  it('3 or more buses keep it: The Rapid 33 at midday, and the other branches of NJ Transit 114', () => {
    expect(row('the-rapid 33', ['8441'], 'Weekday', 'midday', 'Central Station')).toBe('every 60 min until 1:15 PM');
    expect(row('njt 114', ['4570'], 'Weekday', 'evening', 'DUNELLEN EXPRESS')).toBe('every 14 min until 8:23 PM, then every 38 min');
  });
  it('trains from both starts count: WMATA Silver to Ashburn has 2 from each at STN_D02, 11:01 to 11:46 PM', () => {
    expect(row('wmata S', ['STN_D02'], 'Sunday', 'late', 'Ashburn')).toBe('every 15');
    expect(row('wmata S', ['STN_D08'], 'Sunday', 'late', 'Ashburn')).toBe('every 15'); // 2 and 1
  });
});

describe('two buses give their trips beside a "from" or "until" time too, even where the wait is their own (Strategy, 2026-12-31)', () => {
  it('Pace 552 at 552s0025, Saturday: 8:04 and 8:34 AM, not "every 30 min from 8:04 AM"', () => {
    expect(row('pace-bus 552', ['552s0025'], 'Saturday', 'amPeak', 'Elgin Transportation Center - Bus Stop A')).toBe('2 trips from 8–9 AM');
  });
  /** A finished line and its two buses at the stop, as the build saves them. */
  const words = (period: PeriodKey, headsign: string, periodText: string, minutes: number[]) => {
    const p = { headsign, stopFewBuses: { a: { [period]: minutes.map(minute => ({ trip: `t${minute}`, minute, destination: headsign })) } }, stopOwnDepartures: { a: { [period]: minutes.length } } } as unknown as ShapeProperties;
    const branches = new Map([['X', { dirKey: 'r|0', headsign, rowHeadway: null, periodText } as unknown as StopBranch & { dirKey: string; headsign: string | null }]]);
    dropWaitsOfFewBuses(new Map([['r', { agencySlug: 's', branches }]]), {
      layers: { s: { type: 'FeatureCollection', features: [] } }, siblingIdsByAgency: { s: new Set(['a']) }, directionFeaturesByKey: new Map([['r|0', [p]]]), lone: new Map(), period,
    });
    const b = branches.get('X')!;
    return plain(b.periodText ?? b.tripsText);
  };
  it('Muni J to Embarcadero at 16217, weekday late: 11:16 and 11:36 PM, not "until 12:15 AM"', () => {
    expect(words('late', 'Embarcadero', 'every 20 min until 12:15 AM', [1396, 1416])).toBe('2 trips from 11 PM–12 AM');
  });
  it('OC Transpo 10 to Hurdman at 2660, Sunday: 8:00 and 8:30 AM, not "from 7:47 AM"', () => {
    expect(words('amPeak', 'Hurdman', 'every 30 min from 7:47 AM', [480, 510])).toBe('2 trips from 8–9 AM');
  });
  it('WMATA Silver to New Carrollton at Rosslyn: 11:11 and 11:41 PM, a true wait that goes too', () => {
    expect(words('late', 'New Carrollton', 'every 30 min until 11:41 PM', [1391, 1421])).toBe('2 trips from 11 PM–12 AM');
  });
  it('a third bus keeps the words', () => {
    expect(words('late', 'Embarcadero', 'every 20 min until 11:56 PM', [1396, 1416, 1436])).toBe('every 20 min until 11:56 PM');
  });
});

describe('a row that lost its number just before (CIV-7605)', () => {
  /** NJ Transit 73 to East Orange at 27295, weekday midday: one bus, 12:27 PM, where the row's hours are read an hour later on its path. */
  const tripsText = (more: object, minutes = [747]) => {
    const p = { headsign: 'EAST ORANGE', stopFewBuses: { a: { midday: minutes.map(minute => ({ trip: `t${minute}`, minute, destination: 'X' })) } }, stopOwnDepartures: { a: { midday: minutes.length } } } as unknown as ShapeProperties;
    const branches = new Map([['X', { dirKey: 'r|0', headsign: 'EAST ORANGE', rowHeadway: null, ownTripsAtStop: true, tripsText: '1 trip from 1–2 PM', ...more } as unknown as StopBranch & { dirKey: string; headsign: string | null }]]);
    dropWaitsOfFewBuses(new Map([['r', { agencySlug: 's', branches }]]), {
      layers: { s: { type: 'FeatureCollection', features: [] } }, siblingIdsByAgency: { s: new Set(['a']) }, directionFeaturesByKey: new Map([['r|0', [p]]]), lone: new Map(), period: 'midday',
    });
    return branches.get('X')!;
  };
  it("gives its bus's own hour, and keeps what the route's line compares with", () => {
    const row = tripsText({ waitLeftOut: true, numberLeftOut: 63 });
    expect([plain(row.tripsText), row.numberLeftOut, row.lineRow]).toEqual(['1 trip from 12–1 PM', 63, undefined]);
  });
  it('so does a row whose buses start late, or whose change of pace is another line\'s', () => {
    expect([{ startsLate: true }, { offPace: [] }].map(x => plain(tripsText(x).tripsText))).toEqual(['1 trip from 12–1 PM', '1 trip from 12–1 PM']);
  });
  it('two buses hours apart keep an hour each (NJ Transit 107 at 2217, weekday midday)', () => {
    expect(plain(tripsText({ startsLate: true }, [550, 710]).tripsText)).toBe('2 trips from 9–10 AM and 11 AM–12 PM');
    expect(plain(tripsText({ startsLate: true }, [550, 610]).tripsText)).toBe('2 trips from 9–11 AM');
  });
  it('a row that never had a number stays as it was', () => {
    expect(tripsText({}).tripsText).toBe('1 trip from 1–2 PM');
  });
});

describe('a line that keeps main\'s wait by name, where trips and hours would leave a bus out (Strategy, 2026-12-31)', () => {
  /** North County 303 to Vista: 11:16 PM here, and an 11:48 to Town Center, which has no line on the card. */
  const words = (o: { route?: string; stop?: string; day?: string; directionId?: number; period?: PeriodKey; headsign?: string } = {}) => {
    const { route = '303', stop = 'octc', day = 'Weekday', directionId = 0, period = 'late', headsign = 'Vista' } = o;
    const p = { headsign, day, directionId, stopFewBuses: { [stop]: { [period]: [{ trip: 't', minute: 1396, destination: headsign }] } }, stopOwnDepartures: { [stop]: { [period]: 1 } } } as unknown as ShapeProperties;
    const branches = new Map([['X', { dirKey: 'r|0', headsign, rowHeadway: null, periodText: 'every 31 min until 12:07 AM' } as unknown as StopBranch & { dirKey: string; headsign: string | null }]]);
    dropWaitsOfFewBuses(new Map([[route, { agencySlug: 'nctd', branches }]]), {
      layers: { nctd: { type: 'FeatureCollection', features: [] } }, siblingIdsByAgency: { nctd: new Set([stop]) }, directionFeaturesByKey: new Map([['r|0', [p]]]), lone: new Map(), period,
    });
    return plain(branches.get('X')!.periodText ?? branches.get('X')!.tripsText);
  };
  it('North County 303 to Vista at octc, weekday late', () => {
    expect(words()).toBe('every 31 min until 12:07 AM');
  });
  it('another stop, day, direction, route or destination still gives its trips', () => {
    for (const o of [{ stop: '1' }, { day: 'Saturday' }, { directionId: 1 }, { route: '302' }, { headsign: 'Town Center' }]) expect(words(o)).toBe('1 trip from 11 PM–12 AM');
  });
  it('Chattanooga 4, GO 21 and SEPTA 113 aren\'t named: main\'s words don\'t cover the bus left out, or it was ruled before', () => {
    expect([...FEW_BUSES_KEPT_AS_MAIN].filter(k => /^(carta-chattanooga|go|septa)::/.test(k))).toEqual([]);
  });
});

describe('the overnight row (CIV-1764)', () => {
  /** A row that says "every 30", at a stop where two of its buses are saved in the part of the day. */
  const words = (period: 'late' | 'overnight') => {
    const buses = [1590, 1650].map(minute => ({ trip: `t${minute}`, minute, destination: 'X' }));
    const p = { headsign: 'X', stopFewBuses: { a: { [period]: buses } }, stopOwnDepartures: { a: { [period]: 2 } } } as unknown as ShapeProperties;
    const branches = new Map([['X', { dirKey: 'r|0', headsign: 'X', rowHeadway: 30, periodText: 'every 30 min' } as unknown as StopBranch & { dirKey: string; headsign: string | null }]]);
    dropWaitsOfFewBuses(new Map([['r', { agencySlug: 's', branches }]]), {
      layers: { s: { type: 'FeatureCollection', features: [] } }, siblingIdsByAgency: { s: new Set(['a']) }, directionFeaturesByKey: new Map([['r|0', [p]]]), lone: new Map(), period,
    });
    return branches.get('X')!.periodText;
  };
  it('keeps its number whatever its buses, as it is the route\'s Night Service one; a late row with the same two buses loses it', () => {
    expect(words('overnight')).toBe('every 30 min');
    expect(words('late')).toBeUndefined();
  });
});

describe('counting the row\'s buses (rowBusesHere)', () => {
  const p = (edges: Record<string, [number, number, number]>, own: Record<string, number>, more: object = {}) => ({
    stopPeriodEdges: Object.fromEntries(Object.entries(edges).map(([s, e]) => [s, { evening: e }])),
    stopOwnDepartures: Object.fromEntries(Object.entries(own).map(([s, n]) => [s, { evening: n }])), ...more,
  }) as unknown as ShapeProperties;
  const count = (rows: ShapeProperties[], stops = ['a'], lone?: number[]) => rowBusesHere(rows, stops, 'evening' as PeriodKey, lone && new Set(lone));

  it('the larger of the stop\'s two counts is used, so a count that missed a bus never takes a number away', () => {
    expect(count([p({ a: [1150, 1250, 4] }, { a: 1 })])).toBe(4);
    expect(count([p({ a: [1150, 1150, 1] }, { a: 3 })])).toBe(3);
  });
  it('buses two patterns both hold are counted once (Pace 802), others are added', () => {
    expect(count([p({ a: [1179, 1204, 2] }, { a: 2 }), p({ a: [1179, 1204, 2] }, { a: 2 })])).toBe(2);
    expect(count([p({ a: [1179, 1204, 2] }, { a: 2 }), p({ a: [1190, 1220, 2] }, { a: 2 })])).toBe(4);
  });
  it('a lone trip counts, unless the stop\'s count holds it already', () => {
    expect(count([p({ a: [1150, 1180, 2] }, { a: 2 })], ['a'], [1200])).toBe(3);
    expect(count([p({ a: [1150, 1180, 2] }, { a: 2 }, { stopLoneInOwn: { a: [1180] } })], ['a'], [1180])).toBe(2);
  });
  it('lone trips are the count where the row has no other bus here (NJ Transit 400 to Blackwood)', () => {
    const lone = { stopLoneDepartures: { a: [1200] }, stopOrder: ['b'] };
    expect(count([p({}, {}, lone)], ['a'], [1200])).toBe(1);
    // Where the stop publishes a wait, or the data has no counts at all (Kingston 2 at S02070), other buses may leave too.
    expect(count([p({}, {}, { ...lone, stopPeriodHeadways: { a: { evening: 30 } } })], ['a'], [1200])).toBeNull();
    expect(count([p({}, {}, { ...lone, stopOwnDepartures: undefined })], ['a'], [1200])).toBeNull();
    // Its first and last bus there are that lone trip (NJ Transit 177 at stop 663, weekday 9:03 AM), never counted twice.
    expect(count([p({ a: [1200, 1200, 1] }, {}, lone)], ['a'], [1200])).toBe(1);
  });
  it('data with no counts here says nothing', () => {
    expect(count([p({}, {})])).toBeNull();
    expect(tooFewForWait(null, null)).toBe(false);
  });
  it('a station\'s card counts all its platforms, each train once', () => {
    const point = (stopId: string, parentStation?: string) => ({ type: 'Feature', geometry: null, properties: { stopId, parentStation } }) as unknown as GeoJSON.Feature;
    expect(stopsCountedOnce(new Set(['S', '1', '2']), stationsOfPoints([point('S'), point('1', 'S'), point('2', 'S')]))).toEqual([['S', '1', '2']]);
    expect(stopsCountedOnce(new Set(['1', '2']), stationsOfPoints([point('1', 'S'), point('2', 'S')]))).toEqual([['1'], ['2']]);
    expect(count([p({}, { 1: 2, 2: 2 })], ['1', '2'])).toBe(4);
    // Its one late train is a lone trip, listed at the platform and already in the station's count (WMATA Silver to Largo).
    const largo = p({ S: [1200, 1200, 1] }, { S: 1 }, { stopLoneInOwn: { 1: [1200] } });
    expect(rowBusesHere([largo], ['S'], 'evening' as PeriodKey, new Set([1200]), ['S', '1'])).toBe(1);
  });
});

describe('one bus at several stops of a card (mostBusesHere; the kind of Milton 6 beside stop 00194, 5:22 and 5:52 AM)', () => {
  const bus = (trip: string, minute: number) => ({ trip, minute, destination: 'X' });
  const p = (own: Record<string, number>, few: Record<string, object[]>, more: object = {}) => ({
    stopOwnDepartures: Object.fromEntries(Object.entries(own).map(([s, n]) => [s, { evening: n }])),
    stopFewBuses: Object.fromEntries(Object.entries(few).map(([s, b]) => [s, { evening: b }])), ...more,
  }) as unknown as ShapeProperties;
  const most = (row: ShapeProperties, stops: string[][], lone: number[] = []) => mostBusesHere([row], stops, 'evening' as PeriodKey, new Set(lone));
  const both = p({ a: 2, b: 2 }, { a: [bus('t1', 1150), bus('t2', 1180)], b: [bus('t1', 1152), bus('t2', 1182)] });
  it('two buses that call at both stops are two, and too few for a wait', () => {
    expect(most(both, [['a'], ['b']])).toBe(2);
    expect(savedBusesHere([both], ['a', 'b'], 'evening')).toEqual([1150, 1180, 2]);
    expect(tooFewForWait(savedBusesHere([both], ['a', 'b'], 'evening'), most(both, [['a'], ['b']]))).toBe(true);
  });
  it('a lone trip saved at both stops is one bus', () => {
    const lone = p({ a: 1, b: 1 }, { a: [bus('t1', 1150), bus('t2', 1180)], b: [bus('t1', 1152), bus('t2', 1182)] }, { stopLoneDepartures: { a: [1180], b: [1182] } });
    expect(most(lone, [['a'], ['b']], [1180, 1182])).toBe(2);
  });
  it('different buses at each stop are all counted, and the number stays', () => {
    const apart = p({ a: 2, b: 2 }, { a: [bus('t1', 1150), bus('t2', 1180)], b: [bus('t3', 1165), bus('t4', 1195)] });
    expect(savedBusesHere([apart], ['a', 'b'], 'evening')).toEqual([1150, 1195, 4]);
    expect(tooFewForWait(savedBusesHere([apart], ['a', 'b'], 'evening'), most(apart, [['a'], ['b']]))).toBe(false);
  });
  it('a stop with three of its own, or with buses the list couldn\'t save, keeps the number', () => {
    expect(most(p({ a: 2, b: 3 }, { a: [bus('t1', 1150), bus('t2', 1180)] }), [['a'], ['b']])).toBe(5);
    expect(most(p({ a: 2, b: 2 }, { a: [bus('t1', 1150), bus('t2', 1180)] }), [['a'], ['b']])).toBe(4);
  });
  it('a stop with a wait of its own but no count and no saved buses keeps the number (Beloit-Janesville Express beside 787357)', () => {
    const few = { a: [bus('t1', 1150), bus('t2', 1180)] };
    expect(most(p({ a: 2 }, few, { stopPeriodHeadways: { b: { evening: 60 } } }), [['a'], ['b']])).toBe(3);
    expect(most(p({ a: 2 }, few, { stopPeriodHeadways: { b: { late: 60 } } }), [['a'], ['b']])).toBe(2);
  });
});

describe('buses under a sign with no line on the card (unshownBusesHere)', () => {
  const p = (headsign: string, minutes: number[], more: object = {}) => ({ headsign, stopOwnDepartures: { a: { late: minutes.length } }, stopFewBuses: saved(minutes.length < 3 ? { a: { late: minutes } } : {}), ...more }) as unknown as ShapeProperties;
  it('each sign\'s buses are added up, two patterns to one sign once (CapMetro 7 at 553: the same place misspelt)', () => {
    expect(unshownBusesHere([], [['a']], 'late')).toBe(0);
    expect(unshownBusesHere([p('7 Willaim Cannon SB', [1425, 1455, 1485])], [['a']], 'late')).toBe(3);
    expect(unshownBusesHere([p('A', [1425]), p('B', [1455])], [['a']], 'late')).toBe(2);
    const edge = { stopPeriodEdges: { a: { late: [1425, 1425, 1] } } };
    expect(unshownBusesHere([p('A', [1425], edge), p('A', [1425], edge)], [['a']], 'late')).toBe(1);
  });
  it('none leave in another part of the day', () => expect(unshownBusesHere([p('A', [1425])], [['a']], 'evening')).toBe(0));
  it('buses that end at the stop, or only let people off there, never leave it (Muni PH to Washington & Mason at 16924, weekday late: 2 cars)', () => {
    const ends = (more: object) => ({ headsign: 'Washington & Mason', stopOwnDepartures: { 16924: { late: 2 } }, stopOrder: ['x', '16924'], ...more }) as unknown as ShapeProperties;
    expect(unshownBusesHere([ends({})], [['16924']], 'late')).toBe(2);
    expect(unshownBusesHere([ends({ arriveOnlyStops: ['16924'] })], [['16924']], 'late')).toBe(0);
    expect(unshownBusesHere([ends({ dropOffOnlyStops: ['16924'] })], [['16924']], 'late')).toBe(0);
  });
  it('saved buses that let nobody off after the stop never leave it (SEPTA 113 to Chester 9th-Highland at 24978, weekday late: 11:34 PM and 12:03 AM)', () => {
    const chester = (leaving: number[]) => p('Chester 9th-Highland', [1414, 1443], { stopLeavingValues: { a: { trips: leaving[2] ? { late: leaving[2] } : {}, edges: { late: leaving } } }, ...(leaving[2] ? {} : { stopOwnDepartures: { a: {} } }) });
    expect(unshownBusesHere([chester([0, 0, 0])], [['a']], 'late')).toBe(0);
    expect(unshownBusesHere([chester([1414, 1443, 2])], [['a']], 'late')).toBe(2);
  });
});

describe('the buses the build saved (savedBusesHere)', () => {
  const p = (byStop: Record<string, Record<string, number[]>>) => ({ stopFewBuses: saved(byStop) }) as unknown as ShapeProperties;
  it('gives the first, the last and how many, each trip once over the row\'s patterns and the card\'s stops', () => {
    expect(savedBusesHere([p({ a: { late: [1407, 1442] } })], ['a'], 'late')).toEqual([1407, 1442, 2]);
    expect(savedBusesHere([p({ a: { late: [1407] } }), p({ a: { late: [1407] } })], ['a', 'b'], 'late')).toEqual([1407, 1407, 1]);
    expect(savedBusesHere([p({ a: { late: [1386, 1416] } }), p({ a: { late: [1396, 1426] } })], ['a'], 'late')).toEqual([1386, 1426, 4]);
  });
  it('an untimed bus at one of the card\'s stops counts as unknown unless it is a saved one (Glendale Beeline 3 at Harvard & Louise)', () => {
    const rows = [{ stopFewBuses: { 269: { evening: [{ minute: 1170, trip: 'own', destination: 'A' }] } }, stopUntimedBuses: { 170: { evening: ['own', 'other'] }, 171: { evening: ['own'] } } }] as never;
    expect([['269', '170'], ['269', '171'], ['269']].map(stops => untimedBusesHere(rows, stops, 'evening'))).toEqual([true, false, false]);
    expect(untimedBusesHere(rows, ['269', '170'], 'late')).toBe(false);
  });
  it('none saved is null, so the row keeps its number', () => {
    expect(savedBusesHere([p({ a: { late: [1407] } })], ['a'], 'evening')).toBeNull();
    expect(savedBusesHere([{} as ShapeProperties], ['a'], 'late')).toBeNull();
  });
});

describe('what decides (tooFewForWait)', () => {
  it('one or two buses never keep a wait', () => {
    expect(tooFewForWait([1170, 1170, 1], 1)).toBe(true);
    expect(tooFewForWait([1407, 1442, 2], 2)).toBe(true); // MCTS 80 at 318, 11:27 PM and 12:02 AM
  });
  it('none saved, or 3 or more by either count, leaves the row as it is', () => {
    expect(tooFewForWait(null, 1)).toBe(false); // NJ Transit 34 at 1698: 7 leave, one is in the published counts
    expect(tooFewForWait([1170, 1230, 3], 2)).toBe(false);
    expect(tooFewForWait([1170, 1170, 1], 3)).toBe(false);
    expect(tooFewForWait([1170, 1170, 1], null)).toBe(true);
  });
  it('the route\'s own line at the stop stays as it was when a row under it loses its wait', () => {
    const b = (headsign: string, own: number, stop: number): StopBranch => ({ rKey: 'r', headsign, directionId: 0, rowHeadway: own, service: { value: stop, byPeriod: { evening: stop } } as unknown as StopBranch['service'] });
    const rows = [b('A', 30, 15), b('B', 30, 15)];
    expect(stopRouteLineHeadway(rows, 'evening')).toBe(15);
    expect(stopRouteLineHeadway(rows.map(r => withoutWait(r)), 'evening')).toBe(15);
    expect(rows.map(r => withoutWait(r)).map(r => stopRowHeadway(r, 'evening'))).toEqual([null, null]);
  });
});
