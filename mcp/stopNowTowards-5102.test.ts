import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardTowardsByDirection } from './atlasData/stopsNear';
import { buildStopRoutes } from '../shared/stopRoutes';

// CIV-5102 (Atlas-Internal#1575): stop_now named westbound 501 at Queen and Spadina "to Long Branch" at midday, the whole
// direction's name, though the GTFS (weekday, stop 3088) has all 36 midday trips there to Humber and Long Branch only in
// the evening (9 of 27) and late (15 of 17). It now names the destinations of the stop card's rows in the part of the day.
const row = (headsign: string, own: Record<string, number>, every: Record<string, number>) => ({
  type: 'Feature' as const, geometry: null,
  properties: { routeId: '501', routeShortName: '501', routeLongName: 'Queen', directionId: 1, headsign, stopOrder: ['14186', '3088', '9999'], stopOwnDepartures: { '3088': own }, stopHeadways: { '3088': Object.values(every)[0] }, stopPeriodHeadways: { '3088': every } },
});
// Each row's own trips at stop 3088 by part of the day, from that GTFS read.
const layers = { ttc: { type: 'FeatureCollection' as const, features: [row('towards Humber', { amPeak: 17, midday: 36, pmPeak: 23, evening: 17 }, { amPeak: 10, midday: 10, pmPeak: 10, evening: 14 }), row('towards Long Branch', { evening: 9, late: 15 }, { evening: 27, late: 12 })] } };
const towardsAt = (period: 'midday' | 'evening') => cardTowardsByDirection(buildStopRoutes({
  siblingIdsByAgency: { ttc: new Set(['3088']) }, routesByAgency: { ttc: new Set(['501']) }, layers: layers as never, day: 'Weekday', period,
}), period);

describe('stop_now names a direction by where its trips at the stop go in the period (CIV-5102)', () => {
  it('gives westbound 501 at Spadina only Humber at midday', () => {
    expect(towardsAt('midday').get('501')?.get(1)).toEqual(['Humber']);
  });

  it('gives both destinations in the evening, and finds the route by its long name', () => {
    const towards = towardsAt('evening');
    expect([...(towards.get('501')?.get(1) ?? [])].sort()).toEqual(['Humber', 'Long Branch']);
    expect(towards.get('Queen')).toBe(towards.get('501'));
  });

  it('stop_now takes its direction name from the card rows (guard)', () => {
    const src = readFileSync(new URL('./liveNowTools.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const \{ gaps, towards \} = await data\.stopCardGaps\(/);
    expect(src).toMatch(/info\.towards = liveDirectionName\(/);
  });
});
