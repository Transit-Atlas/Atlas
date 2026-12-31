// CIV-7449 (Strategy, 2026-12-27): a card gives a number of trips only where one saved count holds all of a route's buses, and a line stays while another id of its number leaves.
import { describe, expect, it } from 'vitest';
import { oneCountHoldsAll, stopsCountTwoMornings, type LeavingHoursByStop } from '../leavingHours';
import { buildStopRoutes, stopRoutePeriodBits } from '../stopRoutes';
import { stopRoutePeriodBit } from '../stopRoutePeriods';

const alone = () => null;
const holds = (byStop: Record<string, string>, stops: string[], stationOf: (id: string) => string | null = alone) =>
  oneCountHoldsAll({ r: Object.fromEntries(Object.entries(byStop).map(([id, text]) => [id, [text, '', '']])) }, ['r'], stops, stationOf, 'Weekday', 'overnight');

describe('one saved count for all of a route\'s buses', () => {
  // Milton 6 beside Milton GO (go::00194), weekday 5-6 AM, run 52053961490's own hours: the card added them up to 5 trips, for two different buses (5:22 and 5:52).
  it('Milton 6: no number where a bus can be in the counts of several nearby stops', () => {
    expect(holds({ MI2169: 't2', MI2019: 't2', MI2017: 't1' }, ['MI2017', 'MI2019', 'MI2169'])).toBe(false);
    expect(holds({ MI2169: 't2', MI2019: '' }, ['MI2019', 'MI2169'])).toBe(true);
  });
  it('a station\'s own count, only where the card reads all of the route\'s platforms there', () => {
    const inStation = (id: string) => (id.startsWith('b') ? 'S' : null);
    expect(holds({ S: 't3', b1: 't2', b2: 't2' }, ['b1', 'b2'], inStation)).toBe(true);
    expect(holds({ S: 't3', b1: 't2', b2: 't2', b3: 't1' }, ['b1', 'b2'], inStation)).toBe(false);
    expect(holds({ b1: 't2', b2: 't2' }, ['b1', 'b2'], inStation)).toBe(false);
    expect(holds({ S: 't3', b1: 't2', b2: 't2', x: 't1' }, ['b1', 'b2', 'x'], inStation)).toBe(false);
  });
});

describe('two stops whose hours are different mornings\' (CIV-7878)', () => {
  const night = stopRoutePeriodBit('Sunday', 'overnight').toString(36);
  const at = (first?: string, second?: string): LeavingHoursByStop => ({ r: { east: ['', '', 't1', ...(first ? ['0', first] : [])], west: ['', '', 'r1', ...(second ? ['0', second] : [])] } } as never);
  const two = (saved: LeavingHoursByStop, period: 'overnight' | 'late' = 'overnight') => stopsCountTwoMornings(saved, ['r'], ['east', 'west'], 'Sunday', period);
  it('are told apart only in the part of the day marked', () => {
    expect([two(at(`0.${night}`, `${night}.0`)), two(at(`0.${night}`, `${night}.0`), 'late')]).toEqual([true, false]);
  });
  it('legitimate: one morning at both, one stop marked, and files without the mark', () => {
    expect([two(at(`0.${night}`, `0.${night}`)), two(at(`0.${night}`)), two(at()), stopsCountTwoMornings(undefined, ['r'], ['east'], 'Sunday', 'overnight')]).toEqual([false, false, false, false]);
  });
});

describe('a number the agency\'s file has under two route ids', () => {
  const row = (routeId: string, name: string, day: string) => ({ type: 'Feature', geometry: null, properties: { routeId, routeShortName: name, agencySlug: 'a', day, directionId: 0, headsign: name, routeType: 3, stopOrder: ['s', 'z'], departuresByHour: { 27: 1 } } });
  const point = { type: 'Feature', geometry: null, properties: { stopId: 's', stopName: 'S', routeIds: ['A', 'B', 'N'], routePeriodBits: [stopRoutePeriodBit('Saturday', 'overnight'), stopRoutePeriodBit('Sunday', 'overnight'), stopRoutePeriodBit('Saturday', 'overnight')] } };
  const card = (leaving: LeavingHoursByStop) => buildStopRoutes({
    siblingIdsByAgency: { a: new Set(['s']) }, routesByAgency: { a: new Set(['A', 'B', 'N']) }, routePeriodBitsByAgency: { a: stopRoutePeriodBits([point.properties] as never) }, day: 'Saturday', period: 'overnight',
    layers: { a: { type: 'FeatureCollection', features: [row('A', '130', 'Saturday'), row('B', '130', 'Sunday'), row('N', '9', 'Saturday'), point] } as never }, leavingByAgency: { a: { hours: leaving, stationOf: alone } },
  }).map(r => r.shortName);
  const nine = { s: ['', 'r1', ''] };
  it('keeps its line where the other id leaves the next morning, or its hours aren\'t known', () => {
    expect(card({ A: { s: ['', '', ''] }, B: { s: ['', '', 'r1'] }, N: nine })).toEqual(['9', '130']);
    expect(card({ A: { s: ['', '', ''] }, B: { s: ['', '', 'r?'] }, N: nine })).toEqual(['9', '130']);
  });
  it('loses it where neither id leaves on either morning', () => {
    expect(card({ A: { s: ['', '', ''] }, B: { s: ['', '', ''] }, N: nine })).toEqual(['9']);
  });
});
