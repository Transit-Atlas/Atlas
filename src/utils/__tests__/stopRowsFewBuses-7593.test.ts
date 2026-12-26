/**
 * CIV-7593 (CIV-4832 B, Ryan: "Stop card rows read their own buses at that stop, with a number only when 3 or more buses come there"):
 * whatever gave a stop card row its words, 1 or 2 of its buses in a part of the day show no wait. Rows are from the week of December 28, 2026.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';
import { rowBusesHere, stopsCountedOnce, tooFewForWait, withoutWait } from '../../../shared/stopFewBuses';
import { buildStopRoutes, stopRouteLineHeadway, stopRowHeadway, type StopBranch } from '../../../shared/stopRoutes';
import { stopRowWords } from '../../../shared/stopRowText';

const FIXTURE: Record<string, GeoJSON.Feature[]> = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/few-buses-civ7593.json'), 'utf8'));
const plain = (s: string | undefined) => s?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

function row(name: string, stops: string[], day: string, period: TimePeriod, to: string, points: GeoJSON.Feature[] = []) {
  const features = FIXTURE[name], slug = name.split(' ')[0];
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
  it('Pace 411 at 411v0005: another stop said "every 30 min until 4:21 PM", and 1 bus leaves at 3:02', () => {
    expect(row('pace-bus 411', ['411v0005'], 'Weekday', 'pmPeak', 'Village Crossing/Jewel-Osco')).toBe('1 trip from 3–4 PM');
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
  it('two buses keep a number with its "from" time where it is their own wait (CIV-4873): Pace 552, 8:04 and 8:34 AM', () => {
    expect(row('pace-bus 552', ['552s0025'], 'Saturday', 'amPeak', 'Elgin Transportation Center - Bus Stop A')).toBe('every 30 min from 8:04 AM');
  });
});

describe('counting the row\'s buses (rowBusesHere)', () => {
  const p = (edges: Record<string, [number, number, number]>, own: Record<string, number>, more: object = {}) => ({
    stopPeriodEdges: Object.fromEntries(Object.entries(edges).map(([s, e]) => [s, { evening: e }])),
    stopOwnDepartures: Object.fromEntries(Object.entries(own).map(([s, n]) => [s, { evening: n }])), ...more,
  }) as unknown as ShapeProperties;
  const count = (rows: ShapeProperties[], stops = ['a'], lone?: number[]) => rowBusesHere(rows, stops, 'evening' as PeriodKey, lone && new Set(lone));

  it('the larger of the stop\'s two counts is used, so a count that missed a bus never takes a number away', () => {
    expect(count([p({ a: [1150, 1250, 4] }, { a: 1 })])?.count).toBe(4);
    expect(count([p({ a: [1150, 1150, 1] }, { a: 3 })])?.count).toBe(3);
  });
  it('buses two patterns both hold are counted once (Pace 802), others are added', () => {
    expect(count([p({ a: [1179, 1204, 2] }, { a: 2 }), p({ a: [1179, 1204, 2] }, { a: 2 })])).toEqual({ count: 2, wait: 25 });
    expect(count([p({ a: [1179, 1204, 2] }, { a: 2 }), p({ a: [1190, 1220, 2] }, { a: 2 })])?.count).toBe(4);
  });
  it('a lone trip counts, unless the stop\'s count holds it already', () => {
    expect(count([p({ a: [1150, 1180, 2] }, { a: 2 })], ['a'], [1200])?.count).toBe(3);
    expect(count([p({ a: [1150, 1180, 2] }, { a: 2 }, { stopLoneInOwn: { a: [1180] } })], ['a'], [1180])).toEqual({ count: 2, wait: 30 });
  });
  it('lone trips are the count where the row has no other bus here (NJ Transit 400 to Blackwood)', () => {
    const lone = { stopLoneDepartures: { a: [1200] }, stopOrder: ['b'] };
    expect(count([p({}, {}, lone)], ['a'], [1200])?.count).toBe(1);
    // Where the stop publishes a wait, or the data has no counts at all (Kingston 2 at S02070), other buses may leave too.
    expect(count([p({}, {}, { ...lone, stopPeriodHeadways: { a: { evening: 30 } } })], ['a'], [1200])).toBeNull();
    expect(count([p({}, {}, { ...lone, stopOwnDepartures: undefined })], ['a'], [1200])).toBeNull();
    // Its first and last bus there are that lone trip (NJ Transit 177 at stop 663, weekday 9:03 AM), never counted twice.
    expect(count([p({ a: [1200, 1200, 1] }, {}, lone)], ['a'], [1200])?.count).toBe(1);
  });
  it('data with no counts here says nothing', () => {
    expect(count([p({}, {})])).toBeNull();
    expect(tooFewForWait(null, undefined)).toBe(false);
  });
  it('a station\'s card counts all its platforms, each train once', () => {
    const point = (stopId: string, parentStation?: string) => ({ type: 'Feature', geometry: null, properties: { stopId, parentStation } }) as unknown as GeoJSON.Feature;
    expect(stopsCountedOnce([point('S'), point('1', 'S'), point('2', 'S')], new Set(['S', '1', '2']))).toEqual(['S']);
    expect(stopsCountedOnce([point('1', 'S'), point('2', 'S')], new Set(['1', '2']))).toEqual(['1', '2']);
    expect(count([p({}, { 1: 2, 2: 2 })], ['1', '2'])?.count).toBe(4);
    // Its one late train is a lone trip, listed at the platform and already in the station's count (WMATA Silver to Largo).
    const largo = p({ S: [1200, 1200, 1] }, { S: 1 }, { stopLoneInOwn: { 1: [1200] } });
    expect(rowBusesHere([largo], ['S'], 'evening' as PeriodKey, new Set([1200]), ['S', '1'])?.count).toBe(1);
  });
});

describe('what decides (tooFewForWait)', () => {
  it('one bus never keeps a wait; two do only beside a time and within a minute; none leaves the row as it is (CIV-7449)', () => {
    expect(tooFewForWait({ count: 1, wait: null }, { every: 30, until: 1200 })).toBe(true);
    expect(tooFewForWait({ count: 2, wait: 31 }, { every: 30, until: 1200 })).toBe(false);
    expect(tooFewForWait({ count: 2, wait: 32 }, { every: 30, until: 1200 })).toBe(true);
    expect(tooFewForWait({ count: 2, wait: 30 }, { every: 30, until: 1200, then: 60 })).toBe(true);
    expect(tooFewForWait({ count: 2, wait: 30 }, undefined)).toBe(true);
    expect(tooFewForWait({ count: 2, wait: null }, { every: 30, until: 1200 })).toBe(true);
    expect(tooFewForWait({ count: 0, wait: null }, { every: 30, until: 1200 })).toBe(false);
    expect(tooFewForWait({ count: 3, wait: null }, undefined)).toBe(false);
  });
  it('the route\'s own line at the stop stays as it was when a row under it loses its wait', () => {
    const b = (headsign: string, own: number, stop: number): StopBranch => ({ rKey: 'r', headsign, directionId: 0, rowHeadway: own, service: { value: stop, byPeriod: { evening: stop } } as unknown as StopBranch['service'] });
    const rows = [b('A', 30, 15), b('B', 30, 15)];
    expect(stopRouteLineHeadway(rows, 'evening')).toBe(15);
    expect(stopRouteLineHeadway(rows.map(withoutWait), 'evening')).toBe(15);
    expect(rows.map(withoutWait).map(r => stopRowHeadway(r, 'evening'))).toEqual([null, null]);
  });
});
