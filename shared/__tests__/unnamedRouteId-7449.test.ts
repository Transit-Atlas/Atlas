import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';
import { stopRoutePeriodBit } from '../stopRoutePeriods';
import type { PeriodKey } from '../rules/periods';
import type { DayType } from '../dayTypes';

// Champaign's real leaving hours (build of 2026-12-26). It gives each day's part of a route its own id, and some have no row in its file.
const row = (routeId: string, number: string, day: DayType) => ({ type: 'Feature', geometry: null, properties: { routeId, routeShortName: number, routeLongName: '', routeType: 3, agencySlug: 'mtd-champaign', day, directionId: 0, headsign: 'Town', stopOrder: ['elsewhere'] } });
const card = (day: DayType, period: PeriodKey, hours: Record<string, string[]>, rows: ReturnType<typeof row>[]) => buildStopRoutes({
  siblingIdsByAgency: { m: new Set(['S']) }, routesByAgency: { m: new Set(Object.keys(hours)) },
  routePeriodBitsByAgency: { m: new Map(Object.keys(hours).map(id => [id, [stopRoutePeriodBit(day, period)]])) },
  leavingByAgency: { m: { hours: Object.fromEntries(Object.entries(hours).map(([id, text]) => [id, { S: text }])), stationOf: () => null } },
  layers: { m: { type: 'FeatureCollection', features: rows } as unknown as GeoJSON.FeatureCollection }, day, period,
}).map(r => `${r.shortName} ${r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')}`);
const silver = [row('SILVER SUNDAY', '130', 'Sunday')], gold = row('GOLD', '20', 'Sunday');

describe('a line whose number has another id with buses here (CIV-7449)', () => {
  it.each([['LSE', '92333333332'], ['LSE:8', '92333333332']])('keeps the 130 at %s, Sunday 7–11 PM: 12 buses leave on an id with no row', (_, own) => {
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', own], 'SILVER EVENING SUNDAY': ['', '', 'i133333333'] }, silver)).toEqual(['130 Irregular']);
  });
  it('keeps the 120 at ODSS:1, Saturday 7–11 PM', () => {
    expect(card('Saturday', 'evening', { 'TEAL SATURDAY': ['', '61333333333332', ''], 'TEAL EVENING SATURDAY': ['', 'i133332', ''] }, [row('TEAL SATURDAY', '120', 'Saturday')])).toEqual(['120 Irregular']);
  });
  it('keeps it beside another line that has buses', () => {
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', '92333333332'], 'SILVER EVENING SUNDAY': ['', '', 'i133333333'], GOLD: ['', '', 'j1'] }, [...silver, gold])).toEqual(['20 Irregular', '130 Irregular']);
  });
  it('keeps it where that id\'s buses are not known', () => {
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', '92333333332'], 'SILVER EVENING SUNDAY': ['', '', 'j?'] }, silver)).toEqual(['130 Irregular']);
  });
  it('keeps it where an id drawn only on another day has the buses', () => {
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', '92333333332'], 'SILVER EVENING': ['', '', 'j2'] }, [...silver, row('SILVER EVENING', '130', 'Weekday')])).toEqual(['130 Irregular']);
  });
  it('keeps it where the other id\'s bus is only on the next day\'s list', () => {
    const night = (other: string) => buildStopRoutes({
      siblingIdsByAgency: { m: new Set(['S']) }, routesByAgency: { m: new Set(['A', 'B']) },
      routePeriodBitsByAgency: { m: new Map([['A', [stopRoutePeriodBit('Sunday', 'overnight')]], ['B', [0]]]) },
      leavingByAgency: { m: { hours: { A: { S: ['', '', ''] }, B: { S: ['', '', other] } }, stationOf: () => null } },
      layers: { m: { type: 'FeatureCollection', features: [row('A', '9', 'Sunday'), row('B', '9', 'Sunday')] } as unknown as GeoJSON.FeatureCollection }, day: 'Sunday', period: 'overnight',
    }).map(r => r.shortName);
    expect(night('s1')).toEqual(['9']);
    expect(night('')).toEqual([]);
  });
  it('legitimate: no line where neither id has a bus', () => {
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', '92333333332'], 'SILVER EVENING SUNDAY': ['', '', ''] }, silver)).toEqual([]);
    expect(card('Sunday', 'evening', { 'SILVER SUNDAY': ['', '', '92333333332'], 'SILVER EVENING': ['', '', ''] }, [...silver, row('SILVER EVENING', '130', 'Weekday')])).toEqual([]);
  });
});

// Two agencies on one card can each have a route 1: one's buses only end here, and the other's leave.
describe('two agencies with the same number (CIV-7449)', () => {
  const both = (first: string, second: string) => buildStopRoutes({
    siblingIdsByAgency: { aa: new Set(['S']), bb: new Set(['T']) }, routesByAgency: { aa: new Set(['a1']), bb: new Set(['b1']) },
    routePeriodBitsByAgency: { aa: new Map([['a1', [stopRoutePeriodBit('Weekday', 'midday')]]]), bb: new Map([['b1', [stopRoutePeriodBit('Weekday', 'midday')]]]) },
    leavingByAgency: { aa: { hours: { a1: { S: [first, '', ''] } }, stationOf: () => null }, bb: { hours: { b1: { T: [second, '', ''] } }, stationOf: () => null } },
    layers: { aa: { type: 'FeatureCollection', features: [row('a1', '1', 'Weekday')] }, bb: { type: 'FeatureCollection', features: [row('b1', '1', 'Weekday')] } } as unknown as Record<string, GeoJSON.FeatureCollection>,
    day: 'Weekday', period: 'midday',
  }).map(r => `${r.agencySlug} ${r.shortName} ${r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')}`);
  it('keeps the card\'s one line for the number while either leaves (Milton GO\'s 21)', () => {
    for (const [first, second] of [['', 'c11'], ['c1', ''], ['c1', 'c11']]) expect(both(first, second)).toEqual(['aa 1 Irregular']);
  });
  it('legitimate: no line where neither leaves', () => {
    expect(both('', '')).toEqual([]);
  });
});
