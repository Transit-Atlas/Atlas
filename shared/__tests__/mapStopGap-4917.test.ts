import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { rowTrips } from '../rowTrips';

// CIV-4917: King County Metro 49 toward Downtown Seattle, weekday late. The row's own last stop has gaps 40, 30, 20 (D6:
// "every 20 min, with one 40 min gap"), but the card reads the period at the map stop (11010), whose gaps are 30, 30, 20.
// The card must not name a 40 min gap riders at that stop never get.
describe('gap words read at the map stop (CIV-4917)', () => {
  const row = {
    stretchRole: 'main',
    tier: 'infrequent',
    headwayByPeriod: { late: 20, midday: 20 },
    maxGapByPeriod: { late: 40, midday: 40 },
    headwayByPeriodSustained: { late: false, midday: false },
    rowPeriodGap: { late: { every: 20, gap: 40 }, midday: { every: 20, gap: 40 } },
    departuresByHour: { 12: 3, 13: 3, 23: 3, 24: 3 },
    stretchMeta: {
      main: {
        stops: 20, refStop: '11010', trips: 12,
        departuresByHour: { 12: 3, 13: 3, 23: 3, 24: 3 },
        rows: { cadence: { late: 20 }, longestGap: { late: 30 }, consistent: [] },
      },
      tails: [],
    },
  } as unknown as ShapeProperties;

  it('drops the own-stop one-gap reading for a period read at the map stop, and keeps it elsewhere', () => {
    const read = readCardAtMapStop(row);
    expect(read.rowPeriodGap?.late).toBeUndefined();
    expect(read.rowPeriodGap?.midday).toEqual({ every: 20, gap: 40 });
  });

  it('the card row names no 40 min gap at the map stop', () => {
    const late = rowTrips(readCardAtMapStop(row), 'late', { branchReadings: true });
    expect(late.partPeriod ?? '').not.toContain('40 min gap');
  });
});
