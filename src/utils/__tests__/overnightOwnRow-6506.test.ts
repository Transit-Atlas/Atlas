// CIV-6506 (Atlas-Internal#1965): overnight, a destination whose own buses leave the stop has a row, even with no overnight
// stop figure there. TTC 320 at 11902 (Yonge at Queens Quay, North Side), weekday, release-mxw6tnth: the card listed Steeles
// only, while TTC's GTFS has 8 Eglinton buses leaving between 4:46 and 5:53 AM.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopRoutePeriodBits } from '../../../shared/stopRoutes';
import { keptRowWords, tripsByHourWords } from '../../../shared/keptRowWords';
import type { ShapeProperties } from '../../../shared/cardTypes';

const fixture = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/ttc-320-11902-weekday.json'), 'utf8'));
const build = (period: 'overnight' | 'late') => buildStopRoutes({
  siblingIdsByAgency: { ttc: new Set(['11902']) },
  routesByAgency: { ttc: new Set(['320']) },
  routePeriodBitsByAgency: { ttc: stopRoutePeriodBits(fixture.stopPoints) },
  layers: { ttc: { type: 'FeatureCollection', features: fixture.features } as GeoJSON.FeatureCollection },
  day: 'Weekday', period,
});
const plain = (text: string | undefined) => text?.replaceAll('\u2060', '').replace(/[\u00a0\u202f]/g, ' ');

describe('overnight rows for a destination with its own buses at the stop (CIV-6506)', () => {
  it('lists Eglinton beside Steeles, with its 8 trips', () => {
    const rows = build('overnight').flatMap(r => r.branches.map(b => [b.headsign, plain(b.tripsText)?.split(' from ')[0]]));
    expect(rows).toEqual([['Steeles', '23 trips'], ['Eglinton', '8 trips']]);
  });
  it('names no narrower hours than it can place: Eglinton\'s 8 leave from 4:46 AM, and the hours held only 3 of them, at 5–6 AM', () => {
    const rows = build('overnight').flatMap(r => r.branches.map(b => [b.headsign, plain(b.tripsText)]));
    expect(rows).toEqual([['Steeles', '23 trips from 2–6 AM'], ['Eglinton', '8 trips from 2–6 AM']]);
  });
  it('Eglinton has no night figure of its own there, so it reads its trips, never Steeles\' every 15', () => {
    const rows = build('overnight').flatMap(r => r.branches.map(b => [b.headsign, b.rowHeadway, b.overnightCard ?? false]));
    expect(rows).toEqual([['Steeles', 15, true], ['Eglinton', null, false]]);
  });
  it('lists no destination whose buses only arrive here (Queens Quay)', () => {
    expect(build('overnight').flatMap(r => r.branches.map(b => b.headsign))).not.toContain('Queens Quay');
  });
  it('gives the whole period where the stop has fewer trips than the hours hold (exo Sud-Ouest T-25 at 78093, weekday: 1 trip, at 5:46 AM)', () => {
    expect(plain(tripsByHourWords({ 26: 1, 5: 1 }, 'overnight', 'Irregular', 1))).toBe('1 trip from 2–6 AM');
  });
  it('reads the hours from the stop\'s own lone-trip minutes where they are all its trips (T-25 at 78093, weekday: 5:46 AM)', () => {
    const feature = { departuresByHour: { 24: 2, 25: 2, 26: 1 }, departuresInDay: 30 } as unknown as ShapeProperties;
    expect(plain(keptRowWords(feature, 'overnight', 'Irregular', undefined, [346, 1559], 1, [346]))).toBe('1 trip from 5–6 AM');
  });
});
