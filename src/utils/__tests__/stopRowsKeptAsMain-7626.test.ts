// CIV-7626: Niagara 209 leaves Montrose Rd & Thorold Stone Rd every hour on a trip of two stops, which the build doesn't count, so its line keeps "every 60" by name.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DayType } from '../../../shared/dayTypes';
import type { LeavingHoursByStop } from '../../../shared/leavingHours';
import type { PeriodKey } from '../../../shared/rules/periods';
import { STOP_ROWS_KEPT_AS_MAIN } from '../../../shared/stopCardsKeptAsMain';
import { buildStopRoutes, stopRoutePeriodBits } from '../../../shared/stopRoutes';

const { features, leaving } = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/niagara-209-3071-7626.json'), 'utf8')) as { features: GeoJSON.Feature[]; leaving: LeavingHoursByStop };
const card = (day: DayType, period: PeriodKey, slug = 'niagara') => buildStopRoutes({
  siblingIdsByAgency: { [slug]: new Set(['3071']) }, routesByAgency: { [slug]: new Set(['209']) },
  routePeriodBitsByAgency: { [slug]: stopRoutePeriodBits(features.map(f => f.properties).filter(p => p?.stopId != null) as never) },
  leavingByAgency: { [slug]: { hours: leaving, stationOf: () => null } },
  layers: { [slug]: { type: 'FeatureCollection', features: features.map(f => ({ ...f, properties: { ...f.properties, agencySlug: slug } })) } }, day, period,
}).flatMap(r => r.branches.map(b => [b.headsign, b.rowHeadway]));

describe('Niagara 209 at 3071 (CIV-7626)', () => {
  it('names five lines', () => expect([...STOP_ROWS_KEPT_AS_MAIN].filter(k => k.startsWith('niagara::'))).toHaveLength(5));
  it.each([['Weekday', 'evening'], ['Saturday', 'midday'], ['Saturday', 'pmPeak'], ['Sunday', 'midday'], ['Sunday', 'pmPeak']] as const)('keeps "every 60" on %s, %s', (day, period) => {
    expect(card(day, period)).toEqual([['THOROLD STONE - MT. CARMEL', 60]]);
  });
  it('legitimate: without its name, a line whose buses are counted at none is left off', () => {
    expect(card('Weekday', 'evening', 'other')).toEqual([]);
  });
});

// Bee-Line 1 and Metro-North share a line at Tarrytown: with Bee-Line's row gone, Metro-North's trains read as Bee-Line's.
describe('two agencies under one number (CIV-7626)', () => {
  const both = (first: string, second: string) => {
    const slugs = [first, second], per = <T,>(value: (slug: string) => T) => Object.fromEntries(slugs.map(slug => [slug, value(slug)]));
    return buildStopRoutes({
      siblingIdsByAgency: per(() => new Set(['3071'])), routesByAgency: per(() => new Set(['209'])),
      layers: per(slug => ({ type: 'FeatureCollection' as const, features: features.map(f => ({ ...f, properties: { ...f.properties, agencySlug: slug, ...(slug === 'other' && f.properties?.headsign ? { headsign: 'ELSEWHERE' } : {}) } })) })), day: 'Weekday', period: 'evening',
    }).map(r => [r.agencySlug, r.branches.map(b => b.rKey)]);
  };
  it('names the agency whose rows are left', () => expect(both('other', 'niagara')).toEqual([['niagara', ['niagara::209']]]));
  it('legitimate: the first agency keeps its name while it has a row', () => expect(both('niagara', 'other')).toEqual([['niagara', ['niagara::209']]]));
});
