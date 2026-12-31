// CIV-7449: Niagara's cleanup takes the trips of three stops or fewer off the 209 and 216, so at three stops the count finds no bus where one leaves.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CUT_TRIP_STOPS } from '../../../shared/cutTripStops';
import { DAY_TYPES, type DayType } from '../../../shared/dayTypes';
import type { LeavingHoursByStop } from '../../../shared/leavingHours';
import { PERIOD_KEYS, type PeriodKey } from '../../../shared/rules/periods';
import { buildStopRoutes, stopRoutePeriodBits } from '../../../shared/stopRoutes';

const { features, leaving } = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/niagara-short-trips-7449.json'), 'utf8')) as { features: GeoJSON.Feature[]; leaving: LeavingHoursByStop };
const card = (route: string, stop: string, day: DayType, period: PeriodKey, { slug = 'niagara', counted = true } = {}) => buildStopRoutes({
  siblingIdsByAgency: { [slug]: new Set([stop]) }, routesByAgency: { [slug]: new Set([route]) },
  routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(features.map(f => f.properties).filter(p => p?.stopId === stop) as never) },
  layers: { [slug]: { type: 'FeatureCollection', features: features.filter(f => f.properties?.stopId == null).map(f => ({ ...f, properties: { ...f.properties, agencySlug: slug } })) } },
  day, period, ...(counted ? { leavingByAgency: { [slug]: { hours: leaving, stationOf: () => undefined } } } : {}),
}).map(r => (r.noNumber ? r.noNumber.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') : 'rows'));

describe('Niagara 209 and 216 where the cleanup takes out the trips that leave (CIV-7449)', () => {
  it('names three stops', () => expect([...CUT_TRIP_STOPS]).toEqual(['niagara::209|3071', 'niagara::209|3427', 'niagara::216|3305']));
  it('209 at 3071 keeps its words on Saturday evenings, when buses leave at 7:07 and 8:07 PM', () => {
    expect(card('209', '3071', 'Saturday', 'evening')).toEqual(['2 trips from 7–9 PM']);
  });
  it('209 at 3427 keeps its only line on Saturday evenings', () => {
    expect(card('209', '3427', 'Saturday', 'evening')).toEqual(['2 trips from 7–9 PM']);
  });
  it.each([['209', '3071'], ['209', '3427'], ['216', '3305']])('%s at %s reads as it did without the count, in every part of every day', (route, stop) => {
    for (const day of DAY_TYPES) for (const period of PERIOD_KEYS) expect(card(route, stop, day, period), `${day} ${period}`).toEqual(card(route, stop, day, period, { counted: false }));
  });
  it('legitimate: without its name, a line none of whose buses are counted goes', () => {
    expect(card('209', '3071', 'Saturday', 'evening', { slug: 'other' })).toEqual([]);
  });
});
