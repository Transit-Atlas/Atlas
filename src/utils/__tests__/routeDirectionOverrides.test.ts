import { describe, expect, it } from 'vitest';
import { buildDirectionGroups, routeDirectionOverrides } from '../../../shared/routeCardDirectionGroups';
import type { ShapeProperties } from '../../../shared/cardTypes';

const agencies = [
  { slug: 'rfta', directionLabels: { HC: { '0': 'Downvalley' } }, directionHeadsigns: { HC: { '1': 'Aspen' } } },
  { slug: 'ttc' },
];

describe('routeDirectionOverrides (CIV-985)', () => {
  it('returns both overrides for the route from its agency', () => {
    expect(routeDirectionOverrides(agencies, 'rfta', 'HC')).toEqual({ directionLabels: { '0': 'Downvalley' }, directionHeadsigns: { '1': 'Aspen' } });
  });
  it('returns nothing for another route, an agency without overrides, or no agency', () => {
    expect(routeDirectionOverrides(agencies, 'rfta', 'BRT')).toEqual({ directionLabels: undefined, directionHeadsigns: undefined });
    expect(routeDirectionOverrides(agencies, 'ttc', '504')).toEqual({ directionLabels: undefined, directionHeadsigns: undefined });
    expect(routeDirectionOverrides(agencies, undefined, 'HC')).toEqual({ directionLabels: undefined, directionHeadsigns: undefined });
  });
});

describe('a destination set for a direction that has a row of its own to it (St. Lawrence 71, CIV-6277)', () => {
  const row = (headsign: string, departuresByHour: Record<string, number>) => ({ routeId: '71', routeShortName: '71', directionId: 0, day: 'Weekday', tier: 'infrequent', headsign, departuresByHour, headwayByPeriod: { amPeak: 90, midday: 120 } }) as unknown as ShapeProperties;
  const named = (directions: ShapeProperties[], period: 'all' | 'amPeak' | 'midday', to: string) => [...new Set(buildDirectionGroups({ directions }, period, undefined, { '0': to })[0].realTier.map(p => p.headsign))];
  const rows = [row('Price Chopper - Massena', { '7': 1 }), row('The Arc - Massena', { '11': 1, '13': 1, '15': 1 })];
  it('applies only in the parts of the day a bus of that row runs', () => {
    expect(named(rows, 'midday', 'The Arc - Massena')).toEqual(['The Arc - Massena']);
    expect(named(rows, 'all', 'The Arc - Massena')).toEqual(['The Arc - Massena']);
    expect(named(rows, 'amPeak', 'The Arc - Massena')).toContain('Price Chopper - Massena');
  });
  it('still applies all day where no row has that destination (RFTA HC)', () => {
    expect(named([row('Hunter Creek Loop', { '7': 1 })], 'amPeak', 'Rubey Park')).toEqual(['Rubey Park']);
  });
});
