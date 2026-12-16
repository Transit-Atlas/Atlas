/**
 * #2190 (CIV-4200): route_frequency counted "some trips" in a part of the day after the route's last boarding. Caltrain
 * Express weekday (published rows, 2026-12-05): last trips leave at 6:20 and 6:22 PM and reach the end-stop counts at 7:2x,
 * so Evening read "some trips (2), but no regular frequency" beside a last trip of 6:22 PM.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nightAndMorningTrips, periodFigure, serviceSpan } from './atlasData/figures';
import type { RouteRows } from './atlasData/routes';
import { departuresInPeriodClockHours } from '../shared/routeRuns';
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/caltrain-express-weekday.json'), 'utf8'));
normalizeRouteFilterFeatures(FIXTURE.features);
const express = { key: 'Express', name: 'Express', shortName: 'Express', longName: null, mode: 'rail', rows: FIXTURE.features.map((f: { properties: unknown }) => f.properties) } as unknown as RouteRows;

describe('route_frequency counts no trips after the last boarding (#2190)', () => {
  it('Caltrain Express weekday: Evening has no service, matching its last trip', () => {
    expect(serviceSpan(express)?.last).toMatch(/6:22/);
    expect(periodFigure(express, 'evening').shown).toBe('no service');
  });

  it('keeps the trips before the last boarding', () => {
    // Midday's 9 AM hour holds the 8:20 AM trips reaching the end stop at 9:22, inside the day's service (break 9:22 AM–3:46 PM).
    expect(periodFigure(express, 'midday').shown).toMatch(/some trips \(2\)/);
    expect(periodFigure(express, 'pmPeak').shown).not.toBe('no service');
  });

  it('departuresInPeriodClockHours counts the hours after the last boarding in that boarding\'s part of the day', () => {
    const rows = [{ departuresByHour: { '18': 1, '19': 2, '25': 1 } }];
    expect(departuresInPeriodClockHours(rows, 'evening')).toBe(2);
    expect(departuresInPeriodClockHours(rows, 'evening', 18 * 60 + 22)).toBe(0);
    expect(departuresInPeriodClockHours(rows, 'evening', 19 * 60 + 5)).toBe(3);
    expect(departuresInPeriodClockHours(rows, 'pmPeak', 18 * 60 + 22)).toBe(4);
  });
});

/**
 * #2204 (CIV-4253): TTC 504 Saturday read "Overnight 2–6 AM: some trips (20)" beside a last trip of 2:19 AM (after
 * midnight). The count held the night's trips still in the 2 AM hour and the morning's first, in the 5 AM hour, so it now
 * says which is which. Rows shaped as the published 504 Saturday rows (2026-12-05 check: 18 at 26:00, 6 at 5:00).
 */
describe('Overnight names the night\'s and the morning\'s trips (#2204)', () => {
  // 504 Saturday's published rows (2026-12-05 check): 26:00 holds 4+3+6+5, 5:00 holds 3+3; last boarding 2:19 AM (26:19).
  const rows: Array<{ departuresByHour: Record<string, number> }> = [{ departuresByHour: { '24': 9, '25': 8, '26': 4 } }, { departuresByHour: { '26': 3, '5': 3 } }, { departuresByHour: { '26': 6 } }, { departuresByHour: { '26': 5, '5': 3, '6': 7 } }];
  const LAST = 26 * 60 + 19;
  it('splits the count where both are in the period', () => {
    expect(nightAndMorningTrips(rows, 'overnight', LAST)).toEqual({ night: 18, morning: 6, firstHour: 5, morningHours: 'in the 5 AM hour' });
    expect(departuresInPeriodClockHours(rows, 'overnight', LAST)).toBe(24);
  });
  it('says nothing where the period holds only the night\'s trips, or outside the night', () => {
    expect(nightAndMorningTrips([{ departuresByHour: { '26': 4 } }], 'overnight', LAST)).toBeNull();
    expect(nightAndMorningTrips(rows, 'evening', LAST)).toBeNull();
  });
  // Round 4 P5: TTC 510's Overnight read "some trips (6)" with no hour; all 6 start the morning, after a 1:18 AM last boarding.
  it('names the hour where the Overnight holds only the next morning\'s first trips', () => {
    expect(nightAndMorningTrips([{ departuresByHour: { '5': 4 } }], 'overnight', 25 * 60 + 18)).toEqual({ night: 0, morning: 4, firstHour: 5, morningHours: 'in the 5 AM hour' });
    expect(nightAndMorningTrips([{ departuresByHour: { '5': 4 } }], 'amPeak', 25 * 60 + 18)).toBeNull();
  });
});
